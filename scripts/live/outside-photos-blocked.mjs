// A reader whose network cannot reach the photo hosts sees no empty box (2026-12-24).
//
// Mainland China is a third of our search readers, and upload.wikimedia.org and
// services.arcgisonline.com are blocked there outright: 1,684 guides showed them
// a blank frame in the middle of the article, and every guide with a map a grey
// square. A block either refuses at once or never answers, so both are played
// here: every image request that leaves our own host is refused, then left hanging.
// On a few guides our own copies are missing as well.
// What may not load must not hold a place on the page.
// Run: node scripts/live/outside-photos-blocked.mjs [base]
import fs from 'node:fs';
import path from 'node:path';
import { launch, BASE, ROOT, verdict } from './lib.mjs';

const HOST = new URL(BASE).host;
// On a local address the mirror (/og/) lives in the bucket behind the real site.
const LOCAL = /^(localhost|127\.)/.test(HOST);
const SITE = 'https://wanderatlasguides.com';

// Pages of every kind that carries photos or a map; the guides rotate by day.
const day = Math.floor(Date.now() / 86_400_000);
const dir = path.join(ROOT, 'src', 'content', 'posts');
const live = fs.readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => ({ id: f.slice(0, -3), raw: fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n---/)[0] })).filter((p) => !/^draft:\s*true/m.test(p.raw));
const pick = (list, n) => Array.from({ length: Math.min(n, list.length) }, (_, i) => list[(day * 13 + i * 97) % list.length].id);
const gallery = (p) => p.raw.match(/^gallery:[\s\S]*/m)?.[0] ?? '';
const wiki = live.filter((p) => /upload\.wikimedia\.org/.test(gallery(p)));
const four = live.filter((p) => /4sqi\.net/.test(gallery(p)));
const mapped = live.filter((p) => /^category:\s*event/m.test(p.raw) && /^\s+lat:/m.test(p.raw));
const PATHS = [
  ...pick(wiki, 5).map((id) => `zh/posts/${id}`), ...pick(four, 3).map((id) => `ja/posts/${id}`), ...pick(mapped, 2).map((id) => `zh/posts/${id}`),
  'zh', 'zh/destinations', 'zh/destinations/japan', 'zh/regions/hong-kong', 'zh/regions/beijing', 'zh/events', 'zh/events/china', 'zh/itinerary', 'zh/itinerary/tokyo-3-days',
  'zh/essentials/japan', 'zh/tools/when-to-go', 'zh/tools/when-to-go/japan', 'zh/continents/europe', 'zh/newsletter',
];

/** Runs in the page: boxes an outside photo was meant to fill and did not. goTo: stop at the first one. */
function holes(goTo) {
  const out = [];
  for (const img of document.querySelectorAll('img')) {
    if (img.complete && img.naturalWidth > 0) continue;
    // Our own photos are lazy: the ones not scrolled to yet are not holes.
    const host = (() => { try { return new URL(img.currentSrc || img.src, location.href).host; } catch { return ''; } })();
    if (host === location.host) continue;
    const box = img.getBoundingClientRect();
    // Given up on (lib/absentPhotos) but still holding a large place. A hub's hero
    // has its own ground under the headline and may.
    if (img.style.visibility === 'hidden') { if (box.width < 200 || box.height < 120 || img.closest('.page-hero')) continue; }
    else if (!img.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
    if (box.width < 48 || box.height < 48) continue;
    // Off the page's own width (a wall that runs off both sides) nobody can see it.
    if (box.right < 0 || box.left > innerWidth) continue;
    if (goTo) { img.scrollIntoView({ block: 'center' }); return true; }
    out.push(`${String(img.closest('[class]')?.className ?? '').split(' ')[0] || img.className} ${Math.round(box.width)}×${Math.round(box.height)} ${host}`);
  }
  return goTo ? false : out;
}

const b = await launch();
const fails = [];
const blocked = { refused: 0, 'no answer': 0, 'no copy': 0, 'map tile': 0 };
let pages = 0;
const jobs = [...PATHS.flatMap((p) => [['refused', p], ['no answer', p]]), ...pick(wiki, 2).map((id) => ['no copy', `zh/posts/${id}`])];
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let job; (job = jobs.shift());) {
    const [mode, p] = job;
    // The map tile beside a guide shows from 1100px wide and 901px tall (post-layout.css).
    const pg = await b.newPage({ viewport: mode === 'refused' ? { width: 390, height: 844 } : { width: 1280, height: 1000 } });
    try {
      // The dev server reloads the page whenever a data file is saved; not in the middle of this.
      if (LOCAL) await pg.routeWebSocket(/./, () => {});
      await pg.route((u) => u.host !== HOST, async (r) => {
        const req = r.request();
        if (LOCAL && req.url().startsWith(SITE)) return r.continue();
        if (req.resourceType() !== 'image') return r.continue();
        blocked[mode]++;
        if (/arcgisonline/.test(req.url())) blocked['map tile']++;
        if (mode === 'refused') return r.abort('connectionrefused').catch(() => {});
        // 'no answer': nothing is said, as behind a filter that drops the packets.
      });
      if (mode === 'no copy') await pg.route('**/og/*.webp', (r) => r.fulfill({ status: 404, body: '' }));
      else if (LOCAL) await pg.route('**/og/*.webp', async (r) => { const res = await fetch(SITE + new URL(r.request().url()).pathname); await r.fulfill({ status: res.status, contentType: 'image/webp', body: Buffer.from(await res.arrayBuffer()) }).catch(() => {}); });
      const res = await pg.goto(`${BASE}/${p}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      if (!res || res.status() !== 200) { fails.push(`${p} answered ${res?.status()}`); continue; }
      // Down the page so lazy photos are asked for, and back up: a photo that failed and
      // went on to its next address off screen is not asked for again until it is near.
      await pg.evaluate(async () => {
        const go = async (y) => { scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); };
        for (let y = 0; y < document.body.scrollHeight; y += 500) await go(y);
        for (let y = document.body.scrollHeight; y > 0; y -= 500) await go(y);
      });
      await pg.waitForTimeout(mode === 'refused' ? 2500 : 13000);
      // A photo that went on to its next address while off screen has not been asked for
      // again. Stop where it is, as its reader would, and give it the same time once more.
      for (let n = 0; n < 4 && await pg.evaluate(holes, true); n++) await pg.waitForTimeout(mode === 'refused' ? 1500 : 11000);
      const found = await pg.evaluate(holes, false);
      pages++;
      if (found.length) fails.push(`${p} (${mode}): ${[...new Set(found)].slice(0, 4).join(', ')}${found.length > 4 ? ` … ${found.length}` : ''}`);
    } catch (e) { fails.push(`${p} (${mode}): ${String(e.message).split('\n')[0]}`); } finally { await pg.close().catch(() => {}); }
  }
}));
await b.close();
console.log(`· ${pages} pages opened, outside photos kept from loading: ${Object.entries(blocked).map(([k, n]) => `${k} ${n}`).join(', ')}`);
// Foursquare photos and a few narrow ones still come from outside: a kind of block
// that met nothing means this check looked at the wrong thing.
for (const [k, n] of Object.entries(blocked)) if (!n) fails.push(`${k}: nothing was asked for, the check is blind there`);
for (const f of fails) console.log(`✗ ${f}`);
verdict(`바깥 사진이 막힌 독자: ${fails.length ? `빈 상자 ${fails.length}건` : '정상'}`, fails.length > 0);
