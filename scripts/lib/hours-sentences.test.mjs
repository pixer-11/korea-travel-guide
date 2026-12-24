import test from 'node:test';
import assert from 'node:assert/strict';
import { changedItems, crowdLine, hoursItems, hoursPrompt, isHoursSentence, readingPrompt, refuseHoursText, repairHoursText, setApart, staleHints } from './hours-sentences.mjs';
import { hoursProblems } from '../audit-hours-claims.mjs';

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const week = (weekday, weekend = weekday) => DAYS.map((d, i) => `${d}: ${i < 5 ? weekday : weekend}`);
const summer = week('9:00\u202fAM\u2009–\u20096:00\u202fPM');
const winter = week('9:00 AM – 5:00 PM');

test('a sentence counts when it names a time or says when the doors open', () => {
  for (const s of ['Gates close at 6pm.', 'It opens at 8:30 a.m. sharp.', 'It is closed on Tuesdays.', 'Open every day of the week, daily.', 'You can walk in 24 hours a day.', 'A 24-hour hilltop green space.', 'The square never closes.', 'The hours are the same all year.'])
    assert.equal(isHoursSentence(s), true, s);
  for (const s of ['The hall is 24 metres high.', 'Sunday mass draws a crowd.', 'Open the small door on the left.', 'What visitors say, hours, and tips.', 'It closed as a prison in 1987.'])
    assert.equal(isHoursSentence(s), false, s);
});

test('advice for a named day travels too: the auditor reports it when that day is closed', () => {
  for (const s of ['Go on Monday morning.', 'Monday afternoons are quiet.', 'Aim for a Tuesday.', 'Doors open at noon.', 'It runs until midnight.', 'Weekdays 9–5pm.']) assert.equal(isHoursSentence(s), true, s);
  const raw = `---\ntitle: x\nplace:\n  openingHours:\n${DAYS.map((d, i) => `    - '${d}: ${i ? '9:00 AM – 5:00 PM' : 'Closed'}'`).join('\n')}\n---\n\nGo on Monday morning.\n`;
  assert.match(hoursProblems(raw)[0], /suggests visiting on Monday/);
});

const hint = (s, was, now) => staleHints([s], was, now).join(' | ');
test('a time of the old table that the new one lacks is a lead, others are not', () => {
  assert.match(hint('It opens at 9am and closes at 6pm.', summer, winter), /^"It opens[^|]*says 6pm: 6pm was an opening or closing time of the old table \(every day\) and is not one now$/);
  assert.equal(hint('It opens at 9am. The last tram leaves at 7pm.', summer, winter), '', '7pm was never a time of the doors');
  assert.match(hint('Closes at 5pm.', week('9:00 AM – 5:00 PM'), week('9:00 AM – 6:00 PM')), /5pm/, 'inside the new hours, wrong all the same');
  assert.match(hint('It never closes.', week('Open 24 hours'), winter), /never closes/);
  assert.equal(hint('It never closes.', week('Open 24 hours'), week('Open 24 hours')), '');
  assert.match(hint('A 24-hour garden on a hill.', week('Open 24 hours'), winter), /never closes; it now has hours/);
});

test('every spelling of a time is seen', () => {
  const late = week('5:00 PM – 12:00 AM'), later = week('5:00 PM – 1:00 AM');
  assert.match(hint('Since it currently closes at midnight, come early.', late, later), /says midnight/);
  assert.match(hint('The kitchen opens at noon.', week('12:00 – 8:00 PM'), week('1:00 – 8:00 PM')), /says noon/);
  assert.match(hint('Go at opening, generally around 9:00.', summer, week('10:00 AM – 6:00 PM')), /says 9:00: 9am/);
  assert.match(hint('It is open until 6.', summer, winter), /says 6: 6pm/);
  assert.match(hint('Open 9–5pm.', week('9:00 AM – 5:00 PM'), week('10:00 AM – 5:00 PM')), /says 9: 9am/);
});

test('the comparison goes day by day', () => {
  const split = week('9:00 AM – 5:00 PM', '9:00 AM – 6:00 PM');
  assert.match(hint('On Mondays the museum closes at 6pm.', summer, split), /\(Monday\)/);
  assert.equal(hint('At weekends it closes at 6pm.', summer, split), '', 'still true at the weekend');
  assert.match(hint('It closes at 6pm.', summer, split), /Monday, Tuesday/, 'no longer true of the week as a whole');
  // One day off, the clock times unchanged.
  const shut = summer.map((l) => (l.startsWith('Tuesday') ? 'Tuesday: Closed' : l));
  assert.match(hint('It is open daily.', summer, shut), /speaks of Tuesday, closed since/);
  assert.match(hint('Go on Tuesday morning.', summer, shut), /speaks of Tuesday, closed since/);
  assert.equal(hint('Open on Fridays.', summer, shut), '');
  assert.match(hint('Open Monday to Wednesday.', shut, summer), /speaks of Tuesday, open since/);
});

test('when office hours came off, whatever rests on them has no ground left', () => {
  assert.match(hint('The park shuts at 5pm.', winter, []), /5pm was an opening or closing time of the old table \(every day\) \|/);
  assert.match(hint('It is closed at weekends.', week('9:00 AM – 5:00 PM', 'Closed'), []), /speaks of opening/);
  assert.match(hint('Arrive an hour before closing.', winter, []), /speaks of opening/);
  assert.match(hint('Come right after opening.', winter, []), /speaks of opening/);
  assert.equal(hint('Mornings are cool.', winter, []), '');
  assert.deepEqual(staleHints(['It closes at 6pm.'], undefined, winter), [], 'nothing to compare with');
});

test('hours that moved twice before the text was put right leave two old tables', () => {
  const a = week('9:00 AM – 7:00 PM'), b = week('9:00 AM – 6:00 PM');
  assert.equal(hint('It closes at 6pm.', a, winter), '', 'the first table never said six');
  assert.match(hint('It closes at 6pm.', [a, b], winter), /says 6pm/, 'the one in between did');
  assert.match(hint('It closes at 6pm.', [a, b], a), /says 6pm/, 'and the first one is back');
  assert.equal(hint('It closes at 6pm.', [], winter), '');
});

test('a last entry the new closing time has overtaken is a lead', () => {
  assert.match(hint('Last entry is at 5pm.', summer, winter), /gives 5pm as the last entry, and the doors now shut at or before that \(every day\): say that last entry is before closing/);
  assert.equal(hint('Last entry is at 4:30pm.', summer, winter), '');
  assert.equal(hint('Last entry is at 5pm.', winter, week('10:00 AM – 5:00 PM')), '', 'it was no different before');
});

// Trial, 2026-12-24: the Eiffel Tower shuts at 11:45pm in winter instead of
// midnight, and its light show was given the new closing time as well.
test('a show, a train and the sun keep their own times', () => {
  const was = week('9:00 AM – 12:00 AM'), now = week('9:30 AM – 11:45 PM');
  const show = 'Come at the 9am opening or after sunset, when the light show sparkles every hour until midnight.';
  const item = { sentence: show, paragraph: show };
  assert.doesNotMatch(hint(show, was, now), /midnight was an opening or closing time/);
  assert.match(hint('It closes at midnight.', was, now), /midnight was an opening or closing time/);
  assert.match(hint('It opens at 9am, and the last train is at midnight.', was, now), /says 9am/);
  assert.equal(refuseHoursText('Come at the 9:30am opening or after sunset, when the light show sparkles every hour until midnight.', item, { now, was }), null);
  assert.equal(refuseHoursText('Come right at opening or after sunset, when the light show sparkles every hour.', item, { now, was }), null);
  assert.match(refuseHoursText('Come at the 9:30am opening or after sunset, when the light show sparkles every hour until 11:45pm.', item, { now, was }), /11:45pm as the time of a show/);
  const train = { sentence: 'It closes at midnight, and the last train leaves at 12:30am.', paragraph: 'It closes at midnight, and the last train leaves at 12:30am.' };
  assert.equal(refuseHoursText('It closes at 11:45pm, and the last train leaves at 12:30am.', train, { now, was }), null);
  assert.match(refuseHoursText('It closes at 11:45pm, and the last train leaves at 9:30am.', train, { now, was }), /9:30am as the time of a show/);
});

test('two sentences in a row are read alike', () => {
  // A shared /g regex kept its place from the first call and skipped the start of the next text.
  const was = week('9:00 AM – 5:00 PM'), now = week('10:00 AM – 5:00 PM');
  assert.equal(isHoursSentence('It opens at 9 a.m.'), true);
  assert.match(hint('9 a.m. is when it opens.', was, now), /says 9 a\.m\./);
});

const guide = () => ({
  description: 'Old Palace closes at 6pm.', quickAnswer: 'Come at 9am, when the gates open.',
  body: '\nThe gates close at 6pm. The moat is free.\n\nTrains run until 11pm.\n', faq: [{ q: 'When does it close?', a: 'At 6pm.' }],
});

test('the request carries both tables, the findings and only the hours sentences', () => {
  const items = hoursItems(guide());
  assert.deepEqual(items.map((x) => x.field), ['description', 'quickAnswer', 'body', 'body', 'a']);
  const p = hoursPrompt(items, { name: 'Old Palace', where: 'Seoul, South Korea', now: winter, was: summer, wasRead: 'August 2026', today: 'December 2026', findings: ['the text says 6pm'], style: 'STYLE LINE' });
  assert.match(p, /OPENING HOURS NOW \(December 2026\)[^]*Monday: 9:00 AM – 5:00 PM/);
  assert.match(p, /WRITTEN FROM \(August 2026\)[^]*Monday: 9:00 AM – 6:00 PM/);
  assert.match(p, /- the text says 6pm\n/);
  assert.match(p, /never mention a listing, Google, data/);
  assert.match(p, /STYLE LINE/);
  assert.doesNotMatch(p, /SENTENCE: The moat is free/);
  assert.doesNotMatch(p, /undefined|null/);
  // Hours that moved twice: both tables the text may quote are shown.
  const two = hoursPrompt(items, { name: 'Old Palace', now: winter, was: [summer, week('9:00 AM – 7:00 PM')], wasRead: 'August 2026' });
  assert.match(two, /Sunday: 9:00 AM – 6:00 PM\n\nand for a while in between:\nMonday: 9:00 AM – 7:00 PM/);
  for (const was of [undefined, null, [], [[]]]) assert.doesNotMatch(hoursPrompt(items, { name: 'Old Palace', now: winter, was }), /WRITTEN FROM|undefined|null/);
});

test('when an office\'s hours came off, the request asks for silence, not for other hours', () => {
  const p = hoursPrompt(hoursItems(guide()), { name: 'Old Park', was: winter, office: true, findings: [] });
  assert.match(p, /an office's, not the place's own/);
  assert.doesNotMatch(p, /OPENING HOURS NOW/);
  assert.match(p, /says nothing about opening or closing/);
});

test('advice tied to the door travels only when the door\'s hours went', () => {
  const g = { description: '', quickAnswer: 'Arrive an hour before closing.', body: 'Mornings are cool.', faq: [] };
  assert.deepEqual(hoursItems(g), []);
  assert.deepEqual(hoursItems(g, { office: true }).map((x) => x.sentence), ['Arrive an hour before closing.']);
});

test('an answer that talks about the guide or calls the hours year-round is refused', () => {
  assert.match(refuseHoursText('Google lists it as open until 5pm.'), /talks about the guide/);
  assert.match(refuseHoursText('It closes at 5pm year-round.'), /year-round/);
  const sun = 'The sun sets around 6pm all year, and the bar opens at 5pm.', bar = { sentence: sun, paragraph: sun };
  assert.equal(refuseHoursText('The sun sets around 6pm all year, and the bar opens at 4pm.', bar, { now: week('4:00 – 11:00 PM') }), null, 'the sun, not the doors');
  const all = { sentence: 'Open all year, 9am to 6pm.', paragraph: 'Open all year, 9am to 6pm.' };
  assert.match(refuseHoursText('Open all year, 9am to 5pm.', all, { now: winter }), /year-round/);
  assert.equal(refuseHoursText('Open 9am to 5pm.', all, { now: winter }), null);
  assert.equal(refuseHoursText('It closes at 5pm, later in the warm months.'), null);
});

test('a place with hours never "never closes"', () => {
  const item = { sentence: 'The garden never closes.', paragraph: 'The garden never closes.' };
  assert.match(refuseHoursText('The garden is open 24 hours.', item, { now: winter, was: week('Open 24 hours') }), /never closes/);
  assert.match(refuseHoursText('It never closes.', { sentence: 'It closes at 6pm.', paragraph: 'It closes at 6pm.' }, { now: winter, was: summer }), /never closes/);
  const shop = 'It closes at 6pm; the shop beside it is open 24 hours.';
  assert.equal(refuseHoursText('It closes at 5pm; the shop beside it is open 24 hours.', { sentence: shop, paragraph: shop }, { now: winter, was: summer }), null, 'somebody else\'s');
});

test('when an office\'s hours came off, no answer may bring the doors back', () => {
  const item = { sentence: 'The park opens at 9am and is closed at weekends.', paragraph: 'The park opens at 9am and is closed at weekends. Go early for the shade.' };
  const o = { now: [], was: winter, office: true };
  for (const s of ['The park opens at 9am.', 'The park is closed at weekends.', 'Come right at opening.', 'It is open daily.', 'Last entry is before closing.', 'Its opening hours vary.', 'It stays open late.'])
    assert.match(refuseHoursText(s, item, o), /still speaks of opening or closing/, s);
  for (const s of ['Go early for the shade.', 'The park has open lawns and a path closed to cars.', 'The terrace opens onto the lake.', 'Weekends are lively.'])
    assert.equal(refuseHoursText(s, item, o), null, s);
  assert.match(refuseHoursText('Come at 5pm for the light.', item, o), /5pm is a time nobody gave/);
});

test('crowds are not moved to a time nobody measured', () => {
  const item = { sentence: 'The busiest hours run from 11am to 4pm.', paragraph: 'The busiest hours run from 11am to 4pm. Mornings are calm.' };
  assert.match(refuseHoursText('The busiest hours run late in the evening, closer to closing.', item), /nobody measured \("evening"\)/);
  assert.match(refuseHoursText('It is packed in the last hour.', item), /last hour/);
  assert.equal(refuseHoursText('Weekends are the usual peak.', item), null, 'the claim without a time');
  assert.equal(refuseHoursText('Come in the morning, when it is calm.', item), null, 'the paragraph says so itself');
  assert.equal(refuseHoursText('Right at opening it is calm.', item), null);
  assert.equal(refuseHoursText('Arrive in the last hour before closing for the light.', item), null, 'not about crowds');
  const plain = { sentence: 'The hall closes at 6pm.', paragraph: 'The hall closes at 6pm.' };
  assert.match(refuseHoursText('The hall closes at 5pm and is rarely crowded.', plain, { now: week('9:00 AM – 5:00 PM') }), /brings up crowds/);
});

const sixes = (g) => [g.description, g.quickAnswer, g.body, ...g.faq.map((x) => x.a)].filter((s) => /6pm/.test(s)).map(() => 'says 6pm');

test('nor to a window built from the new table', () => {
  const item = { sentence: 'The busiest hours run from 11am to 4pm.', paragraph: 'The busiest hours run from 11am to 4pm.' };
  const now = week('3:00 – 9:00 PM');
  assert.match(refuseHoursText('The busiest hours run from 4pm to 9pm.', item, { now }), /nobody measured \("4pm to 9pm"\)/);
  assert.equal(refuseHoursText('The busiest hours run from 3pm to 4pm.', item, { now }), null, 'what is left of the old window');
  assert.equal(refuseHoursText('It opens at 3pm and is busiest until 4pm.', item, { now }), null, 'a door time in a clause of its own');
  assert.match(refuseHoursText('Come at 7pm, when it is calmer.', item, { now }), /7pm/);
  // The hours in the paragraph are no window of the crowds.
  const both = { sentence: 'It opens 3pm to 9pm and is busiest from 11am to 4pm.', paragraph: 'It opens 3pm to 9pm and is busiest from 11am to 4pm.' };
  assert.match(refuseHoursText('It is busiest from 3pm to 9pm.', both, { now }), /nobody measured \("3pm to 9pm"\)/);
  const train = { sentence: 'Weekends are busy, and the last train leaves at 10pm.', paragraph: 'Weekends are busy, and the last train leaves at 10pm.' };
  assert.equal(refuseHoursText('Weekends are busiest, and the last train leaves at 10pm.', train, { now }), null, 'the train was there before');
  // Open late for a crowd is not "busy all day until then".
  const late = { sentence: 'It stays open until 10pm on Thursday for the street-food crowd.', paragraph: 'It stays open until 10pm on Thursday for the street-food crowd.' };
  assert.match(refuseHoursText('It is busiest from 1pm to 5pm.', late, { now: week('9:00 AM – 10:00 PM') }), /nobody measured/);
  // "Arrive before 4pm" is the quiet side of a sentence about crowds.
  const ghat = { sentence: 'Arrive before 4pm, for weekend crowds thicken between 4pm and 7pm.', paragraph: 'Arrive before 4pm, for weekend crowds thicken between 4pm and 7pm.' };
  assert.match(refuseHoursText('It is busiest from 1pm to 5pm.', ghat, { now }), /nobody measured \("1pm to 5pm"\)/);
  assert.equal(refuseHoursText('Arrive before 4pm, for weekend crowds thicken after that.', ghat, { now }), null);
  assert.equal(refuseHoursText('At weekends, try not to go between 5pm and 7pm, the busiest time.', ghat, { now }), null);
  assert.match(refuseHoursText('Try not to go between 5pm and 7pm, the busiest time.', ghat, { now }) ?? '', /nobody measured/, 'the weekend crowds are not the week\'s');
  // Nor is a busy window a quiet one.
  assert.match(refuseHoursText('It is quietest from 3pm to 4pm.', item, { now }), /nobody measured/);
  // The minute the doors open or shut may stand in a sentence about crowds.
  const early = { sentence: 'It opens at 9am, before the crowds.', paragraph: 'It opens at 9am, before the crowds.' };
  assert.equal(refuseHoursText('It opens at 10am, before the crowds.', early, { now: week('10:00 AM – 5:00 PM') }), null);
  assert.equal(refuseHoursText('Arrive by early afternoon so you are not rushed by the 4pm closing.', { sentence: 'Arrive by early afternoon so you are not rushed by the 5pm closing.', paragraph: 'x early afternoon' }, { now: week('10:00 AM – 4:00 PM') }), null);
  // Measured inside the new hours: allowed, and only in the direction measured.
  const busyness = { weekdayBusy: [18, 19], weekdayQuiet: [20] };
  assert.equal(refuseHoursText('On weekdays it is busiest from 6pm to 8pm.', item, { now, busyness }), null);
  assert.match(refuseHoursText('On weekdays it is quietest from 6pm to 8pm.', item, { now, busyness }), /nobody measured/);
  assert.equal(crowdLine(busyness, now), 'quietest weekdays 8pm-9pm; busiest weekdays 6pm-8pm');
  assert.equal(crowdLine(undefined, now), '');
});

test('a door time is one of the new table or stays as it was', () => {
  const item = { sentence: 'It opens at 9am; the café next door closes at 4pm.', paragraph: 'It opens at 9am; the café next door closes at 4pm. Tours at 3pm.' };
  const now = week('10:00 AM – 5:00 PM', '11:00 AM – 5:00 PM'), was = week('9:00 AM – 6:00 PM');
  assert.equal(refuseHoursText('It opens at 10am; the café next door closes at 4pm.', item, { now, was }), null);
  assert.match(refuseHoursText('It opens at 3pm; the café next door closes at 4pm.', item, { now, was }), /3pm is not when it opens/);
  assert.match(refuseHoursText('It opens at 5pm.', item, { now, was }), /5pm is not when it opens/, 'the right number at the wrong end');
  assert.match(refuseHoursText('It opens at 9am, and the café is next door.', item, { now, was }), /9am is not when it opens/, 'the old time, left in');
  assert.match(refuseHoursText('On Mondays it opens at 11am.', item, { now, was }), /11am is not when it opens on Monday/);
  assert.equal(refuseHoursText('At weekends it opens at 11am.', item, { now, was }), null);
  assert.match(refuseHoursText('Come at 5pm.', { sentence: 'Come at 4pm.', paragraph: 'Come at 4pm.' }, { now: [] }), /5pm is a time nobody gave/, 'no hours known, no new time');
});

test('one request is enough when the auditor is satisfied', async () => {
  let calls = 0;
  const r = await repairHoursText(guide(), {
    problems: sixes(guide()), facts: winter.join('\n'), problemsOf: sixes,
    ask: async (items) => { calls++; return items.flatMap((x, i) => (/6pm/.test(x.sentence) ? [{ n: i + 1, text: x.sentence.replace('6pm', '5pm') }] : [])); },
  });
  assert.equal(calls, 1);
  assert.deepEqual([r.left, r.rewrote, r.cut, r.notUsed], [[], 3, 0, []]);
  assert.equal(r.guide.body, '\nThe gates close at 5pm. The moat is free.\n\nTrains run until 11pm.\n');
  assert.equal(r.guide.quickAnswer, guide().quickAnswer);
});

test('what is left over goes back once, with the reason, and never a third time', async () => {
  const seen = [];
  const r = await repairHoursText(guide(), {
    problems: sixes(guide()), facts: winter.join('\n'), problemsOf: sixes,
    ask: async (items, findings) => { seen.push(findings); return [{ n: 1, text: 'Old Palace closes at 4pm.' }]; },
  });
  assert.equal(seen.length, 2);
  assert.match(seen[1].join('\n'), /your answer for "Old Palace closes at 6pm\." could not be used: a number that was not there \(4pm\)/);
  assert.equal(r.notUsed.length, 1, 'a wish the model never got through is no success');
  assert.equal(r.left.length, 3);
  assert.deepEqual(r.guide, guide(), 'the only sentence of the description cannot go, and nothing else was answered');
});

test('an answer that makes it worse is thrown away; silence means the text is right', async () => {
  const worse = await repairHoursText(guide(), { problems: [], hints: ['h'], was: summer, facts: '6', problemsOf: sixes, ask: async () => [{ n: 2, text: 'Come at 6pm, when the gates open.' }] });
  assert.deepEqual(worse.guide, guide());
  assert.match(worse.notUsed[0].why, /does not agree with the hours: says 6pm/);
  let calls = 0;
  const silent = await repairHoursText(guide(), { problems: [], hints: ['h'], problemsOf: () => [], ask: async () => { calls++; return []; } });
  assert.deepEqual([calls, silent.rewrote, silent.left], [1, 0, []]);
  const none = await repairHoursText({ description: 'A palace.', quickAnswer: 'A moat.', body: 'Text.', faq: [] }, { problems: [], hints: ['h'], problemsOf: () => [], ask: async () => { throw new Error('no need to ask'); } });
  assert.equal(none.rewrote, 0);
});

test('a sentence the model twice could not mend is cut; one it called right stays', async () => {
  const r = await repairHoursText(guide(), {
    problems: sixes(guide()), facts: winter.join('\n'), problemsOf: sixes,
    ask: async (items) => items.flatMap((x, i) => (x.sentence === 'The gates close at 6pm.' ? [{ n: i + 1, text: 'The gates close at 4pm.' }] : [])),
  });
  assert.equal(r.guide.body, '\nThe moat is free.\n\nTrains run until 11pm.\n');
  assert.equal(r.guide.description, guide().description, 'not answered: the model says it holds');
  assert.deepEqual([r.cut, r.notUsed.length, r.left.length], [1, 0, 2]);
});

test('a bad answer is refused alone; the good ones stand', async () => {
  const r = await repairHoursText(guide(), {
    problems: sixes(guide()), now: winter, facts: winter.join('\n'), problemsOf: sixes,
    ask: async (items) => items.flatMap((x, i) => (/6pm/.test(x.sentence) ? [{ n: i + 1, text: x.field === 'a' ? 'At 6pm, not later.' : x.sentence.replace('6pm', '5pm') }] : [])),
  });
  assert.equal(r.guide.description, 'Old Palace closes at 5pm.');
  assert.match(r.guide.body, /The gates close at 5pm\./);
  assert.deepEqual(r.guide.faq, guide().faq, 'an answer cannot be cut, the question would stand alone');
  assert.equal(r.left.length, 1);
  assert.match(r.notUsed[0].why, /does not agree with the hours/);
});

test('refused once and then left out is still a wish; given back unchanged it is settled', async () => {
  const run = async (second) => {
    let n = 0;
    return repairHoursText({ description: 'x', quickAnswer: 'A palace.', body: 'Bring water. It closes at 5pm.', faq: [] }, {
      problems: [], hints: ['h'], was: week('9:00 AM – 5:00 PM'), now: week('9:00 AM – 6:00 PM'), facts: '9 6', problemsOf: () => [],
      ask: async (items) => (n++ ? second(items) : [{ n: 1, text: 'It closes at 7pm.' }]),
    });
  };
  const dropped = await run(() => []);
  assert.deepEqual([dropped.guide.body, dropped.cut, dropped.notUsed], ['Bring water.', 1, []]);
  const settled = await run((items) => items.map((x, i) => ({ n: i + 1, text: x.sentence })));
  assert.deepEqual([settled.guide.body, settled.cut, settled.notUsed], ['Bring water. It closes at 5pm.', 0, []]);
});

test('a question goes with its answer only when the office\'s hours went', async () => {
  const g = { description: '', quickAnswer: '', body: 'x', faq: [{ q: 'Open?', a: 'Closed at weekends.' }, { q: 'b', a: 'b' }, { q: 'c', a: 'c' }, { q: 'd', a: 'd' }] };
  const desk = DAYS.map((d, i) => `${d}: ${i < 5 ? '9:00 AM – 5:00 PM' : 'Closed'}`);
  const run = (office) => repairHoursText(g, { problems: [], hints: ['h'], problemsOf: () => [], office, was: desk, now: office ? [] : week('9:00 AM – 5:00 PM'), ask: async () => [{ n: 1, text: '' }] });
  const gone = (await run(true)).guide;
  assert.deepEqual(gone.faq, g.faq.slice(1), 'and the marks the questions carry on the way are gone too');
  const kept = await run(false);
  assert.equal(kept.guide.faq.length, 4);
  assert.equal(kept.notUsed.length, 1);
});

test('the same sentence in two places is two sentences', async () => {
  const s = 'It closes at 6pm.';
  const g = { description: '', quickAnswer: 'A palace.', body: `Bring water. ${s}`, faq: [{ q: 'a', a: `The gates are tall. ${s}` }, { q: 'b', a: 'b' }] };
  let n = 0;
  const r = await repairHoursText(g, {
    problems: [], hints: ['h'], now: winter, was: summer, facts: winter.join('\n'), problemsOf: () => [],
    // Right in the body and wrong in the answer; the second time only the wrong one is left out.
    ask: async (items) => (n++ ? [] : items.map((x, i) => ({ n: i + 1, text: x.field === 'a' ? 'It closes at 9am.' : 'It closes at 5pm.' }))),
  });
  assert.equal(r.guide.body, 'Bring water. It closes at 5pm.');
  assert.equal(r.guide.faq[0].a, 'The gates are tall.', 'refused, never settled, so it goes');
  assert.deepEqual([r.rewrote, r.cut, r.notUsed], [1, 1, []]);
});

test('never closed: for the days it is said for', () => {
  const now = week('9:00 AM – 5:00 PM', 'Open 24 hours'), item = { sentence: 'It closes at 6pm.', paragraph: 'It closes at 6pm.' };
  assert.match(refuseHoursText('It never closes.', item, { now, was: summer }) ?? '', /never closes, and it does on Monday/);
  assert.match(refuseHoursText('It is open 24 hours on weekdays.', item, { now, was: summer }) ?? '', /never closes/);
  assert.equal(refuseHoursText('It is open 24 hours on weekends.', item, { now, was: summer }), null);
  assert.equal(refuseHoursText('At weekends it is open around the clock.', item, { now, was: summer }), null);
  assert.equal(refuseHoursText('It never closes.', item, { now: week('Open 24 hours'), was: summer }), null);
});

test('a break that is new is a lead, though both ends still hold', () => {
  const split = week('9:00 AM – 12:00 PM, 2:00 – 5:00 PM');
  assert.match(hint('Open from 9am to 5pm.', winter, split), /as one stretch; the doors now shut in between \(every day\)/);
  assert.equal(hint('Open from 9am to noon and 2pm to 5pm.', split, split), '');
  assert.equal(hint('Open from 9am to 5pm.', winter, winter), '');
  assert.equal(hint('The tour runs from 9am to 5pm.', winter, split), '', 'not the doors');
  assert.match(hint('Last entry is at 1:30am.', week('6:00 PM – 2:00 AM'), week('6:00 PM – 1:00 AM')), /gives 1:30am as the last entry/);
  assert.equal(hint('Last entry is at 12:30am.', week('6:00 PM – 2:00 AM'), week('6:00 PM – 1:00 AM')), '');
});

test('a crowd window keeps its days and its ends', () => {
  const now = winter, on = (s) => ({ sentence: s, paragraph: s }), b = { weekdayBusy: [15, 16], weekendQuiet: [15, 16], weekdayQuiet: [], weekendBusy: [] };
  const weekdays = on('It closes at 6pm and is busiest on weekdays from 3pm to 5pm.');
  assert.match(refuseHoursText('It closes at 5pm and is busiest on weekends from 3pm to 5pm.', weekdays, { now, busyness: b }) ?? '', /3pm to 5pm/);
  assert.equal(refuseHoursText('It closes at 5pm and is busiest on weekdays from 3pm to 5pm.', weekdays, { now, busyness: b }), null);
  const plain = on('It closes at 6pm and is busiest from 3pm to 5pm.');
  assert.match(refuseHoursText('It closes at 5pm and is busiest before 3pm.', plain, { now }) ?? '', /3pm/);
  assert.equal(refuseHoursText('It closes at 5pm and is busiest after 3pm.', plain, { now }), null, 'three to closing is the same window');
  assert.equal(refuseHoursText('It closes at 5pm and is busiest from 3pm to 4pm.', plain, { now }), null);
  // Until ten in the morning begins at the door, not at midnight.
  const calm = on('It is quietest from 9am to 10am.');
  assert.equal(refuseHoursText('It is quietest before 10am.', calm, { now }), null);
  assert.match(refuseHoursText('It is quietest before 11am.', calm, { now }) ?? '', /11am/);
});

test('noon is a clock time and is measured like one', () => {
  const item = { sentence: 'It closes at 6pm.', paragraph: 'It closes at 6pm.' }, b = { weekdayBusy: [12], weekendBusy: [12], weekdayQuiet: [], weekendQuiet: [] };
  assert.equal(refuseHoursText('It closes at 5pm and is busiest from noon to 1pm.', item, { now: winter, busyness: b }), null);
  assert.match(refuseHoursText('It closes at 5pm and is quietest from noon to 1pm.', item, { now: winter, busyness: b }) ?? '', /noon to 1pm/);
  const midday = { sentence: 'It is busiest at midday and closes at 6pm.', paragraph: 'It is busiest at midday and closes at 6pm.' };
  assert.equal(refuseHoursText('It is busiest at noon and closes at 5pm.', midday, { now: winter }), null);
});

// The first live run, 2026-12-24.
test('days that no longer differ are not told apart', () => {
  const was = DAYS.map((d, i) => `${d}: ${i < 3 ? '9:00 AM – 6:00 PM' : '10:00 AM – 4:00 PM'}`), now = week('10:00 AM – 4:00 PM');
  assert.deepEqual(setApart('On Monday to Wednesday the castle opens at 10am.', { now, old: [was] })?.others, DAYS.slice(3));
  assert.deepEqual(setApart('On Thursday and Friday it also opens at 10am.', { now, old: [was] })?.days, ['Thursday', 'Friday']);
  for (const s of ['Monday to Sunday, 10am to 4pm.', 'It opens at 10am.', 'Weekdays between 10am and 11am are quietest.', 'On Mondays the café closes for lunch.']) assert.equal(setApart(s, { now, old: [was] }), null, s);
  // Still two kinds of days, or never two: the sentence keeps its days.
  assert.equal(setApart('On Monday to Wednesday it opens at 9am.', { now: was, old: [now] }), null);
  assert.equal(setApart('On weekdays it opens at 10am.', { now, old: [week('9:00 AM – 6:00 PM')] }), null);
  // One end can differ while the other does not.
  const friday = now.map((l) => (l.startsWith('Friday') ? 'Friday: 10:00 AM – 8:00 PM' : l)), long = was.map((l) => (l.startsWith('Friday') ? 'Friday: 9:00 AM – 8:00 PM' : l));
  assert.equal(setApart('On Fridays it closes at 8pm.', { now: friday, old: [long] }), null);
  assert.ok(setApart('On Fridays it opens at 10am.', { now: friday, old: [long] }));
  // A day off that is gone: "Tuesday to Sunday" leaves out a Monday that is open.
  assert.deepEqual(setApart('Open Tuesday to Sunday, 10am to 4pm.', { now, old: [now.map((l) => (l.startsWith('Monday') ? 'Monday: Closed' : l))] })?.others, ['Monday']);

  const item = { sentence: 'On Monday to Wednesday the castle opens at 9am, so you get that whole window.', paragraph: 'x' };
  assert.match(refuseHoursText('On Monday to Wednesday the castle opens at 10am, so you get that whole window.', item, { now, was }) ?? '', /hours of their own, and Thursday, Friday, Saturday, Sunday have the same ones now/);
  assert.equal(refuseHoursText('The castle opens at 10am every day.', item, { now, was }), null);
  assert.match(hint('On Thursday and Friday it opens at 10am.', was, now), /tells Thursday, Friday from the rest, and Monday, Tuesday, Wednesday have the same hours now/, 'the weekend had them before, too');
  assert.match(hint('Choose Monday to Wednesday if you can.', was, now), /singles out Monday, Tuesday, Wednesday, and Thursday, Friday, Saturday, Sunday have the same hours now/);
  assert.equal(hint('Choose Monday to Wednesday to miss the crowds.', was, now), '', 'crowds are measured, not opening hours');
  assert.equal(hint('Choose Monday to Wednesday if you can.', was, was), '');
  assert.equal(hint('Choose a Tuesday if you can.', was, now), '', 'not the days the old table told apart');
  assert.match(hint('Late in the week, the 4pm close leaves little time.', was, now), /tells late in the week from the rest, and the other open days have the same hours now/);
  assert.equal(hint('Late in the week, the 4pm close leaves little time.', was, was), '');
  assert.equal(hint('It is open 10am to 4pm, with no midweek closure.', now, week('10:00 AM – 4:00 PM')), '', 'the days never differed');
  // Such a sentence names no time and no door, and travels all the same.
  const g = { description: '', quickAnswer: '', body: 'Choose Monday to Wednesday if you can.', faq: [] };
  assert.equal(hoursItems(g).length, 0);
  assert.equal(hoursItems(g, { was, now }).length, 1);
  assert.equal(hoursItems({ ...g, body: 'Choose Mon-Wed if you can.' }, { was, now }).length, 1);
  assert.match(hint('The 10am opening on Thursday leaves time for breakfast.', was, now), /tells Thursday from the rest/);
});

test('days picked for their hours, and days that only happen to be the same ones', () => {
  const was = DAYS.map((d, i) => `${d}: ${i < 3 ? '9:00 AM – 6:00 PM' : '10:00 AM – 4:00 PM'}`), now = week('10:00 AM – 4:00 PM');
  for (const s of ['The museum next door has free exhibits on Monday to Wednesday.', 'Street musicians play from Monday to Wednesday.']) assert.equal(hint(s, was, now), '', s);
  for (const s of ['Monday to Wednesday are the long days.', '**Monday to Wednesday:** 10am to 4pm', 'Pick Monday to Wednesday.']) assert.match(hint(s, was, now), /singles out Monday, Tuesday, Wednesday/, s);
  // The picked days must still go together, and be open.
  const shut = now.map((l) => (l.startsWith('Tuesday') ? 'Tuesday: Closed' : l)), odd = now.map((l) => (l.startsWith('Tuesday') ? 'Tuesday: 9:00 AM – 6:00 PM' : l));
  assert.match(hint('Choose Monday to Wednesday if you can.', was, shut), /the doors stay shut on Tuesday now/);
  assert.match(hint('Choose Monday to Wednesday if you can.', was, odd), /their hours are no longer the same/);
  // Several days in one sentence: clause by clause.
  const sunday = DAYS.map((d) => `${d}: ${d === 'Monday' ? 'Closed' : d === 'Sunday' ? '10:00 AM – 3:00 PM' : '10:00 AM – 4:00 PM'}`), same = sunday.map((l) => l.replace('3:00', '4:00'));
  assert.match(hint('It is closed on Mondays, and Sunday hours are shorter than on other days.', sunday, same), /singles out Sunday/);
  assert.equal(hint('It is closed on Mondays, and Sunday hours are shorter than on other days.', sunday, sunday), '');
  assert.equal(hint('For the calmest visit, choose Monday to Wednesday.', was, now), '', 'picked for the crowds');
  // A day that is shut by now may be called shut.
  assert.equal(refuseHoursText('Closed on Sundays, so check the hours for Saturday.', { sentence: 'Sunday hours are shorter.', paragraph: 'x' }, { now: same.map((l) => (l.startsWith('Sunday') ? 'Sunday: Closed' : l)), was: sunday }), null);
  // Neither a day nor a time in it, and wrong all the same.
  for (const s of ['The hours change halfway through the week, and that shapes your whole visit:', 'Hours vary by day, so check before you plan around them.', 'The tower keeps different hours depending on the day:', 'It opens at 10am every day, but closing times change through the week:']) {
    assert.match(hint(s, was, now), /tells the days from the rest, and all of them have the same hours now/, s);
    assert.equal(hoursItems({ description: '', quickAnswer: '', faq: [], body: s }, { was, now }).length, 1, s);
    assert.equal(hint(s, was, was), '', s);
    assert.equal(hint(s, now, week('10:00 AM – 5:00 PM')), '', s);
  }
  for (const s of ['Hours can change around holidays, so check on the day.', 'Opening hours change with the season, not by day.', 'The weather can change through the day.']) assert.equal(hint(s, was, now), '', s);
  // A replacement may not do it either.
  const item = { sentence: 'Choose Monday to Wednesday for the longer hours.', paragraph: 'x' };
  assert.match(refuseHoursText('Choose Monday to Wednesday if you can.', item, { now, was }) ?? '', /singles out/);
  assert.equal(refuseHoursText('Any day gives you the same hours.', item, { now, was }), null);
});

test('a time to come that is now closing time is a lead', () => {
  const short = week('10:00 AM – 4:00 PM');
  assert.match(hint('Arrive by 4pm and you have two hours.', summer, short), /says 4pm: the doors now shut at or before that/);
  assert.match(hint('Get there around 3:30pm.', summer, short), /says 3:30pm: the doors now shut within the hour/);
  assert.equal(hint('Arrive by 2pm and you have two hours.', summer, short), '');
  assert.equal(hint('It is quietest from 3pm to 4pm.', summer, short), '', 'the last hour is an hour');
  assert.match(hint('It is quietest from 3pm to 5pm.', summer, short), /says 5pm: the doors now shut at or before that/);
  assert.equal(hint('It closes at 4pm.', week('10:00 AM – 5:00 PM'), short), '', 'that is when it closes');
  assert.equal(hint('The last bus leaves at 8pm.', summer, short), '', 'the doors were shut by then before, too');
  // In the last hour before, and shut by now.
  assert.match(hint('Arrive by 4pm.', week('9:00 AM – 4:30 PM'), short), /shut at or before that/);
  assert.equal(hint('Arrive by 4pm.', short, short), '');
  // The doors shut for lunch as well as for the night.
  const lunch = week('9:00 AM – 12:00 PM, 2:00 – 6:00 PM');
  assert.match(hint('Arrive by noon.', week('9:00 AM – 6:00 PM'), lunch), /says noon: the doors now shut at or before that/);
  assert.equal(hint('Arrive by 10am.', week('9:00 AM – 6:00 PM'), lunch), '');
  // Midnight is the end of an evening and not the start of a day.
  assert.match(hint('Arrive by midnight.', week('6:00 PM – 2:00 AM'), week('6:00 PM – 12:00 AM')), /says midnight/);
  // Two times are no stretch; "between" them they are.
  assert.match(hint('The best times to arrive are 11am and 4pm.', summer, short), /says 4pm/);
  assert.equal(hint('It is quietest between 3pm and 4pm.', summer, short), '');
  // A place that closed at 6 and opens at 6 by now.
  assert.match(hint('It closes at 6pm.', week('9:00 AM – 6:00 PM'), week('6:00 PM – 11:00 PM')), /was an opening or closing time of the old table/);
  // And no replacement sends anybody to a door that is shut.
  const item = { sentence: 'Arrive by 5pm.', paragraph: 'Arrive by 5pm.' };
  assert.match(refuseHoursText('Arrive by 4pm.', item, { now: short, was: summer }) ?? '', /the doors are shut at 4pm/);
  assert.match(refuseHoursText('Come between 2pm and 5pm.', { sentence: 'Come late.', paragraph: 'x' }, { now: short, was: summer }) ?? '', /the doors are shut at 5pm/);
  assert.equal(refuseHoursText('Arrive by 2pm.', item, { now: short, was: summer }), null);
  for (const s of ['Arrive well before 4pm.', 'Come between 2pm and 4pm.', 'On weekends, aim for 2pm\u20134pm.', 'Do not turn up at 4pm.', 'Arrive at 4pm and the stalls are packing up.', 'Picnics, paths and the 4pm gates.', 'The stalls pack up at 4pm.']) assert.equal(refuseHoursText(s, item, { now: short, was: summer }), null, s);
  assert.equal(refuseHoursText('It is quietest from 2pm to 4pm.', { sentence: 'It is quietest from 2pm to 5pm.', paragraph: 'It is quietest from 2pm to 5pm.' }, { now: short, was: summer }), null, 'the end of a stretch');
});

test('a finding is held against the sentences that share it, and against no other', async () => {
  const now = summer.map((l) => (l.startsWith('Monday') ? 'Monday: Closed' : l));
  const flag = (g) => (/Monday visitors/.test([g.quickAnswer, g.body].join(' ')) ? ['prose suggests visiting on Monday, fact box says closed'] : []);
  const g = { description: '', quickAnswer: '', faq: [], body: 'Monday visitors should book ahead. The bus leaves at 11am.' };
  let sent;
  const r = await repairHoursText(g, { problems: flag(g), now, was: summer, facts: '', problemsOf: flag, ask: async (items) => { sent = items.map((x) => x.sentence); return items.map((x, i) => ({ n: i + 1, text: '' })); } });
  assert.deepEqual(sent, ['Monday visitors should book ahead.', 'The bus leaves at 11am.'], 'the sentence it is about travels, though it names no hours');
  assert.equal(r.guide.body, 'The bus leaves at 11am.');
  // Between two sentences: those that name the day, never the bus.
  const both = (x) => (/Every day/.test(x.body) && /Mondays/.test(x.body) ? ['prose says closed Monday, fact box lists it as open'] : []);
  const two = { ...g, body: 'Every day has its market. Mondays the stalls stay closed. The bus leaves at 11am.' }, before = week('9:00 AM – 7:00 PM');
  for (const x of ['Every day has its market.', 'Mondays the stalls stay closed.', 'The bus leaves at 11am.']) assert.deepEqual([staleHints([x], before, summer), both({ body: x })], [[], []], 'nothing against it by itself');
  const s = await repairHoursText(two, { problems: both(two), now: summer, was: before, facts: '', problemsOf: both, ask: async (items) => items.map((x, i) => ({ n: i + 1, text: '' })) });
  assert.equal(s.guide.body, 'Every day has its market. The bus leaves at 11am.');
});

test('what the caller lets pass is no ground for a new sentence', async () => {
  // The last bus at 8pm was flagged before the move as well.
  const flags = (g) => (/8pm/.test(g.body) ? ['prose says 8pm, outside every day\'s hours'] : []);
  const g = { description: '', quickAnswer: '', faq: [], body: 'It opens at 9am. The last bus leaves at 8pm.' };
  const r = await repairHoursText(g, { problems: [], hints: ['h'], was: summer, now: week('10:00 AM – 4:00 PM'), facts: '10 4 8', problemsOf: () => [], flagsOf: flags, ask: async () => [{ n: 1, text: 'Come before the 8pm bus.' }] });
  assert.equal(r.guide.body, 'The last bus leaves at 8pm.', 'refused twice, and the stale opening time goes');
});

test('days told apart are asked about twice, and named when they stay', async () => {
  const was = DAYS.map((d, i) => `${d}: ${i < 3 ? '9:00 AM – 6:00 PM' : '10:00 AM – 4:00 PM'}`), now = week('10:00 AM – 4:00 PM');
  const g = { description: '', quickAnswer: '', faq: [], body: 'On Thursday and Friday it opens at 10am. Go early.' };
  const run = async (second) => {
    let n = 0;
    const r = await repairHoursText(g, { problems: [], hints: ['h'], was, now, facts: '10', problemsOf: () => [], ask: async (items, findings) => { n++; return n > 1 ? (assert.match(findings[0], /still tells days apart/), second) : []; } });
    return { ...r, asked: n };
  };
  const left = await run([]);
  assert.deepEqual([left.asked, left.guide.body, left.apart], [2, g.body, ['On Thursday and Friday it opens at 10am.']]);
  const done = await run([{ n: 1, text: 'It opens at 10am every day.' }]);
  assert.deepEqual([done.asked, done.guide.body, done.apart], [2, 'It opens at 10am every day. Go early.', []]);
});

test('read in one paragraph, changed in one paragraph', async () => {
  const g = { description: '', quickAnswer: '', faq: [], body: 'It opens at 9am. Take the stairs.\n\nAt the station, turn left. Take the stairs.' };
  const r = await repairHoursText(g, { problems: [], hints: ['h'], was: summer, now: week('10:00 AM – 6:00 PM'), facts: '10', problemsOf: () => [],
    ask: async () => [{ n: 1, text: 'It opens at 10am.' }], read: async (items) => items.map((x, i) => ({ n: i + 1, text: x.sentence === 'Take the stairs.' ? 'Take the stairs at opening.' : x.sentence })) });
  assert.equal(r.guide.body, 'It opens at 10am. Take the stairs.\n\nAt the station, turn left. Take the stairs.');
});

test('a sentence nothing was said against keeps its words', async () => {
  const g = { description: '', quickAnswer: '', faq: [], body: 'The castle opens at 9am. Bus 73 runs until 11pm and starts at 11am.' };
  const run = (second) => repairHoursText(g, {
    problems: [], hints: ['h'], was: summer, now: week('10:00 AM – 6:00 PM'), facts: '10', problemsOf: () => [],
    ask: async () => [{ n: 1, text: 'The castle opens at 10am.' }, { n: 2, text: second }],
  });
  for (const second of ['', 'Bus 73 runs until 11pm.']) {
    const r = await run(second);
    assert.equal(r.guide.body, 'The castle opens at 10am. Bus 73 runs until 11pm and starts at 11am.');
    assert.deepEqual([r.rewrote, r.cut, r.notUsed], [1, 0, []]);
  }
});

test('days still told apart after the first answers go back once', async () => {
  const was = DAYS.map((d, i) => `${d}: ${i < 3 ? '9:00 AM – 6:00 PM' : '10:00 AM – 4:00 PM'}`), now = week('10:00 AM – 4:00 PM');
  const g = { description: '', quickAnswer: '', faq: [], body: 'Go early. On Monday to Wednesday it opens at 9am. On Thursday and Friday it opens at 10am.' };
  const asked = [];
  const r = await repairHoursText(g, {
    problems: [], hints: ['h'], was, now, facts: '10', problemsOf: () => [],
    ask: async (items, findings) => { asked.push(findings); return asked.length === 1 ? [{ n: 1, text: 'It opens at 10am every day.' }] : [{ n: 2, text: '' }]; },
  });
  assert.equal(asked.length, 2);
  assert.match(asked[1][0], /"On Thursday and Friday it opens at 10am\." still tells days apart/);
  assert.equal(r.guide.body, 'Go early. It opens at 10am every day.');
});

test('"right at opening" needs a verb', () => {
  const now = week('10:00 AM – 4:00 PM'), item = { sentence: 'On weekends, the quiet window is just 9am to 10am.', paragraph: 'On weekends, the quiet window is just 9am to 10am.' };
  assert.match(refuseHoursText('On weekends, the quiet window is just right at opening.', item, { now, was: summer }) ?? '', /nobody says "just right at opening"/);
  assert.equal(refuseHoursText('On weekends, come right at opening for a quiet hour.', item, { now, was: summer }), null);
});

test('what was put together piece by piece is read once as a whole', async () => {
  const g = { description: '', quickAnswer: '', faq: [{ q: 'Is it big?', a: 'Yes.' }], body: 'The calm hours are 9am to 11am. You get them in full, because it opens at 9am.\n\nThe tower is tall.' };
  const run = (answers, read) => repairHoursText(g, { problems: [], hints: ['h'], was: summer, now: week('10:00 AM – 6:00 PM'), facts: '10', problemsOf: () => [], ask: async () => answers, read });
  const seen = [];
  const r = await run([{ n: 1, text: '' }, { n: 2, text: 'You get them in full, because it opens at 10am.' }], async (items) => { seen.push(items.map((x) => x.sentence)); return [{ n: 1, text: 'Come at 10am, when it opens.' }]; });
  assert.deepEqual(seen, [['You get them in full, because it opens at 10am.']], 'the paragraph that changed, and no other');
  assert.equal(r.guide.body, 'Come at 10am, when it opens.\n\nThe tower is tall.');
  assert.deepEqual([r.rewrote, r.cut], [2, 1]);
  // The same rules hold for it: no time of the old table, no new number.
  for (const text of ['It opens at 9am.', 'Come at 10am, all 40 of you.']) {
    const kept = await run([{ n: 2, text: 'You get them in full, because it opens at 10am.' }], async (items) => [{ n: items.length, text }]);
    assert.match(kept.guide.body, /because it opens at 10am\./);
    assert.deepEqual(kept.notUsed, [], 'a reading refused is no failure of the repair');
  }
  // A neighbour that was never wrong may be joined up again, and says all it said.
  const bus = { ...g, body: 'It opens at 9am. After that, bus 73 leaves from Main Street at 10am.' };
  const joined = async (text) => (await repairHoursText(bus, { problems: [], hints: ['h'], was: summer, now: week('10:00 AM – 6:00 PM'), facts: '10', problemsOf: () => [], ask: async () => [{ n: 1, text: '' }], read: async () => [{ n: 1, text }] })).guide.body;
  assert.equal(await joined('Bus 73 leaves from Main Street at 10am.'), 'Bus 73 leaves from Main Street at 10am.');
  for (const text of ['', 'A bus leaves from Main Street at 10am.', 'Bus 73 leaves at 10am.']) assert.equal(await joined(text), 'After that, bus 73 leaves from Main Street at 10am.');
  // Nothing changed, nothing to read; and no answer is a good answer.
  await run([], async () => { throw new Error('no need to read'); });
  const fine = await run([{ n: 2, text: 'You get them in full, because it opens at 10am.' }], async () => undefined);
  assert.match(fine.guide.body, /because it opens at 10am\./);
});

test('the reading is shown the new hours and never the old ones', () => {
  const before = { description: 'It closes at 6pm. What visitors say, hours, and tips.', quickAnswer: 'A palace.', faq: [{ q: 'When?', a: 'At 6pm.' }], body: 'It closes at 6pm. The moat is free.\n\nTrains run.' };
  const items = changedItems(before, { ...before, description: 'It closes at 5pm. What visitors say, hours, and tips.', faq: [{ q: 'When?', a: 'At 5pm.' }], body: 'It closes at 5pm. The moat is free.\n\nTrains run.' });
  assert.deepEqual(items.map((x) => x.sentence), ['It closes at 5pm.', 'The moat is free.', 'At 5pm.']);
  const p = readingPrompt(items, { name: 'Old Palace', where: 'Seoul, South Korea', now: winter, crowds: 'quietest weekdays 9am-10am', style: 'STYLE LINE' });
  for (const s of ['Old Palace, Seoul, South Korea', 'Monday: 9:00 AM – 5:00 PM', 'quietest weekdays 9am-10am', 'STYLE LINE', '3. SENTENCE: At 5pm.']) assert.ok(p.includes(s), s);
  assert.doesNotMatch(p, /6pm|6:00/);
  assert.match(readingPrompt(items, { name: 'Old Palace', office: true }), /is not known: say nothing about it/);
});

test('advice to come is held against the days it is for, and against both ends of the day', () => {
  const was = week('9:00 AM – 8:00 PM'), now = week('9:00 AM – 5:00 PM');
  const say = (text, sentence, n = now, w = was) => refuseHoursText(text, { sentence, paragraph: sentence }, { now: n, was: w }) ?? '';
  // Five was there before, as the hour it closes.
  assert.match(say('Arrive at 5pm.', 'It closes at 5pm.'), /the doors are shut at 5pm/);
  // "If you can" and "to find a seat" are no warnings.
  for (const s of ['If you can, arrive at 5pm.', 'Arrive at 5pm to find a seat.', 'Arrive at 5pm to miss the crowds.', 'Do not rush: come at 5pm.']) assert.match(say(s, 'Arrive by 8pm.'), /the doors are shut at 5pm/, s);
  for (const s of ['If you arrive at 5pm, the gates are locked.', 'Do not come at 5pm.', 'Arrive at 5pm and you miss the last tour.', 'Arrive at 5pm and nobody lets you in.', 'Arrive by 3pm.', 'It closes at 5pm.']) assert.equal(say(s, 'Arrive by 8pm.'), '', s);
  // Each time has its own days.
  const late = week('9:00 AM – 5:00 PM', '9:00 AM – 7:00 PM');
  assert.match(say('Arrive at 5pm on Monday and at 9am on Saturday.', 'It closes at 8pm.', late), /the doors are shut at 5pm/);
  assert.equal(say('Arrive at 9am on Monday and at 5pm on Saturday.', 'It closes at 8pm.', late), '');
  // Before they open: a mistake, unless it says why.
  const ten = week('10:00 AM – 5:00 PM', '9:00 AM – 5:00 PM');
  assert.match(say('On weekdays, arrive at 9am.', 'Arrive early.', ten), /not open yet at 9am/);
  assert.equal(say('On weekends, arrive at 9am.', 'Arrive early.', ten), '');
  assert.equal(say('On weekdays, arrive at 9am, an hour before the gates open.', 'Arrive early.', ten), '');
  // What the old sentence advised at a minute that was no better then is about something else.
  assert.equal(say('The buses from the airport arrive at 8am.', 'Buses arrive at 8am from the airport.', ten), '');
  // ... for the days it advised it for, and for no other.
  const long = week('9:00 AM – 5:00 PM', '9:00 AM – 8:00 PM'), less = week('9:00 AM – 5:00 PM', '9:00 AM – 4:00 PM');
  assert.match(say('Arrive at 5pm on weekdays.', 'Arrive at 5pm on weekends.', less, long), /the doors are shut at 5pm/);
  assert.equal(say('Arrive at 5pm on weekdays.', 'Come at 5pm on weekdays.', less, long), '', 'it said so before');
  // "Every day" is every one of them; one verb serves two times.
  assert.match(say('Arrive at 5pm every day.', 'It closes at 8pm.', late), /the doors are shut at 5pm on Monday, Tuesday, Wednesday, Thursday, Friday/);
  assert.match(say('Arrive at 9am on weekends, and at 5pm on weekdays.', 'It closes at 8pm.', late), /the doors are shut at 5pm/);
  assert.equal(say('Arrive at 9am on weekdays, and at 5pm on weekends.', 'It closes at 8pm.', late), '');
  assert.equal(say('Arrive at 5pm for the evening light.', 'It closes at 8pm.', late), '', 'it names no day, and at weekends it is right');
  // The closing time as a goal is no warning, and nobody waits to avoid the wait.
  for (const s of ['Arrive at 5pm to find a seat before closing.', 'Arrive at 5pm and stay until it closes.', 'Arrive at 5pm, when the crowds are gone.']) assert.match(say(s, 'It closes at 8pm.'), /the doors are shut at 5pm/, s);
  for (const s of ['Arrive at 5pm and find the gates closing.', 'Arrive at 5pm and nothing is open.']) assert.equal(say(s, 'It closes at 8pm.'), '', s);
  for (const s of ['Arrive at 9am on weekdays to avoid a long wait.', 'Arrive at 9am on weekdays to beat the queue.', 'Arrive at 9am on weekdays, before the crowds.']) assert.match(say(s, 'Arrive early.', ten), /not open yet at 9am/, s);
  for (const s of ['Be in line at 9am on weekdays.', 'Arrive at 9am on weekdays and wait for the doors.', 'On weekdays, be there at 9:45am, ahead of opening.']) assert.equal(say(s, 'Arrive early.', ten), '', s);
});

test('the way there has no timetable of its own', () => {
  const was = week('9:00 AM – 8:00 PM'), now = week('9:00 AM – 5:00 PM', '9:00 AM – 8:00 PM'), item = { sentence: 'Arrive by metro at 8pm.', paragraph: 'Arrive by metro at 8pm. Take the stairs.' };
  assert.match(hint('On weekdays, arrive by metro at 5pm.', was, now), /says 5pm/);
  assert.equal(refuseHoursText('Arrive by metro at 9am.', item, { now, was }), null);
  assert.match(refuseHoursText('The last metro leaves at 9am.', item, { now, was }) ?? '', /the time of a show, a train or the sun/);
  assert.equal(hint('The last metro leaves at 8pm.', was, now), '');
});

test('the second reading may not turn a closing time into a time to come', async () => {
  const g = { description: '', quickAnswer: '', faq: [], body: 'It closes at 8pm. Take the stairs.' };
  const r = await repairHoursText(g, {
    problems: [], hints: ['h'], was: week('9:00 AM – 8:00 PM'), now: week('9:00 AM – 5:00 PM'), facts: '5 9', problemsOf: () => [],
    ask: async () => [{ n: 1, text: 'It closes at 5pm.' }], read: async (items) => [{ n: items.findIndex((x) => /closes/.test(x.sentence)) + 1, text: 'Arrive at 5pm.' }],
  });
  assert.equal(r.guide.body, 'It closes at 5pm. Take the stairs.');
});

test('a time the doors open after, and one in the small hours', () => {
  const was = week('9:00 AM – 5:00 PM'), now = week('11:00 AM – 5:00 PM', '9:00 AM – 5:00 PM');
  assert.match(hint('Arrive at 9:30am on weekdays.', was, now), /says 9:30am: the doors open later than that now \(Monday, Tuesday, Wednesday, Thursday, Friday\)/);
  assert.equal(hint('Arrive at 9:30am on weekends.', was, now), '');
  assert.equal(hint('Arrive at 11:30am on weekdays.', was, now), '');
  assert.equal(hint('The first bus gets in at 8am.', was, now), '', 'the doors were shut by then before, too');
  // One in the morning is the end of Tuesday night.
  const bar = week('6:00 PM – 3:00 AM'), early = week('6:00 PM – 12:00 AM', '6:00 PM – 3:00 AM');
  assert.match(hint('On Tuesday, arrive at 1am.', bar, early), /says 1am: the doors now shut at or before that \(Tuesday\)/);
  assert.equal(hint('On Saturday, arrive at 1am.', bar, early), '');
  assert.equal(hint('On Tuesday, arrive at 9pm.', bar, early), '');
});

test('a time that names its season is right beside any week\'s table', () => {
  const was = week('9:00 AM – 6:00 PM'), now = week('10:00 AM – 4:00 PM');
  for (const s of ['It opens every day, from 9am to 6pm between 26 March and 3 October and from 10am to 4pm between 4 October and 25 March.', '- **26 March to 3 October:** 9am to 6pm', 'In summer the last visitors leave by 6pm.', 'The pavilions are open from April to 15 October, 9am to 6pm.']) {
    assert.equal(hint(s, was, now), '', s);
    assert.equal(hint(s, now, was), '', s);
  }
  assert.match(hint('It opens at 9am and closes at 6pm.', was, now), /says 9am/);
  assert.match(hint('It may close at 6pm.', was, now), /says 6pm/, 'may is no month here');
  assert.match(hint('It closes at 6pm, but winter hours may vary.', was, now), /says 6pm/, 'winter is the next clause');
  assert.match(hint('In summer bring water. It closes at 6pm.', was, now) || hint('It closes at 6pm.', was, now), /says 6pm/);
});

test('a bus, a ferry and a walk have times of their own', () => {
  const two = week('9:00 AM – 5:00 PM', '9:00 AM – 8:00 PM'), one = week('9:00 AM – 5:00 PM');
  for (const s of ['The train schedule varies by day.', 'The ferry runs later on weekends.', 'The walk takes an hour longer on weekends.']) {
    assert.equal(hint(s, two, one), '', s);
    assert.equal(hoursItems({ description: '', quickAnswer: '', faq: [], body: s }, { was: two, now: one }).filter((x) => hint(x.sentence, two, one)).length, 0, s);
  }
  assert.equal(hint('The last bus leaves at 5pm.', week('9:00 AM – 8:00 PM'), one), '');
  for (const s of ['The doors stay open later on weekends.', 'Take advantage of the longer hours on weekends.', 'Make the trip on weekends for the longer hours.']) assert.match(hint(s, two, one), /singles out Saturday, Sunday/, s);
  assert.match(hint('Opening hours vary by day.', two, one), /tells the days from the rest/);
});

test('that the days no longer differ may be said', () => {
  const two = week('9:00 AM – 5:00 PM', '9:00 AM – 8:00 PM'), one = week('9:00 AM – 5:00 PM'), item = { sentence: 'It closes at 8pm.', paragraph: 'It closes at 8pm.' };
  for (const s of ['The hours no longer vary by day.', 'Opening hours do not change from day to day.']) assert.equal(refuseHoursText(s, item, { now: one, was: two }), null, s);
  assert.match(refuseHoursText('The hours vary by day.', item, { now: one, was: two }) ?? '', /hours of their own/);
  // The days that differed are shut altogether by now.
  const shut = week('9:00 AM – 5:00 PM', 'Closed');
  assert.match(hint('The hours change halfway through the week.', two, shut), /tells the days from the rest/);
  assert.equal(hint('The hours change halfway through the week.', two, two), '');
});

test('two kinds of days, each with its own time, are no claim that they are alike', () => {
  const was = week('9:00 AM – 8:00 PM'), now = week('9:00 AM – 5:00 PM', '10:00 AM – 5:00 PM'), item = { sentence: 'Arrive by 8pm.', paragraph: 'Arrive by 8pm.' };
  assert.equal(refuseHoursText('Arrive at 9am on weekdays and 10am on weekends.', item, { now, was }), null);
  assert.match(refuseHoursText('Pick any day from Monday to Sunday for the long hours.', item, { now, was }) ?? '', /no longer the same/);
});

test('silence does not settle an old closing time', async () => {
  const was = week('9:00 AM – 5:00 PM'), now = week('9:00 AM – 8:00 PM'), g = { description: '', quickAnswer: '', faq: [], body: 'It closes at 5pm. Take the stairs.' };
  const run = async (...answers) => {
    const asked = [];
    const r = await repairHoursText(g, { problems: [], hints: ['h'], was, now, facts: '8', problemsOf: () => [], ask: async (items, findings) => { asked.push(findings); return answers[asked.length - 1] ?? []; } });
    return { asked, body: r.guide.body, why: r.notUsed.map((x) => x.why) };
  };
  const never = await run([], []);
  assert.equal(never.asked.length, 2);
  assert.match(never.asked[1][0], /you left out "It closes at 5pm\.": 5pm is not when it closes/);
  assert.deepEqual([never.body, never.why], [g.body, ['5pm is not when it closes']], 'it stays, and so does the guide on the list');
  assert.deepEqual(await run([], [{ n: 1, text: 'It closes at 8pm.' }]).then((r) => [r.body, r.why]), ['It closes at 8pm. Take the stairs.', []]);
  assert.deepEqual(await run([], [{ n: 1, text: 'It closes at 5pm.' }]).then((r) => [r.body, r.why]), [g.body, []], 'the café next door');
  // A lead that is no door time needs no second question.
  const crowd = { ...g, body: 'It is quietest until 5pm. Take the stairs.' };
  let n = 0;
  await repairHoursText(crowd, { problems: [], hints: ['h'], was, now, facts: '', problemsOf: () => [], ask: async () => { n++; return []; } });
  assert.equal(n, 1);
});
