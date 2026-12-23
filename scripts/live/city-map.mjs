// Live check: city pages that have a drawn map show it whole (2026-12-23), in
// 5 languages: the picture loads, at least five numbered pins sit on it, no two
// cover each other, every number is in the list with the same link, the credit
// line is there, the page does not scroll sideways at 360 px, and a tapped number
// opens the card with its photo.
// Cities rotate by day, so the whole set is walked over time.
// Run: node scripts/live/city-map.mjs [base]
import fs from 'node:fs';
import path from 'node:path';
import { launch, BASE, ROOT, verdict } from './lib.mjs';

const slugs = Object.entries(JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'city-maps.json'), 'utf8'))).filter(([, m]) => m.v).map(([slug]) => slug);
const day = Math.floor(Date.now() / 86_400_000);
const PER = 2; // cities per language per run
const b = await launch();
const fails = [];
let seen = 0;
const perLang = {};
let i = 0;
for (const l of ['', '/ko', '/ja', '/es', '/zh']) {
  for (let k = 0; k < PER; k++) {
    const slug = slugs[(day * 5 * PER + i++) % slugs.length];
    const where = `${l || '/en'}/regions/${slug}`;
    const pg = await b.newPage({ viewport: { width: 360, height: 780 } });
    await pg.goto(`${BASE}${l}/regions/${slug}/`, { waitUntil: 'load', timeout: 120000 });
    const r = await pg.evaluate(async () => {
      const map = document.querySelector('[data-city-map] .cm-map');
      if (!map) return { none: true };
      const img = map.querySelector('img');
      img.loading = 'eager';
      await img.decode().catch(() => {});
      const pins = [...map.querySelectorAll('.cm-pin')];
      const at = pins.map((p) => { const q = p.getBoundingClientRect(); return [q.x + q.width / 2, q.y + q.height / 2, q.width]; });
      const box = map.getBoundingClientRect();
      const outside = at.filter(([x, y]) => x < box.left || x > box.right || y < box.top || y > box.bottom).length;
      let covered = 0;
      for (let a = 0; a < at.length; a++) for (let c = a + 1; c < at.length; c++) if (Math.hypot(at[a][0] - at[c][0], at[a][1] - at[c][1]) < at[a][2] * 0.8) covered++;
      const list = [...document.querySelectorAll('[data-city-map] .cm-list li a')];
      return {
        img: img.naturalWidth, alt: img.alt.length, pins: pins.length, inside: pins.filter((p) => !p.classList.contains('cm-far')).length, covered, outside,
        same: list.length === pins.length && list.every((a, n) => a.pathname === pins[n].pathname && a.querySelector('b')?.textContent === pins[n].textContent),
        credit: /OpenStreetMap contributors/.test(map.textContent),
        over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      };
    });
    // A tap on a number shows that place's photo and name, linked to its guide (12-24).
    const card = r.none ? null : await pg.evaluate(async () => {
      const map = document.querySelector('[data-city-map] .cm-map');
      const pin = map.querySelector('.cm-pin[data-img]');
      if (!pin) return { none: true };
      pin.click();
      const el = map.querySelector('[data-card]');
      const img = el.querySelector('img');
      await img?.decode().catch(() => {});
      return { open: !el.hidden, same: el.pathname === pin.pathname && el.querySelector('b').textContent === pin.title, photo: img?.naturalWidth ?? 0, w: Math.round(img?.getBoundingClientRect().width ?? 0), here: location.pathname.includes('/regions/') };
    });
    await pg.close();
    // Retired guides can take a city below five; the page then drops the map by design.
    if (r.none) { console.log(`· ${where}: no map (fewer than five places now)`); continue; }
    seen++;
    perLang[l] = (perLang[l] ?? 0) + 1;
    const ok = r.img > 0 && r.alt > 0 && r.inside >= 5 && r.covered === 0 && r.outside === 0 && r.same && r.credit && r.over <= 0 && (card.none || (card.open && card.same && card.photo > 0 && card.w === 96 && card.here));
    console.log(`${ok ? '✓' : '✗'} ${where}: ${JSON.stringify({ ...r, card })}`);
    if (!ok) fails.push(where);
  }
}
await b.close();
for (const l of ['', '/ko', '/ja', '/es', '/zh']) if (!perLang[l]) fails.push(`${l || '/en'}: no map on any page looked at`);
verdict(`도시 지도: ${fails.length ? fails.join(' | ') : `${seen}곳 정상`}`, fails.length > 0);
