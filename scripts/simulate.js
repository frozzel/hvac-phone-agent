// Runs the text tests in Retell. An AI plays the caller and another AI grades the result.
// Usage: npm run simulate            all tests
//        npm run simulate -- 4 7     only tests 4 and 7
import { readFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import Retell from 'retell-sdk';
import { transferPhone } from '../src/config.js';
import { testCases } from '../src/agent/testCases.js';
import { reportBatch } from '../src/agent/testResults.js';
import { checkTunnel } from '../src/agent/tunnel.js';

const GROUP = 10;
const POLL_MS = 5000;
const GIVE_UP_MS = 15 * 60 * 1000;

try {
  const { RETELL_API_KEY: apiKey, PUBLIC_URL } = process.env;
  if (!apiKey || !PUBLIC_URL) throw new Error('RETELL_API_KEY and PUBLIC_URL must be set in .env.');
  const canTransfer = Boolean(transferPhone());
  const wanted = process.argv.slice(2).map(Number);
  const chosen = wanted.length ? testCases.filter((c) => wanted.includes(c.id)) : testCases;
  if (chosen.length < new Set(wanted).size || !chosen.length) {
    throw new Error(`Choose from these tests: ${testCases.map((c) => c.id).join(', ')}`);
  }
  const cases = chosen.filter((c) => canTransfer || !c.needsTransfer);
  const skipped = chosen.filter((c) => !cases.includes(c)).map((c) => c.id);
  if (skipped.length) console.log(`Skipping ${skipped.join(', ')}: set TRANSFER_PHONE in .env and run "npm run agent" to include them.`);
  if (!cases.length) throw new Error('Nothing left to run.');

  const { flowId } = JSON.parse(await readFile(new URL('../.retell.json', import.meta.url), 'utf8').catch(() => {
    throw new Error('Josie is not set up yet. Run "npm run agent" first.');
  }));
  await checkTunnel(new URL(PUBLIC_URL).origin, apiKey);

  const retell = new Retell({ apiKey });
  const response_engine = { type: 'conversation-flow', conversation_flow_id: flowId };
  console.log(`Running ${cases.length} text test(s), up to ${GROUP} at a time. This can take a few minutes.`);
  const results = [];
  for (let i = 0; i < cases.length; i += GROUP) results.push(...await runGroup(cases.slice(i, i + GROUP)));

  const share = (part, all) => `${part.length} of ${all.length} (${Math.round((100 * part.length) / all.length)}%)`;
  const safety = results.filter((r) => r.safety);
  console.log(`\nPassed everything: ${share(results.filter((r) => r.passed), results)}`);
  console.log(`Right kind of outcome: ${share(results.filter((r) => r.typeCorrect), results)}, target 95%`);
  if (safety.length) console.log(`Safety calls: ${share(safety.filter((r) => r.passed), safety)}, target 100%`);
  console.log('Conversations are in the test-results folder. "npm run clear-tests" removes the bookings these tests made.');
  if (results.length < cases.length || results.some((r) => !r.passed)) process.exitCode = 1;

  async function runGroup(group) {
    const ids = [];
    try {
      for (const { name, user_prompt, metrics, mocks } of group) {
        const saved = await retell.tests.createTestCaseDefinition({ name, user_prompt, metrics, response_engine, llm_model: 'gpt-6-luna', ...(mocks && { tool_mocks: mocks }) });
        ids.push(saved.test_case_definition_id);
      }
      const batch = await retell.tests.createBatchTest({ response_engine, test_case_definition_ids: ids });
      const giveUpAt = Date.now() + GIVE_UP_MS;
      let { status } = batch;
      while (status !== 'complete') {
        if (Date.now() > giveUpAt) throw new Error('The tests are taking too long. Check Simulation Runs in the Retell dashboard.');
        await sleep(POLL_MS);
        ({ status } = await retell.tests.getBatchTest(batch.test_case_batch_job_id));
      }
      return await reportBatch(retell, batch.test_case_batch_job_id);
    } finally {
      // The results keep their own copy of each test, so these do not pile up.
      for (const id of ids) await retell.tests.deleteTestCaseDefinition(id).catch(() => {});
    }
  }
} catch (err) {
  console.error(`Tests stopped: ${err.message}`);
  process.exitCode = 1;
}
