// og:image width/height only for the known 1200×630 fallback (12-01: a fixed
// 1200×630 was declared on every page, wrong for 75 of 76 sampled heroes).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/layouts/BaseLayout.astro', import.meta.url), 'utf8');

test('dimensions are emitted only when the default card is used', () => {
  assert.match(src, /const usesDefaultOg = !image;/);
  const tags = src.match(/<meta property="og:image:(?:width|height)"[^>]*>/g) || [];
  assert.equal(tags.length, 2);
  for (const t of tags) {
    const line = src.split(/\r?\n/).find((l) => l.includes(t));
    assert.match(line, /\{usesDefaultOg && <meta property="og:image:/, `unguarded: ${line}`);
  }
});

test('the default card really is 1200×630', () => {
  const buf = readFileSync(new URL('../public/og-default.jpg', import.meta.url));
  // JPEG SOF0/SOF2 marker carries height then width.
  for (let i = 2; i < buf.length - 9; i++) {
    if (buf[i] === 0xff && (buf[i + 1] === 0xc0 || buf[i + 1] === 0xc2)) {
      assert.deepEqual([buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)], [1200, 630]);
      return;
    }
  }
  assert.fail('no SOF marker in og-default.jpg');
});
