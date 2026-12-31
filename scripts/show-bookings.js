// Shows the latest bookings and messages, to compare with what was said on the call.
import { loadConfig } from '../src/config.js';
import { createClient } from '../src/db.js';
import { speakSlot } from '../src/tools/index.js';

let client;
try {
  const config = loadConfig();
  client = createClient(config.mongoUri);
  const db = client.db(config.dbName);
  const bookings = await db.collection('bookings').find().sort({ createdAt: -1 }).limit(10).toArray();
  const tickets = await db.collection('tickets').find().sort({ createdAt: -1 }).limit(10).toArray();

  console.log(`Latest bookings: ${bookings.length || 'none'}`);
  for (const b of bookings) {
    const slot = await db.collection('slots').findOne({ _id: b.slotId });
    console.log(`\n${b.confirmationCode}  ${speakSlot(slot)} (${slot.visitType})`);
    console.log(`  ${b.name}, ${b.phone}, ${b.address.street}, ${b.address.zip}`);
    console.log(`  ${b.problem}`);
  }
  console.log(`\nLatest messages: ${tickets.length || 'none'}`);
  for (const t of tickets) {
    console.log(`\n${t.ticketNumber}  ${t.type}, ${t.urgency}\n  ${t.name}, ${t.phone}\n  ${t.message}`);
  }
} catch (err) {
  console.error(`Could not read bookings: ${err.message}`);
  process.exitCode = 1;
} finally {
  await client?.close();
}
