import test from 'node:test';
import assert from 'node:assert/strict';
import { byDay, daysBeside, daysNamed, doorProblem, doorsTurned, doorTimes } from './door-claims.mjs';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const week = (weekday, weekend = weekday) => DAYS.map((d, i) => `${d}: ${i < 5 ? weekday : weekend}`);
const but = (hours, day, text) => hours.map((l) => (l.startsWith(day) ? `${day}: ${text}` : l));
const read = (s) => doorTimes(s).map((c) => `${c.role} ${c.text}`).join(', ');

test('the table, day by day', () => {
  const t = byDay(but(week('9:00\u202fAM\u2009–\u20092:00\u202fPM, 5:00\u2009–\u20098:00\u202fPM', '6:00 PM – 1:00 AM'), 'Monday', 'Closed'));
  assert.equal(t.get('Monday').closed, true);
  assert.deepEqual([[...t.get('Tuesday').opens], [...t.get('Tuesday').closes], t.get('Tuesday').end], [[540, 1020], [840, 1200], 1200]);
  assert.deepEqual([[...t.get('Sunday').closes], t.get('Sunday').end], [[60], 1500], 'one in the morning is the end of that day');
  assert.equal(byDay(week('Open 24 hours')).get('Friday').allDay, true);
  assert.equal(byDay(undefined).size, 0);
});

test('the days a sentence is about', () => {
  assert.deepEqual(daysNamed('It closes at 6pm.'), DAYS);
  assert.deepEqual(daysNamed('On Mondays it closes at 6pm.'), ['Monday']);
  assert.deepEqual(daysNamed('Open Tuesday to Thursday, and at weekends.'), ['Tuesday', 'Wednesday', 'Thursday', 'Saturday', 'Sunday']);
  assert.deepEqual(daysNamed('Friday–Monday, 9am to 5pm'), ['Monday', 'Friday', 'Saturday', 'Sunday']);
  assert.deepEqual(daysNamed('Weekdays are calm.'), DAYS.slice(0, 5));
  assert.deepEqual(daysNamed('Open daily, later on Fridays.'), DAYS);
  // The times of these belong to the days they do not name.
  assert.deepEqual(daysNamed('It is closed on Monday and open 10am–5pm every other day.'), DAYS);
  assert.deepEqual(daysNamed('It closes at 5pm on most days and at 8pm on Thursdays.'), DAYS);
  assert.deepEqual(daysNamed('It is closed on Tuesday, and the last entry is at 5pm.'), DAYS);
  assert.deepEqual(daysNamed('It closes at 5pm on Tuesday.'), ['Tuesday'], 'a time and no day off');
  assert.deepEqual(daysNamed('Open 9am–5pm (Mon–Wed), until 9pm Thu/Fri.'), DAYS.slice(0, 5));
  assert.deepEqual(daysNamed('It closes once the sun has set and everyone sat down.'), DAYS, 'no days at all');
});

test('which times are the doors, and which end', () => {
  for (const [s, want] of [
    ['It opens at 9am and closes at 6pm.', 'opens 9am, closes 6pm'],
    ['Open daily, 9:30am to 5:30pm.', 'opens 9:30am, closes 5:30pm'],
    ['Hours run 10am–7pm Monday to Thursday, and stretch to 9pm at weekends.', 'opens 10am, closes 7pm'],
    ['It currently opens 9am–4:40pm (10am on Mondays).', 'opens 9am, closes 4:40pm, opens 10am'],
    ['It stays open until midnight.', 'closes midnight'],
    ["The kitchen doesn't open until 2pm.", 'opens 2pm'],
    ["The bar doesn't close until 2am.", 'closes 2am'],
    ['Come right at the 9am opening, or before the 5pm close.', 'opens 9am, closes 5pm'],
    ['Go right at opening, 7am to 9am.', 'opens 7am'],
    ['The last hour before closing, 5pm–6pm, is the calmest.', 'closes 6pm'],
    ['It closes 1pm–3pm for lunch.', 'closes 1pm, opens 3pm'],
    ['Friday is the only evening opening, until 9pm.', ''],
    ['Last entry is at 4:30pm.', 'last 4:30pm'],
    ['It shuts at 6pm, with last admission at 5pm.', 'closes 6pm, last 5pm'],
    ['It is closed on Mondays and runs 9am–5:30pm the rest of the week.', ''],
  ]) assert.equal(read(s), want, s);
});

test('other times are nobody\'s doors', () => {
  for (const s of ['The busiest hours are 9am–7pm.', 'Arrive close to 9am.', 'Between opening and 11am the rooms are empty.', 'The last tram leaves at 11pm.',
    'Sunset falls around 6pm.', 'The quietest weekday hours run from 9am to 11am.', 'The opening concert starts at 8pm.', 'It is open 24 hours, and trams run until 1am.', 'Give it two hours, from 9am.'])
    assert.equal(read(s), '', s);
});

test('a time belongs to the days beside it', () => {
  const days = (s) => doorTimes(s).map((c) => c.days.join('+'));
  assert.deepEqual(days('It opens at 9am.'), ['']);
  assert.deepEqual(days('On Sundays the museum closes at 3pm.'), ['Sunday']);
  assert.deepEqual(days('Weekends are busy, so arrive for the 9am opening.'), [''], 'the crowds have the days, not the doors');
  assert.deepEqual(days('It closes at 5pm on Mondays and 8pm on Fridays.'), ['Monday', 'Friday']);
  assert.deepEqual(days('Open Tuesday to Thursday from 10am to 4pm.'), ['Tuesday+Wednesday+Thursday', 'Tuesday+Wednesday+Thursday']);
  assert.deepEqual(days('Saturday closes at 3pm and Thursday opens at 5am.'), ['Saturday', 'Thursday']);
  assert.deepEqual(days('Monday to Wednesday it opens at 11am, and on Saturday and Sunday at 2pm.'), ['Monday+Tuesday+Wednesday', 'Saturday+Sunday']);
  assert.deepEqual(days('Open 9am–5pm Mon–Wed, noon–5pm Sun.').slice(0, 2), ['Monday+Tuesday+Wednesday', 'Monday+Tuesday+Wednesday']);
});

const now = week('9:30 AM – 6:00 PM');
test('a door time has to stand in the table, at its own end', () => {
  assert.equal(doorProblem('It opens at 9:30am and closes at 6pm.', { now }), null);
  assert.equal(doorProblem('It opens at 6pm.', { now }), '6pm is not when it opens', 'the right number at the wrong end');
  assert.equal(doorProblem('Doors close at 5pm daily.', { now }), '5pm is not when it closes');
  assert.equal(doorProblem('Come at 10am, before the crowds.', { now }), null, 'no door in it');
  assert.equal(doorProblem('It opens at 6pm.', { now: [] }), null, 'no table, nothing to compare with');
});

test('another door keeps its time, the old table does not', () => {
  const said = 'It opens at 9am; the café closes at 4pm.', old = [week('9:00 AM – 7:00 PM')];
  assert.equal(doorProblem('It opens at 9:30am; the café closes at 4pm.', { now, said, old }), null);
  assert.equal(doorProblem('It opens at 9am; the café closes at 4pm.', { now, said, old }), '9am is not when it opens');
  assert.equal(doorProblem('It opens at 9:30am; the café closes at 3pm.', { now, said, old }), '3pm is not when it closes', 'nobody gave the café that one');
  const summer = 'From April to September it closes at 7pm.';
  assert.equal(doorProblem(`${summer} In winter it closes at 6pm.`, { now, said: `${summer} In winter it closes at 5pm.`, old }), null, 'a time that names its season');
});

test('one day\'s hours are not the week\'s, and a closed day is not open', () => {
  const split = but(but(week('9:00 AM – 5:00 PM', '9:00 AM – 6:00 PM'), 'Friday', '9:00 AM – 9:00 PM'), 'Monday', 'Closed');
  assert.equal(doorProblem('It closes at 9pm on weekdays.', { now: split }), '9pm is not when it closes on Tuesday, Wednesday, Thursday');
  assert.equal(doorProblem('It closes at 9pm on Fridays.', { now: split }), null);
  assert.equal(doorProblem('It closes at 5pm on most days and at 9pm on Fridays.', { now: split }), null);
  assert.equal(doorProblem('Open daily from 9am.', { now: split }), 'it is closed on Monday');
  assert.equal(doorProblem('Open Monday to Friday from 9am.', { now: split }), 'it is closed on Monday');
  assert.equal(doorProblem('On weekdays the doors open at 9am.', { now: split }), null, 'fair enough where Monday is the day off');
  assert.equal(doorProblem('It is closed on Monday and open from 9am every other day.', { now: split }), null);
  assert.equal(doorProblem('Open Tuesday to Sunday from 9am, until 6pm at weekends and 9pm on Fridays.', { now: split }), null);
  assert.equal(doorProblem('Open Tuesday to Sunday until 5pm, with a late opening on Fridays.', { now: but(split, 'Saturday', '9:00 AM – 5:00 PM').map((l) => (l.startsWith('Sunday') ? 'Sunday: 9:00 AM – 5:00 PM' : l)) }), null, 'it says itself that Friday differs');
  assert.equal(doorProblem('Open daily from 9am, later on Fridays.', { now: split }), 'it is closed on Monday', 'which is no excuse for Monday');
  const free = but(week('8:00 AM – 12:00 AM'), 'Friday', 'Open 24 hours');
  assert.equal(doorProblem('It opens at 8am every day.', { now: free }), null, 'open at eight on the day it never shuts, too');
});

test('a last entry lies before the end of the day, and is never worked out', () => {
  const said = 'Last entry is at 5pm.', old = [week('9:30 AM – 7:00 PM')], early = week('9:30 AM – 5:00 PM');
  assert.equal(doorProblem(said, { now, said, old }), null);
  assert.match(doorProblem(said, { now: early, said, old }), /nobody gets in at 5pm/, 'the doors shut at five now');
  assert.equal(doorProblem(said, { now: early }), null, 'Google often gives the last entry as the closing time');
  assert.match(doorProblem('Last entry is at 8pm.', { now }), /nobody gets in at 8pm/);
  assert.match(doorProblem('Last entry is at 4:30pm.', { now: early, said, old }), /nobody gave a last entry at 4:30pm/);
});

test('a long list of times is read in no time', () => {
  const t = Date.now();
  doorTimes(`It opens ${'on, or, at, '.repeat(200)}x 9am.`);
  doorProblem(`${'Monday, Tuesday, and '.repeat(200)}the doors, it closes at 9am.`, { now });
  assert.ok(Date.now() - t < 500, `${Date.now() - t} ms`);
});

// Codex's third reading, 2026-12-24: true to the minute, and wrong all the same.
test('"open daily" and "so visit on Sunday" promise a day off', () => {
  const now = week('9:00 AM – 5:00 PM', 'Closed'), said = 'It closes at 6pm.';
  const old = [week('9:00 AM – 6:00 PM')];
  for (const s of ['It is open daily.', 'It is open every day of the week.', 'It opens Tuesday to Sunday.', 'The museum is open to the public on Sundays.']) assert.match(doorProblem(s, { now, said, old }) ?? '', /it is closed on/, s);
  for (const s of ['It is open Monday to Friday.', 'It opens on weekdays.', 'It is open daily except at weekends.', 'It is not open every day.', 'Is it open every day?', 'It is closed on Sundays and open every other day.', 'The café has an open-air terrace on Sundays.']) assert.equal(doorProblem(s, { now, said, old }), null, s);
  assert.match(doorProblem('It closes at 5pm, so visit on Sunday.', { now, said, old }), /sends the reader there on Sunday/);
  assert.match(doorProblem('Come at the weekend, when the light is best.', { now, said, old }), /Saturday, Sunday/);
  for (const s of ['It closes at 5pm, so visit on a Friday.', "Don't come on a Sunday.", 'If you arrive on a Sunday, the park next door is open.', 'Travellers who arrive on a Sunday find the gates locked.', 'Plan around Sunday, when it is closed.', 'Members come in their Sunday best.']) assert.equal(doorProblem(s, { now, said, old }), null, s);
  // The park around the house was open daily before as well, and the house never was.
  const park = 'The park itself is open daily, and the house shuts at 6pm.';
  assert.equal(doorProblem('The park itself is open daily, and the house shuts at 5pm.', { now, said: park, old: [week('9:00 AM – 6:00 PM', 'Closed')] }), null);
  assert.match(doorProblem('It is open daily and shuts at 5pm.', { now, said: 'It is open daily and shuts at 6pm.', old }), /closed on Saturday, Sunday/);
});

test('one stretch of time does not run across a break', () => {
  const now = week('9:00 AM – 12:00 PM, 2:00 – 5:00 PM'), o = { now, said: 'It closes at 6pm.', old: [week('9:00 AM – 6:00 PM')] };
  for (const s of ['It opens from 9am to 5pm.', 'It is open 9am–5pm every day.']) assert.match(doorProblem(s, o) ?? '', /shut in between/, s);
  for (const s of ['It is open 9am to noon and 2pm to 5pm.', 'It is open 9am–5pm with a break from noon to 2pm.', 'It opens at 9am and closes at 5pm.', 'It is open 9am–5pm, closing for lunch from noon to 2pm.']) assert.equal(doorProblem(s, o), null, s);
  const weekend = { ...o, now: week('9:00 AM – 12:00 PM, 2:00 – 5:00 PM', '9:00 AM – 5:00 PM') };
  assert.equal(doorProblem('At weekends it is open 9am–5pm.', weekend), null);
  assert.match(doorProblem('On weekdays it is open 9am–5pm.', weekend), /shut in between/);
});

test('"except on weekends, when it closes at 6pm" names two sets of days', () => {
  const now = week('9:00 AM – 6:00 PM', '9:00 AM – 5:00 PM'), o = { now, said: 'It closes at 6pm.', old: [week('9:00 AM – 5:00 PM', '9:00 AM – 6:00 PM')] };
  assert.match(doorProblem('It closes at 5pm except on weekends, when it closes at 6pm.', o) ?? '', /5pm is not when it closes on Monday/);
  assert.equal(doorProblem('It closes at 6pm except on weekends, when it closes at 5pm.', o), null);
  const monday = { ...o, now: but(week('9:00 AM – 8:00 PM'), 'Monday', 'Closed'), old: [] };
  for (const s of ['It is open every day except Monday, 9am–8pm.', 'It is open daily except Monday from 9am to 8pm.', 'Except on Mondays, it opens at 9am.', 'It opens 9am to 8pm, except Mondays.']) assert.equal(doorProblem(s, monday), null, s);
  const late = { ...o, now: but(week('10:00 AM – 6:00 PM'), 'Wednesday', '10:00 AM – 8:00 PM'), old: [] };
  assert.equal(doorProblem('From Tuesday to Sunday it opens 10am to 6pm, except Wednesday, when it runs until 8pm.', late), null);
  assert.equal(doorProblem('It is open 10am to 6pm, except Wednesdays when it stays open until 8pm.', late), null);
  assert.match(doorProblem('It is open 10am to 6pm, except Fridays when it stays open until 8pm.', late), /is not when it closes on/);
});

test('a last entry after midnight belongs to the night before', () => {
  const now = week('6:00 PM – 1:00 AM', '6:00 PM – 2:00 AM'), said = 'On weekdays it closes at 2am, with last entry at 1:30am.', old = [week('6:00 PM – 2:00 AM')];
  assert.match(doorProblem('On weekdays it closes at 1am, with last entry on weekdays at 1:30am.', { now, said, old }) ?? '', /nobody gets in at 1:30am/);
  assert.equal(doorProblem('At weekends it closes at 2am, with last entry on weekends at 1:30am.', { now, said, old }), null);
  assert.equal(doorProblem('It closes at 1am, with last entry at 12:30am.', { now, said: 'It closes at 2am, with last entry at 12:30am.', old }), null);
});

test('days that open the next clause are not the ones before it', () => {
  const s = 'The museum is open Tuesday through Thursday, 8–11am and 2–5pm, and on weekends it switches to 8–11am and a rare evening slot, 6:30–9pm.';
  assert.deepEqual(doorTimes(s).filter((c) => /^(2|5pm)$/.test(c.text)).map((c) => c.days), [[], []]);
  const now = DAYS.map((d) => `${d}: ${/Mon|Fri/.test(d) ? 'Closed' : /S/.test(d) ? '8:00 – 11:00 AM, 6:30 – 9:00 PM' : '8:00 – 11:00 AM, 2:00 – 5:00 PM'}`);
  assert.equal(doorProblem(s, { now }), null);
  assert.deepEqual(doorTimes('It closes at 5pm on Mondays, and on Tuesdays it shuts at 8pm.').map((c) => c.days), [['Monday'], ['Tuesday']]);
  assert.deepEqual(doorTimes('It closes at 5pm on Mondays and Tuesdays.')[0].days, ['Monday', 'Tuesday']);
  assert.deepEqual(daysBeside('It is open 24 hours on weekends.', 11, 19), ['Saturday', 'Sunday']);
  assert.deepEqual(daysBeside('It is open 24 hours.', 11, 19), []);
});

test('a rewording may not turn the doors round', () => {
  const said = 'Google lists it as open 9am to 5pm.';
  assert.match(doorsTurned('It opens at 5pm and closes at 9am.', said), /5pm is not when it opens/);
  assert.equal(doorsTurned('It opens at 9am and closes at 5pm.', said), null);
  assert.equal(doorsTurned('It is open until 5pm.', said), null);
  assert.equal(doorsTurned('Come at 9am.', said), null);
});

test('a noun takes the day beside it, and a long list costs no time', () => {
  const at = (s) => doorTimes(s).map((c) => [c.role, c.text, c.days.join()]);
  assert.deepEqual(at('The 10am opening on Thursday leaves time for breakfast.'), [['opens', '10am', 'Thursday']]);
  assert.deepEqual(at('On Fridays the 8pm close leaves time for dinner.'), [['closes', '8pm', 'Friday']]);
  assert.deepEqual(at('The 5pm closing time suits families.'), [['closes', '5pm', '']]);
  const from = performance.now();
  doorTimes(`It opens ${'early '.repeat(60)}bad 4pm.`);
  assert.ok(performance.now() - from < 200);
});

test('a list of broken times is read in one go', () => {
  for (const s of [`It opens ${'1:99 '.repeat(2000)}bad 4pm.`, `It opens ${'12 '.repeat(2000)}bad 4pm.`, `It opens ${'1234 '.repeat(2000)}bad 4pm.`]) {
    const from = performance.now();
    doorTimes(s);
    assert.ok(performance.now() - from < 500, `${s.slice(0, 24)}… ${performance.now() - from} ms`);
  }
  assert.equal(read('It opens daily, all 7 days, at 9:30am.'), 'opens 9:30am');
  assert.equal(read('It opens at 9 am on 5 days.'), 'opens 9 am');
});
