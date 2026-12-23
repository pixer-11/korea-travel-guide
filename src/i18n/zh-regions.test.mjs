// Every count of "countries" on this site has Hong Kong, Macau and Taiwan in it,
// and Chinese-language searchers are its largest audience. On 2026-12-24 the
// Chinese pages counted 33 国家 and told readers "香港是编辑Pixer亲身走过的国家".
// A Chinese count reads 国家和地区, and the traveled line only names the place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const files = [
  ...readdirSync(root + 'i18n').filter((f) => f.endsWith('.ts')).map((f) => 'i18n/' + f),
  ...readdirSync(root + 'components').filter((f) => f.endsWith('.astro')).map((f) => 'components/' + f),
];
// "{n} 个国家", "${c} 个国家", "{c}个国家": a number we fill in, then "countries".
const COUNT = /\}\s*个国家(?!和地区)/;

test('a Chinese count says 国家和地区', () => {
  const bad = [];
  for (const f of files) readFileSync(root + f, 'utf8').split('\n').forEach((line, i) => { if (COUNT.test(line)) bad.push(`${f}:${i + 1}`); });
  assert.deepEqual(bad, []);
  assert.ok(files.length > 60, 'the scan really read the strings and the screens');
});

test('the pattern catches the old wording and leaves the new one alone', () => {
  assert.match("statTotal: '{c}个国家的指南'", COUNT);
  assert.match('`${g} 篇指南 · ${c} 个国家 · 5 种语言`', COUNT);
  assert.doesNotMatch("statTotal: '{c}个国家和地区的指南'", COUNT);
  assert.doesNotMatch("'cont.countriesOne': '1 个国家'", COUNT, 'a continent with a single country has none of the three');
});

test('the traveled line names the place and never calls it a country', () => {
  const ui = readFileSync(root + 'i18n/ui.ts', 'utf8');
  const lines = [...ui.matchAll(/'(?:post\.editorTraveled|home\.monthly\.visited)': '([^']+)'/g)].map((m) => m[1]);
  assert.equal(lines.length, 10, 'two strings in five languages');
  for (const l of lines) {
    assert.match(l, /\{country\}/);
    assert.doesNotMatch(l, /country (?:our|that)|나라|国|país/i, l);
  }
});
