import test from 'node:test';
import assert from 'node:assert/strict';
import { crowdRows, weekRows } from './crowd-chart.mjs';

const week = (text) => ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d) => `${d}: ${text}`);

test('no busyness → no chart', () => {
  assert.equal(crowdRows(undefined, week('9:00 AM – 5:00 PM')), null);
  assert.equal(crowdRows({ weekdayQuiet: [], weekdayBusy: [], weekendQuiet: [], weekendBusy: [] }, week('9:00 AM – 5:00 PM')), null);
});

test('cells cover opening hours only, with three levels', () => {
  const r = crowdRows({ weekdayQuiet: [9, 10], weekdayBusy: [13], weekendQuiet: [], weekendBusy: [] }, week('9:00 AM – 5:00 PM'));
  assert.equal(r.weekday.length, 1);
  assert.deepEqual(r.weekday[0].days, ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']);
  const cells = r.weekday[0].cells;
  assert.deepEqual(cells.map((c) => c.h), [9, 10, 11, 12, 13, 14, 15, 16]);
  assert.deepEqual(cells.map((c) => c.level), ['quiet', 'quiet', 'mid', 'mid', 'busy', 'mid', 'mid', 'mid']);
  // weekend measured nothing → no row, not an all-normal bar
  assert.deepEqual(r.weekend, []);
});

test('busy wins over quiet', () => {
  const r = crowdRows({ weekdayQuiet: [], weekdayBusy: [], weekendQuiet: [10, 11], weekendBusy: [11] }, week('9:00 AM – 5:00 PM'));
  const lv = Object.fromEntries(r.weekend[0].cells.map((c) => [c.h, c.level]));
  assert.equal(lv[10], 'quiet');
  assert.equal(lv[11], 'busy');
});

test('hours outside a day\'s opening hours are dropped; a lunch break is a closed gap', () => {
  const r = crowdRows({ weekdayQuiet: [8, 11], weekdayBusy: [18], weekendQuiet: [], weekendBusy: [] }, week('11:00 AM – 2:00 PM, 5:00 – 9:00 PM'));
  const cells = r.weekday[0].cells;
  assert.equal(cells[0].h, 11);
  assert.equal(cells.at(-1).h, 20);
  assert.ok(!cells.some((c) => c.h === 8));
  assert.equal(cells.find((c) => c.h === 15).level, 'closed');
  assert.equal(cells.find((c) => c.h === 18).level, 'busy');
});

test('a park that never closes: the bar keeps the empty night, the sentence does not recommend it', () => {
  const b = { weekdayQuiet: [7, 21, 22], weekdayBusy: [16], weekendQuiet: [21, 22], weekendBusy: [15] };
  const r = crowdRows(b, week('Open 24 hours'));
  assert.equal(r.weekday[0].cells.find((c) => c.h === 21).level, 'quiet');
  assert.deepEqual(r.weekday[0].come, [7]);
  assert.deepEqual(r.weekend[0].come, [], 'the page says "only late in the evening" for this');
  assert.deepEqual(r.weekend[0].quiet, [21, 22]);
  // no opening hours at all: the same rule
  const u = crowdRows(b, undefined);
  assert.deepEqual(u.weekday[0].come, [7]);
  // doors: a quiet last hour is a real tip
  const m = crowdRows({ weekdayQuiet: [20], weekdayBusy: [], weekendQuiet: [], weekendBusy: [] }, week('10:00 AM – 9:00 PM'));
  assert.deepEqual(m.weekday[0].come, [20]);
});

test('late-night hours run after the evening, not before the morning', () => {
  const r = crowdRows({ weekdayQuiet: [], weekdayBusy: [22, 0], weekendQuiet: [], weekendBusy: [] }, week('6:00 PM – 2:00 AM'));
  assert.deepEqual(r.weekday[0].cells.map((c) => c.h), [18, 19, 20, 21, 22, 23, 0, 1]);
});

test('days with different hours get separate rows', () => {
  const lines = week('9:00 AM – 5:00 PM');
  lines[4] = 'Friday: 9:00 AM – 9:00 PM';
  const r = crowdRows({ weekdayQuiet: [9], weekdayBusy: [], weekendQuiet: [], weekendBusy: [] }, lines);
  assert.deepEqual(r.weekday.map((x) => x.days.length), [4, 1]);
});

test('closed days get no row', () => {
  const lines = week('9:00 AM – 5:00 PM');
  lines[0] = 'Monday: Closed';
  const r = crowdRows({ weekdayQuiet: [9], weekdayBusy: [], weekendQuiet: [], weekendBusy: [] }, lines);
  assert.deepEqual(r.weekday[0].days, ['Tuesday', 'Wednesday', 'Thursday', 'Friday']);
});

// 2026-12-28: the London Eye's guide leaves the hours out because they change with the
// date, and the picture stood people there from 7am to 10pm.
test('unknown opening hours: only the stretch the forecast speaks for, the same for both halves of the week', () => {
  const r = crowdRows({ weekdayQuiet: [11, 18], weekdayBusy: [], weekendQuiet: [18], weekendBusy: [13, 14, 15, 16, 17] }, undefined);
  assert.deepEqual(r.weekday[0].cells.map((c) => c.h), [11, 12, 13, 14, 15, 16, 17, 18]);
  assert.deepEqual(r.weekend[0].cells.map((c) => c.h), [11, 12, 13, 14, 15, 16, 17, 18]);
  assert.equal(r.weekend[0].cells[0].level, 'mid');
  const night = crowdRows({ weekdayQuiet: [19], weekdayBusy: [23, 0], weekendQuiet: [], weekendBusy: [] }, undefined);
  assert.deepEqual(night.weekday[0].cells.map((c) => c.h), [19, 20, 21, 22, 23, 0]);
  const one = crowdRows({ weekdayQuiet: [9], weekdayBusy: [], weekendQuiet: [], weekendBusy: [] }, undefined);
  assert.deepEqual(one.weekday[0].cells, [{ h: 9, level: 'quiet' }]);
});

test('the week as one list: a weekend like the weekdays is one row, a different one its own', () => {
  const same = weekRows({ weekdayQuiet: [9], weekdayBusy: [13], weekendQuiet: [9], weekendBusy: [13] }, week('9:00 AM – 5:00 PM'));
  assert.equal(same.length, 1);
  assert.equal(same[0].days.length, 7);
  const apart = weekRows({ weekdayQuiet: [9], weekdayBusy: [13], weekendQuiet: [], weekendBusy: [13] }, week('9:00 AM – 5:00 PM'));
  assert.deepEqual(apart.map((r) => r.days.length), [5, 2]);
  // Only the weekend was forecast: one row, and it names two days, not the week.
  assert.deepEqual(weekRows({ weekdayQuiet: [], weekdayBusy: [], weekendQuiet: [9], weekendBusy: [] }, week('9:00 AM – 5:00 PM')).map((r) => r.days), [['Saturday', 'Sunday']]);
  assert.deepEqual(weekRows(undefined, week('9:00 AM – 5:00 PM')), []);
});
