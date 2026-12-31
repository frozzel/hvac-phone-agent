import { createHash, randomInt } from 'node:crypto';
import { DateTime } from 'luxon';
import { company } from '../company.js';
import { isOfficeOpen } from '../schedule.js';
import { InputError, oneOf, phone, text, zip } from './input.js';

const DUPLICATE_KEY = 11000;
const VISIT_TYPES = ['repair', 'maintenance', 'estimate'];
const code = () => String(randomInt(100000, 1000000));
const local = (date) => DateTime.fromJSDate(date, { zone: company.timeZone });

// "Thursday, December 31, between 8 AM and 10 AM"
export function speakSlot(slot) {
  const from = local(slot.start);
  return `${from.toFormat('cccc, LLLL d')}, between ${from.toFormat('h a')} and ${local(slot.end).toFormat('h a')}`;
}

const DIGITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const speakDigits = (digits) => [...digits].map((d) => DIGITS[d]).join(' ');

// "seven seven zero, five five five, zero one four four"
function speakPhone(e164) {
  const d = e164.slice(2);
  return [d.slice(0, 3), d.slice(3, 6), d.slice(6)].map(speakDigits).join(', ');
}

async function findCustomer({ db, args }) {
  const customer = await db.collection('customers').findOne({ phone: phone(args) });
  if (!customer) return { status: 'ok', found: false };
  // The address itself is never returned. Anyone can fake a caller ID.
  return { status: 'ok', found: true, first_name: customer.name.split(' ')[0], address_on_file: Boolean(customer.address) };
}

async function checkServiceArea({ args }) {
  const value = zip(args);
  if (company.serviceZips.includes(value)) return { status: 'ok', in_service_area: true };
  // The ZIP may have been misheard, so the agent checks it before turning anyone away.
  return {
    status: 'ok',
    in_service_area: false,
    message: `Do not turn the caller away yet. Say you have ZIP code ${speakDigits(value)} and ask if that is right. If it is wrong, check the correct one. Only if they confirm it, say we do not cover it.`,
  };
}

async function openSlots({ db, now, visitType, from = now, timeOfDay = 'any' }) {
  const slots = await db.collection('slots')
    .find({ visitType, status: 'open', start: { $gt: from > now ? from : now } })
    .sort({ start: 1 })
    .toArray();
  return slots
    .filter((s) => timeOfDay === 'any' || (local(s.start).hour < 12) === (timeOfDay === 'morning'))
    .slice(0, 2)
    .map((s) => ({ slot_id: s._id, when: speakSlot(s) }));
}

async function getOpenSlots({ db, now, args }) {
  const visitType = oneOf(args, 'visit_type', VISIT_TYPES);
  // The model sometimes sends "earliest" or a weekday here. Those mean no preference.
  const timeOfDay = ['morning', 'afternoon'].includes(args.time_of_day) ? args.time_of_day : 'any';
  let from = now;
  if (args.earliest_date) {
    const day = DateTime.fromISO(text(args, 'earliest_date'), { zone: company.timeZone });
    if (!day.isValid) throw new InputError('earliest_date must look like 2027-01-15.');
    from = day.startOf('day').toJSDate();
  }
  return { status: 'ok', slots: await openSlots({ db, now, visitType, from, timeOfDay }) };
}

function visitDetails(args) {
  return {
    slotId: text(args, 'slot_id'),
    phone: phone(args),
    address: { street: text(args, 'street_address'), zip: zip(args) },
  };
}

// The same call and the same details always give the same ID. Any change gives a new one.
function reviewId(callId, { slotId, phone: number, address }) {
  const street = address.street.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return createHash('sha256').update(JSON.stringify([callId, slotId, number, street, address.zip])).digest('hex').slice(0, 24);
}

const readBack = (slot, { phone: number, address }) =>
  `I have you down for ${speakSlot(slot)}, at ${address.street}, ZIP code ${speakDigits(address.zip)}, and your phone number is ${speakPhone(number)}. Is all of that correct?`;

async function findSlot(db, slotId) {
  const slot = await db.collection('slots').findOne({ _id: slotId });
  if (!slot) throw new InputError('Unknown slot_id. Call get_open_slots and use an ID it returns.');
  return slot;
}

async function slotTaken({ db, now, slot }) {
  return {
    status: 'slot_taken',
    message: 'Offer these times and wait for the caller to choose. Never choose for them.',
    slots: await openSlots({ db, now, visitType: slot.visitType }),
  };
}

// Gives the agent the exact words to read back, and remembers which details were read.
async function reviewVisit({ db, now, callId, args }) {
  const details = visitDetails(args);
  if (!company.serviceZips.includes(details.address.zip)) return { status: 'outside_service_area' };
  const slot = await findSlot(db, details.slotId);
  if (slot.status !== 'open' || slot.start <= now) {
    return slotTaken({ db, now, slot });
  }
  await db.collection('reviews').updateOne(
    { _id: reviewId(callId, details) },
    { $set: { callId, createdAt: now } },
    { upsert: true },
  );
  return { status: 'read_back', say: readBack(slot, details) };
}

async function bookVisit({ db, now, callId, args }) {
  const details = visitDetails(args);
  const { slotId, address } = details;
  const name = text(args, 'name');
  const problem = text(args, 'problem', { max: 1000 });
  if (!company.serviceZips.includes(address.zip)) return { status: 'outside_service_area' };

  const slots = db.collection('slots');
  const bookings = db.collection('bookings');
  const slot = await findSlot(db, slotId);

  // Nothing is booked unless these exact details were read back first.
  if (!(await db.collection('reviews').findOne({ _id: reviewId(callId, details) }))) {
    const review = await reviewVisit({ db, now, callId, args });
    if (review.status !== 'read_back') return review;
    return { status: 'not_booked_yet', message: 'These details changed. Read "say" to the caller, wait for a yes, then call book_visit again.', say: review.say };
  }

  const booked = (booking) => ({ status: 'booked', confirmation_code: booking.confirmationCode, when: speakSlot(slot) });
  const markBooked = () => slots.updateOne({ _id: slotId }, { $set: { status: 'booked' } });

  // The unique index on bookings.slotId decides who wins, so there is no gap
  // between checking a slot and taking it.
  for (let attempt = 0; attempt < 5; attempt++) {
    const existing = await bookings.findOne({ slotId, status: 'confirmed' });
    if (existing) {
      await markBooked();
      // A retry of the same request. The phone is checked too, because every text test
      // in Retell uses the same call ID.
      if (existing.callId === callId && existing.phone === details.phone) return booked(existing);
      return slotTaken({ db, now, slot });
    }
    if (slot.start <= now) {
      return slotTaken({ db, now, slot });
    }
    const booking = { callId, slotId, name, phone: details.phone, address, problem, confirmationCode: code(), status: 'confirmed', createdAt: now };
    try {
      await bookings.insertOne(booking);
      await markBooked();
      return booked(booking);
    } catch (err) {
      // Someone else just took the slot, or the random code was already used. Look again.
      if (err.code !== DUPLICATE_KEY) throw err;
    }
  }
  throw new Error('Could not save the booking after 5 attempts');
}

async function createTicket({ db, now, callId, args }) {
  const ticket = {
    type: oneOf(args, 'type', ['message', 'urgent_repair', 'billing', 'complaint', 'safety'], 'message'),
    urgency: oneOf(args, 'urgency', ['normal', 'urgent'], 'normal'),
    name: text(args, 'name'),
    phone: phone(args),
    message: text(args, 'message', { max: 1000 }),
  };
  // The same ticket sent twice in one call has the same ID, so a retry is not saved twice.
  const _id = createHash('sha256').update(JSON.stringify([callId, ticket])).digest('hex').slice(0, 24);
  const tickets = db.collection('tickets');
  try {
    await tickets.insertOne({ _id, callId, ...ticket, ticketNumber: code(), status: 'open', createdAt: now });
  } catch (err) {
    if (err.code !== DUPLICATE_KEY) throw err;
  }
  const saved = await tickets.findOne({ _id });
  return { status: 'saved', ticket_number: saved.ticketNumber };
}

// Decides whether a caller can be put through to a person right now.
async function requestTransfer({ db, now, callId, call, canTransfer, args }) {
  const urgent = oneOf(args, 'reason', ['person', 'urgent_repair']) === 'urgent_repair';
  const takeMessage = (why) => ({ status: 'take_message', message: `${why} ${urgent ? 'Tell them it is marked urgent, then offer the earliest repair visit.' : 'Offer to take a message.'}` });

  // The urgent message is saved before the transfer, in case nobody picks up.
  if (urgent && !callId.startsWith('no-id-') && !(await db.collection('tickets').findOne({ callId, urgency: 'urgent' }))) {
    return { status: 'save_ticket_first', message: 'Call create_ticket with urgency "urgent" first, then call this again.' };
  }
  // Retell can only transfer real phone calls, not browser test calls.
  if (!canTransfer || (call?.call_type === 'web_call' && call.call_id !== 'playground')) return takeMessage('Say no one is free to pick up right now.');
  // The technician on call can be reached at any hour. The office cannot.
  if (!urgent && !isOfficeOpen({ company, now })) return takeMessage(`Say the office is closed and is open ${company.officeHours.spoken}.`);
  return { status: 'transfer' };
}

export const tools = new Map([
  ['find_customer', findCustomer],
  ['check_service_area', checkServiceArea],
  ['get_open_slots', getOpenSlots],
  ['review_visit', reviewVisit],
  ['book_visit', bookVisit],
  ['create_ticket', createTicket],
  ['request_transfer', requestTransfer],
]);
