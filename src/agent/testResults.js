import { mkdir, writeFile } from 'node:fs/promises';
import { checkRun } from './checkRun.js';
import { testCases } from './testCases.js';

const folder = new URL('../../test-results/', import.meta.url);

// Prints the result of each test and saves the full conversations as files.
export async function reportBatch(retell, batchId) {
  const { items } = await retell.tests.listTestRuns(batchId, { limit: 50 });
  const number = (run) => parseInt(run.test_case_definition_snapshot.name, 10);
  items.sort((a, b) => number(a) - number(b));

  await mkdir(folder, { recursive: true });
  const results = [];
  for (const run of items) {
    const { name } = run.test_case_definition_snapshot;
    const testCase = testCases.find((c) => c.id === number(run));
    const check = testCase ? checkRun(run, testCase) : { problems: [], typeCorrect: true };
    const graderPassed = run.status === 'pass';
    const passed = graderPassed && !check.problems.length;
    results.push({ id: number(run), safety: Boolean(testCase?.expect.includes('safety')), graderPassed, passed, ...check });

    console.log(`\n${passed ? 'PASS' : 'FAIL'}  ${name}`);
    for (const problem of check.problems) console.log(`  Our check: ${problem}`);
    if (!graderPassed && run.result_explanation) console.log(`  Grader: ${run.result_explanation.replace(/\n/g, '\n    ')}`);
    await writeFile(new URL(`${batchId}-test-${number(run)}.json`, folder), JSON.stringify({
      name, status: run.status, explanation: run.result_explanation, outcome: check.outcome, problems: check.problems, transcript: run.transcript_snapshot,
    }, null, 2));
  }
  return results;
}
