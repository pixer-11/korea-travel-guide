// The weekly question "does Wikimedia still have this photo", and what follows from the answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { askCommons } from './commons-gone.mjs';
import { takeHeroOff } from './take-hero-off.mjs';
import { readFrontmatter } from './frontmatter-edit.mjs';
import { pinDrift } from './hero-pins.mjs';

const json = (body, ok = true) => ({ ok, status: ok ? 200 : 429, json: async () => body });

test('deleted, renamed and untouched photos are told apart, in the names we gave', async () => {
  const seen = [];
  const get = async (url, init) => {
    seen.push(new URLSearchParams(init.body).get('titles'));
    return json({ query: {
      normalized: [{ from: 'File:Musée_Thomas_Dobrée_Nantes.jpg', to: 'File:Musée Thomas Dobrée Nantes.jpg' }, { from: 'File:Shifen_Old_Street.jpg', to: 'File:Shifen Old Street.jpg' }],
      redirects: [{ from: 'File:Cusco-Cathedral.jpg', to: 'File:Cusco Compañía de Jesús.jpg' }],
      pages: [{ title: 'File:Musée Thomas Dobrée Nantes.jpg', missing: true }, { title: 'File:Cusco Compañía de Jesús.jpg', pageid: 7 }, { title: 'File:Shifen Old Street.jpg', pageid: 8 }],
    } });
  };
  const out = await askCommons(['Musée_Thomas_Dobrée_Nantes.jpg', 'Cusco-Cathedral.jpg', 'Shifen_Old_Street.jpg'], { get, pauseMs: 0 });
  assert.deepEqual(out, { gone: ['Musée_Thomas_Dobrée_Nantes.jpg'], renamed: [['Cusco-Cathedral.jpg', 'Cusco Compañía de Jesús.jpg']], unasked: [] });
  assert.equal(seen.length, 1);
});

test('no answer is not "deleted": throttled, broken off, refused inside a 200, or left out of the reply', async () => {
  const names = ['A.jpg', 'B.jpg'];
  for (const get of [
    async () => json({}, false),
    async () => { throw new TypeError('fetch failed'); },
    async () => json({ error: { code: 'maxlag' } }),
    async () => json({ query: { pages: [{ title: 'File:C.jpg', missing: true }] } }),
  ]) assert.deepEqual(await askCommons(names, { get, pauseMs: 0 }), { gone: [], renamed: [], unasked: names });
});

test('one lost call does not take the others with it', async () => {
  let n = 0;
  const get = async (url, init) => {
    if (++n === 1) return json({}, false);
    return json({ query: { pages: new URLSearchParams(init.body).get('titles').split('|').map((title) => ({ title, missing: true })) } });
  };
  assert.deepEqual(await askCommons(['1.jpg', '2.jpg', '3.jpg'], { get, pauseMs: 0, size: 2 }), { gone: ['3.jpg'], renamed: [], unasked: ['1.jpg', '2.jpg'] });
});

test('out of time: the rest is "not asked", and the job after it still gets its turn', async () => {
  let calls = 0;
  const get = async () => { calls++; return json({ query: { pages: [] } }); };
  assert.deepEqual(await askCommons(['A.jpg', 'B.jpg'], { get, pauseMs: 0, withinMs: -1 }), { gone: [], renamed: [], unasked: ['A.jpg', 'B.jpg'] });
  assert.equal(calls, 0);
});

test('a cover taken off stays off: the pin that would bring it back goes too', async () => {
  const root = mkdtempSync(join(tmpdir(), 'wa-hero-')).replace(/\\/g, '/') + '/';
  try {
    mkdirSync(`${root}src/content/posts`, { recursive: true }); mkdirSync(`${root}data`);
    const url = 'https://upload.wikimedia.org/wikipedia/commons/thumb/1/1b/Park.jpg/1920px-Park.jpg';
    const hero = (u) => `---\ntitle: Park\ncategory: attraction\nheroImage:\n  url: ${u}\n  credit: x\ndraft: false\n---\nText\n`;
    writeFileSync(`${root}src/content/posts/park.md`, hero(url));
    writeFileSync(`${root}src/content/posts/other.md`, hero('https://upload.wikimedia.org/wikipedia/commons/2/22/Other.jpg'));
    // pinned at another width: the same picture all the same
    writeFileSync(`${root}data/hero-pins.json`, JSON.stringify({ park: { url: 'https://upload.wikimedia.org/wikipedia/commons/1/1b/Park.jpg' }, other: { url: 'https://upload.wikimedia.org/wikipedia/commons/9/99/Chosen.jpg' } }));
    const verdicts = [];
    const record = async (...a) => { verdicts.push(a); };
    assert.equal(await takeHeroOff('park', 'deleted', { root, record }), url);
    assert.deepEqual(verdicts, [['park', url, 'MISMATCH', 'deleted']]);
    const fm = readFrontmatter(readFileSync(`${root}src/content/posts/park.md`, 'utf8'));
    assert.equal(fm.heroImage, undefined);
    assert.equal(fm.photoless, true);
    const pins = () => JSON.parse(readFileSync(`${root}data/hero-pins.json`, 'utf8'));
    assert.equal(pinDrift(pins(), 'park', undefined), false, 'reassert-hero-pins must have nothing to restore');
    // renamed, so not refused; and a pin on a DIFFERENT picture is somebody's decision and stays
    await takeHeroOff('other', null, { root, record });
    assert.equal(verdicts.length, 1);
    assert.ok(pins().other);
    assert.equal(await takeHeroOff('park', 'again', { root, record }), null);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('the weekly job asks before it refills, and commits everything the answer changes', () => {
  const y = readFileSync(new URL('../../.github/workflows/gallery-patrol.yml', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const ask = y.indexOf('node scripts/drop-gone-photos.mjs'), fill = y.indexOf('node scripts/backfill-gallery.mjs\n'), add = y.indexOf('git add src/content/posts');
  assert.ok(ask > 0 && ask < fill && fill < add, 'order: take off, refill, commit');
  const line = y.slice(add, y.indexOf('\n', add));
  for (const f of ['visual-audit', 'hero-pins', 'event-hero-identity-reviewed', 'performer-category-heroes', 'region-covers']) assert.ok(line.includes(`data/${f}.json`), `${f}.json is written by the job and must be committed by it`);
});
