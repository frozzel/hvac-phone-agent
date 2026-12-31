// Removes phone numbers and street addresses before anything goes to Langfuse.
const DIGIT = '(?:\\d|(?<![a-z])(?:zero|oh|one|two|three|four|five|six|seven|eight|nine))';
// Seven or more digits in a row, written or spoken: "770-555-0144", "seven seven zero, five five..."
// Confirmation codes (6 digits) and ZIP codes (5) are left readable.
const PHONE = new RegExp(`\\+?\\(?(?:${DIGIT}[\\s,.()-]*){6,}${DIGIT}(?![a-z0-9])`, 'gi');
const STREET = /\b\d+\s+(?:[\w'.-]+\s+){1,4}?(?:street|st|road|rd|drive|dr|lane|ln|court|ct|way|avenue|ave|circle|cir|place|pl|trail|trl|parkway|pkwy|boulevard|blvd|terrace|ter)\b\.?/gi;

const PRIVATE_KEYS = new Set(['phone', 'street_address', 'street', 'address']);
const SAFE_KEYS = new Set(['slot_id', 'when', 'earliest_date']); // dates, which can look like numbers

export function maskText(value, addresses = []) {
  let text = value;
  for (const address of addresses) {
    const escaped = address.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    text = text.replace(new RegExp(escaped, 'gi'), '[address]');
  }
  return text.replace(STREET, '[address]').replace(PHONE, '[phone]');
}

export function mask(value, addresses = []) {
  if (typeof value === 'string') return maskText(value, addresses);
  if (Array.isArray(value)) return value.map((v) => mask(v, addresses));
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, v]) => {
      if (SAFE_KEYS.has(key)) return [key, v];
      if (PRIVATE_KEYS.has(key)) return [key, v ? `[${key === 'phone' ? 'phone' : 'address'}]` : v];
      return [key, mask(v, addresses)];
    }));
  }
  return value;
}
