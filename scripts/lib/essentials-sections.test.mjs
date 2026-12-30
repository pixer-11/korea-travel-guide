import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { splitSections, carryExtraSections, datedSentences, keepQuotedSection, requiredOnly } from './essentials-sections.mjs';

const guide = (extra = '') => [
  '**Quick answer:** Short.',
  '## Visa & entry\n\nVisa text.',
  '## Getting around\n\nTransit text.',
  extra,
  '## Money & costs\n\nMoney text.',
  '## Best time to visit\n\nSeason text.',
  '## Emergencies & safety\n\nCall 112.',
  '## Official sources\n\n- [Gov](https://gov.example)',
].filter(Boolean).join('\n\n');

const LUGGAGE = '## Luggage storage\n\nLockers cost ¥400.\n\nSources:\n- [Lockers](https://lockers.example)';

test('a rewrite keeps a section this script does not write, in the place it held', () => {
  const out = carryExtraSections(guide(LUGGAGE), guide().replace('Transit text.', 'New transit text.'));
  const heads = splitSections(out).map((s) => s.h);
  assert.deepEqual(heads, ['', '## Visa & entry', '## Getting around', '## Luggage storage', '## Money & costs', '## Best time to visit', '## Emergencies & safety', '## Official sources']);
  assert.ok(out.includes('Lockers cost ¥400.') && out.includes('New transit text.'));
});

test('nothing to carry leaves the new guide exactly as written', () => {
  const fresh = guide().replace('Visa text.', 'Updated visa text.');
  assert.equal(carryExtraSections(guide(), fresh), fresh);
});

test('a same-named section the model wrote is replaced by the checked one, not duplicated', () => {
  const out = carryExtraSections(guide(LUGGAGE), guide('## Luggage storage\n\nLockers cost ¥999.'));
  assert.equal(out.split('## Luggage storage').length, 2);
  assert.ok(out.includes('¥400') && !out.includes('¥999'));
});

test('if the heading it sat before is gone, the section lands before the sources', () => {
  const noMoney = guide().replace('## Money & costs\n\nMoney text.\n\n', '');
  const heads = splitSections(carryExtraSections(guide(LUGGAGE), noMoney)).map((s) => s.h);
  assert.equal(heads.at(-2), '## Luggage storage');
  assert.equal(heads.at(-1), '## Official sources');
});

test('a quoted section keeps its sentences through a rewrite, and only that section', () => {
  const H = '## Best time to visit';
  const old = guide().replace('Season text.', 'Dry in the south from\nNovember to February. Hot in May.');
  const quotes = ['Dry in the south from November to February'];
  const reworded = guide().replace('Season text.', 'Go south Nov-Feb.').replace('Visa text.', 'Updated visa text.');
  const out = keepQuotedSection(old, reworded, H, quotes);
  assert.ok(out.includes('November to February') && !out.includes('Nov-Feb') && out.includes('Updated visa text.'));
  assert.deepEqual(splitSections(out).map((s) => s.h), splitSections(reworded).map((s) => s.h));
  // The sentences survived: the new text stands, whatever else it says.
  const updated = guide().replace('Season text.', 'Dry in the south from November to February. Cooler of late.');
  assert.equal(keepQuotedSection(old, updated, H, quotes), updated);
  // The old guide does not hold them either: nothing to go back to.
  assert.equal(keepQuotedSection(guide(), reworded, H, quotes), reworded);
  assert.match(readFileSync(new URL('../build-essentials.mjs', import.meta.url), 'utf8'), /keepQuotedSection\(oldBody, body, '## Best time to visit', quotes\)/);
});

test('the model is shown only the sections it writes', () => {
  const base = requiredOnly(guide(LUGGAGE));
  assert.ok(!base.includes('Luggage') && base.includes('**Quick answer:**') && base.includes('## Official sources'));
});

test('a rule that runs out soon, or was left open on an old date, is picked out for checking first', () => {
  const body = guide().replace('Visa text.', [
    'The waiver runs until December 31, 2026.',
    'As of October 11, 2026, no extension had been announced.',
    'The 34-country exemption covers tourism through the end of 2026.',
    'Another waiver runs through 31 December 2028.',
    'The e-Arrival Card has been mandatory since 1 January 2026.',
    'Stays of up to 90 days are common.',
  ].join(' '));
  assert.deepEqual(datedSentences(body, new Date('2026-12-02T03:00:00Z')), [
    'The waiver runs until December 31, 2026.',
    'As of October 11, 2026, no extension had been announced.',
    'The 34-country exemption covers tourism through the end of 2026.',
  ]);
  // Too far ahead to have been decided, and long gone: neither is worth a search.
  assert.deepEqual(datedSentences(body, new Date('2026-06-01T00:00:00Z')), []);
  assert.deepEqual(datedSentences(body, new Date('2029-01-02T00:00:00Z')), ['Another waiver runs through 31 December 2028.']);
});
