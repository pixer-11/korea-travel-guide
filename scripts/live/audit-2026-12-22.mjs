// Live check: what the 2026-12-22 review fixed, looked at on the real pages.
//  - the icon on a filled booking button is an icon, not a blank white square;
//  - a city hub shows no finished event above one still ahead;
//  - when-to-go pages line up with the header; every month says its verdict;
//  - the zh page of a mainland-China guide never sends readers to Google Maps
//    (blocked there) but to Amap or Baidu; the en page keeps Google Maps;
//  - the newsletter box leaves room for an address and is not red in the dark;
//  - the home month strip starts at the month it has selected.
// Run: node scripts/live/audit-2026-12-22.mjs [base]
import { launch, BASE, verdict } from './lib.mjs';

const b = await launch();
const fails = [];
const errs = [];
const check = (ok, msg) => { console.log(`${ok ? '✓' : '✗'} ${msg}`); if (!ok) fails.push(msg); };
const open = async (path, opts = {}) => {
  const pg = await b.newPage({ viewport: { width: 390, height: 844 }, ...opts });
  pg.on('pageerror', (e) => errs.push(`${path}: ${e.message}`));
  await pg.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
  return pg;
};

// One upcoming mainland event and one place guide, read off the hubs so the
// check never depends on a slug that ends or moves.
const first = async (path, sel) => {
  const pg = await open(path);
  const href = await pg.evaluate((s) => document.querySelector(s)?.getAttribute('href') ?? '', sel);
  await pg.close();
  return href;
};
const event = await first('/zh/events/china/', '.evp-btn, .ev-rows a[href*="/posts/"]');
const place = await first('/regions/hangzhou/things-to-do/', 'a[href*="/posts/hangzhou"]') || await first('/regions/beijing/', '.card[href*="/posts/beijing"]');
check(!!event && !!place, `pages to read: ${event} · ${place}`);

const CHIP = () => [...document.querySelectorAll('.book-btn-primary .emoji, .sb-primary .emoji, .fact-ticket .emoji')]
  .map((el) => getComputedStyle(el).backgroundColor).filter((c) => !/rgba\(0, 0, 0, 0\)|transparent/.test(c));
for (const path of [event, place, '/destinations/japan/', '/events/japan/'].filter(Boolean)) {
  const pg = await open(path);
  const r = { chip: await pg.evaluate(CHIP), n: await pg.evaluate(() => document.querySelectorAll('.book-btn-primary .emoji, .sb-primary .emoji').length) };
  check(r.n > 0 && r.chip.length === 0, `${path} booking icons have no box behind them (${r.n} icons${r.chip.length ? `, ${r.chip[0]}` : ''})`);
  await pg.close();
}

for (const path of ['/regions/tokyo/', '/zh/regions/shanghai/']) {
  const pg = await open(path);
  const r = await pg.evaluate(() => ({
    open: document.querySelectorAll('.region-group > .grid .card--ended').length,
    cards: document.querySelectorAll('.region-group .card').length,
  }));
  check(r.cards > 3 && r.open === 0, `${path} finished events are folded (${r.open} in the open, ${r.cards} cards)`);
  await pg.close();
}

for (const [path, sel] of [['/tools/when-to-go/', '.wtgi-head h1'], ['/ja/tools/when-to-go/japan/april/', '.wtg h1']]) {
  const pg = await open(path, { viewport: { width: 1440, height: 900 } });
  const r = await pg.evaluate((s) => {
    const box = document.querySelector(s)?.closest('.wtgi, .wtg')?.getBoundingClientRect();
    return { w: Math.round(box?.width ?? 0), max: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--max')) || 0, months: document.querySelectorAll('.months .chip').length, said: document.querySelectorAll('.months .chip .sr-only').length };
  }, sel);
  check(r.w > 600 && r.w < 1300, `${path} is as wide as the other pages (${r.w}px)`);
  if (path === '/tools/when-to-go/') check(r.months > 100 && r.said === r.months, `${path} ${r.said} of ${r.months} months say their verdict in words`);
  await pg.close();
}

if (event && place) {
  const zhPlace = place.startsWith('/zh/') ? place : `/zh${place}`;
  for (const [path, want] of [[event, /uri\.amap\.com|api\.map\.baidu\.com/], [zhPlace, /uri\.amap\.com/], [place, /google\.[a-z.]+\/maps|maps\.google|maps\.app/]]) {
    const pg = await open(path);
    const maps = await pg.evaluate(() => [...document.querySelectorAll('a[href]')].map((a) => a.href).filter((h) => /amap\.com|map\.baidu|\/maps|maps\.google|maps\.app/.test(h)));
    // an event whose venue has no Chinese name has no map button at all
    check((maps.length > 0 || path === event) && maps.every((h) => want.test(h)), `${path} map link: ${maps[0] ?? 'none'}`);
    await pg.close();
  }
}

{
  const pg = await open('/destinations/japan/', { viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
  const r = await pg.evaluate(() => {
    const i = document.querySelector('.nl-form input[type="email"]');
    const n = document.querySelector('.newsletter');
    return { w: Math.round(i?.getBoundingClientRect().width ?? 0), bg: n ? getComputedStyle(n).backgroundColor : '' };
  });
  check(r.w >= 200, `newsletter address box is ${r.w}px wide`);
  check(r.bg !== 'rgb(179, 68, 58)', `newsletter has no red band in the dark (${r.bg})`);
  await pg.close();
}
{
  const pg = await open('/zh/');
  const r = await pg.evaluate(() => {
    const m = [...document.querySelectorAll('[data-months] [data-m]')];
    return { n: m.length, first: m[0]?.dataset.m, at: m.findIndex((x) => x.getAttribute('aria-pressed') === 'true') };
  });
  check(r.n === 12 && r.at >= 0 && r.at <= 1, `home month strip: 12 months, the selected one is number ${r.at + 1}`);
  await pg.close();
}

verdict(`\n${fails.length ? fails.length + ' failed' : 'all passed'} · errors ${errs.length} ${errs.slice(0, 3).join(' | ')}`, fails.length > 0 || errs.length > 0);
await b.close();
