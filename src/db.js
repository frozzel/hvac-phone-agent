import { MongoClient } from 'mongodb';

export function createClient(uri) {
  return new MongoClient(uri, { serverSelectionTimeoutMS: 3000 });
}

// These indexes are what stop duplicates and double bookings. Safe to run again.
export async function ensureIndexes(db) {
  await db.collection('customers').createIndex({ phone: 1 }, { unique: true });
  await db.collection('slots').createIndex({ technicianId: 1, start: 1 }, { unique: true });
  await db.collection('slots').createIndex({ visitType: 1, status: 1, start: 1 });
  await db.collection('bookings').createIndex(
    { slotId: 1 },
    { unique: true, partialFilterExpression: { status: 'confirmed' } },
  );
  await db.collection('bookings').createIndex({ callId: 1, slotId: 1 }, { unique: true });
  await db.collection('bookings').createIndex({ confirmationCode: 1 }, { unique: true });
  await db.collection('reviews').createIndex({ createdAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });
  await db.collection('tickets').createIndex({ callId: 1 });
  await db.collection('tool_calls').createIndex({ callId: 1, startedAt: 1 });
  await db.collection('calls').createIndex({ callId: 1 }, { unique: true });
  await db.collection('calls').createIndex({ traceStatus: 1, nextTryAt: 1 });
}

// Returns a function that connects and builds the indexes once, then does nothing.
// connect() is called here because the driver does not recover by itself when the
// very first connection fails.
export function readyOnce(client, db) {
  let done;
  return () => {
    done ??= client.connect().then(() => ensureIndexes(db)).catch((err) => {
      done = undefined; // try again next time
      throw err;
    });
    return done;
  };
}
