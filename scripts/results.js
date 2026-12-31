// Fetches the last few finished test batches again. Nothing is rerun, so it costs nothing.
import { readFile } from 'node:fs/promises';
import Retell from 'retell-sdk';
import { reportBatch } from '../src/agent/testResults.js';

try {
  const { RETELL_API_KEY: apiKey } = process.env;
  if (!apiKey) throw new Error('RETELL_API_KEY is missing from .env.');
  const { flowId } = JSON.parse(await readFile(new URL('../.retell.json', import.meta.url), 'utf8'));
  const retell = new Retell({ apiKey });
  const { items } = await retell.tests.listBatchTests({ type: 'conversation-flow', conversation_flow_id: flowId, limit: 3 });
  const done = items.filter((batch) => batch.status === 'complete');
  if (!done.length) console.log('No finished tests found.');
  for (const batch of done) {
    console.log(`\n=== ${new Date(batch.creation_timestamp).toLocaleString()} ===`);
    await reportBatch(retell, batch.test_case_batch_job_id);
  }
  if (done.length) console.log('\nFull conversations are saved in the test-results folder.');
} catch (err) {
  console.error(`Could not get the results: ${err.message}`);
  process.exitCode = 1;
}
