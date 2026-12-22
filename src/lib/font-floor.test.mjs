// Nothing on a page is set smaller than 13px (2026-12-22). A quarter to three
// quarters of the text on the tool and hub pages was 10.6-13px; 365 sizes were
// raised to the floor in one go, and this keeps new ones from slipping under.
// The embeddable widget (its own small card on other people's sites) is out.
//   node --test src/lib/font-floor.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../', import.meta.url));
const SKIP = /[\\/](content|embed|widget)[\\/]/;
const FLOOR = 13;

/** Sizes in rem/px under the floor. em is relative and judged on the page. */
export const tooSmall = (css) =>
  [...css.matchAll(/font-size:\s*([\d.]+)(rem|px)/g)]
    .filter((m) => Number(m[1]) > 0 && Number(m[1]) * (m[2] === 'rem' ? 16 : 1) < FLOOR)
    .map((m) => m[0]);

function* files(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'content') yield* files(p); } else if (/\.(astro|css)$/.test(e.name)) yield p;
  }
}

test('the rule catches a small size and passes the floor', () => {
  assert.deepEqual(tooSmall('a{font-size:.72rem} b{font-size: 12px}'), ['font-size:.72rem', 'font-size: 12px']);
  assert.deepEqual(tooSmall('a{font-size:0.8125rem} b{font-size:13px} c{font-size:0}'), []);
});

test('no stylesheet or component goes under 13px', () => {
  let seen = 0;
  const bad = [];
  for (const f of files(SRC)) {
    if (SKIP.test(f)) continue;
    seen++;
    for (const s of tooSmall(readFileSync(f, 'utf8'))) bad.push(`${relative(SRC, f)}: ${s}`);
  }
  assert.ok(seen > 60, `only ${seen} files read`);
  assert.deepEqual(bad, []);
});
