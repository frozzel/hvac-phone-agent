// Runs the text tests in Retell. An AI plays the caller and another AI grades the result.
// Usage: npm run simulate            all tests
//        npm run simulate -- 4 7     only tests 4 and 7
import { readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import Retell from 'retell-sdk';
import { testCases } from '../src/agent/testCases.js';
import { reportBatch } from '../src/agent/testResults.js';
import { checkTunnel } from '../src/agent/tunnel.js';

const POLL_MS = 5000;
const GIVE_UP_MS = 15 * 60 * 1000;

try {
  const { RETELL_API_KEY: apiKey, PUBLIC_URL } = process.env;
  if (!apiKey || !PUBLIC_URL) throw new Error('RETELL_API_KEY and PUBLIC_URL must be set in .env.');
  const wanted = process.argv.slice(2).map(Number);
  const cases = wanted.length ? testCases.filter((c) => wanted.includes(c.id)) : testCases;
  if (cases.length < new Set(wanted).size || !cases.length) {
    throw new Error(`Choose from these tests: ${testCases.map((c) => c.id).join(', ')}`);
  }

  const { flowId } = JSON.parse(await readFile(new URL('../.retell.json', import.meta.url), 'utf8').catch(() => {
    throw new Error('Josie is not set up yet. Run "npm run agent" first.');
  }));
  await checkTunnel(new URL(PUBLIC_URL).origin, apiKey);

  const retell = new Retell({ apiKey });
  const response_engine = { type: 'conversation-flow', conversation_flow_id: flowId };
  const ids = [];
  try {
    for (const { name, user_prompt, metrics } of cases) {
      const saved = await retell.tests.createTestCaseDefinition({ name, user_prompt, metrics, response_engine, llm_model: 'gpt-6-luna' });
      ids.push(saved.test_case_definition_id);
    }
    const batch = await retell.tests.createBatchTest({ response_engine, test_case_definition_ids: ids });
    console.log(`Running ${cases.length} text test(s). This can take a few minutes.`);

    const giveUpAt = Date.now() + GIVE_UP_MS;
    let status = batch.status;
    while (status !== 'complete') {
      if (Date.now() > giveUpAt) throw new Error('The tests are taking too long. Check Simulation Runs in the Retell dashboard.');
      await sleep(POLL_MS);
      ({ status } = await retell.tests.getBatchTest(batch.test_case_batch_job_id));
    }

    const { passed } = await reportBatch(retell, batch.test_case_batch_job_id);
    console.log(`\n${passed} of ${cases.length} passed. Conversations are in the test-results folder.`);
    console.log('Run "npm run bookings" to see what was saved.');
    if (passed < cases.length) process.exitCode = 1;
  } finally {
    // The results keep their own copy of each test, so these do not pile up.
    for (const id of ids) await retell.tests.deleteTestCaseDefinition(id).catch(() => {});
  }
} catch (err) {
  console.error(`Tests stopped: ${err.message}`);
  process.exitCode = 1;
}
