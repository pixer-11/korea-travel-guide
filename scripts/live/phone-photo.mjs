// Live check: phones get the 1000px copy of a lead photo (2026-12-23), computers
// the 1200px one, and a phone copy that fails gives way to the large file.
// Guides, cities and countries rotate by day.
// Run: node scripts/live/phone-photo.mjs [base]
import fs from 'node:fs';
import path from 'node:path';
import { launch, BASE, ROOT, verdict } from './lib.mjs';

const table = Object.values(JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'og-mirror.json'), 'utf8'))).filter(Boolean);
const day = Math.floor(Date.now() / 86_400_000);
const pick = (list, n, k) => list[(day * 7 + n * k) % list.length];
const fails = [];

// The files themselves: 40 of the table, both sizes answer as webp.
const files = Array.from({ length: 40 }, (_, i) => pick(table, i, 121));
let kb = [0, 0];
await Promise.all(files.map(async (u) => {
  const [big, small] = await Promise.all([u, u.replace('.webp', '-p.webp')].map((x) => fetch(BASE + x).then(async (r) => ({ ok: r.ok && /image\/webp/.test(r.headers.get('content-type') ?? ''), n: (await r.arrayBuffer()).byteLength }))));
  if (!small.ok) fails.push(`${u} has no phone copy`);
  if (!big.ok) fails.push(`${u} does not open`);
  if (small.ok && big.ok) { kb[0] += big.n; kb[1] += small.n; }
}));
console.log(`· 40 photos: ${Math.round(kb[0] / 1024)} KB → ${Math.round(kb[1] / 1024)} KB for phones`);

const b = await launch();
const pages = [['/ko/regions/hanoi/', '.rh-hero-img'], ['/destinations/japan/', '.dh-hero-img'], ['/ja/essentials/japan/', '.ess-hero-img'], ['/zh/posts/kyoto-kyoto-national-museum/', '.article-hero img']];
let small = 0;
for (const [url, sel] of pages) {
  // As sent, before any script or onerror touched it.
  const has = /<source[^>]+-p\.webp/.test(await (await fetch(BASE + url)).text());
  for (const [w, broken] of [[390, false], [390, true], [1280, false]]) {
    const pg = await b.newPage({ viewport: { width: w, height: 800 } });
    if (broken) await pg.route('**/og/*-p.webp', (r) => r.fulfill({ status: 404, body: '' }));
    await pg.goto(BASE + url, { waitUntil: 'load', timeout: 120000 });
    await pg.waitForFunction((s) => { const i = document.querySelector(s); return i?.complete && i.naturalWidth > 0; }, sel, { timeout: 15000 }).catch(() => {});
    const r = await pg.evaluate((s) => { const i = document.querySelector(s); return { src: i?.currentSrc ?? '', w: i?.naturalWidth ?? 0, box: i?.getBoundingClientRect().width ?? 0  }; }, sel);
    await pg.close();
    const phone = /-p\.webp$/.test(r.src);
    if (w === 390 && !broken && phone) small++;
    // A photo outside the mirror (too narrow for it) has no phone copy: it must still show.
    if (url.includes('/posts/') && !has && w === 390 && !broken) fails.push(`${url} offers no phone copy`);
    const ok = r.w > 0 && r.box > 300 && (w === 1280 || broken ? !phone : phone || !has);
    console.log(`${ok ? '✓' : '✗'} ${url} ${w}px${broken ? ' (phone copy blocked)' : ''}: ${r.src.split('/').pop()} ${r.w}px`);
    if (!ok) fails.push(`${url} ${w}px${broken ? ' blocked' : ''}`);
  }
}
await b.close();
// The guide's photo is a fixed one and is in the mirror; the others rotate.
if (small < 2) fails.push(`only ${small} of ${pages.length} pages served a phone copy`);
verdict(`폰용 대표 사진: ${fails.length ? fails.join(' | ') : '정상'}`, fails.length > 0);
