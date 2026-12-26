// Live check (2026-12-26): Korean, Japanese and Chinese headings are drawn whole in their
// own face, and the page fetches one small file for it.
//
// The heading face is asked for by the characters a page uses (src/lib/heading-font.mjs):
// one file instead of 15-22, and on a slow phone the lead photo of an event guide came
// after 2.3 seconds instead of 5.3. What can go wrong: a heading the build did not see
// (written by a script, or by a new style rule) has a character that is not in that file
// and stands there in another face. So, on every kind of page, in the finished page:
//   · each character of every element that wears the heading face was asked for, and
//     the space (a browser takes the height of a line from the face that has it);
//   · the face arrived, in one file under 150KB.
// Home, the event list and an event guide are opened again with the clock a week ahead and
// everything written into a heading on the way is noted: on that day a script turns "Ending
// soon" into "On now". Pages that keep the whole face (scripts write their headings) are
// named here, too; one that has outgrown the 800 characters is reported, not failed.
//
// Run: node scripts/live/heading-font.mjs [base]
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { launch, BASE, ROOT, verdict, chosen, deployLag } from './lib.mjs';
import { readFrontmatter } from '../lib/frontmatter-edit.mjs';
import { fitHeadingFont } from '../../src/lib/heading-font.mjs';

const dir = path.join(ROOT, 'src', 'content', 'posts');
const day = Math.floor(Date.now() / 86_400_000);
const recent = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
const files = readdirSync(dir).filter((f) => f.endsWith('.md')); const guides = []; let event = '';
for (let i = 0; guides.length < 8 && i < 80; i++) {
  const d = readFrontmatter(readFileSync(path.join(dir, files[(day * 37 + i * 613) % files.length]), 'utf8'));
  if (d.draft || new Date(d.pubDate).toISOString().slice(0, 10) > recent) continue;
  guides.push(`posts/${files[(day * 37 + i * 613) % files.length].slice(0, -3)}/`);
  if (d.category === 'event') event = guides.at(-1);
}
const PAGES = chosen(['', 'destinations/', 'destinations/japan/', 'regions/', 'regions/tokyo/', 'regions/barcelona/', 'events/', 'itinerary/', 'itinerary/tokyo-3-days/', 'essentials/', 'essentials/japan/', 'essentials/visa/', 'flights/', 'free/trip-checklist/', 'newsletter/', 'tools/when-to-go/', 'tools/when-to-go/japan/', 'tools/holiday-overlap/', 'tools/esim/japan/', 'about/', 'contact/', 'methodology/', 'privacy/', ...guides]);
const WHOLE = chosen(['my-trip/', 'tools/best-time/', 'tools/whats-closed/']);

/** Notes every text that ever stands in the heading face, also what scripts write later. */
const note = (family) => {
  const seen = (window.__heads = new Map());
  const look = (t) => {
    const e = t.parentElement; if (!e || !t.data.trim() || e.closest('script,style,noscript,svg,template')) return;
    const f = getComputedStyle(e).fontFamily; if (f.includes(`"${family}"`) || f.startsWith(family)) seen.set(t.data.trim(), e.closest('[class]')?.className.toString().split(' ')[0] ?? '');
  };
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'characterData') look(m.target);
      for (const n of m.addedNodes) { if (n.nodeType === 3) look(n); else { const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); for (let t; (t = w.nextNode());) look(t); } }
    }
  }).observe(document, { subtree: true, childList: true, characterData: true });
};

const read = () => {
  const link = [...document.querySelectorAll('link[href*="css2?family="]')].find((l) => /Hahmlet|Noto\+Serif/.test(l.getAttribute('href')));
  const href = link?.getAttribute('href') ?? ''; const text = /&text=([^&]*)/.exec(href)?.[1];
  const family = /family=([^:]+)/.exec(href)?.[1]?.replace(/\+/g, ' ') ?? '';
  const asked = new Set(text === undefined ? [] : decodeURIComponent(text)); const missing = new Map(); if (!asked.has(' ')) missing.set('띄어쓰기', '');
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode());) {
    const e = n.parentElement; if (!n.data.trim() || !e || e.closest('script,style,noscript,svg,template')) continue;
    if (!getComputedStyle(e).fontFamily.includes(`"${family}"`) && !getComputedStyle(e).fontFamily.startsWith(family)) continue;
    for (const c of n.data) if (!/\s/.test(c) && !asked.has(c)) missing.set(c, `${e.closest('[class]')?.className.toString().split(' ')[0] ?? ''}> ${e.tagName.toLowerCase()} «${n.data.trim().slice(0, 16)}»`);
  }
  for (const [said, where] of window.__heads ?? []) for (const c of said) if (!/[\t\n\r]/.test(c) && !asked.has(c) && !missing.has(c)) missing.set(c, `${where} «${said.slice(0, 16)}», 일주일 뒤`);
  return { family, whole: text === undefined, missing: [...missing].slice(0, 5), arrived: [...document.fonts].some((f) => f.family.replace(/"/g, '') === family && f.status === 'loaded') };
};

const { lag } = await deployLag(); const b = await launch(); const fails = []; let most = 0;
const jobs = ['ko', 'ja', 'zh'].flatMap((l) => [...PAGES.map((p) => ({ l, p })), ...WHOLE.map((p) => ({ l, p, whole: true })), ...chosen(['', 'events/', event]).map((p) => ({ l, p, later: true }))]);
const FACES = { ko: 'Hahmlet', ja: 'Noto Serif JP', zh: 'Noto Serif SC' }; const warns = [];
const run = async () => {
  for (let j; (j = jobs.shift());) {
    const at = `/${j.l}/${j.p}`; const pg = await b.newPage({ viewport: { width: 390, height: 844 } }); const got = [];
    await pg.route(/\.(webp|jpe?g|png|avif)(\?|$)|wikimedia|4sqi/i, (r) => r.abort());
    pg.on('response', (r) => { if (/fonts\.gstatic\.com/.test(r.url())) got.push(r.body().then((x) => x.length, () => 0)); });
    if (j.later) { await pg.clock.setFixedTime(new Date(Date.now() + 7 * 86_400_000)); await pg.addInitScript(note, FACES[j.l]); }
    try {
      const res = await pg.goto(BASE + at, { waitUntil: 'load', timeout: 60000 });
      if (res?.status() !== 200) { fails.push(`${at} ${res?.status()} 응답`); continue; }
      await pg.evaluate(() => document.fonts.ready); await pg.waitForTimeout(700);
      const r = await pg.evaluate(read);
      if (!r.family) { fails.push(`${at} 제목 글꼴을 부르지 않는다`); continue; }
      if (j.whole) { if (!r.whole) fails.push(`${at} 는 스크립트가 제목을 쓰는데 글꼴이 잘려 있다`); continue; }
      const kb = Math.round((await Promise.all(got)).reduce((a, x) => a + x, 0) / 1024); most = Math.max(most, kb);
      if (r.whole) { const html = await res.text(); (fitHeadingFont(html, `/${j.l}/${j.p}`) === html ? warns : fails).push(`${at} 글꼴을 통째로 받는다${fitHeadingFont(html, `/${j.l}/${j.p}`) === html ? '(제목 글자가 800개를 넘었다)' : ''}`); }
      else if (r.missing.length) fails.push(`${at} 제목 글자가 빠졌다: ${r.missing.map(([c, where]) => `${c} (${where})`).join(', ')}`);
      if (!r.whole && (got.length !== 1 || kb > 150)) fails.push(`${at} 글꼴 ${got.length}개 ${kb}KB`);
      if (!r.arrived) fails.push(`${at} 제목 글꼴이 오지 않았다`);
    } catch (e) { fails.push(`${at} ${e.message.split('\n')[0]}`); } finally { await pg.close(); }
  }
};
const n = jobs.length;
await Promise.all([run(), run(), run(), run()]); await b.close();
for (const w of warns) console.log(`WARN ${w}`);
for (const f of fails) console.log(`${lag ? 'WARN 배포 대기:' : '✗'} ${f}`);
verdict(`\n제목 글꼴 ${n}쪽 ${fails.length ? `문제 ${fails.length}` : '정상'} · 가장 큰 파일 ${most}KB`, fails.length && !lag);
