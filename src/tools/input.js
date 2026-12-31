// Checks what the AI sends us. A bad value becomes a message the agent can act on.
export class InputError extends Error {}

const WAIT = 'Then stop and wait for the answer. Do not call another tool until they give it.';

export function text(args, field, { max = 200 } = {}) {
  const value = args[field];
  if (typeof value !== 'string' || !value.trim()) throw new InputError(`Ask the caller for: ${field}. ${WAIT}`);
  return value.trim().slice(0, max);
}

export function oneOf(args, field, choices, fallback) {
  const value = args[field] ?? fallback;
  if (!choices.includes(value)) throw new InputError(`${field} must be one of: ${choices.join(', ')}.`);
  return value;
}

// Returns a US number as +1XXXXXXXXXX.
export function phone(args, field = 'phone') {
  const digits = text(args, field).replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  if (!/^[2-9]\d{9}$/.test(digits)) throw new InputError(`That phone number is not complete. Ask for all 10 digits. ${WAIT}`);
  return `+1${digits}`;
}

export function zip(args, field = 'zip') {
  const value = text(args, field);
  if (!/^\d{5}$/.test(value)) throw new InputError(`Ask the caller for a 5-digit ZIP code. ${WAIT}`);
  return value;
}
