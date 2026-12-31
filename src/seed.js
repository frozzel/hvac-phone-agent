import { company, technicians } from './company.js';
import { ensureIndexes } from './db.js';
import { buildSlots } from './schedule.js';

// Fake people. 555-0100 to 555-0199 numbers are reserved for fiction.
const customers = [
  { phone: '+17705550101', name: 'Renee Falkner', address: { street: '12 Demo Lane', city: 'Woodstock', state: 'GA', zip: '30188' }, equipment: 'Gas furnace, 2014' },
  { phone: '+17705550102', name: 'Curtis Obi', address: { street: '48 Sample Court', city: 'Canton', state: 'GA', zip: '30114' }, equipment: 'Heat pump, 2019' },
  { phone: '+17705550103', name: 'Mai Tran', address: { street: '7 Placeholder Way', city: 'Kennesaw', state: 'GA', zip: '30144' }, equipment: 'Central AC, 2009' },
  { phone: '+17705550104', name: 'Doug Hensley', address: { street: '301 Example Road', city: 'Acworth', state: 'GA', zip: '30102' }, equipment: 'Gas furnace and AC, 2021' },
  { phone: '+17705550105', name: 'Priscilla Vance', address: { street: '95 Mockup Drive', city: 'Marietta', state: 'GA', zip: '30066' }, equipment: 'Ductless mini-split, 2022' },
];

// Only adds what is missing. Existing customers and booked slots are left alone.
export async function seed(db, { now = new Date() } = {}) {
  await ensureIndexes(db);
  const people = await db.collection('customers').bulkWrite(
    customers.map((c) => ({ updateOne: { filter: { phone: c.phone }, update: { $setOnInsert: c }, upsert: true } })),
  );
  const slots = buildSlots({ company, technicians, now });
  const times = await db.collection('slots').bulkWrite(
    slots.map(({ _id, ...slot }) => ({ updateOne: { filter: { _id }, update: { $setOnInsert: slot }, upsert: true } })),
  );
  return { customersAdded: people.upsertedCount, slotsAdded: times.upsertedCount, slotsInWindow: slots.length };
}
