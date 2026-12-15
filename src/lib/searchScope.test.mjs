// node --test src/lib/searchScope.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { scopeOf } from './searchScope.mjs';

const guideTokyo = { t: 'Tsukiji', s: 'Tokyo, Japan', k: 'Guide' };
const guideKyoto = { t: 'Kinkaku-ji', s: 'Kyoto, Japan', k: 'Guide' };
const guideSeoul = { t: 'Gyeongbokgung', s: 'Seoul, South Korea', k: 'Guide' };
const cityTokyo = { t: 'Tokyo', s: 'Japan', k: 'City' };
const cityKyoto = { t: 'Kyoto', s: 'Japan', k: 'City' };
const japan = { t: 'Japan', s: 'Asia', k: 'Country' };
const itinTokyo = { t: '3 days in Tokyo', s: 'Tokyo, Japan', k: 'Itinerary' };
const itinSingapore = { t: '3 days in Singapore', s: 'Singapore', k: 'Itinerary' };

test('on a region page: the region, then its country, then the world', () => {
  assert.equal(scopeOf(guideTokyo, 'Tokyo', 'Japan'), 0);
  assert.equal(scopeOf(cityTokyo, 'Tokyo', 'Japan'), 0);
  assert.equal(scopeOf(itinTokyo, 'Tokyo', 'Japan'), 0);
  assert.equal(scopeOf(guideKyoto, 'Tokyo', 'Japan'), 1);
  assert.equal(scopeOf(cityKyoto, 'Tokyo', 'Japan'), 1);
  assert.equal(scopeOf(japan, 'Tokyo', 'Japan'), 1);
  assert.equal(scopeOf(guideSeoul, 'Tokyo', 'Japan'), 2);
});

test('on a country page: everything in that country first', () => {
  assert.equal(scopeOf(guideTokyo, '', 'Japan'), 1);
  assert.equal(scopeOf(japan, '', 'Japan'), 1);
  assert.equal(scopeOf(guideSeoul, '', 'Japan'), 2);
});

test('a city-state whose itinerary names only the city', () => {
  assert.equal(scopeOf(itinSingapore, '', 'Singapore'), 1);
  assert.equal(scopeOf(itinSingapore, 'Singapore', 'Singapore'), 0);
});

test('no scope: every item is equal', () => {
  for (const i of [guideTokyo, cityTokyo, japan, guideSeoul]) assert.equal(scopeOf(i), 2);
});

test('a same-named city in another country is not this one', () => {
  // A city named like ours but listed under another country stays at 2.
  assert.equal(scopeOf({ t: 'Victoria', s: 'Canada', k: 'City' }, 'Victoria', 'Seychelles'), 2);
  assert.equal(scopeOf({ t: 'x', s: 'Victoria, Canada', k: 'Guide' }, 'Victoria', 'Seychelles'), 2);
});

// 2026-12-12: the box first hooked onto `[data-search]`, an attribute four other
// components already use for their own filters (essentials, checklist, topic
// tables, destination cards). Put on every page, its script grabbed those too
// and threw, and the twice-daily live check caught JS errors on /essentials/
// and the checklist. Its hook attribute must stay its own.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
test('the site search hook attribute is used by the search box alone', () => {
  // fileURLToPath, not .pathname: on Windows .pathname is /C:/..., which readdirSync reads as C:\\C:\\...
  const dir = fileURLToPath(new URL('../components/', import.meta.url));
  const users = readdirSync(dir).filter((f) => f.endsWith('.astro') && readFileSync(join(dir, f), 'utf8').includes('data-site-search'));
  assert.deepEqual(users, ['Search.astro']);
});
