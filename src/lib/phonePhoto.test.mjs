// node --test src/lib/phonePhoto.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { phonePhoto } from './phonePhoto.mjs';

test('only a mirrored photo has a phone copy', () => {
  assert.equal(phonePhoto('/og/7a4f51a6486eee7c.webp'), '/og/7a4f51a6486eee7c-p.webp');
  assert.equal(phonePhoto('7a4f51a6486eee7c.webp'), '7a4f51a6486eee7c-p.webp');
  for (const x of ['', null, undefined, '/og/7a4f51a6486eee7c-p.webp', '/og/social/x.jpg', '/og-default.jpg', 'https://upload.wikimedia.org/a/b.jpg']) assert.equal(phonePhoto(x), '');
});

test('every entry of the mirror table can be named', () => {
  const table = JSON.parse(readFileSync(fileURLToPath(new URL('../../data/og-mirror.json', import.meta.url)), 'utf8'));
  const own = Object.values(table).filter(Boolean);
  assert.ok(own.length > 4000);
  assert.deepEqual(own.filter((u) => !phonePhoto(u)), []);
});

// While a <source> matches, a new img.src is ignored: an img whose first error
// does not drop the <source> keeps showing the broken phone copy for ever.
test('a photo with a phone <source> drops it on its first error', () => {
  const DIR = fileURLToPath(new URL('../components/', import.meta.url));
  let seen = 0;
  for (const f of readdirSync(DIR).filter((x) => x.endsWith('.astro') && x !== 'PhoneSource.astro')) {
    const s = readFileSync(join(DIR, f), 'utf8');
    for (const m of s.matchAll(/<PhoneSource [^>]*\/>\s*<img[\s\S]*?\/>/g)) {
      seen++;
      assert.match(m[0], /onerror="if\(this\.previousElementSibling\)\{this\.previousElementSibling\.remove\(\)\}else /, f);
    }
    assert.equal((s.match(/<PhoneSource /g) ?? []).length, (s.match(/<picture class="lead-pic"><PhoneSource [^>]*\/><img/g) ?? []).length, f);
  }
  assert.ok(seen >= 4, `only ${seen} seen — the scan is blind`);
});
