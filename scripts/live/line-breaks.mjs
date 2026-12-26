// Live check (2026-12-26): a Chinese or Japanese headline breaks between words.
//
// Those browsers may break after any character, and on phones two headings in three did:
// "凤凰城住宿推 / 荐" on a booking card, "京都の旅行のヒ / ントをもっと？" over the
// newsletter. HeadlineText.astro (lib/word-breaks.mjs) decides the breaks now, in cards,
// lists, questions, booking labels and article headings. Two things can undo that:
//   · a new template prints its headings without it: of all headings of two lines or
//     more, at most one in eight may break inside a word (long words must, somewhere);
//   · a style rule written for the text's parent hits the pieces. The first version was
//     a <span>, and `.plan-txt span { display: none }` emptied every booking card on
//     phones: each piece must show, in the size, weight and colour of its parent.
// The short lines under those headings are balanced (global.css), so that none of them
// leaves its last one or two characters ("す。") alone on a line.
// Four languages, a phone and a laptop, six guides that change every day.
//
// Run: node scripts/live/line-breaks.mjs [base]
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { launch, BASE, ROOT, verdict, deployLag } from './lib.mjs';
import { readFrontmatter } from '../lib/frontmatter-edit.mjs';
import { headlineWords, nameIndex } from '../../src/lib/word-breaks.mjs';

const MAX_SHARE = 1 / 8;
const places = JSON.parse(readFileSync(path.join(ROOT, 'src/i18n/places.json'), 'utf8'));
const zhNames = nameIndex(Object.values(places).map((p) => p.zh));
const dir = path.join(ROOT, 'src', 'content', 'posts');
const recent = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
const day = Math.floor(Date.now() / 86_400_000);
const files = readdirSync(dir).filter((f) => f.endsWith('.md'));
const guides = [];
for (let i = 0; guides.length < 6 && i < 60; i++) {
  const f = files[(day * 31 + i * 797) % files.length];
  const d = readFrontmatter(readFileSync(path.join(dir, f), 'utf8'));
  if (!d.draft && new Date(d.pubDate).toISOString().slice(0, 10) <= recent) guides.push(`posts/${f.slice(0, -3)}/`);
}
const PAGES = ['', 'events/', 'regions/', 'regions/tokyo/', 'destinations/japan/', 'itinerary/', 'itinerary/tokyo-3-days/', 'essentials/', 'tools/best-time/', 'tools/esim/japan/', 'flights/', ...guides];

const look = () => {
  const LOOK = ['fontSize', 'fontWeight', 'fontFamily', 'fontStyle', 'color', 'letterSpacing', 'visibility'];
  const odd = [];
  const pieces = [...document.querySelectorAll('head-words')];
  for (const e of pieces) {
    let q = e.parentElement; while (q.tagName === 'HEAD-WORDS') q = q.parentElement;
    const a = getComputedStyle(e), b = getComputedStyle(q); const r = e.getBoundingClientRect(), s = q.getBoundingClientRect();
    const why = LOOK.filter((k) => a[k] !== b[k]);
    if (a.opacity !== '1' || a.position !== 'static' || parseFloat(a.paddingLeft) || parseFloat(a.marginLeft)) why.push('꾸밈');
    if (a.display === 'none' || (s.width > 4 && s.height > 4 && !(r.width > 1 && r.height > 1))) why.push('안 보임');
    if (why.length) odd.push(`${q.tagName.toLowerCase()}${q.className ? '.' + String(q.className).split(' ')[0] : ''} «${e.textContent.slice(0, 16)}» ${why.join('·')}`);
  }
  // Where each line of a text ends, by the position of every character.
  const ends = (el) => {
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); const cuts = []; let text = '', last = null;
    for (let n; (n = walk.nextNode());) for (let i = 0; i < n.data.length; i++) {
      const range = document.createRange(); range.setStart(n, i); range.setEnd(n, i + 1);
      const q = range.getClientRects()[0];
      if (q?.width) { const mid = q.top + q.height / 2; if (last && mid - last.mid > q.height * 0.6 && q.left < last.left) cuts.push(text.length); last = { mid, left: q.left }; }
      text += n.data[i];
    }
    return { text, cuts };
  };
  const lines = [];
  for (const el of document.querySelectorAll('h1,h2,h3,h4,summary,strong')) {
    if (el.closest('p') || el.querySelector('h1,h2,h3,h4,strong,button') || !el.checkVisibility()) continue;
    const at = ends(el); if (at.cuts.length) lines.push(at);
  }
  const notes = [];
  for (const el of document.querySelectorAll('main p, main figcaption, main a, main span')) {
    const cs = getComputedStyle(el);
    if (cs.display !== 'block' || !/balance/.test(`${cs.textWrap} ${cs.textWrapStyle}`) || el.closest('h1,h2,h3,h4') || !el.checkVisibility()) continue;
    const at = ends(el); if (at.cuts.length && at.cuts.length < 5) notes.push(at);
  }
  return { pieces: pieces.length, odd, lines, notes };
};

const { lag } = await deployLag();
const b = await launch(); const fails = []; const cut = { zh: [], ja: [] }; const all = { zh: 0, ja: 0 }; let pieces = 0; let notes = 0; const alone = [];
const jobs = ['zh', 'ja', 'ko', 'en'].flatMap((l) => PAGES.flatMap((p) => (l === 'zh' || l === 'ja' ? [390, 1280] : [390]).map((w) => ({ l, p, w }))));
const run = async () => {
  for (let j; (j = jobs.shift());) {
    const { l, p, w } = j; const at = `/${l === 'en' ? '' : `${l}/`}${p}`;
    const pg = await b.newPage({ viewport: { width: w, height: 844 } });
    await pg.route(/\.(webp|jpe?g|png|avif)(\?|$)|wikimedia|4sqi/i, (r) => r.abort()); // text only
    await pg.addInitScript(() => { try { localStorage.setItem('wa_nl_subscribed', '1'); } catch { /* private mode */ } });
    try {
      const res = await pg.goto(BASE + at, { waitUntil: 'load', timeout: 60000 });
      if (res?.status() !== 200) { fails.push(`${at} ${res?.status()} 응답`); continue; }
      await pg.evaluate(() => document.fonts.ready);
      const r = await pg.evaluate(look); pieces += r.pieces;
      for (const o of r.odd.slice(0, 3)) fails.push(`${at} ${w}px 글자가 제 모양이 아니다: ${o}`);
      if (w === 390 && cut[l]) for (const { text, cuts } of r.notes) {
        notes++; const left = text.slice(cuts.at(-1)).replace(/[\s\p{P}→]/gu, '');
        if ([...left].length < 3) alone.push(`${at} «${text.trim().slice(-14)}»`);
      }
      if (w === 390 && cut[l]) for (const { text, cuts } of r.lines) {
        const ends = new Set(); let k = 0; for (const x of headlineWords(text, l, l === 'zh' ? zhNames : undefined)) ends.add((k += x.length));
        all[l]++; const bad = cuts.find((c) => !ends.has(c) && !/\s/.test(text[c - 1]));
        if (bad) cut[l].push(`${at} «${text.slice(Math.max(0, bad - 8), bad)} / ${text.slice(bad, bad + 6)}»`);
      }
    } catch (e) { fails.push(`${at} ${e.message.split('\n')[0]}`); } finally { await pg.close(); }
  }
};
await Promise.all([run(), run(), run(), run()]);
await b.close();
for (const l of ['zh', 'ja']) {
  const share = cut[l].length / Math.max(1, all[l]);
  console.log(`  ${l}: 두 줄 넘는 제목 ${all[l]}개 중 낱말 가운데서 끊긴 것 ${cut[l].length}개(${Math.round(share * 100)}%)`);
  if (all[l] < 50) fails.push(`${l} 제목을 ${all[l]}개밖에 못 쟀다`);
  else if (share > MAX_SHARE) { const step = Math.ceil(cut[l].length / 5); fails.push(`${l} 제목이 낱말 가운데서 끊긴다(${Math.round(share * 100)}%): ${cut[l].filter((_, i) => i % step === 0).join(' ')}`); }
}
console.log(`  짧은 안내 글 ${notes}곳 중 한두 글자만 남은 줄 ${alone.length}곳`);
if (notes < 30) fails.push(`짧은 안내 글을 ${notes}곳밖에 못 쟀다`);
else if (alone.length > notes / 12) fails.push(`짧은 안내 글의 끝 글자가 혼자 남는다(${alone.length}/${notes}): ${alone.slice(0, 4).join(' ')}`);
if (pieces < 1000) fails.push(`낱말 꼬리표가 ${pieces}개뿐이다`);
for (const f of fails) console.log(`${lag ? 'WARN 배포 대기:' : '✗'} ${f}`);
verdict(`\n제목 줄바꿈 ${PAGES.length}쪽·꼬리표 ${pieces}개 ${fails.length ? `문제 ${fails.length}` : '정상'}`, fails.length && !lag);
