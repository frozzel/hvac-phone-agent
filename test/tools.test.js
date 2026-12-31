import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import Retell from 'retell-sdk';
import { createApp } from '../src/app.js';
import { seed } from '../src/seed.js';
import { signedClient } from '../src/signedClient.js';
import { sampleCall } from '../src/tracing/sampleCall.js';
import { sendPending } from '../src/tracing/worker.js';
import { startTestDatabase } from './helpers.js';

const now = new Date('2026-12-30T21:00:00Z');
const KEY = 'test-key';
let database, db, server, url, call;
let ready = async () => {};
let clock = now;

const visit = (slot_id, extra = {}) => ({
  slot_id, name: 'Pat Doe', phone: '(770) 555-0150', street_address: '1 Demo Lane', zip: '30188', problem: 'No heat', ...extra,
});
// What Josie does on a real call: read back, hear a yes, then book.
async function reviewAndBook(details, options) {
  await call('review_visit', details, options);
  return call('book_visit', details, options);
}
const repairSlots = async () => (await call('get_open_slots', { visit_type: 'repair' })).slots;

before(async () => {
  database = await startTestDatabase();
  db = database.db;
  const app = createApp({
    checkDatabase: async () => {},
    retell: { db, ready: () => ready(), apiKey: KEY, now: () => clock, canTransfer: true },
  });
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  url = `http://127.0.0.1:${server.address().port}`;
  call = signedClient(url, KEY);
});
after(async () => {
  server?.closeAllConnections();
  server?.close();
  await database?.stop();
});
beforeEach(async () => {
  for (const name of ['slots', 'bookings', 'reviews', 'tickets', 'tool_calls']) await db.collection(name).deleteMany({});
  await seed(db, { now });
});

test('unsigned, wrongly signed and changed requests are refused', async () => {
  assert.equal((await call('check_service_area', { zip: '30188' }, { key: null })).httpStatus, 401);
  assert.equal((await call('check_service_area', { zip: '30188' }, { key: 'wrong' })).httpStatus, 401);
  const signature = await Retell.sign('{"a":1}', KEY);
  const res = await fetch(`${url}/retell/tools/book_visit`, { method: 'POST', headers: { 'x-retell-signature': signature }, body: '{"a":2}' });
  assert.equal(res.status, 401);
});

test('with no API key set, everything is refused', async () => {
  const app = createApp({ checkDatabase: async () => {}, retell: { db, ready: async () => {}, apiKey: '' } });
  const s = app.listen(0);
  await new Promise((resolve) => s.once('listening', resolve));
  const res = await signedClient(`http://127.0.0.1:${s.address().port}`, 'anything')('check_service_area', { zip: '30188' });
  s.closeAllConnections();
  s.close();
  assert.equal(res.httpStatus, 401);
});

test('find_customer gives a first name but never the address', async () => {
  const found = await call('find_customer', { phone: '770-555-0101' });
  assert.deepEqual(found, { httpStatus: 200, status: 'ok', found: true, first_name: 'Renee', address_on_file: true });
  assert.equal((await call('find_customer', { phone: '7705550199' })).found, false);
});

test('check_service_area knows our ZIP codes', async () => {
  assert.equal((await call('check_service_area', { zip: '30188' })).in_service_area, true);
  assert.equal((await call('check_service_area', { zip: '90210' })).in_service_area, false);
});

test('get_open_slots offers two real times and follows the caller\'s wishes', async () => {
  const slots = await repairSlots();
  assert.equal(slots.length, 2);
  assert.equal(slots[0].when, 'Thursday, December 31, between 8 AM and 10 AM');
  const later = await call('get_open_slots', { visit_type: 'maintenance', time_of_day: 'afternoon', earliest_date: '2027-01-05' });
  assert.equal(later.slots[0].when, 'Tuesday, January 5, between 1 PM and 3 PM');
});

test('two callers racing for one slot: one wins, one gets other times', async () => {
  const [slot] = await repairSlots();
  for (const callId of ['a', 'b']) await call('review_visit', visit(slot.slot_id), { callId });
  const results = await Promise.all(['a', 'b'].map((callId) => call('book_visit', visit(slot.slot_id), { callId })));
  assert.deepEqual(results.map((r) => r.status).sort(), ['booked', 'slot_taken']);
  const loser = results.find((r) => r.status === 'slot_taken');
  assert.equal(loser.slots.length, 2);
  assert.ok(!loser.slots.some((s) => s.slot_id === slot.slot_id));
  assert.equal(await db.collection('bookings').countDocuments(), 1);
});

test('the same request sent twice makes one booking with one code', async () => {
  const [slot] = await repairSlots();
  await call('review_visit', visit(slot.slot_id));
  const [one, two] = await Promise.all([1, 2].map(() => call('book_visit', visit(slot.slot_id))));
  assert.equal(one.status, 'booked');
  assert.match(one.confirmation_code, /^\d{6}$/);
  assert.deepEqual(one, two);
  assert.equal(await db.collection('bookings').countDocuments(), 1);
  assert.equal((await db.collection('bookings').findOne()).phone, '+17705550150');
});

test('bad details are sent back as a question, and nothing is booked', async () => {
  const [slot] = await repairSlots();
  const short = await call('book_visit', visit(slot.slot_id, { phone: '555-0150' }));
  assert.equal(short.httpStatus, 200);
  assert.equal(short.status, 'invalid_input');
  assert.equal((await call('book_visit', visit('made-up-slot'))).status, 'invalid_input');
  assert.equal((await call('book_visit', visit({ $ne: null }))).status, 'invalid_input');
  assert.equal((await call('book_visit', visit(slot.slot_id, { zip: '90210' }))).status, 'outside_service_area');
  assert.equal(await db.collection('bookings').countDocuments(), 0);
});

test('create_ticket saves once when repeated, and twice when different', async () => {
  const ticket = { type: 'urgent_repair', urgency: 'urgent', name: 'Pat Doe', phone: '7705550150', message: 'No heat, newborn' };
  const one = await call('create_ticket', ticket);
  const two = await call('create_ticket', ticket);
  assert.equal(one.status, 'saved');
  assert.equal(one.ticket_number, two.ticket_number);
  await call('create_ticket', { ...ticket, message: 'Something else' });
  assert.equal(await db.collection('tickets').countDocuments(), 2);
});

test('every tool call is logged', async () => {
  await call('check_service_area', { zip: '30188' }, { callId: 'logged' });
  let entry;
  for (let i = 0; i < 50 && !entry; i++) {
    entry = await db.collection('tool_calls').findOne({ callId: 'logged' });
    if (!entry) await sleep(20);
  }
  assert.equal(entry.tool, 'check_service_area');
  assert.equal(entry.result.in_service_area, true);
  assert.ok(entry.endedAt >= entry.startedAt);
});

test('a database failure gives a 500 without leaking details', async () => {
  ready = async () => { throw new Error('secret host'); };
  try {
    const res = await call('check_service_area', { zip: '30188' });
    assert.equal(res.httpStatus, 500);
    assert.ok(!JSON.stringify(res).includes('secret'));
  } finally {
    ready = async () => {};
  }
});

test('text chats and dashboard tests work without a call_id', async () => {
  const send = async (extra) => {
    const body = JSON.stringify({ name: 'check_service_area', args: { zip: '30188' }, ...extra });
    const res = await fetch(`${url}/retell/tools/check_service_area`, {
      method: 'POST', headers: { 'x-retell-signature': await Retell.sign(body, KEY) }, body,
    });
    return (await res.json()).in_service_area;
  };
  assert.equal(await send({ chat: { chat_id: 'chat-1' } }), true);
  assert.equal(await send({}), true);
});

test('the read-back is spoken text with the day, address, ZIP and phone', async () => {
  const [slot] = await repairSlots();
  const review = await call('review_visit', visit(slot.slot_id));
  assert.equal(review.say, 'I have you down for Thursday, December 31, between 8 AM and 10 AM, at 1 Demo Lane, ZIP code three zero one eight eight, and your phone number is seven seven zero, five five five, zero one five zero. Is all of that correct?');
});

test('changed details are not booked until they are read back', async () => {
  const [first, second] = await repairSlots();
  await call('review_visit', visit(first.slot_id));
  const early = await call('book_visit', visit(second.slot_id));
  assert.equal(early.status, 'not_booked_yet');
  assert.match(early.say, /between 10 AM and 12 PM/);
  assert.equal(await db.collection('bookings').countDocuments(), 0);
  assert.equal((await call('book_visit', visit(second.slot_id))).status, 'booked');
  assert.equal((await db.collection('bookings').findOne()).slotId, second.slot_id);
});

test('two people sharing a call ID are not treated as one', async () => {
  const [slot] = await repairSlots();
  const other = visit(slot.slot_id, { phone: '7705550177' });
  await call('review_visit', other);
  assert.equal((await reviewAndBook(visit(slot.slot_id))).status, 'booked');
  assert.equal((await call('book_visit', other)).status, 'slot_taken');
});

test('an uncovered ZIP is checked with the caller first', async () => {
  const res = await call('check_service_area', { zip: '77055' });
  assert.equal(res.in_service_area, false);
  assert.match(res.message, /seven seven zero five five/);
});

const sendEvent = async (event, callData, key = KEY) => {
  const body = JSON.stringify({ event, call: callData });
  const res = await fetch(`${url}/retell/events`, { method: 'POST', headers: { 'x-retell-signature': await Retell.sign(body, key) }, body });
  return res.status;
};
const calls = () => db.collection('calls');
const quiet = { error() {} };

test('a finished call is saved once and traced once', async () => {
  await calls().deleteMany({});
  const { call: ended } = sampleCall({ callId: 'event-1' });
  assert.equal(await sendEvent('call_ended', ended, 'wrong'), 401);
  assert.equal(await sendEvent('call_ended', { ...ended, access_token: 'secret', call_analysis: undefined }), 204);
  const sent = [];
  const sender = { send: async (trace) => { sent.push(trace); return 'trace-1'; } };
  assert.equal((await sendPending({ db, sender })).length, 0, 'waits for the analysis');

  assert.equal(await sendEvent('call_analyzed', ended), 204);
  assert.equal(await sendEvent('call_analyzed', ended), 204);
  assert.equal(await sendEvent('call_ended', { ...ended, call_analysis: undefined }), 204);
  await sendPending({ db, sender });
  await sendPending({ db, sender });
  assert.equal(sent.length, 1);

  const saved = await calls().find({ callId: 'event-1' }).toArray();
  assert.equal(saved.length, 1);
  assert.equal(saved[0].traceStatus, 'sent');
  assert.ok(saved[0].call.call_analysis, 'a late call_ended does not erase the analysis');
  assert.ok(!('access_token' in saved[0].call));
});

test('if Langfuse is down, the call waits and is tried again', async () => {
  await calls().deleteMany({});
  await sendEvent('call_analyzed', sampleCall({ callId: 'event-2' }).call);
  let up = false;
  const sender = { send: async () => { if (!up) throw new Error('down'); return 'trace-2'; } };
  await sendPending({ db, sender, log: quiet });
  let doc = await calls().findOne({ callId: 'event-2' });
  assert.equal(doc.traceStatus, 'pending');
  assert.equal(doc.traceError, 'down');
  up = true;
  await sendPending({ db, sender, now: () => new Date(Date.now() + 60_000) });
  doc = await calls().findOne({ callId: 'event-2' });
  assert.equal(doc.traceStatus, 'sent');
});

test('a call with no analysis is traced after a few minutes anyway', async () => {
  await calls().deleteMany({});
  await sendEvent('call_ended', sampleCall({ callId: 'event-3' }).call);
  const sent = await sendPending({ db, sender: { send: async () => 'trace-3' }, now: () => new Date(Date.now() + 6 * 60_000) });
  assert.equal(sent.length, 1);
});

const askTransfer = async (reason, callData) => {
  const body = JSON.stringify({ name: 'request_transfer', call: callData, args: { reason } });
  const res = await fetch(`${url}/retell/tools/request_transfer`, { method: 'POST', headers: { 'x-retell-signature': await Retell.sign(body, KEY) }, body });
  return res.json();
};

test('a person can be reached in office hours, on a phone call only', async () => {
  const phoneCall = { call_id: 'call_1', call_type: 'phone_call' };
  assert.equal((await askTransfer('person', phoneCall)).status, 'transfer'); // Wednesday, 4 PM
  assert.equal((await askTransfer('person', { call_id: 'call_2', call_type: 'web_call' })).status, 'take_message');
  clock = new Date('2026-12-31T02:00:00Z'); // 9 PM
  try {
    const closed = await askTransfer('person', phoneCall);
    assert.equal(closed.status, 'take_message');
    assert.match(closed.message, /closed.*8 AM to 5 PM/);
  } finally {
    clock = now;
  }
});

test('urgent callers reach the technician at any hour, but the message is saved first', async () => {
  const phoneCall = { call_id: 'call_urgent', call_type: 'phone_call' };
  clock = new Date('2026-12-31T07:00:00Z'); // 2 AM
  try {
    assert.equal((await askTransfer('urgent_repair', phoneCall)).status, 'save_ticket_first');
    await call('create_ticket', { type: 'urgent_repair', urgency: 'urgent', name: 'Pat', phone: '7705550150', message: 'No heat, newborn' }, { callId: 'call_urgent' });
    assert.equal((await askTransfer('urgent_repair', phoneCall)).status, 'transfer');
  } finally {
    clock = now;
  }
});

test('an odd time of day counts as no preference', async () => {
  const result = await call('get_open_slots', { visit_type: 'repair', time_of_day: 'earliest' });
  assert.equal(result.status, 'ok');
  assert.ok(result.slots.length);
});
