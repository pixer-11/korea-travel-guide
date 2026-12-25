import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { selfTalkMatch, selfTalkItems, selfTalkPrompt, applySelfTalk, hourHeading } from './self-talk.mjs';
import { refuseReplacement } from './sentence-swap.mjs';
import { tellSpans } from './ai-tells.mjs';

test('sentences about the guide, its gaps or its sources are caught', () => {
  for (const s of [
    "Prices aren't listed here, so check the board at the counter.",
    "This guide doesn't cover the evening service.",
    'No setlist appears here because none has been published.',
    "We can't confirm whether the lift is running.",
    'You will not find a ticket price in this guide.',
    "Doors weren't confirmed at the time of writing.",
    "At the time of writing, the start time hadn't been published.",
    'Google currently lists it as open 24 hours, every day of this week.',
    'Google lists opening hours of 10:30am to 5pm, seven days a week.',
    'The editorial summary puts it plainly: organic fruit and premium meats.',
    'Crowd data shows the quietest window is 8am to 10am.',
    "BestTime's forecast puts the quietest windows at 10am–11am.",
    'The forecast puts the quietest hours at 7am–9am.',
    'The listing shows the tunnel open 24 hours.',
    'Its listed hours are 9am to 4pm every day.',
    'Hours can change, so check the Google listing before you go.',
    'These are the hours Google shows right now.',
    "This week it's open from 8am to 11pm every day, Monday to Sunday.",
    'It opens 10am–6pm every day this week.',
    "This week's hours are 9am to 5pm.",
    'The current week shows it closed on Tuesday.',
  ]) assert.ok(selfTalkMatch(s), s);
});

test('ordinary sentences about the place are left alone', () => {
  for (const s of [
    "He closed with I Won't Give Up.",
    "The band plays We Don't Talk Anymore early in the set.",
    "The café's Instagram lists daily hours of 7:30am to 10pm at the time of writing.",
    "There's no ticket booth and no entrance fee at the time of writing.",
    "Online tickets aren't available at the moment.",
    'This guide covers the Upper Duden Falls in the north of the city.',
    'Our editor, Pixer, ate here.',
    'The Transparent Man was first shown here in 1930.',
    "Shoulders and knees don't have to be covered here.",
    'Paste the code straight into Google Maps.',
    'Google Maps puts the pin on the wrong side of the river.',
    'With visitor numbers low, the attendants have time to talk.',
    'The weather forecast shows rain most afternoons in July.',
    'It is a listed building, open to visitors from 9am to 5pm.',
    'Whether subtitles are included varies by title, and the listing says which.',
    'The gate has no posted closing time.',
    "The hours aren't posted at the gate, so ask at the kiosk.",
    "The desk is open until 8pm and will have this week's schedule.",
    "The market's hours vary, so the market itself is the place to find this week's schedule.",
    'Many players treat this week as the real start of the season.',
    'The hall is closed this weekend for the wedding fair.',
    'Search the name on Google before you set out.',
  ]) assert.equal(selfTalkMatch(s), null, s);
});

const draft = () => ({
  quickAnswer: "Blue Cup is in Hoan Kiem, two minutes from the lake. Its prices aren't listed here.",
  body: [
    '## Ordering at the counter',
    '',
    "Order first, then sit. We can't confirm that it takes cards, so carry some cash.",
    '',
    '- **Hours:** Google currently lists it as open 8am to 6pm.',
    '- Bring your own cup.',
    '',
    "The evening menu isn't covered here.",
    '',
    'The upstairs room is quieter.',
  ].join('\n'),
  faq: [
    { q: 'Does it have Wi-Fi?', a: "That isn't confirmed here." },
    { q: 'Where is it?', a: 'On Hang Trong, by the lake.' },
    { q: 'Is it busy?', a: 'Weekday mornings are calm.' },
    { q: 'Is there parking?', a: 'Motorbikes park on the pavement.' },
  ],
});

test('every field is read, bullets and all, with the paragraph for context', () => {
  const items = selfTalkItems(draft());
  assert.deepEqual(items.map((x) => x.field), ['quickAnswer', 'body', 'body', 'body', 'a']);
  assert.equal(items[2].sentence, '**Hours:** Google currently lists it as open 8am to 6pm.');
  assert.match(items[1].paragraph, /^Order first/);
  const p = selfTalkPrompt(items, { style: 'PUNCTUATION: commas.' });
  assert.match(p, /5\. SENTENCE: That isn't confirmed here\./);
  assert.match(p, /PUNCTUATION/);
  assert.match(p, /as a plain tip/);
});

test('an event page is never told to send readers off to check something', () => {
  const p = selfTalkPrompt(selfTalkItems(draft()), { event: 'EVENT PAGES STAY ONLINE.' });
  assert.doesNotMatch(p, /as a plain tip|Check its Instagram/);
  assert.match(p, /never as an instruction/);
  assert.match(p, /EVENT PAGES STAY ONLINE/);
  const d = draft();
  const r = applySelfTalk(d, selfTalkItems(d), [{ n: 2, text: 'Check the site for card payments.' }], { refuse: (t) => (/^Check/.test(t) ? 'an instruction' : null) });
  assert.equal(r.out.body, d.body);
  assert.ok(r.kept.some((k) => k.why === 'an instruction'));
});

test('replacements go in, cuts take their empty line, everything else is byte for byte the same', () => {
  const d = draft();
  const r = applySelfTalk(d, selfTalkItems(d), [
    { n: 1, text: '' },
    { n: 2, text: 'Carry some cash in case the card machine is down.' },
    { n: 3, text: '**Hours:** it opens at 8am and closes at 6pm.' },
    { n: 4, text: '' },
    { n: 5, text: '' },
  ]);
  assert.equal(r.out.quickAnswer, 'Blue Cup is in Hoan Kiem, two minutes from the lake.');
  assert.equal(r.out.body, [
    '## Ordering at the counter', '',
    'Order first, then sit. Carry some cash in case the card machine is down.', '',
    '- **Hours:** it opens at 8am and closes at 6pm.',
    '- Bring your own cup.', '',
    'The upstairs room is quieter.',
  ].join('\n'));
  assert.deepEqual(r.out.faq.map((x) => x.q), ['Where is it?', 'Is it busy?', 'Is there parking?']);
  assert.deepEqual([r.rewrote, r.cut, r.kept.length], [2, 3, 0]);
  assert.equal(d.faq.length, 4, 'the draft itself is not touched');
});

test('a replacement that adds a number, keeps the habit or grows is refused, and the sentence stays', () => {
  const d = draft();
  const items = selfTalkItems(d);
  assert.match(refuseReplacement(items[2], 'It opens at 8am and closes at 9pm.'), /a number that was not there \(9pm\)/);
  assert.match(refuseReplacement(items[1], 'The iconic counter takes cash.'), /banned phrase/);
  assert.match(refuseReplacement(items[4], `Yes${' and more'.repeat(20)}.`), /longer/);
  assert.equal(refuseReplacement(items[2], '**Hours:** it opens at 8:00am and closes at 6:00pm.'), null, '8am and 8:00am are one hour');
  const r = applySelfTalk(d, items, [{ n: 2, text: "We can't confirm that it takes cards." }, { n: 3, text: 'It opens at 8am and closes at 9pm.' }]);
  assert.equal(r.out.body, d.body);
  assert.equal(r.kept.length, 5);
  assert.match(r.kept[1].why, /still talks about the guide/);
});

test('a sentence given back unchanged stays, and nothing can empty a quick answer or the FAQ', () => {
  const d = { quickAnswer: "Its prices aren't listed here.", body: 'x', faq: [{ q: 'a?', a: "Not confirmed here." }, { q: 'b?', a: 'b' }, { q: 'c?', a: 'c' }] };
  const items = selfTalkItems(d);
  const r = applySelfTalk(d, items, items.map((_, i) => ({ n: i + 1, text: '' })));
  assert.equal(r.out.quickAnswer, d.quickAnswer);
  assert.equal(r.out.faq.length, 3);
  assert.equal(r.kept.length, 2);
  const same = applySelfTalk(d, items, items.map((x, i) => ({ n: i + 1, text: x.sentence })));
  assert.deepEqual([same.rewrote, same.cut, same.kept.length], [0, 0, 0]);
});

test('the list stays out of the paid weekly repair queue', () => {
  // tellSpans rows go to repair-prose, a paid rewrite of the whole body.
  assert.deepEqual(tellSpans("Google currently lists it as open 24 hours. This guide doesn't cover the tower."), []);
});

test('the writer asks before the text is reflowed, in one small request', () => {
  const w = readFileSync(new URL('./writer.mjs', import.meta.url), 'utf8');
  const ask = w.indexOf('selfTalkItems(out,');
  assert.ok(ask > w.indexOf('tellRetryMessages(history'), 'after the banned-phrase rewrite, which returns a new draft');
  assert.ok(ask < w.indexOf('reflow(out.body'), 'before the paragraphs are split');
  assert.match(w, /Write about the PLACE, never about this guide/);
});

test('the doors do not turn round while the source is taken out', () => {
  const g = { quickAnswer: 'x', body: 'Google lists it as open 9am to 5pm.', faq: [] };
  const items = selfTalkItems(g);
  for (const text of ['It opens at 5pm and closes at 9am.', 'It opens at 9pm and closes at 5am.']) {
    const r = applySelfTalk(g, items, [{ n: 1, text }]);
    assert.deepEqual([r.rewrote, r.kept.length], [0, 1], text);
  }
  assert.equal(applySelfTalk(g, items, [{ n: 1, text: 'It opens at 9am and closes at 5pm.' }]).out.body, 'It opens at 9am and closes at 5pm.');
});

test('a heading in a guide to a place does not promise an hour', () => {
  for (const h of ['The 9pm advantage', 'Beating the 4pm weekday close', 'Why the 3pm close shapes your day', 'The 7am window', 'Saturday closes early', 'Timing and the Friday problem', 'The Monday rule and the Tuesday half-hour', 'Timing your visit around a closed Monday']) assert.ok(hourHeading(h), h);
  for (const h of ['When the doors are open', 'Drums at midnight', 'Sunday roast at the Crown', 'Browsing the Sunday market', 'Ordering at the counter', 'Tekapo after dark', 'The 842 steps']) assert.equal(hourHeading(h), null, h);
  const g = { quickAnswer: 'x', body: "## The 9pm advantage\n\nThe rooms are quiet late in the day.\n\n## Saturday 8pm: the final\n\nBring a flag.", faq: [] };
  assert.deepEqual(selfTalkItems(g).map((x) => [x.sentence, x.heading]), [['The 9pm advantage', true], ['Saturday 8pm: the final', true]]);
  assert.deepEqual(selfTalkItems(g, { event: true }), [], 'an event page lives by its hours');
  assert.deepEqual(selfTalkItems({ ...g, body: 'The kitchen shuts at 9pm.' }), [], 'only a heading is asked about, not a sentence');
});

test('a heading is given a new one, never cut, and not one with another hour in it', () => {
  const g = { quickAnswer: 'x', body: '## Beating the 4pm weekday close\n\nThere are services every day.', faq: [] };
  const items = selfTalkItems(g);
  assert.match(selfTalkPrompt(items), /PARAGRAPH: ## Beating the 4pm weekday close\n1\. SENTENCE: Beating the 4pm weekday close/);
  assert.match(selfTalkPrompt(items), /"Beating the 4pm weekday close" becomes "When the doors are open"/);
  const put = (text) => applySelfTalk(g, items, [{ n: 1, text }]);
  assert.equal(put('When the doors are open').out.body, '## When the doors are open\n\nThere are services every day.');
  for (const text of ['', 'Before the 4pm close']) assert.deepEqual([put(text).out.body, put(text).kept.length], [g.body, 1], text || 'cut');
  assert.equal(put('Beating the 4pm weekday close').kept.length, 0, 'given back unchanged: the hour is the sight itself');
});
