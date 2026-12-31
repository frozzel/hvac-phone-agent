// Sends recent calls to Langfuse. Reads calls that already happened, so it starts no new ones.
// Usage: npm run trace              calls not sent yet
//        npm run trace -- --again   also scores the last 10 calls again, with the current rules
//        npm run trace -- --sample  one made-up call with a failed tool
import { readFile } from 'node:fs/promises';
import Retell from 'retell-sdk';
import { loadConfig } from '../src/config.js';
import { createClient, readyOnce } from '../src/db.js';
import { buildTrace } from '../src/tracing/buildTrace.js';
import { createLangfuseSender } from '../src/tracing/langfuse.js';
import { sampleCall } from '../src/tracing/sampleCall.js';
import { saveCall, sendPending } from '../src/tracing/worker.js';

function show(trace) {
  const scores = trace.scores.map((s) => `${s.name}=${s.value}`).join('  ');
  console.log(`\n${new Date(trace.start).toLocaleString()}  ${trace.callId}\n  ${scores}`);
}

let client;
let sender;
try {
  const config = loadConfig();
  if (!config.langfuse) throw new Error('Set LANGFUSE_PUBLIC_KEY, LANGFUSE_SECRET_KEY and LANGFUSE_BASE_URL in .env.');
  sender = createLangfuseSender(config.langfuse);

  if (process.argv.includes('--sample')) {
    const { call, toolLog } = sampleCall({ callId: `sample-${Date.now()}` });
    const trace = buildTrace(call, toolLog);
    await sender.send(trace);
    show(trace);
    console.log('\nThe sample call is in Langfuse. One get_open_slots call is marked as an error.');
  } else {
    client = createClient(config.mongoUri);
    const db = client.db(config.dbName);
    await readyOnce(client, db)();
    const { agentId } = JSON.parse(await readFile(new URL('../.retell.json', import.meta.url), 'utf8'));
    const retell = new Retell({ apiKey: config.retellApiKey });
    const { items } = await retell.call.list({ limit: 50, sort_order: 'descending' });
    const recent = items.filter((c) => c.agent_id === agentId && c.call_status === 'ended').slice(0, 10);
    for (const { call_id } of recent) await saveCall(db, await retell.call.retrieve(call_id), { analyzed: true });
    if (process.argv.includes('--again')) {
      const done = await db.collection('calls').find({ callId: { $in: recent.map((c) => c.call_id) }, traceStatus: 'sent' }).toArray();
      for (const doc of done) {
        const trace = buildTrace(doc.call, await db.collection('tool_calls').find({ callId: doc.callId }).toArray());
        await sender.rescore(trace);
        show(trace);
      }
      console.log(`\nScored ${done.length} call(s) again.`);
    }
    const sent = await sendPending({ db, sender });
    sent.forEach(show);
    const waiting = await db.collection('calls').countDocuments({ callId: { $in: recent.map((c) => c.call_id) }, traceStatus: { $ne: 'sent' } });
    console.log(`\nFound ${recent.length} finished call(s). Sent ${sent.length} to Langfuse.${waiting ? ` ${waiting} still waiting, see the errors above.` : ''}`);
    if (waiting) process.exitCode = 1;
  }
} catch (err) {
  console.error(`Tracing stopped: ${err.message}`);
  process.exitCode = 1;
} finally {
  await sender?.close();
  await client?.close();
}
