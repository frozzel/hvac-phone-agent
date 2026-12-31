// Runs against a real, temporary MongoDB that is downloaded the first time.
// It never uses the database in your .env file.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { seed } from '../src/seed.js';
import { startTestDatabase } from './helpers.js';

const now = new Date('2026-12-30T21:00:00Z');
let database, db;

before(async () => {
  database = await startTestDatabase();
  db = database.db;
});
after(() => database?.stop());

test('seeding twice adds nothing the second time and keeps bookings', async () => {
  const first = await seed(db, { now });
  assert.equal(first.customersAdded, 5);
  assert.equal(first.slotsAdded, 112);

  const slot = await db.collection('slots').findOne();
  await db.collection('slots').updateOne({ _id: slot._id }, { $set: { status: 'booked' } });

  const second = await seed(db, { now });
  assert.equal(second.customersAdded, 0);
  assert.equal(second.slotsAdded, 0);
  assert.equal((await db.collection('slots').findOne({ _id: slot._id })).status, 'booked');
});

test('the database refuses a second booking for the same slot', async () => {
  const bookings = db.collection('bookings');
  await bookings.insertOne({ callId: 'call-1', slotId: 'slot-1', confirmationCode: '111111', status: 'confirmed' });
  await assert.rejects(
    bookings.insertOne({ callId: 'call-2', slotId: 'slot-1', confirmationCode: '222222', status: 'confirmed' }),
    { code: 11000 },
  );
});
