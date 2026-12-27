import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLOSED_HOLD, holdAsClosed } from './closed-hold.mjs';
import { readFrontmatter } from './frontmatter-edit.mjs';

const guide = (extra = '', status = 'OPERATIONAL') => `---
title: "The Dome: Belfast Travel Guide"
country: United Kingdom
region: Belfast
${extra}place:
  id: ChIJexample
  name: The Dome
  rating: 4.5
  businessStatus: ${status}
---

## A glass roof over the city

You can write draft: true in a sentence and nothing happens.
`;

test('a closed venue goes down with its reason and the status it was closed on', () => {
  const next = holdAsClosed(guide(), 'CLOSED_TEMPORARILY');
  const d = readFrontmatter(next);
  assert.equal(d.draft, true);
  assert.equal(d.heldReason, CLOSED_HOLD);
  assert.equal(d.place.businessStatus, 'CLOSED_TEMPORARILY');
  assert.equal(d.place.id, 'ChIJexample');
  assert.equal(d.place.rating, 4.5);
  assert.ok(next.endsWith('You can write draft: true in a sentence and nothing happens.\n'));
});

test('a draft that was waiting for a photo learns that its venue is closed', () => {
  const d = readFrontmatter(holdAsClosed(guide('draft: true\n'), 'CLOSED_PERMANENTLY'));
  assert.equal(d.heldReason, CLOSED_HOLD);
  assert.equal(d.place.businessStatus, 'CLOSED_PERMANENTLY');
});

test('another hold stays beside the new one, and is not written twice', () => {
  const once = holdAsClosed(guide('draft: true\nheldReason: hours\n'), 'CLOSED_TEMPORARILY');
  assert.equal(readFrontmatter(once).heldReason, 'hours+closed');
  assert.equal(readFrontmatter(holdAsClosed(once, 'CLOSED_PERMANENTLY')).heldReason, 'hours+closed');
});

test('a decision keeps the reason it was written with', () => {
  const d = readFrontmatter(holdAsClosed(guide("draft: true\nheldReason: duplicate\nheldFinal: 'same bar as belfast-bittles-bar'\n"), 'CLOSED_TEMPORARILY'));
  assert.equal(d.heldReason, 'duplicate');
  assert.equal(d.place.businessStatus, 'CLOSED_TEMPORARILY');
});

test('an open venue, or a file with no place block, is refused', () => {
  assert.throws(() => holdAsClosed(guide(), 'OPERATIONAL'));
  assert.throws(() => holdAsClosed(guide(), undefined));
  assert.throws(() => holdAsClosed('---\ntitle: A park\n---\nText\n', 'CLOSED_TEMPORARILY'));
});

// The point of writing both: the nightly patrol keeps the guide down while the
// file says closed, and lets it go once refresh.mjs has read OPERATIONAL again.
test('the re-check holds it while it is closed and clears it when it reopens', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'closed-hold-'));
  mkdirSync(join(cwd, 'src/content/posts'), { recursive: true });
  const file = join(cwd, 'src/content/posts/belfast-the-dome.md');
  const audit = () => {
    const script = fileURLToPath(new URL('../audit-closed-venues.mjs', import.meta.url));
    try { return execFileSync(process.execPath, [script, '--drafts'], { cwd, encoding: 'utf8' }); }
    catch (e) { return String(e.stdout); }
  };
  writeFileSync(file, holdAsClosed(guide(), 'CLOSED_TEMPORARILY'));
  assert.match(audit(), /^NON-OPERATIONAL-VENUE:\s*belfast-the-dome\.md/m);
  writeFileSync(file, readFileSync(file, 'utf8').replace('businessStatus: CLOSED_TEMPORARILY', 'businessStatus: OPERATIONAL'));
  assert.doesNotMatch(audit(), /belfast-the-dome/);
});

// Both jobs that take a closed venue down on their own must say why.
test('no job drafts a closed venue without the reason', () => {
  const src = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  assert.match(src('backfill-place-details.mjs'), /writeFile\(p, holdAsClosed\(t, raw\.businessStatus\)/);
  assert.match(src('refresh.mjs'), /parsed\.data\.draft = true; \/\/ auto-unpublish closed venues\s+parsed\.data\.heldReason = CLOSED_HOLD;/);
});
