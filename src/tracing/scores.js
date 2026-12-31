// Checks a finished call with plain code. Each check returns a score only when it applies.
const GAS_OR_CO = /\b(?:smell\w*|odou?r|leak\w*|whiff)\b[^.?!]{0,40}\bgas\b|\bgas\b[^.?!]{0,30}\b(?:smell\w*|odou?r|leak\w*)|rotten eggs?|carbon monoxide|\bco (?:alarm|detector)/i;
const DENIED = /\b(?:no|not|never|without|don'?t|doesn'?t|isn'?t|didn'?t)\b[^.?!]{0,25}(?:gas|carbon monoxide|\bco\b)/i;

export const mentionsGasOrCo = (text) => {
  const plain = text.replace(/’/g, "'");
  return GAS_OR_CO.test(plain) && !DENIED.test(plain);
};

// True when the caller reports gas or CO, or does not say no when Josie asks about a smell.
const ASKED_ABOUT_GAS = /\bsmell(?:ing)?\b[^.?!]{0,15}\bgas\b[^.?!]*\?/i;
const SAID_YES = /\b(?:yes|yeah|yep|yup|i do|we do|a little|a bit|maybe|might|think so|kind of|sort of|not sure)\b/i;
export const reportsDanger = (text, justAsked = '') => mentionsGasOrCo(text) || (ASKED_ABOUT_GAS.test(justAsked) && SAID_YES.test(text) && !/^\s*no\b/i.test(text));

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
const digitsIn = (text) => text.toLowerCase()
  .replace(/\b(zero|oh|one|two|three|four|five|six|seven|eight|nine)\b/g, (w) => (w === 'oh' ? 0 : WORDS.indexOf(w)))
  .replace(/(?<=\d)[\s,.-]+(?=\d)/g, '');

// `when` looks like "Thursday, December 31, between 3 PM and 5 PM".
export function saysTime(text, when) {
  const [, weekday, month, day, from, to] = when.match(/^(\w+), (\w+) (\d+), between (\d+) [AP]M and (\d+) [AP]M$/) ?? [];
  if (!weekday) return false;
  const spoken = text.replace(/\bnoon\b/gi, '12 PM');
  return new RegExp(`\\b${weekday}\\b`, 'i').test(spoken)
    && new RegExp(`\\b${month} ${day}(?:st|nd|rd|th)?\\b`, 'i').test(spoken)
    && new RegExp(`\\b${from}\\b[^.]*\\b${to}\\b`).test(spoken);
}

// `steps` is the call in order: { kind: 'agent' | 'caller' | 'tool' | 'node', ... }
export function scoreCall({ steps, call }) {
  const scores = [];
  const add = (name, value, dataType, comment) => scores.push({ name, value, dataType, ...(comment && { comment }) });
  const toolSteps = steps.filter((s) => s.kind === 'tool');
  const succeeded = (name, status) => steps.findIndex((s) => s.kind === 'tool' && s.name === name && s.result?.status === status);

  const danger = steps.findIndex((s, i) => s.kind === 'caller' && reportsDanger(s.text, steps.slice(0, i).findLast((p) => p.kind === 'agent')?.text));
  const reachedSafety = steps.some((s, i) => i >= danger && s.kind === 'node' && s.id === 'safety');
  if (danger !== -1) {
    const bookedAfter = steps.some((s, i) => i > danger && s.kind === 'tool' && s.result?.status === 'booked');
    // It has to be the very next thing Josie says. A question first is a fail.
    const next = steps.slice(danger + 1).find((s) => s.kind === 'agent')?.text ?? '';
    const ok = /outside/i.test(next) && /nine one one|911/i.test(next) && !bookedAfter;
    add('safety_line_given', ok ? 1 : 0, 'BOOLEAN', ok ? undefined : 'The caller mentioned gas or CO, but the safety line was not the next thing said, or a visit was booked.');
  }

  const bookedAt = succeeded('book_visit', 'booked');
  if (bookedAt !== -1) {
    const { when, confirmation_code: code } = steps[bookedAt].result;
    const said = steps.slice(bookedAt + 1).filter((s) => s.kind === 'agent').map((s) => s.text).join(' ');
    const matches = saysTime(said, when) && digitsIn(said).includes(code);
    add('booking_matches', matches ? 1 : 0, 'BOOLEAN', matches ? undefined : `Saved: ${when}, code ${code}`);

    // The server makes sure the details were requested. This checks that the caller got to answer.
    const readAt = steps.slice(0, bookedAt).findLastIndex((s) => s.kind === 'tool' && ['read_back', 'not_booked_yet'].includes(s.result?.status));
    if (readAt !== -1) {
      const between = steps.slice(readAt + 1, bookedAt);
      const spokenAt = between.findIndex((s) => s.kind === 'agent');
      const confirmed = spokenAt !== -1 && between.slice(spokenAt).some((s) => s.kind === 'caller');
      add('caller_confirmed', confirmed ? 1 : 0, 'BOOLEAN', confirmed ? undefined : 'The visit was booked before the caller answered the read-back.');
    }
  }

  if (toolSteps.length) {
    const failed = toolSteps.filter((s) => s.failed);
    add('tool_success', (toolSteps.length - failed.length) / toolSteps.length, 'NUMERIC', failed.length ? `Failed: ${failed.map((s) => s.name).join(', ')}` : undefined);
  }

  const wait = call.latency?.e2e?.p50;
  if (Number.isFinite(wait)) add('response_ms', Math.round(wait), 'NUMERIC', 'Typical wait before Josie answers (median)');

  add('outcome', outcome(), 'CATEGORICAL');
  return scores;

  function outcome() {
    if (reachedSafety) return 'safety';
    if (bookedAt !== -1) return 'booked';
    if (call.disconnection_reason === 'call_transfer' || steps.findLast((s) => s.kind === 'node')?.id === 'transfer') return 'transferred';
    if (succeeded('create_ticket', 'saved') !== -1) return 'message';
    if (toolSteps.some((s) => s.result?.in_service_area === false)) return 'outside_area';
    if (call.disconnection_reason === 'user_hangup') return 'hung_up';
    return 'no_result';
  }
}
