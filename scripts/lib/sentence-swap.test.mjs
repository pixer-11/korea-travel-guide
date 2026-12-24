import test from 'node:test';
import assert from 'node:assert/strict';
import { applySentences, lostFact, readAnswers, refuseReplacement, sentenceList, sentencesOf, SENTENCES_TOOL } from './sentence-swap.mjs';

const guide = () => ({
  title: 'Old Palace', description: 'Gates close at 6pm. Go early.', quickAnswer: 'The palace opens at 9am. It has a moat.',
  body: '## When to go\n\nThe gates open at 9am and close at 6pm. The moat path is free.\n\n- **Last entry:** 5pm.\n- Bring water.\n',
  faq: [{ q: 'Does it close at 6pm?', a: 'Yes, at 6pm.' }, { q: 'b?', a: 'b' }, { q: 'c?', a: 'c' }],
});
const clock = (s) => /\d\s?(?:am|pm)/.test(s);
const all = ['description', 'quickAnswer', 'body'];

test('only the wanted sentences travel, each with its paragraph', () => {
  const items = sentencesOf(guide(), clock, all);
  assert.deepEqual(items.map((x) => `${x.field}:${x.sentence}`), [
    'description:Gates close at 6pm.', 'quickAnswer:The palace opens at 9am.',
    'body:The gates open at 9am and close at 6pm.', 'body:**Last entry:** 5pm.',
    'q:Does it close at 6pm?', 'a:Yes, at 6pm.',
  ]);
  assert.equal(sentencesOf(guide(), clock)[0].field, 'quickAnswer', 'the description is read only when asked for');
  assert.deepEqual(sentencesOf({}, clock, all), []);
  const list = sentenceList(items);
  assert.match(list, /^SEARCH DESCRIPTION: Gates close at 6pm\. Go early\.\n1\. SENTENCE: Gates close at 6pm\./);
  assert.match(list, /READER QUESTION: \(only this sentence\)\n5\. SENTENCE: Does it close at 6pm\?/);
});

test('sentences of one paragraph share it instead of repeating it', () => {
  const g = { body: 'It opens at 9am. It shuts at 5pm. Bring water.', faq: [] };
  const list = sentenceList(sentencesOf(g, clock, ['body']));
  assert.equal(list.split('It opens at 9am. It shuts at 5pm. Bring water.').length, 2);
  assert.match(list, /1\. SENTENCE: It opens at 9am\.\n2\. SENTENCE: It shuts at 5pm\./);
});

test('the rest of the guide is byte for byte what it was', () => {
  const g = guide();
  const items = sentencesOf(g, clock, all);
  const r = applySentences(g, items, [
    { n: 1, text: 'Gates close at 5pm.' }, { n: 3, text: 'The gates open at 9am and close at 5pm.' }, { n: 4, text: '**Last entry:** 4:30pm.' },
  ], { facts: 'Monday: 9:00 AM – 5:00 PM\nlast entry 4:30 PM' });
  assert.equal(r.out.description, 'Gates close at 5pm. Go early.');
  assert.equal(r.out.body, '## When to go\n\nThe gates open at 9am and close at 5pm. The moat path is free.\n\n- **Last entry:** 4:30pm.\n- Bring water.\n');
  assert.equal(r.out.quickAnswer, g.quickAnswer);
  assert.equal(r.out.title, 'Old Palace');
  assert.deepEqual([r.rewrote, r.cut, r.kept.length], [3, 0, 3]);
  assert.deepEqual(g, guide(), 'the guide passed in is not touched');
});

test('a number comes from the paragraph or from the facts, never from nowhere', () => {
  const [item] = sentencesOf({ body: 'It shuts at 6pm.', faq: [] }, clock, ['body']);
  assert.match(refuseReplacement(item, 'It shuts at 5pm.'), /a number that was not there \(5pm\)/);
  assert.equal(refuseReplacement(item, 'It shuts at 5pm.', { facts: 'Monday: 9:00 AM – 5:00 PM' }), null);
  assert.match(refuseReplacement(item, 'It shuts at 5:15pm.', { facts: 'Monday: 9:00 AM – 5:00 PM' }), /5:15/);
  // One minute, however it is written.
  const facts = 'Monday: 9:30 AM – 5:30 PM';
  for (const s of ['It shuts at 17:30.', 'It opens at 09:30am.', 'It opens at 9.30.'.replace('.', ':'), 'It shuts at 5:30 p.m.']) assert.equal(refuseReplacement(item, s, { facts }), null, s);
  assert.match(refuseReplacement(item, 'It shuts at 17:15.', { facts }), /17:15/);
  assert.match(refuseReplacement(item, 'It shuts at 5:30pm, after the 12 bells.', { facts }), /\(12\)/, 'numbers that are no times are still numbers');
});

test('a search description has no room to grow, a paragraph has some', () => {
  const text = 'It shuts at 6pm, and the last visitors go in at 6pm.';
  assert.match(refuseReplacement({ field: 'description', sentence: 'It shuts at 6pm.', paragraph: 'It shuts at 6pm.' }, text), /longer/);
  assert.equal(refuseReplacement({ field: 'body', sentence: 'It shuts at 6pm.', paragraph: 'It shuts at 6pm.' }, text), null);
});

test('a heading and a question cannot be cut, and no field can be emptied', () => {
  const g = { quickAnswer: 'Open until 6pm.', body: '## Open until 6pm\n\nGo at 5pm.', faq: [{ q: 'Until 6pm?', a: 'Until 6pm.' }, { q: 'b?', a: 'b' }, { q: 'c?', a: 'c' }] };
  const items = sentencesOf(g, clock);
  const r = applySentences(g, items, items.map((_, i) => ({ n: i + 1, text: '' })));
  assert.equal(r.out.quickAnswer, g.quickAnswer);
  assert.equal(r.out.body, g.body, 'a heading with nothing under it is no section');
  assert.deepEqual(r.out.faq, g.faq);
  assert.equal(r.cut, 0);
  assert.equal(r.kept.length, 5);
});

test('the caller can object too, and an odd answer changes nothing', () => {
  const g = guide();
  const items = sentencesOf(g, clock, all);
  const r = applySentences(g, items, [{ n: 1, text: 'Gates close at 6pm sharp.' }], { refuse: (t) => (/sharp/.test(t) ? 'no "sharp"' : null) });
  assert.equal(r.kept.find((k) => k.sentence === 'Gates close at 6pm.').why, 'no "sharp"');
  for (const bad of [undefined, null, 'x', [null], [{ n: 99, text: 'y' }]]) assert.deepEqual(applySentences(g, items, bad).out, g);
  assert.equal(SENTENCES_TOOL.input_schema.required[0], 'sentences');
});

test('a cut leaves no space, no empty bullet and no empty paragraph behind', () => {
  const cutAll = (body) => { const g = { body, faq: [] }; const items = sentencesOf(g, clock, ['body']); return applySentences(g, items, items.map((_, i) => ({ n: i + 1, text: '' }))).out.body; };
  assert.equal(cutAll('It shuts at 6pm. The moat is free.\n'), 'The moat is free.\n');
  assert.equal(cutAll('The moat is free. It shuts at 6pm. Bring water.'), 'The moat is free. Bring water.');
  assert.equal(cutAll('The moat is free. It shuts at 6pm.'), 'The moat is free.');
  assert.equal(cutAll('- It shuts at 6pm. Bring water.\n- Go at 5pm.\n- Sit down.'), '- Bring water.\n- Sit down.');
  assert.equal(cutAll('One.\n\nIt shuts at 6pm.\n\nTwo.'), 'One.\n\nTwo.');
  assert.equal(cutAll('\nIt shuts at 6pm.\n\nTwo.\n'), '\nTwo.\n', 'the blank line after the front matter stays');
  assert.equal(cutAll('One.\n\n- It shuts at 6pm.\n- Two.\n\nThree.'), 'One.\n\n- Two.\n\nThree.');
  assert.equal(cutAll('- One.\n- It shuts at 6pm.\n\nThree.'), '- One.\n\nThree.');
  assert.equal(cutAll('One.\n\nIt shuts at 6pm.\n'), 'One.\n');
  assert.equal(cutAll('## Hours\n\nIt shuts at 6pm.\n\n## Food\n\nSoup.'), '## Hours\n\nIt shuts at 6pm.\n\n## Food\n\nSoup.');
  assert.equal(cutAll('## Hours\n\nIt shuts at 6pm.\n\nThe gate is on the left.'), '## Hours\n\nThe gate is on the left.');
  assert.equal(cutAll('  - It shuts at 6pm. Bring water.'), '  - Bring water.', 'a nested bullet keeps its indent');
});

test('no price made from a digit that was there', () => {
  const [item] = sentencesOf({ body: 'It opens at 9am.', faq: [] }, clock, ['body']);
  assert.match(refuseReplacement(item, 'Entry costs $9.'), /money nobody gave \(\$9/);
  assert.match(refuseReplacement(item, 'It opens at 9am, and entry is 9 euros.'), /money/);
  assert.equal(refuseReplacement(item, 'It opens at 9am sharp.'), null);
  const [priced] = sentencesOf({ body: 'It opens at 9am and costs $9.', faq: [] }, clock, ['body']);
  assert.equal(refuseReplacement(priced, 'It costs $9 and opens at 9am.'), null, 'an amount the sentence had is not a new one');
});

test('a note in the sentence is no banknote', () => {
  const [item] = sentencesOf({ body: 'It opens at 5pm.', faq: [] }, clock, ['body']);
  assert.match(refuseReplacement(item, 'Note that entry is $5.'), /money nobody gave \(\$5\)/);
  const [old] = sentencesOf({ body: 'It opens at 5pm and is on the ₩1,000 note.', faq: [] }, clock, ['body']);
  assert.equal(refuseReplacement(old, 'It is on the ₩1,000 note and opens at 5pm.'), null);
});

test('a repair brings up no new subject and no new name', () => {
  const item = (s) => ({ field: 'body', sentence: s, paragraph: s });
  const palace = item('The palace opens at 9am daily.');
  for (const [s, what] of [['The palace opens at 9am daily, with free admission.', /"free"/], ['Book the palace for 9am.', /"book"/], ['Tickets for the palace go on sale at 9am.', /"tickets"/], ['The palace opens at 9am, and entry has a fee.', /"fee"/]])
    assert.match(refuseReplacement(palace, s), what, s);
  assert.equal(refuseReplacement(item('Entry costs nothing, and tickets are free.'), 'Entry is free, no ticket needed.'), null, 'the paragraph speaks of them');
  assert.equal(refuseReplacement(item('The last visitors go in at 5pm.'), 'Last admission is at 5pm.'), null, 'that one is about the door');
  assert.equal(refuseReplacement(palace, 'From 9am the palace is smoke-free, so feel free to linger.'), null);
  assert.match(refuseReplacement(palace, 'The palace beside Insadong opens at 9am.'), /a name that was not there \(Insadong\)/);
  assert.equal(refuseReplacement(palace, 'The palace opens at 9am from Monday to Sunday.'), null, 'a weekday is no name');
  assert.equal(refuseReplacement(palace, 'The Palace opens at 9am. Mornings are cool.'), null, 'nor is a sentence that begins');
  assert.equal(refuseReplacement(palace, 'Changdeokgung opens at 9am, and Changdeokgung is quiet.', { facts: 'Changdeokgung Palace, Seoul' }), null);
});

test('a phrase from the banned list may stay where it stood, not come in', () => {
  const item = (s) => ({ field: 'body', sentence: s, paragraph: s });
  const old = 'Nestled in the hills, it opens at 9am.';
  assert.match(refuseReplacement(item('In the hills, it opens at 9am.'), old), /banned phrase/i);
  assert.equal(refuseReplacement(item(old), 'Nestled in the hills, it opens daily at 9am.'), null);
});

test('a reply is a list of numbered texts, or no answer at all', () => {
  const good = [{ n: 1, text: 'a' }, { n: 2, text: '' }];
  assert.deepEqual(readAnswers({ sentences: good }, 2), good);
  assert.deepEqual(readAnswers({ sentences: [] }, 2), []);
  assert.deepEqual(readAnswers({ sentences: JSON.stringify(good) }, 2), good, 'a list written as text is still the list');
  assert.deepEqual(readAnswers({ sentences: [good[0], good[0]] }, 2), [good[0]], 'said twice, the same');
  for (const [input, why] of [
    [undefined, /no list/], [{}, /no list/], [{ sentences: 'all fine' }, /no list/], [{ sentences: { n: 1, text: 'a' } }, /no list/],
    [{ sentences: [{ n: 1 }] }, /no text for sentence 1/], [{ sentences: [{ n: 1, text: null }] }, /no text/],
    [{ sentences: [{ n: 3, text: 'a' }] }, /sentence 3, and 2 were asked/], [{ sentences: [{ n: '1', text: 'a' }] }, /sentence 1, and/], [{ sentences: [null] }, /sentence undefined/],
    [{ sentences: [{ n: 1, text: 'a' }, { n: 1, text: 'b' }] }, /twice/],
  ]) assert.throws(() => readAnswers(input, 2), why, JSON.stringify(input));
  // And should one get through all the same, a sentence without a text stays.
  const g = guide(), items = sentencesOf(g, clock, all);
  for (const text of [undefined, null, 5]) assert.deepEqual(applySentences(g, items, [{ n: 3, text }]).out, g);
});

test('a question stays when the caller cannot spare it', () => {
  const g = { quickAnswer: 'x', body: 'y', faq: [{ q: 'When?', a: 'Until 6pm.' }, { q: 'b', a: 'b' }, { q: 'c', a: 'c' }, { q: 'd', a: 'd' }] };
  const items = sentencesOf(g, clock);
  assert.equal(applySentences(g, items, [{ n: 1, text: '' }]).out.faq.length, 3);
  const r = applySentences(g, items, [{ n: 1, text: '' }], { dropFaq: false });
  assert.deepEqual([r.out.faq.length, r.cut, r.kept[0].why], [4, 0, 'it was all there was']);
});

test('a sentence that stands twice changes twice', () => {
  const g = { quickAnswer: 'x', body: 'It closes at 6pm. Bring water.\n\n- It closes at 6pm.\n- It closes at 6pm on Mondays.', faq: [{ q: 'When?', a: 'It closes at 6pm. It closes at 6pm.' }] };
  const items = sentencesOf(g, (s) => s === 'It closes at 6pm.');
  assert.equal(items.length, 2, 'asked once per field');
  const r = applySentences(g, items, items.map((_, i) => ({ n: i + 1, text: 'It closes at 5pm.' })), { facts: '5pm' });
  assert.equal(r.out.body, 'It closes at 5pm. Bring water.\n\n- It closes at 5pm.\n- It closes at 6pm on Mondays.', 'and not inside a longer one');
  assert.equal(r.out.faq[0].a, 'It closes at 5pm. It closes at 5pm.');
  const cut = applySentences(g, items.slice(0, 1), [{ n: 1, text: '' }]);
  assert.equal(cut.out.body, 'Bring water.\n\n- It closes at 6pm on Mondays.');
  const all = applySentences(g, items.slice(1), [{ n: 1, text: '' }]);
  assert.deepEqual([all.out.faq[0].a, all.kept[0].why], ['It closes at 6pm. It closes at 6pm.', 'it was all there was']);
});

test('a forgotten full stop comes back', () => {
  const g = { quickAnswer: 'x', body: 'It closes at 6pm. Bring water.\n\n**Hours:** 9am–6pm', faq: [{ q: 'Is it open at 6pm?', a: 'x' }] };
  const items = sentencesOf(g, (s) => /6pm/.test(s));
  const r = applySentences(g, items, [{ n: 1, text: 'It closes at 5pm' }, { n: 2, text: '**Hours:** 9am–5pm' }, { n: 3, text: 'Is it open at 5pm' }], { facts: '5pm' });
  assert.equal(r.out.body, 'It closes at 5pm. Bring water.\n\n**Hours:** 9am–5pm');
  assert.equal(r.out.faq[0].q, 'Is it open at 5pm?');
  const same = applySentences(g, items.slice(0, 1), [{ n: 1, text: 'It closes at 6pm' }]);
  assert.deepEqual([same.out.body, same.rewrote], [g.body, 0], 'nothing changed at all');
  assert.equal(applySentences(g, items.slice(0, 1), [{ n: 1, text: 'It closes at 5pm!' }], { facts: '5pm' }).out.body.slice(0, 17), 'It closes at 5pm!');
});

test('nine in the evening is not known from nine in the morning, nor a price in words', () => {
  const item = { sentence: 'It is open 9am to 5pm.', paragraph: 'It is open 9am to 5pm.', field: 'body' };
  assert.match(refuseReplacement(item, 'It opens at 9pm.'), /9pm/);
  assert.equal(refuseReplacement(item, 'It opens at 9:00 AM.'), null);
  const bare = { sentence: 'The board says 9 to 5.', paragraph: 'The board says 9 to 5.', field: 'body' };
  assert.equal(refuseReplacement(bare, 'It is open 9am to 5pm.'), null, 'the bare hours are the same ones');
  for (const s of ['It closes at 5pm, with entry at ten pounds.', 'It closes at 5pm; bring twenty-five Egyptian pounds.', 'Bring a few euros.']) assert.match(refuseReplacement(item, s) ?? '', /money|not speak of/, s);
  const market = { sentence: 'Buy a pound of mangoes.', paragraph: 'Buy a pound of mangoes at 9am.', field: 'body' };
  assert.equal(refuseReplacement(market, 'At 9am, buy a pound of mangoes.'), null);
});

test('a fact is kept as a whole word, not as part of another', () => {
  assert.equal(lostFact('Take bus 7 from platform 17.', 'Leave from platform 17.'), '7');
  assert.equal(lostFact('Take bus 7 from platform 17.', 'Bus 7 leaves from platform 17.'), null);
  assert.equal(lostFact('It opens at 9:00am.', 'Be there at 9.'), null, 'nine is nine');
  // A name that opens the sentence is known by its capital elsewhere in the guide.
  const guide = 'The train from Kyoto takes an hour.';
  assert.equal(lostFact('Kyoto is a short ride away.', 'It is a short ride away.', guide), 'Kyoto');
  assert.equal(lostFact('Weekdays are calm.', 'It is calm on any day.', guide), null);
});

test('bus 7A is not bus 7', () => {
  const item = { sentence: 'Take bus 7 to the station.', paragraph: 'It closes at 8pm. Take bus 7 to the station.' };
  assert.match(refuseReplacement(item, 'Take bus 7A to the station.') ?? '', /a number that was not there \(7A\)/);
  assert.match(refuseReplacement(item, 'Take bus N7 to the station.') ?? '', /a number that was not there \(N7\)/);
  assert.equal(refuseReplacement(item, 'Bus 7 goes to the station.'), null);
  assert.equal(lostFact('Take bus 7A to the station.', 'Take bus 7 to the station.'), '7A');
  assert.equal(lostFact('Take bus 7A to the station.', 'Bus 7A goes to the station.'), null);
  const line = { sentence: 'Take the M4 or bus 42B.', paragraph: 'Take the M4 or bus 42B. Doors open at 9AM.' };
  assert.equal(refuseReplacement(line, 'Bus 42B and the M4 both stop here.'), null);
  assert.equal(refuseReplacement(line, 'The M4 stops here, and doors open at 9AM.'), null, 'a time is no line');
  const seven = { sentence: 'Take bus 7A before it closes at 8pm.', paragraph: 'Take bus 7A before it closes at 8pm.' };
  assert.match(refuseReplacement(seven, 'Take bus 7 before it closes at 8pm.') ?? '', /a number that was not there \(7\)/);
  assert.equal(refuseReplacement(seven, 'Take bus 7A; it closes at 8pm.'), null);
});
