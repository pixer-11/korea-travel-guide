import test from 'node:test';
import assert from 'node:assert/strict';
import { weekdayMismatches } from './weekday-date.mjs';

const says = (t, start) => weekdayMismatches(t, start).map((x) => x.is);

test('a weekday that does not belong to its date is reported, whichever comes first', () => {
  assert.deepEqual(says('The show is on Saturday, February 14, 2027.', '2027-02-14'), ['Sunday']);
  assert.deepEqual(says('Doors open Wednesday 31 December.', '2026-12-31'), ['Thursday']);
  assert.deepEqual(says('The last night is Sunday, March 15.', '2027-03-13'), ['Monday']); // the date ends the sentence
  assert.deepEqual(says('January 24 falls on a Saturday this time.', '2027-01-24'), ['Sunday']);
});

test('right pairs, in every form, stay quiet', () => {
  for (const t of ['Thursday, December 31, 2026', 'Thu 31 Dec 2026', 'December 31 is a Thursday', 'Sunday the 14th of February 2027']) {
    assert.deepEqual(weekdayMismatches(t, '2026-12-31'), [], t);
  }
});

test('no year anywhere: the year nearest the event decides; without an event nothing is judged', () => {
  assert.deepEqual(says('Friday, January 1', '2026-12-31'), []); // 2027-01-01 is a Friday
  assert.deepEqual(weekdayMismatches('Saturday, February 14'), []);
});

test('a year in brackets is that year, not the nearest one', () => {
  assert.deepEqual(weekdayMismatches('The last one was on Saturday, February 14 (2026).', '2027-02-14'), []);
  assert.deepEqual(says('It was on Sunday, February 14 (2026).', '2027-02-14'), ['Saturday']);
});

test('a range of weekdays is read from its first day', () => {
  assert.deepEqual(weekdayMismatches('Wednesday to Friday, December 9–11, are ordinary working days.', '2026-12-05'), []);
  assert.deepEqual(weekdayMismatches('It was set for Tuesday to Sunday, October 27 to November 1, 2026.', '2026-10-27'), []);
  assert.deepEqual(says('Thursday to Friday, December 9–11.', '2026-12-05'), ['Wednesday']);
  assert.deepEqual(weekdayMismatches('Open Tuesday to Sunday, December 31 excepted.', '2026-12-05'), []);
  assert.deepEqual(says('From Saturday, December 5 to Sunday, December 12, 2026', '2026-12-05'), ['Saturday']);
});

test('a year stated elsewhere in the sentence counts, one from the next sentence does not', () => {
  assert.deepEqual(weekdayMismatches('The 2026 edition ran on Saturday, January 24, which gives an idea.', '2027-01-24'), []);
  assert.deepEqual(says('It is on Saturday, January 24. The 2026 edition was smaller.', '2027-01-24'), ['Sunday']);
});

test('two sentences are not one date, and clock times are not days', () => {
  assert.deepEqual(weekdayMismatches('It closes on Saturday. November 19 is the opening.', '2026-11-19'), []);
  assert.deepEqual(weekdayMismatches('Open Monday 10:00, March onwards', '2027-03-01'), []);
});
