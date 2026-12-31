// Runs the stage 2 checks against your Atlas database, then removes what it added.
import { randomUUID } from 'node:crypto';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createClient, readyOnce } from '../src/db.js';
import { signedClient } from '../src/signedClient.js';

const run = `check-${randomUUID()}`;
const ids = [`${run}-a`, `${run}-b`];
const apiKey = randomUUID(); // a throwaway key, only for this run
let client, db, server, slotId;
let failed = 0;

function report(label, passed, detail = '') {
  if (!passed) failed++;
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${label}${detail ? `: ${detail}` : ''}`);
}

try {
  const config = loadConfig();
  client = createClient(config.mongoUri);
  db = client.db(config.dbName);
  const app = createApp({ checkDatabase: async () => {}, retell: { db, ready: readyOnce(client, db), apiKey } });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const call = signedClient(`http://127.0.0.1:${server.address().port}`, apiKey);

  const unsigned = await call('find_customer', { phone: '7705550101' }, { key: null, callId: ids[0] });
  report('Unsigned request is refused', unsigned.httpStatus === 401);

  const customer = await call('find_customer', { phone: '7705550101' }, { callId: ids[0] });
  report('Known caller is recognized', customer.first_name === 'Renee', customer.first_name);

  const area = await call('check_service_area', { zip: '30188' }, { callId: ids[0] });
  report('30188 is in the service area', area.in_service_area === true);

  const open = await call('get_open_slots', { visit_type: 'repair' }, { callId: ids[0] });
  report('Two repair times are offered', open.slots?.length === 2, open.slots?.map((s) => s.when).join(' | '));

  if (open.slots?.length) {
    slotId = open.slots[0].slot_id;
    const visit = { slot_id: slotId, name: 'Test Caller', phone: '7705550150', street_address: '1 Demo Lane', zip: '30188', problem: 'Stage 2 check' };
    for (const callId of ids) await call('review_visit', visit, { callId });
    const race = await Promise.all(ids.map((callId) => call('book_visit', visit, { callId })));
    report('Two callers, one slot: 1 booked and 1 slot_taken', race.map((r) => r.status).sort().join() === 'booked,slot_taken');

    const winner = race.findIndex((r) => r.status === 'booked');
    const again = await call('book_visit', visit, { callId: ids[winner] });
    const count = await db.collection('bookings').countDocuments({ callId: { $in: ids } });
    report('Repeated request keeps 1 booking and the same code', count === 1 && again.confirmation_code === race[winner]?.confirmation_code);
  }

  const ticket = await call('create_ticket', { name: 'Test Caller', phone: '7705550150', message: 'Stage 2 check' }, { callId: ids[0] });
  report('Message is saved', ticket.status === 'saved');
} catch (err) {
  failed++;
  console.error(`Check stopped: ${err.message}`);
} finally {
  if (server) await new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); });
  try {
    if (db) {
      await new Promise((resolve) => setTimeout(resolve, 500)); // let the last log entry finish
      const mine = { callId: { $in: ids } };
      const removed = await db.collection('bookings').deleteMany(mine);
      if (removed.deletedCount) await db.collection('slots').updateOne({ _id: slotId }, { $set: { status: 'open' } });
      await db.collection('reviews').deleteMany(mine);
      await db.collection('tickets').deleteMany(mine);
      await db.collection('tool_calls').deleteMany(mine);
      console.log('Test records removed.');
    }
  } catch (err) {
    failed++;
    console.error(`Could not remove the test records (callId starts with ${run}): ${err.message}`);
  }
  await client?.close();
  console.log(failed ? `${failed} problem(s) found.` : 'Stage 2 is good.');
  process.exitCode = failed ? 1 : 0;
}
