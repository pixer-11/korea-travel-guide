// The city names in src/i18n/places.json were written once per city by a model that saw the
// name alone, and nobody compared them with the guides. On 2026-12-25, 309 of about 3,000
// cells named the city differently from its own guides: the hub, the breadcrumb and the card
// said one name, the article another, and a few cells named a different town altogether
// (Kep was 戈公, which is Koh Kong).
//
// So: for every city with public guides, the table's name must stand in at least one of its
// guides, in each of the four languages. A slip in one guide is not reported here; a table
// that no guide agrees with is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readFrontmatter } from './lib/frontmatter-edit.mjs';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const LANGS = ['ko', 'ja', 'es', 'zh'];

/** One name in the shapes prose gives it: 京都市 / 京都, San Juan / san-juan, 제주 / 제주도. */
const loose = (s) => String(s).toLowerCase().normalize('NFC').replace(/[·・\-\s／/（）()=‐－]/g, '');
const stem = (name) => loose(name).replace(/(島市|島|岛|섬|市|시|州|省|県|村|镇|鎮|주|国立公園|国家公园|국립공원)$/, '');

/** The cities whose name in the table stands in none of their guides: `[city, language, name]`. */
export function namesNoGuideUses(guidesOf, table, textOf) {
  const out = [];
  for (const [city, slugs] of guidesOf) for (const lang of LANGS) {
    const name = table[city]?.[lang];
    if (!name) continue; // place-names-coverage.test.mjs reports a missing one
    const key = stem(name);
    const texts = slugs.map((s) => () => textOf(lang, s)).filter(Boolean);
    let seen = 0, found = false;
    for (const get of texts) { const t = get(); if (t == null) continue; seen++; if (loose(t).includes(key)) { found = true; break; } }
    if (seen && !found) out.push([city, lang, name]);
  }
  return out;
}

test('every city is called in the table what its own guides call it', () => {
  const table = JSON.parse(readFileSync(at('../src/i18n/places.json'), 'utf8'));
  const dir = at('../src/content/posts/');
  const guidesOf = new Map();
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.md')) continue;
    const fm = readFrontmatter(readFileSync(`${dir}/${f}`, 'utf8'));
    if (!fm || fm.draft === true || !fm.region) continue;
    const list = guidesOf.get(fm.region);
    if (list) list.push(f.slice(0, -3)); else guidesOf.set(fm.region, [f.slice(0, -3)]);
  }
  assert.ok(guidesOf.size > 0, 'no guide was read');
  const textOf = (lang, slug) => {
    const p = at(`../src/content/i18n/${lang}/${slug}.md`);
    return existsSync(p) ? readFileSync(p, 'utf8') : null;
  };
  assert.deepEqual(namesNoGuideUses(guidesOf, table, textOf), [], 'correct the cell in src/i18n/places.json, or the guides if they are the ones that are wrong');
});

test('a table that names another town is caught, and one slip in one guide is not', () => {
  const guides = new Map([['Kep', ['kep-crab-market', 'kep-beach']]]);
  const text = { 'zh/kep-crab-market': '白马（Kep）的螃蟹市场', 'zh/kep-beach': '白马海滩', 'ko/kep-crab-market': '켑의 게 시장', 'ko/kep-beach': '껩 해변' };
  const textOf = (lang, slug) => text[`${lang}/${slug}`] ?? null;
  assert.deepEqual(namesNoGuideUses(guides, { Kep: { zh: '戈公', ko: '껩' } }, textOf), [['Kep', 'zh', '戈公']]);
  assert.deepEqual(namesNoGuideUses(guides, { Kep: { zh: '白马市', ko: '켑' } }, textOf), []);
});
