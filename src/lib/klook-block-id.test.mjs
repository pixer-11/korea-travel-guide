// node --test src/lib/klook-block-id.test.mjs
//
// Every /go/klook link names the block it sits in (&sub_id=). Six tours links
// did not, so the partner report could not tell the phone bar from the sidebar
// (2026-12-23). The page is added by the worker (joinSubId).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('..', import.meta.url));
const walk = (d) => readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  if (statSync(p).isDirectory()) return f === 'content' ? [] : walk(p);
  return /\.(astro|mjs|ts)$/.test(f) && !/\.test\./.test(f) ? [p] : [];
});
/** The /go/klook links on a line that carry no block id. */
const bare = (line) => (line.match(/\/go\/klook\?to=/g) ?? []).length - (line.match(/&sub_id=/g) ?? []).length > 0;

test('every tours link names its block', () => {
  let links = 0;
  const bad = [];
  for (const f of walk(SRC)) readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
    if (!line.includes('/go/klook?to=') || /^\s*(\/\/|\*)/.test(line)) return;
    links++;
    if (bare(line)) bad.push(`${f}:${i + 1}`);
  });
  assert.ok(links >= 10, `only ${links} links seen — the scan is blind`);
  assert.deepEqual(bad, []);
});

test('the scan does catch a bare link', () => {
  assert.equal(bare('`/go/klook?to=${encodeURIComponent(x)}`'), true);
  assert.equal(bare('`/go/klook?to=${encodeURIComponent(x)}&sub_id=sticky_bar`'), false);
});
