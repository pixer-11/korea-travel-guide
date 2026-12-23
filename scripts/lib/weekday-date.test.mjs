import test from 'node:test';
import assert from 'node:assert/strict';
import { weekdayMismatches, fixWeekdays } from './weekday-date.mjs';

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

test('the part of the day between the two, and two dates followed by their two days (2026-12-24)', () => {
  assert.deepEqual(says('The 2027 edition is on Saturday night, January 24, 2027.', '2027-01-24'), ['Sunday']);
  assert.deepEqual(weekdayMismatches('It starts on Saturday night, January 23, 2027.', '2027-01-23'), []);
  assert.deepEqual(says('The dates are January 29 to February 1, 2027, Thursday to Sunday.', '2027-01-29'), ['Friday', 'Monday']);
  assert.deepEqual(weekdayMismatches('The dates are January 29 to February 1, 2027, Friday to Monday.', '2027-01-29'), []);
  assert.deepEqual(weekdayMismatches('The dates are January 31 to February 6, a Sunday to a Saturday.', '2027-01-31'), []);
  assert.deepEqual(weekdayMismatches('It runs December 31, 2026 to January 2, 2027, Thursday to Saturday.', '2026-12-31'), []);
});

test('two days for two dates are not a mismatch', () => {
  assert.deepEqual(weekdayMismatches('The dates are February 28 and March 1, 2027, a Sunday and a Monday.', '2027-02-28'), []);
  assert.deepEqual(weekdayMismatches('The dates are 12–13 December 2026, a Saturday and Sunday.', '2026-12-12'), []);
});

// Codex, 2026-12-24: only the first of the two was read, so the repair wrote
// "Wednesday and Sunday, March 10 and 11".
test('both ends of a range are read, and both or neither are put right', () => {
  const two = { start: '2027-03-10', end: '2027-03-11' }; // a Wednesday and a Thursday
  assert.deepEqual(says('Saturday and Sunday, March 10 and 11, 2027', two.start), ['Wednesday', 'Thursday']);
  assert.equal(fixWeekdays('Saturday and Sunday, March 10 and 11, 2027', two), 'Wednesday and Thursday, March 10 and 11, 2027');
  assert.equal(fixWeekdays('Wednesday and Sunday, March 10 and 11, 2027', two), 'Wednesday and Thursday, March 10 and 11, 2027');
  assert.equal(fixWeekdays('It is on 10–11 March 2027, a Saturday and Sunday.', two), 'It is on 10–11 March 2027, a Wednesday and Thursday.');
  assert.equal(fixWeekdays('It is on March 10 and 11, 2027, a Saturday and Sunday.', two), 'It is on March 10 and 11, 2027, a Wednesday and Thursday.');
  const one = { start: '2027-03-10', end: '2027-03-10' }; // March 11 is not ours to vouch for
  assert.equal(fixWeekdays('Saturday and Sunday, March 10 and 11, 2027', one), 'Saturday and Sunday, March 10 and 11, 2027');
  const turn = { start: '2026-12-31', end: '2027-01-01' };
  assert.equal(fixWeekdays('Friday and Saturday, December 31 and January 1, 2027', turn), 'Thursday and Friday, December 31 and January 1, 2027');
  for (const ok of [
    'Wednesday and Thursday, March 10 and 11, 2027',
    'It runs 10 to 20 March 2027, Monday and Friday evenings only.',
    'It runs March 10 to 20, 2027, Monday and Friday evenings only.',
    'It runs 30 January to 2 February 2027 (Saturday to Tuesday).',
    'Friday, Saturday and Sunday, March 12, 13 and 14, 2027',
    'Open Tuesday to Sunday, March 10 at 10:00 for the first day.',
    'The nights are 9, 10 and 11 March 2027 (Tuesday to Thursday).',
  ]) assert.deepEqual(weekdayMismatches(ok, '2027-03-10'), [], ok);
});

test('fixWeekdays puts the confirmed days right and touches nothing else', () => {
  const berlin = { start: '2027-03-05', end: '2027-03-06' };
  assert.equal(fixWeekdays('- **Thursday, March 5, 2027:** the original date\n- **Friday, March 6, 2027:** the extra show', berlin),
    '- **Friday, March 5, 2027:** the original date\n- **Saturday, March 6, 2027:** the extra show');
  const istanbul = { start: '2027-01-29', end: '2027-02-01' };
  assert.equal(fixWeekdays('The dates are January 29 to February 1, 2027, Thursday to Sunday, at the academy.', istanbul),
    'The dates are January 29 to February 1, 2027, Friday to Monday, at the academy.');
  assert.equal(fixWeekdays('Four days, Thursday, January 29, to Sunday, February 1.', istanbul), 'Four days, Friday, January 29, to Monday, February 1.');
  assert.equal(fixWeekdays('Doors open Thu 5 March; March 6 is a Friday.', berlin), 'Doors open Fri 5 March; March 6 is a Saturday.');
});

test('fixWeekdays leaves a date the event is not confirmed for, right text and no dates alone', () => {
  const berlin = { start: '2027-03-05', end: '2027-03-06' };
  for (const t of ['The Paris show is Thursday, March 3, 2027.', 'Friday, March 5, 2027 at 19:30', 'No date here.', '']) assert.equal(fixWeekdays(t, berlin), t);
  assert.equal(fixWeekdays('Thursday, March 5, 2027', {}), 'Thursday, March 5, 2027');
  assert.equal(fixWeekdays('Thursday, March 5, 2027'), 'Thursday, March 5, 2027');
});

test('개관 요일은 날짜의 요일이 아니다: 일주일 넘는 기간은 간격이 맞을 때만', () => {
  const run = { start: '2027-03-10', end: '2027-03-20' };
  for (const s of ['Open March 10 to 20, 2027, Monday to Friday only.', 'Monday to Friday, March 10 to 20, 2027.']) {
    assert.equal(fixWeekdays(s, run), s);
    assert.deepEqual(weekdayMismatches(s, run.start), []);
  }
  assert.equal(fixWeekdays('March 10 to 20, 2027 (Tuesday to Friday)', run), 'March 10 to 20, 2027 (Wednesday to Saturday)');
});

test('괄호 안 두 요일은 두 날짜의 것, 앞에 온 두 요일도 읽는다', () => {
  const two = { start: '2027-03-10', end: '2027-03-11' };
  assert.equal(fixWeekdays('March 10 to March 11, 2027 (Saturday to Sunday)', two), 'March 10 to March 11, 2027 (Wednesday to Thursday)');
  assert.equal(fixWeekdays('Saturday and Sunday, 10 and 11 March 2027', two), 'Wednesday and Thursday, 10 and 11 March 2027');
  assert.equal(fixWeekdays('March 11, 2027 (Saturday)', two), 'March 11, 2027 (Thursday)');
});
