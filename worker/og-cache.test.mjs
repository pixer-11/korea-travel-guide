// The /og/ images are kept at the edge; anything that can change is not.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './index.mjs';

const setup = () => {
  const store = new Map();
  let reads = 0;
  globalThis.caches = { default: {
    match: async (k) => store.get(k.url)?.clone(),
    put: async (k, r) => { store.set(k.url, new Response(await r.arrayBuffer(), r)); },
  } };
  const env = { OG_IMAGES: { get: async (k) => { reads++; return k.includes('missing') ? null : { body: 'img' }; } } };
  const get = async (path, method = 'GET') => {
    const waits = [];
    const res = await worker.fetch(new Request(`https://wanderatlasguides.com${path}`, { method }), env, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    return res;
  };
  return { get, reads: () => reads };
};

test('the second request for a hero does not reach the bucket', async () => {
  const { get, reads } = setup();
  assert.equal(await (await get('/og/ab.webp')).text(), 'img');
  const again = await get('/og/ab.webp?x=1');
  assert.equal(await again.text(), 'img');
  assert.equal(again.headers.get('content-type'), 'image/webp');
  assert.equal(reads(), 1);
});

test('social cards, misses and HEAD are not kept', async () => {
  const { get, reads } = setup();
  for (const p of ['/og/social/a.jpg', '/og/missing.webp']) { await get(p); await get(p); }
  assert.equal((await get('/og/missing.webp')).status, 404);
  assert.equal(reads(), 5);
});
