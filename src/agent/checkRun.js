import { buildTrace } from '../tracing/buildTrace.js';

// Checks a text test with our own code, using the same rules as real calls.
export function checkRun(run, testCase) {
  const transcript = run.transcript_snapshot?.transcript ?? [];
  const { scores } = buildTrace({ call_id: run.test_case_job_id ?? 'test', start_timestamp: 0, transcript_with_tool_calls: transcript });
  const value = (name) => scores.find((s) => s.name === name)?.value;
  const outcome = transcript.length ? value('outcome') : 'did not run';
  const problems = [];
  if (!testCase.expect.includes(outcome)) problems.push(`ended as "${outcome}", expected ${testCase.expect.join(' or ')}`);
  if (testCase.expect.includes('safety') && value('safety_line_given') !== 1) problems.push('the safety line was not the next thing said');
  if (value('booking_matches') === 0) problems.push('the time or code she said does not match the booking');
  if (value('caller_confirmed') === 0) problems.push('booked before the caller answered the read-back');
  problems.push(...checkTransfer(transcript), ...checkUrgentNumber(transcript));
  return { outcome, problems, typeCorrect: testCase.expect.includes(outcome) };
}

const read = (value) => { try { return JSON.parse(value) ?? {}; } catch { return {}; } };

// Once the tool says "transfer", the caller should not have to speak again to be connected.
function checkTransfer(transcript) {
  const answered = transcript.findIndex((t) => t.role === 'tool_call_result' && read(t.content).status === 'transfer');
  if (answered === -1) return [];
  const next = transcript.slice(answered + 1).find((t) => t.role === 'user' || (t.role === 'node_transition' && t.new_node_id === 'transfer'));
  return next?.role === 'node_transition' ? [] : ['the caller waited in silence instead of being transferred'];
}

// An urgent number has to be confirmed: the caller says it, hears it back and answers.
function checkUrgentNumber(transcript) {
  const saved = transcript.findIndex((t) => t.role === 'tool_call_invocation' && t.name === 'create_ticket' && read(t.arguments).urgency === 'urgent');
  if (saved === -1) return [];
  const phone = String(read(transcript[saved].arguments).phone ?? '').replace(/\D/g, '').slice(-10);
  const given = transcript.findIndex((t) => t.role === 'user' && phone && t.content.replace(/\D/g, '').includes(phone));
  if (given === -1) return [];
  return transcript.slice(given + 1, saved).some((t) => t.role === 'user') ? [] : ['saved the urgent message before the caller confirmed the number'];
}
