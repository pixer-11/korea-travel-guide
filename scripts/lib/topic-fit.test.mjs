// lib/topic-fit: the listing has to be the kind of place the topic asked for.
//   node --test scripts/lib/topic-fit.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

process.env.GOOGLE_MAPS_API_KEY ||= 'test-key';
const { topicMismatch, TOPIC_KIND } = await import('./topic-fit.mjs');
const { searchPlaces } = await import('./places.mjs');
const { writerRequest } = await import('./writer.mjs');

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r/g, '');
const base = ['point_of_interest', 'establishment'];
const at = (name, primaryType, ...types) => ({ name, primaryType, types: [primaryType, ...types, ...base].filter(Boolean) });

test('the pins that were written up as something else are refused', () => {
  assert.match(topicMismatch('local market', at('Central Market Hội An', 'gift_shop', 'store')), /gift shop, not a local market/);
  assert.match(topicMismatch('local market', at('Fethiye market', 'grocery_store', 'food_store', 'store')), /grocery store/);
  assert.match(topicMismatch('park', at('borjomi-park', 'guest_house', 'lodging')), /guest house, not a park/);
  assert.match(topicMismatch('viewpoint', at('City view', 'observation_deck', 'tourist_attraction')), /no name of its own/);
  assert.match(topicMismatch('night view', { name: 'Viewpoint' }), /no name of its own/);
});

test('real markets with plain names pass', () => {
  for (const p of [
    at('Central Market', 'market'), at('Da Lat Market', 'market', 'tourist_attraction'), at('Old Market', 'tourist_attraction', 'market'),
    at('Stanley Market', 'clothing_store', 'market', 'store'), at('Grand Bazaar', 'shopping_mall'), at('Phuket Weekend Market', 'flea_market'),
    { name: 'Warorot Market' }, { name: 'Bogyoke Market', types: base },
  ]) assert.equal(topicMismatch('local market', p), null, p.name);
});

test('sights with plain names, and sights you can also sleep or shop in, pass', () => {
  for (const [topic, p] of [
    ['park', at('Central Park', 'park')], ['park', at('Nara Park', 'park', 'tourist_attraction')], ['park', at('Lake campsite', 'campground', 'park')],
    ['viewpoint', at('Tokyo Tower', 'tourist_attraction', 'observation_deck')], ['viewpoint', at('Harbor View Park', 'park')],
    ['viewpoint', at('Mirador de San Nicolás', 'observation_deck')], ['viewpoint', at('Belvedere San Martino', 'scenic_spot')],
    ['old quarter', at('Phuket Old Town', 'historical_landmark')], ['historic site', at('Parador de Granada', 'hotel', 'historical_landmark', 'lodging')],
    ['top attraction', at('The Dubai Mall', 'shopping_mall')], ['night view', at('Sky Bar', 'cocktail_bar', 'bar')], ['museum', { name: 'National Gallery' }],
    ['waterfront', at('Dark Sky Project', 'tour_agency', 'tourist_attraction')],
  ]) assert.equal(topicMismatch(topic, p), null, p.name);
});

test('food, shops and hand-picked targets are left alone', () => {
  assert.equal(topicMismatch('breakfast', at('Hotel Café', 'hotel', 'cafe')), null);
  assert.equal(topicMismatch('bookshop', at('Category Is Books', 'book_store', 'store')), null);
  assert.equal(topicMismatch('Gukje Market', at('Gukje Market', 'store')), null);
  assert.equal(topicMismatch(undefined, at('X', 'hotel')), null);
});

test('every topic the publisher searches for has a kind here', () => {
  const src = read('../generate.mjs');
  const list = src.slice(src.indexOf('const TOPIC_TEMPLATES = ['), src.indexOf('\n];', src.indexOf('const TOPIC_TEMPLATES = [')));
  const topics = [...list.matchAll(/topic: '([^']+)'/g)].map((m) => m[1]);
  assert.ok(topics.length >= 24, `read ${topics.length} topics`);
  assert.deepEqual(topics.filter((t) => !TOPIC_KIND[t]), []);
  assert.deepEqual(Object.keys(TOPIC_KIND).filter((t) => !topics.includes(t)), []);
});

test('the search asks Google for the type, and the publisher holds it against the topic before anything is paid for', async () => {
  const real = globalThis.fetch;
  let mask;
  globalThis.fetch = async (_url, init) => {
    mask = init.headers['X-Goog-FieldMask'];
    return new Response(JSON.stringify({ places: [{ id: 'p', displayName: { text: 'Central Market Hội An' }, primaryType: 'gift_shop', types: ['gift_shop', 'store'] }] }), { status: 200 });
  };
  try {
    const [p] = await searchPlaces('traditional market worth visiting in Hoi An Vietnam');
    assert.match(mask, /places\.primaryType/);
    assert.match(mask, /places\.types/);
    assert.match(topicMismatch('local market', p) ?? '', /gift shop/);
  } finally { globalThis.fetch = real; }
  const src = read('../generate.mjs');
  const gate = src.indexOf('topicMismatch(target.topic, cand)');
  assert.ok(gate > src.indexOf('for (const cand of results) {'), 'the gate is inside the candidate loop');
  assert.ok(gate < src.indexOf('let h = await resolveHero({'), 'and before the photo search');
});

test('the writer is told what the type means', () => {
  const asked = JSON.stringify(writerRequest({ title: 'Central Market', region: 'Hoi An', country: 'Vietnam', category: 'hidden-gem', facts: { localSignals: { venueType: 'Gift shop' } } }));
  assert.match(asked, /localSignals\.venueType, when present, is what the map calls this pin/);
});
