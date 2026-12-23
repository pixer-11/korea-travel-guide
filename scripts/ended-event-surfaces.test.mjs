// 12-01 site audit, three things an ended or event guide told crawlers and readers:
//  · a finished recurring edition kept an Event node with EventScheduled;
//  · a hub of only noindexed ended one-offs was submitted in the sitemap;
//  · every event guide said its facts came from Google Places.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('the Event node is emitted only while the edition is ahead or running', () => {
  const s = read('../src/components/PostArticle.astro');
  // …and only when a day is actually known: a month-only event would state one the guide never gave (2026-12-24).
  assert.match(s, /if \(d\.category === 'event' && d\.eventStartDate && !isEventPast\(d\) && !isMonthOnlyEvent\(d\.eventStartDate, d\.eventEndDate, post\.body\)\) \{\s*const isoDay/);
});

test('hubs of only noindexed guides: out of the sitemap and noindex on the page, by the same rule', () => {
  const cfg = read('../astro.config.mjs');
  assert.match(cfg, /const NOINDEX_HUBS = noindexHubs\(NOINDEX_SLUGS\);/);
  assert.match(cfg, /&&\s*!\[\.\.\.NOINDEX_HUBS\]\.some\(\(hub\) => page\.endsWith\(hub\)\),/);
  assert.match(cfg, /live > 0 && live === off/);
  const hub = read('../src/components/RegionHub.astro');
  assert.match(hub, /const hubNoindex = posts\.length > 0 && posts\.every\(\(p: any\) => isNoindexedPost\(p\.data\)\);/);
  assert.match(hub, /<BaseLayout [^>]*noindex=\{hubNoindex\}>/);
});

test('event guides carry their own disclosure, in every language', () => {
  const ui = read('../src/i18n/ui.ts');
  assert.equal((ui.match(/'post\.disclosureBodyEvent':/g) || []).length, 5);
  assert.equal((ui.match(/'post\.disclosureBodyNoPlace':/g) || []).length, 5);
  assert.doesNotMatch(ui.match(/'post\.disclosureBodyEvent': '[^\n]*/)[0], /Google Places/);
  assert.match(read('../src/components/PostArticle.astro'), /t\(isEvent \? 'post\.disclosureBodyEvent' : p \? 'post\.disclosureBody' : 'post\.disclosureBodyNoPlace'\)/);
});
