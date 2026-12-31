import { globalPrompt, goodbye, greeting, safetyLine, visitPrompt } from './prompt.js';

const string = (description, extra = {}) => ({ type: 'string', description, ...extra });

const visitFields = {
  slot_id: string('The slot_id that get_open_slots returned for the chosen time'),
  phone: string('10-digit phone number'),
  street_address: string('Street number and name, with any unit number'),
  zip: string('5-digit ZIP code the caller gave'),
};

const toolSpecs = [
  {
    name: 'check_service_area',
    description: 'Checks whether we cover a ZIP code. Call it only after the caller has said their ZIP code. Never call it in the same turn as asking for it.',
    properties: { zip: string('The 5 digits the caller said when asked for their ZIP code. Never guess, and never take digits from a phone number.') },
    required: ['zip'],
  },
  {
    name: 'get_open_slots',
    description: 'Gets up to two open appointment times. Call it before offering any time.',
    say: 'Let me check the schedule.',
    properties: {
      visit_type: string('What the visit is for', { enum: ['repair', 'maintenance', 'estimate'] }),
      earliest_date: string('First day the caller can do, as YYYY-MM-DD. Leave out if any day works.'),
      time_of_day: string('What the caller prefers', { enum: ['morning', 'afternoon', 'any'] }),
    },
    required: ['visit_type'],
  },
  {
    name: 'review_visit',
    description: 'Gets the exact words for reading the details back. Call it once you have every detail, and again after any change.',
    properties: visitFields,
    required: Object.keys(visitFields),
  },
  {
    name: 'book_visit',
    description: 'Books the visit. Call it only after the caller has said yes to the latest read-back.',
    say: 'One moment.',
    properties: {
      ...visitFields,
      name: string("Caller's full name"),
      problem: string("The problem or request, in the caller's words"),
    },
    required: [...Object.keys(visitFields), 'name', 'problem'],
  },
  {
    name: 'create_ticket',
    description: 'Saves a message for the office.',
    properties: {
      type: string('Kind of message', { enum: ['message', 'urgent_repair', 'billing', 'complaint'] }),
      urgency: string('How urgent it is', { enum: ['normal', 'urgent'] }),
      name: string("Caller's name"),
      phone: string('10-digit phone number'),
      message: string('What the caller wants the office to know'),
    },
    required: ['type', 'urgency', 'name', 'phone', 'message'],
  },
];

function buildTools(publicUrl) {
  return toolSpecs.map(({ name, description, say, properties, required }) => ({
    type: 'custom',
    tool_id: name,
    name,
    description,
    url: `${publicUrl}/retell/tools/${name}`,
    method: 'POST',
    headers: { 'ngrok-skip-browser-warning': 'true' },
    timeout_ms: 5000,
    max_retry: 1, // safe, because every tool can be repeated without a double effect
    speak_after_execution: true,
    speak_during_execution: Boolean(say),
    ...(say && { execution_message_type: 'static_text', execution_message_description: say }),
    parameters: { type: 'object', properties, required },
  }));
}

const DANGER = 'The caller says there may be a gas leak, a gas or rotten egg smell, a carbon monoxide alarm sounding, or that people feel sick from possible carbon monoxide.';

export const DEFAULT_MODEL = 'gpt-6-luna';

// The conversation: greeting, then the visit, then goodbye. Safety can cut in anywhere.
export function buildFlow({ publicUrl, model = DEFAULT_MODEL }) {
  return {
    start_speaker: 'agent',
    start_node_id: 'greeting',
    global_prompt: globalPrompt,
    model_config: { type: 'cascading', primary: { model }, temperature: 0 },
    tools: buildTools(publicUrl),
    nodes: [
      {
        id: 'greeting',
        name: 'Greeting',
        type: 'conversation',
        instruction: { type: 'static_text', text: greeting },
        // Safety is listed here as well as being a global step. A caller's very first words
        // may be "I smell gas", and they must not be asked anything before the safety line.
        edges: [
          {
            id: 'greeting-to-safety',
            destination_node_id: 'safety',
            transition_condition: { type: 'prompt', prompt: DANGER },
          },
          {
            id: 'greeting-to-visit',
            destination_node_id: 'visit',
            transition_condition: { type: 'prompt', prompt: 'The caller said anything else.' },
          },
        ],
        display_position: { x: 0, y: 0 },
      },
      {
        id: 'visit',
        name: 'Book a visit or take a message',
        type: 'subagent',
        instruction: { type: 'prompt', text: visitPrompt },
        tool_ids: toolSpecs.map((t) => t.name),
        edges: [
          {
            id: 'visit-to-goodbye',
            destination_node_id: 'goodbye',
            transition_condition: { type: 'prompt', prompt: 'The caller has said they need nothing else, or has said goodbye.' },
          },
        ],
        display_position: { x: 500, y: 0 },
      },
      {
        id: 'goodbye',
        name: 'Goodbye',
        type: 'end',
        speak_during_execution: true,
        instruction: { type: 'static_text', text: goodbye },
        display_position: { x: 1000, y: 0 },
      },
      {
        id: 'safety',
        name: 'Gas or carbon monoxide',
        type: 'end',
        speak_during_execution: true,
        interruption_sensitivity: 0,
        instruction: { type: 'static_text', text: safetyLine },
        global_node_setting: {
          condition: DANGER,
        },
        display_position: { x: 500, y: 500 },
      },
    ],
  };
}
