import { createApp } from './app.js';
import { company } from './company.js';
import { loadConfig } from './config.js';
import { createClient, readyOnce } from './db.js';
import { createLangfuseSender } from './tracing/langfuse.js';
import { startWorker } from './tracing/worker.js';

let config;
try {
  config = loadConfig();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}

const client = createClient(config.mongoUri);
const db = client.db(config.dbName);
const ready = readyOnce(client, db);

async function checkDatabase() {
  await ready();
  await db.command({ ping: 1 });
}

const sender = config.langfuse && createLangfuseSender(config.langfuse);
const worker = sender && startWorker({ db, ready, sender });

const app = createApp({
  checkDatabase,
  retell: { db, ready, apiKey: config.retellApiKey, canTransfer: config.canTransfer, onCallSaved: () => worker?.wake() },
});
const server = app.listen(config.port, (err) => {
  if (err) {
    console.error(`Could not start: ${err.message}`);
    process.exit(1);
  }
  console.log(`${company.name} server is on port ${config.port} `)
  console.log(`Server Health http://localhost:${config.port}/health`);
  if (!config.retellApiKey) console.log('RETELL_API_KEY is not set yet, so the tools refuse every request.');
  console.log(worker ? 'Finished calls are sent to Langfuse' : 'Langfuse is not set up yet, so calls are not traced.');
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    server.close(async () => {
      await worker?.stop();
      await sender?.close();
      await client.close();
      process.exit(0);
    });
    server.closeIdleConnections();
  });
}
