// The edge of a box you type in can be seen (2026-12-23). The header search drew its
// border at 1.34:1.
//   node --test src/lib/form-field-edges.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../', import.meta.url));
const css = readFileSync(join(SRC, 'styles/global.css'), 'utf8');

const lum = (hex) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
export const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const FAINT = /border:\s*[\d.]+px solid (?:var\(--line(?:-strong|-soft)?\)|#ddd3c2)/;
// One selector of a list: a field element, or a "…-search" box that wraps one.
const isField = (sel) => /(?:^|[\s>])(?:input|select|textarea)\b[^\s>]*$|-search$|-embed-code$|\.search-input$/.test(sel)
  && !/:(?:hover|focus|checked|disabled)|radio|checkbox/.test(sel);
/** Fields whose border uses a decorative line colour: in style rules and inline. */
export const faintFields = (text) => {
  const css = text.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)]
    .filter(([, , body]) => FAINT.test(body))
    .flatMap(([, sel]) => sel.split(',').map((s) => s.trim().split('\n').pop().trim()).filter(isField));
  const inline = [...css.matchAll(/<(input|select|textarea)\b[^>]*style="([^"]*)"/g)]
    .filter(([, , style]) => FAINT.test(style)).map(([, tag]) => `<${tag} style>`);
  return [...rules, ...inline];
};

function* files(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'content') yield* files(p); } else if (/\.(astro|css)$/.test(e.name)) yield p;
  }
}

test('the rule catches a faint field and leaves a card alone', () => {
  assert.deepEqual(faintFields('.a input { border: 1px solid var(--line); }'), ['.a input']);
  assert.deepEqual(faintFields('.x-search { border: 1px solid var(--line-strong); }'), ['.x-search']);
  assert.deepEqual(faintFields('input, button { border: 1px solid var(--line); }'), ['input']);
  assert.deepEqual(faintFields('<select id="p" style="border: 1px solid var(--line)">'), ['<select style>']);
  assert.deepEqual(faintFields('.research-card { border: 1px solid var(--line); }'), []);
  assert.deepEqual(faintFields('.a input { border: 1px solid var(--line-field); } .card { border: 1px solid var(--line); }'), []);
});

test('--line-field reads at 3:1 on every page background, light and dark', () => {
  const values = [...css.matchAll(/--line-field:\s*(#[0-9a-f]{6})/g)].map((m) => m[1]);
  assert.ok(values.length >= 2, 'one value for light and at least one for dark');
  const light = ['#ffffff', '#f7f3ec', '#efe4d3'];
  const dark = ['#14120f', '#1e1a15', '#262119'];
  for (const b of light) assert.ok(ratio(values[0], b) >= 3, `${values[0]} on ${b}`);
  for (const v of values.slice(1)) for (const b of dark) assert.ok(ratio(v, b) >= 3, `${v} on ${b}`);
});

test('no field on the site uses a decorative line for its edge', () => {
  let seen = 0;
  const bad = [];
  for (const f of files(SRC)) {
    seen++;
    for (const s of faintFields(readFileSync(f, 'utf8'))) bad.push(`${relative(SRC, f)}: ${s}`);
  }
  assert.ok(seen > 100, `only ${seen} files read`);
  assert.deepEqual(bad, []);
});
