// What a first visit shows before the web fonts land must not move when they do.
// Twice the home page's first screen jumped: 2026-12-22 (the stand-in faces were too
// wide) and 2026-12-26 (the headline's width was said in ch, the width of "0" in
// whichever slice of the font had arrived, so the limit itself changed mid-load).
//   node --test src/lib/stand-in-fonts.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../', import.meta.url));

/** Headings, and the home page's first screen, limited in ch. */
export const chLimited = (css) =>
  [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{};]+)\{([^{}]*)\}/g)]
    .filter(([, sel, body]) => /max-width:\s*[\d.]+ch\b/.test(body)
      && (/(^|[\s>,(])h[1-3](?![\w-])/.test(sel) || /\.(cover|hv3-(copy|tag|card|panel|label))/.test(sel)))
    .map(([, sel]) => sel.trim().replace(/\s+/g, ' '));

function* files(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'content') yield* files(p); } else if (/\.(astro|css)$/.test(e.name)) yield p;
  }
}

test('the rule finds a headline limited in ch and leaves a paragraph alone', () => {
  assert.deepEqual(chLimited('.a h1 { color: red; max-width: 12ch; } .b p { max-width: 60ch }'), ['.a h1']);
  assert.deepEqual(chLimited(".cover-dek { max-width: 50ch; } /* h1 { max-width: 9ch } */ h2{max-width:20em}"), ['.cover-dek']);
  assert.deepEqual(chLimited('.th1-x { max-width: 9ch } .h1-phrase { max-width: 9ch }'), []);
});

test('no headline is limited in ch', () => {
  let seen = 0;
  const bad = [];
  for (const f of files(SRC)) {
    seen++;
    for (const s of chLimited(readFileSync(f, 'utf8'))) bad.push(`${relative(SRC, f)}: ${s}`);
  }
  assert.ok(seen > 40, `only ${seen} files read`);
  assert.deepEqual(bad, []);
});

test('the Latin stand-ins come in a plain and a bold cut', () => {
  const css = readFileSync(join(SRC, 'styles/global.css'), 'utf8');
  for (const name of ['Fraunces', 'Inter']) {
    const cuts = [...css.matchAll(new RegExp(`@font-face \\{ font-family: '${name} Stand-in';[^}]*font-weight: (\\d+) (\\d+)`, 'g'))].map((m) => `${m[1]}-${m[2]}`).sort();
    assert.deepEqual(cuts, ['100-599', '600-900'], name);
  }
});

// "Nhă´ng Nướng" on Japanese pages, one letter in Times on Korean and Chinese ones
// (2026-12-26): their faces lack these letters, or claim them and set the accent aside.
test('letters the CJK faces lack come from a Latin face, and only those', () => {
  const css = readFileSync(join(SRC, 'styles/global.css'), 'utf8');
  const covers = (family) => {
    const faces = [...css.matchAll(new RegExp(`@font-face \\{ font-family: '${family}';[^}]*unicode-range: ([^;]+);`, 'g'))].map((m) => m[1]);
    assert.ok(faces.length > 0, `${family} is gone`);
    assert.equal(new Set(faces).size, 1, `${family}: every cut names the same letters`);
    const ranges = faces[0].split(',').map((r) => r.trim().replace('U+', '').split('-').map((h) => parseInt(h, 16)));
    return (c) => ranges.some(([a, b = a]) => c.codePointAt(0) >= a && c.codePointAt(0) <= b);
  };
  const stack = (lang, token) => css.slice(css.indexOf(`html[lang^='${lang}'] {`)).match(new RegExp(`--font-${token}: ([^;]+);`))[1].split(',').map((f) => f.trim().replace(/'/g, ''));
  const sans = covers('Far Latin'), serif = covers('Far Latin Serif');
  for (const c of 'ắềởẵộĐơưşğıİłřōē') assert.ok(sans(c), c);
  for (const c of 'şğıİłřŌēū') assert.ok(serif(c), c);
  for (const c of 'aZ0 é·の가中') assert.ok(!sans(c) && !serif(c), c);
  for (const c of 'ắềởĐđơưă') assert.ok(!serif(c), `${c}: Noto Serif draws it well`);
  assert.deepEqual(stack('ko', 'body').slice(0, 3), ['Pretendard Variable', 'Pretendard', 'Far Latin']);
  assert.deepEqual(stack('ja', 'body').slice(0, 2), ['Narrow Degree', 'Far Latin']);
  assert.equal(stack('zh', 'body')[0], 'Far Latin');
  for (const l of ['ja', 'zh']) assert.equal(stack(l, 'display')[0], 'Far Latin Serif');
});
