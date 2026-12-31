// A made-up call in the shape Retell sends. It has one tool that fails and then works,
// so you can see what a problem looks like in Langfuse without paying for a call.
export function sampleCall({ callId = 'sample-call', startedAt = Date.now() - 60_000 } = {}) {
  let clock = 0;
  const say = (role, content, seconds, extra = {}) => {
    const start = clock + (role === 'agent' ? 0.9 : 0.4);
    clock = start + seconds;
    return { role, content, words: [{ word: content, start, end: clock }], ...extra };
  };
  const toolLog = [];
  let n = 0;
  const tool = (name, args, result, { ms = 180, error = null } = {}) => {
    const id = `tool-${++n}`;
    const from = startedAt + clock * 1000 + 300;
    toolLog.push({ callId, tool: name, args, result, error, startedAt: new Date(from), endedAt: new Date(from + ms) });
    clock += 0.3 + ms / 1000;
    return [
      { role: 'tool_call_invocation', type: 'custom', tool_call_id: id, name, arguments: JSON.stringify(args) },
      { role: 'tool_call_result', tool_call_id: id, successful: !error, content: JSON.stringify(result) },
    ];
  };
  const node = (id, name) => ({ role: 'node_transition', new_node_id: id, new_node_name: name });
  const visit = { slot_id: 'tech-marcus_20270105T0800', phone: '7705550150', street_address: '1 Demo Lane', zip: '30188' };
  const when = 'Tuesday, January 5, between 8 AM and 10 AM';
  const readBack = `I have you down for ${when}, at 1 Demo Lane, ZIP code three zero one eight eight, and your phone number is seven seven zero, five five five, zero one five zero. Is all of that correct?`;

  const transcript = [
    node('greeting', 'Greeting'),
    say('agent', 'Thanks for calling Bramblewick Heating and Air. This is Josie, the virtual assistant. How can I help you today?', 6),
    say('user', 'My furnace is not turning on.', 2),
    node('visit', 'Book a visit or take a message'),
    say('agent', 'I can help with that. What is the ZIP code for the home?', 3),
    say('user', '30188.', 1.5),
    ...tool('check_service_area', { zip: '30188' }, { status: 'ok', in_service_area: true }, { ms: 90 }),
    say('agent', 'Let me check the schedule.', 1.5),
    ...tool('get_open_slots', { visit_type: 'repair' }, { status: 'error', message: 'The system is having trouble. Offer to take a message.' }, { ms: 3000, error: 'Sample failure: database timed out' }),
    ...tool('get_open_slots', { visit_type: 'repair' }, { status: 'ok', slots: [{ slot_id: visit.slot_id, when }] }),
    say('agent', `I have ${when}. Does that work?`, 4),
    say('user', 'Yes, that works. My name is Sam Sample.', 3),
    say('agent', 'Thanks, Sam. What is the best phone number to reach you?', 3),
    say('user', '770-555-0150.', 3),
    say('agent', 'And what is the street address?', 2),
    say('user', '1 Demo Lane.', 1.5),
    ...tool('review_visit', visit, { status: 'read_back', say: readBack }),
    say('agent', readBack, 14),
    say('user', 'Yes.', 0.6),
    ...tool('book_visit', { ...visit, name: 'Sam Sample', problem: 'Furnace not turning on' }, { status: 'booked', confirmation_code: '482913', when }, { ms: 240 }),
    say('agent', `You are booked for ${when}. Your confirmation code is 4, 8, 2, 9, 1, 3. Is there anything else?`, 9),
    say('user', 'No, thank you.', 1),
    node('goodbye', 'Goodbye'),
    say('agent', 'Thanks for calling Bramblewick Heating and Air. Take care.', 3),
  ].flat();

  const call = {
    call_id: callId,
    call_type: 'web_call',
    agent_version: 0,
    start_timestamp: startedAt,
    end_timestamp: startedAt + Math.round(clock * 1000),
    disconnection_reason: 'agent_hangup',
    transcript_with_tool_calls: transcript,
    latency: { e2e: { p50: 900, p90: 1350 } },
    llm_token_usage: { average: 2100, num_requests: 12, values: [] },
    call_cost: { combined_cost: 13.2, total_duration_seconds: Math.round(clock), product_costs: [{ product: 'sample_voice', cost: 8.8 }, { product: 'sample_model', cost: 4.4 }] },
    call_analysis: { call_summary: 'Sample call. Sam booked a furnace repair at 1 Demo Lane, phone 770-555-0150.' },
  };
  return { call, toolLog };
}
