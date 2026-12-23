// Live check: each itinerary day shows its route on a map (2026-12-24), in 5
// languages: the picture loads, one number per stop shown, none covering
// another, the arrows walk the day, the relaxed pace takes its stops off the
// map, and nothing scrolls sideways at 360 px. Itineraries rotate by day.
// Run: node scripts/live/route-map.mjs [base]
import fs from 'node:fs';
import path from 'node:path';
import { launch, BASE, ROOT, verdict } from './lib.mjs';

const meta = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'route-maps.json'), 'utf8'));
const ids = [...new Set(Object.keys(meta).filter((k) => meta[k].v).map((k) => k.replace(/-\d+$/, '')))];
const day = Math.floor(Date.now() / 86_400_000);
const b = await launch();
const fails = [];
let maps = 0;
await Promise.all(['', '/ko', '/ja', '/es', '/zh'].map(async (l, n) => {
  const id = ids[(day * 5 + n) % ids.length];
  const where = `${l || '/en'}/itinerary/${id}`;
  const pg = await b.newPage({ viewport: { width: 360, height: 780 } });
  await pg.goto(`${BASE}${l}/itinerary/${id}/`, { waitUntil: 'load', timeout: 120000 });
  await pg.waitForTimeout(400);
  const read = () => pg.evaluate(async () => {
    const out = [];
    for (const m of document.querySelectorAll('[data-route-map]')) {
      const img = m.querySelector('.rm-map > img');
      img.loading = 'eager';
      await img.decode().catch(() => {});
      const pins = [...m.querySelectorAll('[data-pin]')].filter((p) => !p.hidden);
      const at = pins.map((p) => { const q = p.getBoundingClientRect(); return [q.x + q.width / 2, q.y + q.height / 2]; });
      let covered = 0;
      for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) if (Math.hypot(at[i][0] - at[j][0], at[i][1] - at[j][1]) < 24) covered++;
      // The walking times against the numbers and each other, as drawn.
      const box = (e) => e.getBoundingClientRect();
      const mins = [...m.querySelectorAll('.rm-min')].filter((e) => !e.hidden);
      const meet = (a, z) => Math.min(a.right, z.right) - Math.max(a.left, z.left) > 1 && Math.min(a.bottom, z.bottom) - Math.max(a.top, z.top) > 1;
      mins.forEach((e, i) => { for (const z of [...mins.slice(i + 1), ...pins.filter((p) => !p.classList.contains('is-on'))]) if (meet(box(e), box(z))) covered++; });
      const next = m.querySelector('[data-step="1"]');
      const seen = [m.querySelector('[data-card]:not([hidden])')?.dataset.card];
      while (!next.disabled && seen.length < 12) { next.click(); seen.push(m.querySelector('[data-card]:not([hidden])')?.dataset.card); }
      const stops = m.closest('.itin-day').querySelectorAll('.itin-stop:not([hidden])').length;
      out.push({ img: img.naturalWidth, pins: pins.length, stops, legs: [...m.querySelectorAll('[data-leg]')].filter((g) => g.style.display !== 'none').length, covered, ticks: [...m.querySelectorAll('[data-tick]')].filter((g) => g.style.display !== 'none' && m.querySelector(`[data-pin="${g.dataset.tick}"]`)?.hidden).length, walked: new Set(seen).size, shown: !m.hidden });
    }
    return { out, over: document.documentElement.scrollWidth - document.documentElement.clientWidth };
  });
  const good = (r) => r.out.length > 0 && r.over <= 0 && r.out.every((m) => !m.shown || (m.img > 0 && m.pins === m.stops && m.legs === m.stops - 1 && m.covered === 0 && m.ticks === 0 && m.walked === m.stops));
  const normal = await read();
  // An itinerary whose days all have three stops offers no pace choice.
  const paced = await pg.evaluate(() => { const r = document.querySelector('[data-itin-filters] input[name=pace][value=relaxed]'); if (!r) return false; r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); return true; });
  await pg.waitForTimeout(200);
  // Back to the first stop, so the arrows walk the shorter day from its start.
  await pg.evaluate(() => document.querySelectorAll('[data-route-map] [data-pin="0"]').forEach((p) => p.click()));
  const relaxed = await read();
  await pg.close();
  maps += normal.out.length;
  for (const [name, r] of [['평소', normal], ...(paced ? [['여유롭게', relaxed]] : [])]) {
    const ok = good(r);
    console.log(`${ok ? '✓' : '✗'} ${where} ${name}: ${JSON.stringify(r)}`);
    if (!ok) fails.push(`${where} ${name}`);
  }
}));
await b.close();
if (maps < 8) fails.push(`only ${maps} maps seen`);
verdict(`일정 동선 지도: ${fails.length ? fails.join(' | ') : `${maps}장 정상`}`, fails.length > 0);
