// Removes what the text tests saved and opens their time slots again.
// Bookings from real calls are left alone.
import { loadConfig } from '../src/config.js';
import { createClient } from '../src/db.js';

const TESTS = { callId: { $regex: '^(playground$|no-id-|check-|setup-check$)' } };

let client;
try {
  const config = loadConfig();
  client = createClient(config.mongoUri);
  const db = client.db(config.dbName);
  const bookings = await db.collection('bookings').find(TESTS).toArray();
  await db.collection('bookings').deleteMany(TESTS);
  await db.collection('slots').updateMany({ _id: { $in: bookings.map((b) => b.slotId) } }, { $set: { status: 'open' } });
  const tickets = await db.collection('tickets').deleteMany(TESTS);
  await db.collection('reviews').deleteMany(TESTS);
  await db.collection('tool_calls').deleteMany(TESTS);
  console.log(`Removed ${bookings.length} test booking(s) and ${tickets.deletedCount} test message(s). Their time slots are open again.`);
} catch (err) {
  console.error(`Could not clear the tests: ${err.message}`);
  process.exitCode = 1;
} finally {
  await client?.close();
}
