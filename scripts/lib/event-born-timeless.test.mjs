// An event guide is written so that nothing has to be edited when the event
// ends (owner, 2026-12-03): "write it that way from the start, and when it ends
// just move it to the ended events".
//
// Until then rule (4) of EVENT_TIMELESS_RULE asked for "takes place on" /
// "runs from" / "is held at" — the sentences endedPresentTense flags the day
// after — so 454 of 587 upcoming guides were an Opus rewrite and four
// re-translations waiting to happen. Both directions are held here: the form
// the rule asks for passes BOTH juries (not stale after, not past before), and
// the forms it forbids are caught at birth.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EVENT_TIMELESS_RULE, eventStalePresent, eventPastTense, actAnnounced, monthsNamed, stalePresentRetryMessages, pastTenseRetryMessages } from './writer.mjs';
import { endedPresentTense, upcomingPastTense } from './invented-outcomes.mjs';

const quoted = (s) => [...s.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
const [asked, forbidden] = (() => {
  const four = EVENT_TIMELESS_RULE.slice(EVENT_TIMELESS_RULE.indexOf('(4)'));
  const cut = four.indexOf('Do NOT announce');
  return [quoted(four.slice(0, cut)), quoted(four.slice(cut, four.indexOf('And NEVER the past tense')))];
})();

test('every sentence rule (4) asks for is true before the event and after it', () => {
  assert.ok(asked.length >= 4, `examples found: ${asked.length}`);
  for (const s of asked) {
    const sentence = /\b20\d\d\b/.test(s) ? `${s}.` : `${s} on December 4, 2026.`;
    const year = sentence.match(/\b(20\d\d)\b/)[1];
    assert.deepEqual(endedPresentTense(sentence, year, monthsNamed(sentence)), [], `stale after the event: ${sentence}`);
    assert.deepEqual(upcomingPastTense(sentence, year), [], `past before the event: ${sentence}`);
  }
});

test('the forms rule (4) forbids are the ones the ended-guide jury flags', () => {
  for (const f of ['takes place on', 'is held on/at', 'kicks off', 'runs from … to', 'comes to', 'plays … on', 'is set for', 'is scheduled for']) {
    assert.ok(forbidden.includes(f), `rule (4) no longer forbids "${f}"`);
  }
  // …and none of them is still offered as the thing to write
  for (const s of asked) assert.doesNotMatch(s, /takes place|is held|runs from|kicks off|comes to|\bplays\b/);
  assert.doesNotMatch(pastTenseRetryMessages('p', { content: [] }, 'id', 'x').at(-1).content[1].text.split('EVENT PAGES STAY ONLINE')[0], /takes place|runs from|is held at|plays/);
});

test('born-clean gate: a schedule announced as coming is caught, a dated fact is not', () => {
  const months = monthsNamed('December 4-6, 2026');
  for (const s of [
    'The Abu Dhabi Grand Prix takes place on December 4-6, 2026 at Yas Marina Circuit.',
    'The festival runs from December 4 to December 6.',
    'The race is held on December 6, 2026.',
    'The tour comes to Abu Dhabi on December 5, 2026.',
  ]) assert.equal(eventStalePresent({ quickAnswer: 'x', body: s, faq: [] }, '2026', months), s, s);
  // every surface, the FAQ answers included
  assert.match(eventStalePresent({ quickAnswer: 'x', body: '', faq: [{ q: 'When?', a: 'It takes place on December 5, 2026.' }] }, '2026', months), /takes place/);
  assert.match(eventStalePresent({ description: 'It takes place on December 5, 2026.' }, '2026', months), /takes place/);
  const clean = {
    quickAnswer: 'The Abu Dhabi Grand Prix dates are December 4-6, 2026, at Yas Marina Circuit on Yas Island.',
    body: 'The dates are December 4-6, 2026. The venue is Yas Marina Circuit.\nThe schedule lists the race on December 6. Doors are listed for 6 pm on December 4.\nThe Grand Prix is held every December, and fans usually stay on Yas Island.\n## The circuit takes place of honour',
    faq: [{ q: 'When does it take place?', a: 'The dates are December 4-6, 2026.' }],
  };
  assert.equal(eventStalePresent(clean, '2026', months), null);
  assert.equal(eventPastTense(clean, '2026'), null, 'and it is not the past tense either');
});

test('born-clean gate, concert form: "plays the stadium on <date>" is an announcement; habits and history are not', () => {
  const m = [2];
  for (const s of [
    'The BIGBANG 20th Anniversary World Tour plays Kaohsiung National Stadium on February 27 and 28, 2027.',
    'BIGBANG perform two nights at the stadium on February 27.',
    'Local support act Sunset Rollercoaster performs on February 27.',
    'The festival opens on February 27, 2027.',
    'The fair opens on Saturday, February 27.',
    // the likeliest substitute for "plays … on" (review, 12-03)
    'The group will play Kaohsiung National Stadium on February 27, 2027.',
  ]) assert.equal(actAnnounced(s, '2027', m), s, s);
  // a noun, a place, and the sentence rule (1) itself asks for (review, 12-03)
  for (const s of [
    'The organiser publishes the 2027 dates and the daily order of play on the ASB Classic official site.',
    'The 2027 route begins on Marina Boulevard.',
    'Tickets for the play Hamlet on February 27 are sold at the door.',
    'The box office opens on Level 2 on February 27.',
  ]) assert.equal(actAnnounced(s, '2027', m), null, s);
  for (const s of [
    'The Kaohsiung dates are February 27 and 28, 2027, at Kaohsiung National Stadium.',
    'The songs the band plays on February 27 are not listed.',
    'The orchestra usually plays the hall on February 27.',
    'The stadium opens its gates two hours before the show.',
    'The group has played Taipei Arena before; the 2027 dates are February 27 and 28.',
    'In 2019 the band plays to 50,000 in Seoul; the 2027 dates differ.',
    '## BIGBANG plays Kaohsiung on February 27, 2027',
  ]) assert.equal(actAnnounced(s, '2027', m), null, s);
  assert.equal(actAnnounced('BIGBANG plays Kaohsiung on February 27.', '', m), null, 'no edition year, no anchor');
});

test('the months of a human date, across a year end', () => {
  assert.deepEqual(monthsNamed('December 30, 2026 - January 2, 2027'), [1, 12]);
  assert.deepEqual(monthsNamed('May 1, 2027'), [5]);
  assert.deepEqual(monthsNamed(undefined), []);
});

test('the retry names the sentence and asks for a dated fact, not the past', () => {
  const msgs = stalePresentRetryMessages('prompt', { content: [{ type: 'tool_use', id: 't1' }] }, 't1', 'It takes place on December 5, 2026.');
  const last = msgs.at(-1);
  assert.equal(last.content[0].type, 'tool_result');
  assert.equal(last.content[0].tool_use_id, 't1');
  assert.match(last.content[1].text, /"It takes place on December 5, 2026\."/);
  assert.match(last.content[1].text, /dated fact/);
  assert.match(last.content[1].text, /never the past tense/);
});

test('wiring: the writer asks at birth before the past-tense gate, and nothing rewrites an ended guide for its schedule sentence', () => {
  const writer = readFileSync(new URL('./writer.mjs', import.meta.url), 'utf8');
  const stale = writer.indexOf('const staleLine = editionYear ? eventStalePresent(');
  const past = writer.indexOf('const pastLine = editionYear ? eventPastTense(');
  assert.ok(stale > 0 && past > stale, 'the stale-present gate runs first, so an overshoot into the past is caught after it');
  assert.match(writer, /revise\(stalePresentRetryMessages\(history, msg, toolUse\.id, staleLine\)\)/);
  // The validator no longer emits the code the publish repair greps for.
  const validate = readFileSync(new URL('../validate-content.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(validate, /issues\.push\(`ENDED-EVENT-PRESENT-TENSE/);
  assert.doesNotMatch(validate, /endedPresentTense\(/);
  // The translations of an ended guide are still turned once (they must choose
  // a tense), but a file the translator cannot turn is not re-billed for ever.
  for (const wf of ['publish.yml', 'alt-photos.yml']) {
    const y = readFileSync(new URL(`../../.github/workflows/${wf}`, import.meta.url), 'utf8');
    assert.match(y, /TENSE_KEYS=\$\(node scripts\/audit-ended-event-tense-i18n\.mjs --list --ended-within=7 /, wf);
  }
  const audit = readFileSync(new URL('../audit-ended-event-tense-i18n.mjs', import.meta.url), 'utf8');
  assert.match(audit, /if \(SINCE && day < SINCE\) continue;/);
  // The three checks for what is false (not merely dated) are still there.
  assert.match(validate, /\['FUTURE-TENSE', FUTURE_PROMISE\], \['FABRICATED-AVAILABILITY', FABRICATED_AVAILABILITY\], \['ADVICE', ADVICE_IMPERATIVE\]/);
});
