// Two habits that made every page look machine-made, taken out on 2026-12-23 and
// kept out here: small spaced-out capitals as labels, and a coloured bar down one
// side (or across the top) of a box.
//   node --test src/lib/generated-look.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../', import.meta.url));

export const tells = (text) => {
  const css = text.replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  for (const [, sel, body] of css.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    const name = sel.trim().split('\n').pop().trim();
    if (/text-transform:\s*uppercase/.test(body) && !name.includes('::first-letter')) out.push(`capitals: ${name}`);
    if (/::(?:before|after)/.test(name) && /position:\s*absolute/.test(body) && /(?:height|width):\s*[2-6]px/.test(body) && /inset:\s*0 0 auto 0|inset:\s*0 auto 0 0/.test(body)) out.push(`bar: ${name}`);
    if (/border-(?:left|top|right|inline-start):\s*(?:[2-9]|\d\d)px solid (?!transparent)/.test(body)) out.push(`bar: ${name}`);
  }
  return out;
};

function* files(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'content') yield* files(p); } else if (/\.(astro|css)$/.test(e.name)) yield p;
  }
}

test('the rule catches both habits and leaves ordinary lines alone', () => {
  assert.deepEqual(tells('.a { text-transform: uppercase; }'), ['capitals: .a']);
  assert.deepEqual(tells('.b { border-left: 3px solid red; }'), ['bar: .b']);
  assert.deepEqual(tells(".x::before { content: ''; position: absolute; inset: 0 0 auto 0; height: 4px; background: var(--tone); }"), ['bar: .x::before']);
  assert.deepEqual(tells('.c { border-top: 1px solid var(--line); } .d::first-letter { text-transform: uppercase; } .e { border: 2px solid red; }'), []);
});

test('no page uses spaced capitals or a coloured bar', () => {
  let seen = 0;
  const bad = [];
  for (const f of files(SRC)) {
    seen++;
    for (const s of tells(readFileSync(f, 'utf8'))) bad.push(`${relative(SRC, f)}: ${s}`);
  }
  assert.ok(seen > 100, `only ${seen} files read`);
  assert.deepEqual(bad, []);
});
