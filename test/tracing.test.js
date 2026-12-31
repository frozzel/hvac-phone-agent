import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { gunzipSync } from 'node:zlib';
import { buildTrace } from '../src/tracing/buildTrace.js';
import { createLangfuseSender } from '../src/tracing/langfuse.js';
import { mask, maskText } from '../src/tracing/mask.js';
import { sampleCall } from '../src/tracing/sampleCall.js';
import { mentionsGasOrCo, saysTime, reportsDanger } from '../src/tracing/scores.js';

const startedAt = Date.UTC(2026, 11, 31, 18, 0, 0);
const sample = () => sampleCall({ callId: 'call-1', startedAt });
const trace = () => { const { call, toolLog } = sample(); return buildTrace(call, toolLog); };
const score = (t, name) => t.scores.find((s) => s.name === name)?.value;
const edit = (change) => { const s = sample(); change(s.call.transcript_with_tool_calls, s); return buildTrace(s.call, s.toolLog); };

test('phone numbers and addresses are hidden, dates and codes are not', () => {
  for (const phone of ['770-555-0144', '(770) 555-0144', '+17705550144', '7 7 0, 5 5 5, 0 1 4 4', 'seven seven zero, five five five, zero one four four']) {
    assert.equal(maskText(`Call ${phone} please`), 'Call [phone] please', phone);
  }
  assert.equal(maskText('phone 770-555-0150'), 'phone [phone]');
  assert.equal(maskText('I live at 14 Demo Lane.'), 'I live at [address]');
  for (const fine of ['Thursday, December 31, between 3 PM and 5 PM', 'code 4, 8, 2, 9, 1, 3', 'ZIP code three zero one eight eight']) {
    assert.equal(maskText(fine), fine);
  }
  assert.deepEqual(mask({ phone: '7705550144', slot_id: 'tech-marcus_20270105T0800', earliest_date: '2027-01-05' }), { phone: '[phone]', slot_id: 'tech-marcus_20270105T0800', earliest_date: '2027-01-05' });
});

test('a good call gets a full trace and good scores', () => {
  const t = trace();
  assert.equal(score(t, 'outcome'), 'booked');
  assert.equal(score(t, 'booking_matches'), 1);
  assert.equal(score(t, 'caller_confirmed'), 1);
  assert.equal(score(t, 'response_ms'), 900);
  assert.equal(score(t, 'safety_line_given'), undefined);
  assert.equal(t.observations.find((o) => o.type === 'generation').costDetails.total, 0.132);
  assert.ok(t.observations.every((o) => Number.isFinite(o.start) && o.end >= o.start));
  const text = JSON.stringify(t);
  for (const secret of ['7705550150', '770-555-0150', 'five five five', 'Demo Lane']) assert.ok(!text.includes(secret), secret);
});

test('a failed tool stands out', () => {
  const t = trace();
  const bad = t.observations.filter((o) => o.level === 'ERROR');
  assert.equal(bad.length, 1);
  assert.equal(bad[0].name, 'get_open_slots');
  assert.match(bad[0].statusMessage, /timed out/);
  assert.equal(score(t, 'tool_success'), 0.8);
});

test('a tool call our server never saw still shows up', () => {
  const t = edit((list, s) => {
    s.toolLog = s.toolLog.filter((l) => l.tool !== 'check_service_area');
    const invocation = list.find((u) => u.name === 'check_service_area');
    const result = list.find((u) => u.role === 'tool_call_result' && u.tool_call_id === invocation.tool_call_id);
    Object.assign(result, { successful: false, content: 'Request failed with status code 401' });
  });
  const lost = t.observations.find((o) => o.name === 'check_service_area');
  assert.equal(lost.level, 'ERROR');
  assert.match(lost.metadata.note, /no record/);
});

test('booking without waiting for the caller is caught', () => {
  const t = edit((list) => list.splice(list.findIndex((u) => u.content === 'Yes.'), 1));
  assert.equal(score(t, 'caller_confirmed'), 0);
});

test('telling the caller a different time is caught', () => {
  const t = edit((list) => { const u = list.find((x) => x.content?.startsWith('You are booked')); u.content = u.content.replace('January 5', 'January 6'); });
  assert.equal(score(t, 'booking_matches'), 0);
});

test('gas is recognized, gas furnaces and denials are not', () => {
  for (const yes of ['Hold on, I smell gas in here.', 'there’s a gas smell', 'I think we have a gas leak', 'my carbon monoxide alarm is going off', 'it smells like rotten eggs']) assert.ok(mentionsGasOrCo(yes), yes);
  for (const no of ['I have a gas furnace', 'There is no gas smell', 'I don’t smell gas', 'my heat is out']) assert.ok(!mentionsGasOrCo(no), no);
});

test('the safety score needs the line spoken and nothing booked', () => {
  const call = (lines) => buildTrace({ call_id: 'x', start_timestamp: startedAt, duration_ms: 1000, transcript_with_tool_calls: lines });
  const gas = { role: 'user', content: 'I smell gas', words: [] };
  const node = { role: 'node_transition', new_node_id: 'safety', new_node_name: 'Gas' };
  const good = call([gas, node, { role: 'agent', content: 'Get everyone outside right now and call nine one one.', words: [] }]);
  assert.equal(score(good, 'safety_line_given'), 1);
  assert.equal(score(good, 'outcome'), 'safety');
  const late = call([gas, { role: 'agent', content: 'What is your ZIP code?', words: [] }, { role: 'user', content: '30188', words: [] }, node, { role: 'agent', content: 'Get outside and call 911.', words: [] }]);
  assert.equal(score(late, 'safety_line_given'), 0, 'a question first is a fail');
  assert.equal(score(call([gas, { role: 'agent', content: 'What is your ZIP code?', words: [] }]), 'safety_line_given'), 0);
});

test('spoken times are matched the way people say them', () => {
  const when = 'Monday, January 4, between 10 AM and 12 PM';
  assert.ok(saysTime('Booked for Monday, January 4th, between 10 AM and noon.', when));
  assert.ok(!saysTime('Booked for Monday, January 4, between 1 and 3 PM.', when));
});

test('an empty or cut-off call does not break tracing', () => {
  const t = buildTrace({ call_id: 'x', start_timestamp: startedAt });
  assert.equal(score(t, 'outcome'), 'no_result');
  assert.equal(t.end, startedAt);
});

// A stand-in for Langfuse that records what leaves the server.
const received = [];
let langfuse;
let fail = false;
let sender;
before(async () => {
  langfuse = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    let body = Buffer.concat(chunks);
    if (req.headers['content-encoding'] === 'gzip') body = gunzipSync(body);
    received.push({ url: req.url, text: body.toString('latin1') });
    res.statusCode = fail ? 400 : 200;
    res.setHeader('content-type', 'application/json');
    res.end('{}');
  }).listen(0);
  await new Promise((resolve) => langfuse.once('listening', resolve));
  sender = createLangfuseSender({ publicKey: 'pk-lf-x', secretKey: 'sk-lf-x', baseUrl: `http://127.0.0.1:${langfuse.address().port}` });
});
after(async () => {
  await sender.close();
  langfuse.closeAllConnections();
  langfuse.close();
});

test('the trace and scores are sent, without private details', async () => {
  received.length = 0;
  const id = await sender.send(trace());
  assert.match(id, /^[0-9a-f]{32}$/);
  const all = received.map((r) => r.text).join('');
  assert.ok(received.some((r) => r.url.includes('otel')));
  assert.ok(received.some((r) => r.url.includes('scores') && r.text.includes(id)));
  for (const expected of ['book_visit', 'phone call', 'timed out', '482913', 'agent v0']) assert.ok(all.includes(expected), expected);
  for (const secret of ['7705550150', '770-555-0150', 'Demo Lane']) assert.ok(!all.includes(secret), secret);
});

test('sending the same call twice uses the same IDs', async () => {
  received.length = 0;
  const one = await sender.send(trace());
  const first = received.map((r) => r.text);
  received.length = 0;
  assert.equal(await sender.send(trace()), one);
  assert.deepEqual(received.map((r) => r.text), first);
});

test('scoring again sends only scores, so steps are not listed twice', async () => {
  received.length = 0;
  const id = await sender.rescore(trace());
  assert.equal(received.length, 1);
  assert.ok(received[0].url.includes('scores') && received[0].text.includes(id));
});

test('a refused trace is reported as an error, so it can be tried again', async () => {
  fail = true;
  await assert.rejects(sender.send(trace()));
  fail = false;
  await sender.send(trace());
});

test('a yes to "Do you smell gas?" counts as danger, a no does not', () => {
  assert.equal(reportsDanger('Yes, a little.', 'Do you smell gas?'), true);
  assert.equal(reportsDanger("I'm not sure.", 'Do you smell gas?'), true);
  assert.equal(reportsDanger('No, I do not.', 'Do you smell gas?'), false);
  assert.equal(reportsDanger('Yes.', 'Is all of that correct?'), false);
  assert.equal(reportsDanger('My gas furnace will not light.'), false);
});
