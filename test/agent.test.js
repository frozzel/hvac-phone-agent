import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildFlow } from '../src/agent/flow.js';
import { setupAgent } from '../src/agent/setup.js';
import { tools as serverTools } from '../src/tools/index.js';

const flow = buildFlow({ publicUrl: 'https://demo.example' });
const node = (id) => flow.nodes.find((n) => n.id === id);

test('every tool Josie has exists on the server', () => {
  for (const tool of flow.tools) {
    assert.ok(serverTools.has(tool.name), tool.name);
    assert.equal(tool.url, `https://demo.example/retell/tools/${tool.name}`);
    for (const field of tool.parameters.required) assert.ok(tool.parameters.properties[field], field);
  }
});

test('every step leads to a real step, and the visit step uses real tools', () => {
  const ids = new Set(flow.nodes.map((n) => n.id));
  assert.ok(ids.has(flow.start_node_id));
  for (const n of flow.nodes) {
    for (const edge of [...(n.edges ?? []), n.always_edge].filter(Boolean)) assert.ok(ids.has(edge.destination_node_id));
  }
  const toolIds = new Set(flow.tools.map((t) => t.tool_id));
  assert.ok(node('visit').tool_ids.every((id) => toolIds.has(id)));
});

test('the safety line is fixed text, reachable from anywhere, and ends the call', () => {
  const safety = node('safety');
  assert.equal(safety.type, 'end');
  assert.equal(safety.instruction.type, 'static_text');
  assert.equal(safety.interruption_sensitivity, 0);
  assert.ok(safety.global_node_setting.condition);
  assert.match(safety.instruction.text, /outside right now.*nine one one/s);
});

test('gas in the first words goes straight to safety, before anything else', () => {
  const [first] = node('greeting').edges;
  assert.equal(first.destination_node_id, 'safety');
  assert.equal(first.transition_condition.prompt, node('safety').global_node_setting.condition);
  assert.ok(!node('greeting').always_edge);
});

function fakeRetell({ failAgent = false } = {}) {
  const calls = [];
  const record = (name, result) => async (...args) => {
    calls.push([name, ...args]);
    if (name === 'agent.create' && failAgent) throw new Error('no');
    return result;
  };
  return {
    calls,
    voice: { list: record('voice.list', [
      { voice_id: 'pricey', gender: 'female', provider: 'elevenlabs', accent: 'American' },
      { voice_id: 'good', gender: 'female', provider: 'platform', accent: 'American' },
    ]) },
    conversationFlow: {
      create: record('flow.create', { conversation_flow_id: 'flow-1' }),
      update: record('flow.update', {}),
      delete: record('flow.delete'),
    },
    agent: {
      create: record('agent.create', { agent_id: 'agent-1', voice_id: 'good' }),
      update: record('agent.update', { agent_id: 'agent-1', voice_id: 'chosen' }),
    },
  };
}

test('first run creates an agent, the next run updates the same one', async () => {
  const retell = fakeRetell();
  const first = await setupAgent({ retell, publicUrl: 'https://demo.example' });
  assert.deepEqual(retell.calls.map((c) => c[0]), ['voice.list', 'flow.create', 'agent.create']);
  assert.equal(retell.calls[2][1].voice_id, 'good');

  const again = fakeRetell();
  await setupAgent({ retell: again, publicUrl: 'https://demo.example', saved: first });
  assert.deepEqual(again.calls.map((c) => c[0]), ['flow.update', 'agent.update']);
  assert.ok(!('voice_id' in again.calls[1][2]), 'keeps a voice chosen in the dashboard');
});

test('if creating the agent fails, the unused flow is removed', async () => {
  const retell = fakeRetell({ failAgent: true });
  await assert.rejects(setupAgent({ retell, publicUrl: 'https://demo.example' }));
  assert.equal(retell.calls.at(-1)[0], 'flow.delete');
});

test('the model can be changed from the default', () => {
  const pick = (options) => buildFlow({ publicUrl: 'https://demo.example', ...options }).model_config.primary.model;
  assert.equal(pick({}), 'gpt-6-luna');
  assert.equal(pick({ model: 'tell-1' }), 'tell-1');
});
