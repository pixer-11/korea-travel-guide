import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildIgCaption, IG_HASHTAG_CAP } from './lib/ig-caption.mjs';

// Tests the real assembly. This file used to carry a hand-copied mirror of the
// code in threads-daily.mjs, so it could pass while the real one drifted.
const assemble = (raw, post, region, country) => buildIgCaption(raw, post.fm, region, country);
const tagsOf = (out) => out.split('\n').pop().split(' ');

const POST = { fm: { category: 'attraction', place: { name: 'Sacred Monkey Forest Sanctuary' } } };

test('08-22 failure shape — a lone "#" becomes real tags from the post record', () => {
  const out = assemble('Moss-covered temples and macaques who run the show.\n\n#', POST, 'Ubud', 'Indonesia');
  assert.match(out, /#SacredMonkeyForestSanctuary #Ubud #Indonesia #travelguide #travel$/);
  assert.ok(!/\n#\n/.test(out) && !/ #$/.test(out), 'no bare #');
});

test('writer tags come after the post-derived ones, deduped, ahead of the generic ones', () => {
  const out = assemble('Go early.\n\n#Ubud #BaliTravel #MonkeyForest', POST, 'Ubud', 'Indonesia');
  const tags = tagsOf(out);
  assert.equal(tags[0], '#SacredMonkeyForestSanctuary');
  assert.ok(tags.includes('#BaliTravel'), 'a specific writer tag beats generic #travel');
  assert.ok(!tags.includes('#travel') && !tags.includes('#wanderatlas'));
  assert.equal(tags.filter((t) => t.toLowerCase() === '#ubud').length, 1);
});

// 2026-12-11: Instagram allows 5 hashtags per post (Dec 2025); we sent up to 10.
test('never more than five hashtags, whatever the writer returns', () => {
  assert.equal(IG_HASHTAG_CAP, 5);
  const many = Array.from({ length: 12 }, (_, i) => `#Tag${i}`).join(' ');
  for (const fm of [POST.fm, { category: 'event' }, { category: 'restaurant', place: { name: 'X' } }]) {
    const out = buildIgCaption(`Body.\n\n${many}`, fm, 'Ubud', 'Indonesia');
    assert.ok(tagsOf(out).length <= 5, out);
  }
  // and a short list is not padded past what exists
  assert.deepEqual(tagsOf(buildIgCaption('Body.', { category: 'event' }, 'Ubud', 'Indonesia')), ['#Ubud', '#Indonesia', '#events', '#travel', '#wanderatlas']);
  assert.ok(!/#\w+ #\w+ #\w+ #\w+ #\w+ #\w+/.test(buildIgCaption(`Body #A1 #B2 #C3`, POST.fm, 'Ubud', 'Indonesia')));
});

test('tags inline in prose are lifted out of the sentence, not left as holes', () => {
  const out = assemble('Best at dawn #Ubud.\nBring water.', POST, 'Ubud', 'Indonesia');
  assert.ok(out.startsWith('Best at dawn'));
  assert.ok(!out.split('\n\n')[0].includes('#'));
});

test('accented place names become clean ASCII tags; an empty caption stays empty', () => {
  const p = { fm: { category: 'restaurant', place: { name: 'Café São João' } } };
  assert.match(assemble('Tiny counter, huge flavours.', p, 'Lisbon', 'Portugal'), /#CafeSaoJoao #Lisbon #Portugal #foodie/);
  assert.equal(assemble('', p, 'Lisbon', 'Portugal'), '');
});

test('threads-daily builds the caption with this function, not its own copy', () => {
  const src = readFileSync(new URL('./threads-daily.mjs', import.meta.url), 'utf8');
  assert.match(src, /buildIgCaption\(igCaptionRaw, post\.fm, region, country\)/);
  assert.ok(!/slice\(0, 10\)\.join/.test(src), 'the old ten-tag assembly is gone');
});
