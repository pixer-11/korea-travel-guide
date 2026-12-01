// 12-01: Arlington's hub (one guide, BTS at AT&T Stadium, Texas) was introduced
// as Arlington, Virginia. The intro prompt now carries what the hub's guides are
// about, and is told to use it only to identify the place.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('./gen-region-intros.mjs', import.meta.url), 'utf8');
test('the English intro prompt carries the hub anchors', () => {
  assert.match(src, /Write the intro fact-box for the travel hub page of \$\{region\}, \$\{country\}\. ` \+\s*anchorLine\(region\) \+/);
});
test('anchors come from each live post description (titles often omit the place)', () => {
  assert.ok(src.includes("const about = String(data.description || data.title || '').replace(/\\s+/g, ' ')"));
});
test('the intro is told to stay about the place, not the events', () => {
  assert.match(src, /do not mention these guides, events or dates/);
});
