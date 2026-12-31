import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../src/app.js';

async function getHealth(checkDatabase) {
  const server = createApp({ checkDatabase }).listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/health`);
    return { status: res.status, body: await res.json() };
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

test('/health is 200 when the database answers', async () => {
  const { status, body } = await getHealth(async () => {});
  assert.equal(status, 200);
  assert.deepEqual(body, { status: 'ok', database: 'ok' });
});

test('/health is 503 and hides the error when the database is down', async () => {
  const { status, body } = await getHealth(async () => { throw new Error('secret host name'); });
  assert.equal(status, 503);
  assert.ok(!JSON.stringify(body).includes('secret'));
});
