import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import matter from 'gray-matter';
import { hoursArrived, hoursMoved, noteArrived, noteMoved, oldTables, readableWeek, recheckHours, sameHours } from './hours-recheck.mjs';
import { holidayWeekdays } from './holiday-week.mjs';
import { busynessProblems } from '../audit-hours-claims.mjs';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const week = (weekday, weekend = weekday) => DAYS.map((d, i) => `${d}: ${i < 5 ? weekday : weekend}`);
const summer = week('9:00 AM – 7:00 PM');
const winter = week('9:00 AM – 5:00 PM');
const castle = { id: 'x', name: 'Castle', openingHours: summer };

test('the same table in other spaces and dashes is the same table', () => {
  assert.equal(sameHours(['Monday: 9:00\u202fAM\u2009–\u20095:00\u202fPM'], ['Monday: 9:00 AM – 5:00 PM']), true);
  assert.equal(sameHours(['Monday: 9:00 AM - 5:00 PM'], ['Monday: 9:00 AM–5:00 PM']), true);
  assert.equal(sameHours(['Monday: 9:00 AM – 5:00 PM'], ['Monday: 9:00 AM – 5:30 PM']), false);
  assert.equal(sameHours(undefined, []), true);
});

test('winter hours replace summer ones; the place passed in is not touched', () => {
  const r = recheckHours(castle, { openingHours: winter, types: ['castle'] });
  assert.equal(r.change, 'changed');
  assert.deepEqual(r.place.openingHours, winter);
  assert.deepEqual(castle.openingHours, summer);
  assert.equal(recheckHours(castle, { openingHours: summer }).change, null);
  assert.equal(recheckHours({ name: 'New' }, { openingHours: winter }).change, 'added');
});

test('hours we typed in or left out stay', () => {
  for (const ours of [{ ...castle, hoursSource: 'https://x' }, { name: 'Bromo', hoursOmitted: 'office' }]) {
    const r = recheckHours(ours, { openingHours: winter });
    assert.equal(r.change, null);
    assert.equal(r.place, ours);
  }
});

test('no table, half a table or another language changes nothing', () => {
  for (const openingHours of [undefined, null, [], winter.slice(0, 5), winter.map((l) => l.replace('Monday', '월요일')), week('')]) {
    assert.deepEqual(recheckHours(castle, { openingHours }), { place: castle, change: null });
  }
  assert.equal(recheckHours(castle, null).change, null);
});

test("an office's week comes off a park, with the reason", () => {
  const office = week('8:00 AM – 5:00 PM', 'Closed');
  const r = recheckHours({ ...castle, openingHours: office.map((l) => l.replace('5:00', '4:30')) }, { openingHours: office, primaryType: 'park', types: ['park'] });
  assert.equal(r.change, 'office');
  assert.equal('openingHours' in r.place, false);
  assert.match(r.place.hoursOmitted, /park/);
});

test('a place shut for the season keeps its table', () => {
  const r = recheckHours(castle, { openingHours: week('Closed'), types: ['castle'] });
  assert.equal(r.change, 'shut all week');
  assert.equal(r.place, castle);
});

test('quiet hours are cut to the short day and come back with the long one', () => {
  const place = { ...castle, busyness: { updated: '2026-08-01', weekdayQuiet: [9, 10, 18], weekdayBusy: [14, 15], weekendQuiet: [18], weekendBusy: [14], venueId: 'v' } };
  const cold = recheckHours(place, { openingHours: winter }).place;
  assert.deepEqual(cold.busyness, { updated: '2026-08-01', weekdayQuiet: [9, 10], weekdayBusy: [14, 15], weekendBusy: [14], venueId: 'v' });
  assert.deepEqual(cold.busynessAll, place.busyness);
  assert.ok(Object.keys(cold).indexOf('busynessAll') > Object.keys(cold).indexOf('busyness'), 'the clamp tools edit the first list they meet');
  const warm = recheckHours(cold, { openingHours: summer }).place;
  assert.deepEqual(warm.busyness, place.busyness);
  assert.equal('busynessAll' in warm, false);
  // A newer measurement is not overwritten by the old one's full lists.
  const again = recheckHours({ ...cold, busyness: { updated: '2027-01-05', weekdayQuiet: [11] } }, { openingHours: week('9:00 AM – 6:00 PM') }).place;
  assert.deepEqual(again.busyness, { updated: '2027-01-05', weekdayQuiet: [11] });
});

test('the evening hours come back from the file as well, and the file has no anchors in it', () => {
  // As refresh.mjs writes and reads it: the date comes back as a Date object.
  const reread = (place) => matter(matter.stringify('body', { title: 'x', place })).data.place;
  const place = reread({ ...castle, busyness: { updated: new Date('2026-08-01'), weekdayQuiet: [9, 10, 18], weekdayBusy: [14, 15], weekendQuiet: [18], weekendBusy: [14], venueId: 'v' } });
  const cold = recheckHours(place, { openingHours: winter }).place;
  assert.doesNotMatch(matter.stringify('body', { place: cold }), /[&*]ref_\d/);
  const warm = recheckHours(reread(cold), { openingHours: summer }).place;
  assert.deepEqual(warm.busyness.weekdayQuiet, [9, 10, 18]);
  assert.equal('busynessAll' in warm, false);
  // Twice shorter, then long again: still the first lists.
  const colder = recheckHours(reread(cold), { openingHours: week('10:00 AM – 3:00 PM') }).place;
  assert.deepEqual(colder.busyness.weekdayQuiet, [10]);
  assert.deepEqual(recheckHours(reread(colder), { openingHours: summer }).place.busyness.weekdayQuiet, [9, 10, 18]);
});

test('what is written passes the auditor that reads the same two lists', () => {
  const place = { ...castle, busyness: { updated: '2026-08-01', weekdayQuiet: [9, 18], weekdayBusy: [14], weekendQuiet: [9], weekendBusy: [18] } };
  const file = (p) => `---\ntitle: x\nplace: ${JSON.stringify(p)}\n---\n\nbody\n`;
  assert.deepEqual(busynessProblems(file(recheckHours(place, { openingHours: winter }).place)), []);
  assert.equal(busynessProblems(file({ ...place, openingHours: winter })).length, 2, 'without the cut it would complain');
});

test("an office's week comes off although nothing changed in it", () => {
  const office = week('9:00 AM – 5:00 PM', 'Closed');
  const place = { id: 'x', name: 'Park', openingHours: office };
  const fresh = { openingHours: office, primaryType: 'park', types: ['park'] };
  assert.equal(recheckHours(place, fresh).change, 'office');
  assert.equal(recheckHours({ ...place, hoursSource: 'https://x' }, fresh).change, null, 'typed in by hand: ours');
  assert.equal(recheckHours(place, { ...fresh, primaryType: 'museum', types: ['museum'] }).change, null);
});

test('a quarter whose listing is shut all week keeps the table it had', () => {
  const place = { id: 'x', name: 'Old Town', openingHours: summer };
  const r = recheckHours(place, { openingHours: week('Closed'), types: ['neighborhood', 'political'] });
  assert.equal(r.change, 'shut all week');
  assert.equal(r.place, place);
  assert.equal(recheckHours({ ...place, openingHours: week('Closed') }, { openingHours: week('Closed') }).change, null, 'said once is enough');
});

test('a week is seven different days', () => {
  assert.equal(readableWeek(summer), true);
  assert.equal(readableWeek([...summer.slice(0, 6), summer[0]]), false);
  assert.equal(readableWeek(summer.slice(0, 6)), false);
  assert.equal(readableWeek(undefined), false);
  assert.equal(readableWeek(week('Hours unavailable')), false, 'seven lines that say nothing');
  assert.equal(readableWeek([...summer.slice(0, 6), 'Sunday: Hours unavailable']), false);
  assert.equal(readableWeek([...summer.slice(0, 6), 'Sunday: Closed']), true);
  assert.equal(readableWeek(week('Open 24 hours')), true);
  assert.equal(readableWeek(week('10:00 PM – 2:00 AM')), true);
});

test('the tables a text may still quote are all remembered, the first one first', () => {
  const moved = {}, a = summer, b = winter, c = week('9:00 AM – 6:00 PM');
  noteMoved(moved, 'x.md', a, '2026-08-01');
  assert.deepEqual(moved, { 'x.md': { was: a, read: '2026-08-01' } });
  assert.notEqual(moved['x.md'].was, a, 'a copy: the place block goes on changing');
  noteMoved(moved, 'x.md', b, '2026-12-25');
  noteMoved(moved, 'x.md', b.map((l) => l.replace(/ /g, '\u202f')), '2026-12-26');
  noteMoved(moved, 'x.md', a, '2026-12-27');
  assert.deepEqual(oldTables(moved['x.md']), [a, b], 'the first again is nothing new');
  assert.equal(moved['x.md'].read, '2026-08-01');
  for (const t of [c, week('8:00 AM – 5:00 PM'), week('7:00 AM – 5:00 PM')]) noteMoved(moved, 'x.md', t, 'z');
  assert.equal(oldTables(moved['x.md']).length, 4);
  assert.deepEqual(oldTables(moved['x.md'])[0], a);
  assert.deepEqual(oldTables(undefined), []);
  assert.deepEqual(oldTables({ was: [] }), []);
});

test('a guide that gets its first hours is on the list without a table', () => {
  const moved = {};
  noteArrived(moved, 'new.md', '2026-12-25');
  assert.equal(hoursArrived(moved['new.md']), true);
  assert.deepEqual(oldTables(moved['new.md']), []);
  // One that already has an old table keeps it, and a guide not on the list is neither.
  noteMoved(moved, 'old.md', week('9:00 AM – 5:00 PM'), '2026-08-01');
  noteArrived(moved, 'old.md', '2026-12-25');
  assert.equal(hoursArrived(moved['old.md']), false);
  assert.equal(hoursArrived(undefined), false);
});

test('first hours that move before the text was read against them leave a table behind', () => {
  const moved = {}, a = week('9:00 AM – 5:00 PM'), b = week('9:00 AM – 6:00 PM');
  noteArrived(moved, 'x.md', '2026-12-25');
  noteMoved(moved, 'x.md', a, '2026-12-26');
  noteMoved(moved, 'x.md', b, '2026-12-27');
  assert.deepEqual(oldTables(moved['x.md']), [a, b], 'a repair half done may quote either');
  assert.deepEqual([hoursArrived(moved['x.md']), hoursMoved(moved['x.md'])], [true, false], 'and the text still was written without any');
});

// Versailles, read on Christmas Day 2026, a Friday: "closed Mondays and Fridays" went out
// in the fact box, the answer and the FAQ. The palace shuts on Mondays and on three dates.
test('a holiday is not a weekly closing day', () => {
  const closedOn = (table, ...days) => table.map((l) => (days.some((d) => l.startsWith(d)) ? `${l.split(':')[0]}: Closed` : l));
  const palace = { id: 'v', name: 'Palace of Versailles', openingHours: closedOn(summer, 'Monday') };
  const read = (table, day, country = 'France') => recheckHours(palace, { openingHours: table, types: ['castle'] }, holidayWeekdays(country, day));
  const bent = closedOn(summer, 'Monday', 'Friday');
  assert.equal(read(bent, '2026-12-25').change, 'holiday');
  assert.equal(read(bent, '2026-12-25').place, palace, 'the table we print stays');
  assert.equal(read(bent, '2026-12-19').change, 'holiday', 'a week ahead');
  assert.equal(read(bent, '2027-02-10').change, 'changed', 'outside a holiday week it is a closing day');
  assert.equal(recheckHours(palace, { openingHours: bent }).change, 'changed', 'nobody named a holiday');
  // The seasons still turn in a holiday week, unless the holiday is in the same answer.
  assert.equal(read(closedOn(winter, 'Monday'), '2026-12-25').change, 'changed');
  assert.equal(read(closedOn(winter, 'Monday', 'Friday'), '2026-12-25').change, 'holiday');
  // Short hours on Christmas Eve (a Thursday) are not every Thursday's.
  const eve = palace.openingHours.map((l) => (l.startsWith('Thursday') ? 'Thursday: 9:00 AM – 2:00 PM' : l));
  assert.equal(read(eve, '2026-12-23').change, 'holiday');
  assert.equal(read(eve, '2027-02-10').change, 'changed');
  // A place that had no table has nothing to be bent.
  assert.equal(recheckHours({ name: 'New' }, { openingHours: bent }, holidayWeekdays('France', '2026-12-25')).change, 'added');
});

test('which weekdays a holiday falls on', () => {
  // Every year the holiday file holds: each January it drops the older one.
  const facts = JSON.parse(readFileSync(new URL('../../data/country-facts.json', import.meta.url), 'utf8'));
  const years = new Set(facts.countries.France.holidays.map((h) => h.date.slice(0, 4)));
  assert.ok(years.size > 0);
  for (const y of years) {
    const on = DAYS[(new Date(`${y}-07-14T00:00:00Z`).getUTCDay() + 6) % 7];
    assert.deepEqual([...holidayWeekdays('France', `${y}-07-13`)], [on], `Bastille Day ${y}`);
    assert.equal(holidayWeekdays('France', `${y}-07-15`).has(on), true, 'the day after still sees it');
    assert.equal(holidayWeekdays('France', `${y}-07-16`).size, 0);
  }
  assert.equal(holidayWeekdays('Japan', '2026-12-28').has('Wednesday'), true, 'museums shut from 29 December');
  assert.equal(holidayWeekdays('Nowhere', '2026-12-25').has('Friday'), true);
  assert.equal(holidayWeekdays('Nowhere', '2026-07-13').size, 0);
});
