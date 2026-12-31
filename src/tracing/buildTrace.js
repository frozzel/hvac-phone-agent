import { mask, maskText } from './mask.js';
import { mentionsGasOrCo, scoreCall } from './scores.js';

const parse = (value) => {
  try { return typeof value === 'string' ? JSON.parse(value) : value; } catch { return value; }
};

// Turns a finished Retell call and our own tool log into one plain trace.
export function buildTrace(call, toolLog = []) {
  const startedAt = call.start_timestamp;
  const endedAt = call.end_timestamp ?? startedAt + (call.duration_ms ?? 0);
  const steps = readSteps(call, toolLog, startedAt);
  const scores = scoreCall({ steps, call });

  const addresses = [...new Set(steps.filter((s) => s.kind === 'tool' && s.args?.street_address).map((s) => s.args.street_address.trim()))].filter(Boolean);
  const clean = (value) => mask(value, addresses);

  const observations = [];
  let asked = '';      // what the caller last said
  let askedEnd;        // when they stopped talking
  let agentSaid = '';
  let turn = 0;
  for (const step of steps) {
    if (step.kind === 'caller') {
      // The answer to "what is your street address" is hidden whole, however it was spoken.
      const isAddress = /street address/i.test(agentSaid) && !mentionsGasOrCo(step.text);
      const text = isAddress ? '[address given]' : maskText(step.text, addresses);
      asked = asked ? `${asked} ${text}` : text;
      askedEnd = step.end;
    } else if (step.kind === 'agent') {
      turn++;
      observations.push({
        type: 'span',
        name: `turn ${turn}`,
        start: step.start,
        end: step.end,
        input: asked || undefined,
        output: maskText(step.text, addresses),
        metadata: {
          ...(askedEnd !== undefined && { wait_ms: Math.max(0, Math.round(step.start - askedEnd)) }),
          ...(step.interrupted && { interrupted: true }),
        },
      });
      agentSaid = step.text;
      asked = '';
      askedEnd = undefined;
    } else if (step.kind === 'tool') {
      const unclear = step.result?.status === 'invalid_input';
      observations.push({
        type: 'tool',
        name: step.name,
        start: step.start,
        end: step.end,
        input: clean(step.args),
        output: clean(step.result),
        ...(step.failed && { level: 'ERROR', statusMessage: clean(step.error ?? 'The tool call failed') }),
        ...(unclear && { level: 'WARNING', statusMessage: clean(step.result.message) }),
        ...(!step.logged && { metadata: { note: 'Our server has no record of this call, so the time is approximate' } }),
      });
    } else if (step.kind === 'node') {
      observations.push({ type: 'event', name: `step: ${step.name}`, start: step.start, end: step.start });
    }
  }
  if (asked) {
    observations.push({ type: 'span', name: 'caller, no reply', start: askedEnd, end: askedEnd, input: asked });
  }

  const cost = readCost(call);
  if (cost) {
    observations.push({ type: 'generation', name: 'Retell cost', start: startedAt, end: endedAt, costDetails: cost, metadata: { note: 'Retell reports cost and model use for the whole call, not per turn' } });
  }

  const outcome = scores.find((s) => s.name === 'outcome').value;
  return {
    callId: call.call_id,
    name: 'phone call',
    start: startedAt,
    end: endedAt,
    input: observations.find((o) => o.name.startsWith('turn') && o.input)?.input,
    output: clean({ outcome, summary: call.call_analysis?.call_summary }),
    version: call.agent_version === undefined ? undefined : `agent v${call.agent_version}`,
    tags: [call.call_type, outcome].filter(Boolean),
    metadata: {
      call_id: call.call_id,
      ended_by: call.disconnection_reason,
      seconds: Math.round((endedAt - startedAt) / 1000),
      llm_requests: call.llm_token_usage?.num_requests,
      llm_tokens_average: call.llm_token_usage && Math.round(call.llm_token_usage.average),
      wait_ms_p90: call.latency?.e2e?.p90 && Math.round(call.latency.e2e.p90),
    },
    observations,
    scores: scores.map((s) => (s.comment ? { ...s, comment: maskText(s.comment, addresses) } : s)),
  };
}

function readSteps(call, toolLog, startedAt) {
  const utterances = call.transcript_with_tool_calls ?? [];
  const results = new Map(utterances.filter((u) => u.role === 'tool_call_result').map((u) => [u.tool_call_id, u]));
  const logs = [...toolLog].sort((a, b) => a.startedAt - b.startedAt);
  const steps = [];
  let clock = startedAt;

  for (const u of utterances) {
    if (u.role === 'agent' || u.role === 'user') {
      if (!u.content?.trim()) continue;
      const start = at(u.words?.[0]?.start) ?? clock;
      const end = Math.max(start, at(u.words?.at(-1)?.end) ?? start);
      steps.push({ kind: u.role === 'agent' ? 'agent' : 'caller', text: u.content.trim(), start, end, interrupted: u.metadata?.interrupted });
      clock = end;
    } else if (u.role === 'node_transition') {
      steps.push({ kind: 'node', id: u.new_node_id, name: u.new_node_name, start: clock });
    } else if (u.role === 'tool_call_invocation' && (u.type === undefined || u.type === 'custom')) {
      const reply = results.get(u.tool_call_id);
      const found = logs.findIndex((l) => l.tool === u.name);
      const [log] = found === -1 ? [] : logs.splice(found, 1);
      const result = log?.result ?? parse(reply?.content);
      steps.push({
        kind: 'tool',
        name: u.name,
        args: log?.args ?? parse(u.arguments) ?? {},
        result,
        failed: result?.status === 'error' || reply?.successful === false,
        error: log?.error ?? undefined,
        logged: Boolean(log),
        start: log ? +log.startedAt : clock,
        end: log ? +log.endedAt : clock,
      });
    }
  }
  return steps;

  function at(seconds) {
    return Number.isFinite(seconds) ? Math.round(startedAt + seconds * 1000) : undefined;
  }
}

// Retell gives cents. Langfuse wants dollars.
function readCost(call) {
  if (!call.call_cost) return undefined;
  const cost = {};
  for (const { product, cost: cents } of call.call_cost.product_costs ?? []) cost[product] = (cost[product] ?? 0) + cents / 100;
  cost.total = call.call_cost.combined_cost / 100;
  return cost;
}
