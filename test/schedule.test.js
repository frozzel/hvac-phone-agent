import assert from 'node:assert/strict';
import { test } from 'node:test';
import { company, technicians } from '../src/company.js';
import { buildSlots } from '../src/schedule.js';

const build = (iso, days = 14) => buildSlots({ company, technicians, now: new Date(iso), days });

test('two weeks of slots skip Sundays and New Year\'s Day', () => {
  const slots = build('2026-12-30T21:00:00Z');
  const days = new Set(slots.map((s) => s._id.split('_')[1].slice(0, 8)));
  assert.ok(days.has('20261231'));
  assert.ok(!days.has('20270101'));
  assert.ok(!days.has('20270103'));
  // 9 working weekdays x 12 slots, plus 2 Saturdays x 2 slots.
  assert.equal(slots.length, 112);
});

test('slot IDs are unique and the same on every run', () => {
  const ids = build('2026-12-30T21:00:00Z').map((s) => s._id);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids, build('2026-12-30T23:00:00Z').map((s) => s._id));
});

test('8 AM stays 8 AM local when the clocks change', () => {
  const slots = build('2027-03-12T17:00:00Z', 3);
  const first = (day) => slots.find((s) => s._id === `tech-dana_${day}T0800`) ?? slots.find((s) => s._id.includes(`${day}T0900`));
  assert.equal(first('20270313').start.toISOString(), '2027-03-13T14:00:00.000Z'); // Saturday 9 AM EST
  assert.equal(first('20270315').start.toISOString(), '2027-03-15T12:00:00.000Z'); // Monday 8 AM EDT
});

test('"tomorrow" is counted in Atlanta time, not UTC', () => {
  // 10 PM on Dec 30 in Atlanta is already Dec 31 in UTC.
  assert.match(build('2026-12-31T03:00:00Z')[0]._id, /20261231T0800$/);
});
