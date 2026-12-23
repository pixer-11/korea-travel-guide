// Country and city card covers (lib/repImage.ts, data/place-covers.json, 2026-12-24).
//   node --test src/lib/place-covers.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pickRepHeroUrl, placeCoverUrl } from './repImage.ts';
import { readFrontmatter } from '../../scripts/lib/frontmatter-edit.mjs';

const root = new URL('../../', import.meta.url);
const pins = JSON.parse(readFileSync(new URL('data/place-covers.json', root), 'utf8'));
const post = (id, category, name, reviews, extra = {}) => ({ id, data: { category, place: { name, userRatingsTotal: reviews }, heroImage: { url: `https://x/${id}.jpg` }, ...extra } });

test('the best-known sight wins, not the newest guide', () => {
  const list = [post('new', 'attraction', 'Net House', 40), post('icon', 'attraction', 'Tokyo Tower', 103055), post('bar', 'trendy', 'Bar', 999999)];
  assert.equal(pickRepHeroUrl(list), 'https://x/icon.jpg');
});

test('a zoo, a place of remembrance or a stock photo is the last resort, not the first', () => {
  const sight = post('fort', 'attraction', 'Old Fort', 5);
  for (const other of [post('zoo', 'attraction', 'City Zoo', 90000), post('war', 'attraction', 'War Remnants Museum', 90000),
    { ...post('stock', 'attraction', 'Beach', 90000), data: { ...post('stock', 'attraction', 'Beach', 90000).data, heroImage: { url: 'https://x/stock.jpg', license: 'unsplash' } } }]) {
    assert.equal(pickRepHeroUrl([other, sight]), 'https://x/fort.jpg', other.id);
    assert.equal(pickRepHeroUrl([other]), `https://x/${other.id}.jpg`, 'alone it still shows');
  }
});

test('a pinned cover beats the ranking, may live in a district, and falls back when its guide is gone', () => {
  const [name, slug] = Object.entries(pins.city).find(([n]) => n === 'Dubai');
  const own = [post('market', 'attraction', 'Waterfront Market', 90000)];
  assert.equal(placeCoverUrl('city', name, own, [...own, post(slug, 'attraction', 'Sky Views', 10)]), `https://x/${slug}.jpg`);
  assert.equal(placeCoverUrl('city', name, own, own), 'https://x/market.jpg');
  assert.equal(placeCoverUrl('city', 'Nowhere', [], []), '');
});

test('every pin that is still public is a real sight in that place', () => {
  // Districts whose sight stands for the whole city.
  const DISTRICT = { Dubai: 'Downtown Dubai', Macau: 'Macau Peninsula' };
  let alive = 0, total = 0;
  for (const [kind, key] of [['country', 'country'], ['city', 'region']]) {
    for (const [name, slug] of Object.entries(pins[kind])) {
      total++;
      const file = fileURLToPath(new URL(`src/content/posts/${slug}.md`, root));
      if (!existsSync(file)) continue; // the card falls back; the floor below catches a mass loss
      const d = readFrontmatter(readFileSync(file, 'utf8'));
      if (d.draft) continue;
      alive++;
      assert.equal(kind === 'city' ? (DISTRICT[name] ?? name) : name, d[key] ?? 'South Korea', `${slug} is not in ${name}`);
      assert.ok(['attraction', 'hidden-gem'].includes(d.category), `${slug} is a ${d.category}`);
      assert.ok(d.heroImage?.url && !d.heroImage.url.includes('placeholder') && d.heroImage.license !== 'unsplash', `${slug} has no photo of its own`);
    }
  }
  assert.ok(alive >= total * 0.9, `only ${alive} of ${total} pinned covers are still public`);
});
