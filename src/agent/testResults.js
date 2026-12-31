import { mkdir, writeFile } from 'node:fs/promises';

const folder = new URL('../../test-results/', import.meta.url);

// Prints pass or fail for each test and saves the full conversations as files.
export async function reportBatch(retell, batchId) {
  const { items } = await retell.tests.listTestRuns(batchId, { limit: 50 });
  const number = (run) => parseInt(run.test_case_definition_snapshot.name, 10);
  items.sort((a, b) => number(a) - number(b));

  await mkdir(folder, { recursive: true });
  for (const run of items) {
    const { name } = run.test_case_definition_snapshot;
    console.log(`\n${run.status.toUpperCase()}  ${name}`);
    if (run.status !== 'pass' && run.result_explanation) console.log(`  ${run.result_explanation}`);
    await writeFile(new URL(`${batchId}-test-${number(run)}.json`, folder), JSON.stringify({
      name, status: run.status, explanation: run.result_explanation, transcript: run.transcript_snapshot,
    }, null, 2));
  }
  return { total: items.length, passed: items.filter((run) => run.status === 'pass').length };
}
