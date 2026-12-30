// Live check (2026-12-26): the column beside a guide keeps what a reader wants
// while reading, whole, and the contents list says where the reader is.
//
// Until that day the column was sticky with a scrollbar of its own: a 768px
// laptop showed 672 of its 1,230px, with the last card cut through the middle.
// Seven guides, different ones each day (the day's longest contents list and an
// upcoming event always among them), at two laptop windows. On each, at a third,
// at half and at 85% of the article:
//   · the booking card is whole, the contents list nearly whole;
//   · nothing in the column scrolls on its own or runs out of its box;
//   · the pin stands on the section under the reading line, after a jump too;
//   · the column ends before the article does (it never lies over the footer).
// And a wrong address answers in the reader's own language, search box included.
//
// Run: node scripts/live/guide-side.mjs [base]
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { launch, BASE, ROOT, verdict, deployLag } from './lib.mjs';
import { readFrontmatter } from '../lib/frontmatter-edit.mjs';

const dir = path.join(ROOT, 'src', 'content', 'posts');
const today = new Date().toISOString().slice(0, 10);
const recent = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
const long = []; const events = []; const places = [];
for (const f of readdirSync(dir)) {
  if (!f.endsWith('.md')) continue;
  const raw = readFileSync(path.join(dir, f), 'utf8');
  const heads = (raw.match(/^## /gm) ?? []).length;
  if (heads < 4) continue;
  const d = readFrontmatter(raw);
  if (d.draft || new Date(d.pubDate).toISOString().slice(0, 10) > recent) continue;
  const id = f.slice(0, -3);
  if (heads >= 8) long.push(id);
  if (d.category === 'event') { if (new Date(d.eventStartDate ?? 0).toISOString().slice(0, 10) > today) events.push(id); } else places.push(id);
}
const day = Math.floor(Date.now() / 86_400_000);
const pick = (list, n, step = 1) => list[(day * step + n) % list.length];
const LANGS = ['', '/ko', '/ja', '/es', '/zh'];
const guides = [pick(long, 0), pick(events, 0, 7), ...[0, 1, 2, 3, 4].map((n) => pick(places, n * 811, 5))];
const WINDOWS = [[1366, 650], [1536, 730]];
const { lag } = await deployLag();
const b = await launch();
const fails = [];

async function look(id, n) {
  const l = LANGS[(day + n) % 5]; const [width, height] = WINDOWS[n % 2]; const name = `${l}/posts/${id}/ ${width}×${height}`;
  const pg = await b.newPage({ viewport: { width, height } }); const errs = []; const problems = [];
  pg.on('pageerror', (e) => errs.push(e.message));
  await pg.addInitScript(() => { try { localStorage.setItem('wa_nl_subscribed', '1'); } catch { /* private mode */ } });
  try {
    const res = await pg.goto(`${BASE}${l}/posts/${id}/`, { waitUntil: 'load', timeout: 60000 });
    if (res?.status() !== 200) return [name, [`${res?.status()} 응답`]];
    const read = () => pg.evaluate(() => {
      const shown = (sel) => {
        const e = document.querySelector(`.post-side ${sel}`); if (!e?.checkVisibility()) return null;
        const r = e.getBoundingClientRect(); return (Math.min(innerHeight, r.bottom) - Math.max(65, r.top)) / r.height;
      };
      const side = document.querySelector('.post-side'); const last = [...side.querySelectorAll('.side-box')].filter((e) => e.checkVisibility()).at(-1);
      const line = innerHeight * 0.4; const heads = [...side.querySelectorAll('.side-toc a')].map((a) => document.getElementById(decodeURIComponent(a.hash.slice(1))));
      // The topmost heading between the header and the line, else the last one passed (post/PostSidebar.astro).
      const spots = heads.map((h) => h?.getBoundingClientRect());
      let at = spots.findIndex((r) => r && r.bottom > 65 && r.top <= line); if (at < 0) at = spots.findLastIndex((r) => r && r.top <= line);
      const near = spots.some((r) => r && (Math.abs(r.top - line) < 12 || Math.abs(r.bottom - 65) < 12));
      const now = [...side.querySelectorAll('.side-toc a')].findIndex((a) => a.hasAttribute('aria-current'));
      const pin = side.querySelector('.toc-pin')?.getBoundingClientRect(); const stop = side.querySelectorAll('.side-toc li')[now]?.getBoundingClientRect();
      return {
        card: shown('.side-card'), toc: shown('.side-toc'), at, now, near, missing: heads.filter((h) => !h).length,
        pinOff: pin && stop && now >= 0 ? Math.round(pin.bottom - stop.top) : null,
        scrolls: [side, ...side.querySelectorAll('.side-pin, .side-box')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY)).map((e) => e.className),
        cut: [...side.querySelectorAll('.side-box')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.className),
        past: Math.round(last.getBoundingClientRect().bottom - document.querySelector('.post-body').getBoundingClientRect().bottom),
      };
    });
    const body = await pg.evaluate(() => { const r = document.querySelector('.post-body').getBoundingClientRect(); return { top: r.top + scrollY, h: r.height }; });
    // The pin glides for 0.38s, and on a busy machine it sets off late: read it once it has stood
    // still. Three of 65 days read ahead caught it on its way (2026-12-30).
    const settled = async (least) => {
      await pg.waitForTimeout(least);
      for (let last = '', same = 0, i = 0; same < 3 && i < 20; i++) {
        const now = await pg.evaluate(() => `${scrollY} ${document.querySelector('.toc-pin')?.getBoundingClientRect().top}`);
        same = now === last ? same + 1 : 0; last = now; await pg.waitForTimeout(150);
      }
      return read();
    };
    const at = async (y, what) => {
      await pg.evaluate((v) => scrollTo({ top: v, behavior: 'instant' }), Math.round(y));
      const r = await settled(500);
      if (r.card !== null && r.card < 0.99) problems.push(`${what}: 예약 카드가 ${Math.round(r.card * 100)}%만 보인다`);
      if (r.toc !== null && r.toc < 0.85) problems.push(`${what}: 차례가 ${Math.round(r.toc * 100)}%만 보인다`);
      if (r.scrolls.length) problems.push(`곁칸 안에 따로 스크롤이 있다: ${r.scrolls[0]}`);
      if (r.cut.length) problems.push(`곁칸 글자가 넘친다: ${r.cut[0]}`);
      if (r.missing) problems.push(`차례의 링크 ${r.missing}개가 갈 곳이 없다`);
      if (!r.near && r.now !== r.at) problems.push(`${what}: 읽는 곳은 ${r.at + 1}번째 단락인데 핀은 ${r.now + 1}번째`);
      if (r.pinOff !== null && (r.pinOff < 4 || r.pinOff > 26)) problems.push(`${what}: 핀이 제 줄에서 벗어났다(${r.pinOff}px)`);
      if (r.past > 2) problems.push(`${what}: 곁칸이 글보다 ${r.past}px 더 내려간다`);
      return r;
    };
    for (const [f, what] of [[0.33, '1/3'], [0.5, '절반']]) await at(body.top + body.h * f, what);
    // A jump far down and back: headings pass the reading line without stopping on it.
    await at(body.top + body.h * 0.85 - height, '끝에서'); await at(body.top + body.h * 0.25, '되돌아와서');
    if (await pg.locator('.side-toc a').count() > 2) {
      await pg.locator('.side-toc a').nth(2).click();
      const r = await settled(900); if (r.now !== 2 && !r.near) problems.push(`차례 3번째를 눌렀는데 핀은 ${r.now + 1}번째`);
    }
  } catch (e) { problems.push(e.message.split('\n')[0]); } finally { await pg.close(); }
  return [name, [...new Set(problems)].concat(errs.length ? [`스크립트 오류: ${errs[0]}`] : [])];
}

const TITLE = { '': ['en', 'kyoto', '/regions/kyoto/'], '/ko': ['ko', '교토', '/ko/regions/kyoto/'], '/ja': ['ja', '京都', '/ja/regions/kyoto/'], '/es': ['es', 'Kioto', '/es/regions/kyoto/'], '/zh': ['zh', '京都', '/zh/regions/kyoto/'] };
async function lost(l) {
  const [lang, q, want] = TITLE[l]; const pg = await b.newPage({ viewport: { width: 390, height: 800 } }); const problems = [];
  try {
    // On a slow line, where choosing the language after the page is drawn shows as a jump.
    const cdp = await pg.context().newCDPSession(pg); await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 2e5, uploadThroughput: 1e5 });
    await pg.addInitScript(() => { window.__shift = 0; new PerformanceObserver((x) => { for (const e of x.getEntries()) window.__shift += e.value; }).observe({ type: 'layout-shift', buffered: true }); });
    const res = await pg.goto(`${BASE}${l}/no-such-page-${day}/`, { waitUntil: 'load', timeout: 60000 });
    if (res?.status() !== 404) problems.push(`없는 주소가 ${res?.status()} 로 답한다`);
    const seen = await pg.evaluate(() => [...document.querySelectorAll('.nf-one')].filter((e) => e.checkVisibility()).map((e) => e.lang));
    if (seen.join() !== lang) problems.push(`없는 주소 화면의 언어가 [${seen}] (기대 ${lang})`);
    const shift = await pg.evaluate(() => window.__shift);
    // All five languages drawn and then one kept was 0.42. The checking machine has neither Arial nor
    // Georgia to stand in for our fonts: 0.043 there, 0.091 when both arrive in one frame (2026-12-30).
    if (shift > 0.1) problems.push(`없는 주소 화면이 뜨면서 흔들린다(${shift.toFixed(2)})`);
    const box = pg.locator('[data-site-search] input').first(); await box.fill(q);
    await pg.waitForFunction(() => [...document.querySelectorAll('.search-results a')].some((e) => e.checkVisibility()), null, { timeout: 15000 }).catch(() => {});
    const hits = await pg.evaluate(() => [...document.querySelectorAll('.search-results a')].map((e) => e.getAttribute('href')));
    if (!hits.includes(want)) problems.push(`「${q}」 검색에 ${want} 가 없다 (${hits.slice(0, 2).join(' ')})`);
    if (await pg.evaluate(() => document.documentElement.scrollWidth > innerWidth)) problems.push('옆으로 넘친다');
  } catch (e) { problems.push(e.message.split('\n')[0]); } finally { await pg.close(); }
  return [`${l || '/en'} 없는 주소`, problems];
}

const jobs = [...guides.map((id, n) => () => look(id, n)), ...LANGS.map((l) => () => lost(l))];
const results = []; let next = 0;
await Promise.all([0, 1, 2].map(async () => { while (next < jobs.length) results.push(await jobs[next++]()); }));
await b.close();
for (const [name, problems] of results) {
  console.log(`${problems.length ? (lag ? 'WARN 배포 대기:' : '✗') : '✓'} ${name}${problems.length ? ` — ${problems.slice(0, 4).join(' / ')}` : ''}`);
  if (problems.length && !lag) fails.push(name);
}
verdict(`\n글 옆 칸 ${guides.length}편·없는 주소 5개 언어 ${fails.length ? `문제 ${fails.length}` : '정상'}`, fails.length);
