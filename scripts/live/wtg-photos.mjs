// Live check: the when-to-go index in five languages.
//  - every country row carries a photo that loads (2026-10-04, rotating daily —
//    lib/repImage repHeroPool);
//  - pressing a month (another one every day) brings every place that is good in it
//    to the top and says how many; a second press puts the list back (2026-12-26);
//  - the month stays in the address, so a reader coming back finds the same list;
//  - at 360px nothing runs off the side and the months stay in view under the header.
// Run: node scripts/live/wtg-photos.mjs [base]
import { launch, BASE, verdict, deployLag } from './lib.mjs';

const b = await launch();
const { lag } = await deployLag();
const today = new Date().getUTCDate();
const fails = [];
await Promise.all(['', '/ko', '/ja', '/es', '/zh'].map(async (l, i) => {
  const url = `${BASE}${l}/tools/when-to-go/`;
  const month = (today + i * 2) % 12; // 0 is January
  const problems = [];
  const pg = await b.newPage({ viewport: { width: 1300, height: 900 } });
  pg.on('pageerror', (e) => problems.push(`script error ${e.message.slice(0, 80)}`));
  await pg.goto(url, { waitUntil: 'load', timeout: 120000 });
  const r = await pg.evaluate(async () => {
    const imgs = [...document.querySelectorAll('.wtgi-row img.wtgi-photo')];
    await Promise.all(imgs.map((x) => { x.loading = 'eager'; return x.decode().catch(() => {}); }));
    return { rows: document.querySelectorAll('.wtgi-row').length, imgs: imgs.length, months: document.querySelectorAll('.wtgi-ruler button').length, broken: imgs.filter((x) => x.naturalWidth === 0).map((x) => x.getAttribute('src')) };
  });
  if (r.rows < 15 || r.imgs < r.rows - 1) problems.push(`${r.imgs} photos on ${r.rows} rows`);
  if (r.broken.length) problems.push(`${r.broken.length} broken photos ${r.broken.slice(0, 2).join(' ')}`);
  if (r.months !== 12) {
    if (lag && !problems.length) { console.log(`WARN ${l || '/en'} the month row is not live yet`); await pg.close(); return; }
    problems.push(`${r.months} months to press`);
  } else {
    const list = (k) => pg.evaluate((m) => {
      const rows = [...document.querySelectorAll('.wtgi-row')];
      const good = rows.map((x) => x.querySelectorAll('.months .chip')[m].classList.contains('b-good'));
      return { names: rows.map((x) => x.querySelector('h2').textContent).join('|'), good: good.filter(Boolean).length, first: good.indexOf(false), said: Number(document.querySelector('.wtgi-count').textContent.match(/\d+/g)?.at(-1)), hash: location.hash, on: [...document.querySelectorAll('.wtgi-ruler button')].findIndex((x) => x.getAttribute('aria-pressed') === 'true') };
    }, k);
    const press = async (k) => { await pg.locator('.wtgi-ruler button').nth(k).click(); await pg.waitForTimeout(650); return list(k); };
    const before = await list(month);
    const picked = await press(month);
    if (picked.on !== month || picked.good < 1 || picked.first !== picked.good || picked.said !== picked.good) problems.push(`month ${month + 1}: ${picked.good} good places, ${picked.first} on top, "${picked.said}" said`);
    if (picked.hash !== `#${month + 1}`) problems.push(`address says "${picked.hash}"`);
    const back = await press(month);
    if (back.names !== before.names || back.on !== -1 || back.hash) problems.push('a second press does not put the list back');
    await pg.close();
    const phone = await b.newPage({ viewport: { width: 360, height: 740 } });
    await phone.goto(`${url}#${month + 1}`, { waitUntil: 'load', timeout: 120000 });
    await phone.waitForTimeout(400);
    const p = await phone.evaluate(async (m) => {
      scrollTo({ top: 1500, behavior: 'instant' });
      await new Promise((done) => setTimeout(done, 300));
      const bar = document.querySelector('.wtgi-ruler').getBoundingClientRect(), head = document.querySelector('.site-header').getBoundingClientRect();
      return { over: document.documentElement.scrollWidth - innerWidth, gap: Math.round(bar.top - head.bottom), good: document.querySelector('.wtgi-row').querySelectorAll('.months .chip')[m].classList.contains('b-good') };
    }, month);
    if (p.over > 0) problems.push(`360px: ${p.over}px off the side`);
    if (Math.abs(p.gap) > 3) problems.push(`360px: the months stand ${p.gap}px from the header`);
    if (!p.good) problems.push(`#${month + 1} in the address is ignored`);
    await phone.close();
  }
  if (!pg.isClosed()) await pg.close();
  console.log(`${problems.length ? '✗' : '✓'} ${l || '/en'}/tools/when-to-go: ${r.rows} rows, ${r.imgs} photos, month ${month + 1} ${problems.join(' · ')}`);
  if (problems.length) fails.push(l || '/en');
}));
await b.close();
verdict(`\n${fails.length ? fails.length + ' failed' : 'all passed'}`, fails.length > 0);
