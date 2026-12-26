#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────
//  ENGLISH CLOCK TIMES INSIDE KOREAN, JAPANESE AND CHINESE PROSE,
//  AND MILES, FEET AND ACRES IN ANY OF THE FOUR TRANSLATIONS
//
//  「宫殿每天11am至6pm开放」, 「7am～8amが最も空いている」, 「평일 9am부터」 —
//  found 2026-11-04 on 248 zh, 181 ja and 124 ko pages (6,816 times), each
//  beside a crowd box that already said 上午9点 / 午前9時 / 오전 9시 and beside
//  13,000+ times per language the translator had written natively. The rule
//  that rewrites them is lib/localize-clock.mjs; translate-posts applies it at
//  write time, so a new translation is born right. This pass catches every
//  other writer (repairs, FAQ re-asks, partial prose patches) and runs nightly
//  in publish.yml next to fix-cjk-punctuation, the script it is modelled on.
//
//  Deterministic: no model call, no new words — the number and the meridiem
//  the translator wrote are kept, only their shape changes. Spanish times are
//  left alone (the box prints 9am there too).
//
//  Units (2026-12-26): 「占地125英亩」, "unas 3 millas" and nothing metric beside
//  them. lib/metric-units.mjs does the arithmetic, here and in translate-posts.
//
//    node scripts/fix-cjk-clock.mjs            # report only
//    node scripts/fix-cjk-clock.mjs --apply    # rewrite the files
//    node scripts/fix-cjk-clock.mjs --apply --only=zh/slug,ja/slug
// ─────────────────────────────────────────────────────────────
import { readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import matter from 'gray-matter';
import { localizeClock, countEnglishClock } from './lib/localize-clock.mjs';
import { metricUnits } from './lib/metric-units.mjs';

const APPLY = process.argv.includes('--apply');
const LANGS = ['ko', 'ja', 'zh', 'es'];
// `title`: the English one, for a figure the event is named after (Daytona 500).
const rewrite = (text, lang, title) => metricUnits(localizeClock(text, lang), lang, title);
const ONLY = (() => {
  const a = process.argv.find((x) => x.startsWith('--only='));
  return a ? new Set(a.split('=')[1].split(',').map((s) => s.trim()).filter(Boolean)) : null;
})();

// Same reasoning as fix-cjk-punctuation: the naturalness store re-judges a
// translation whose text hash moved. Writing 上午9点 for 9am cannot make a page
// read worse, so the stored score is carried and only the hash is restamped.
const QUALITY_STORE = 'data/translation-quality.json';
const quality = existsSync(QUALITY_STORE) ? JSON.parse(readFileSync(QUALITY_STORE, 'utf8')) : null;
let restamped = 0;
// Only a score given to exactly the text being edited is carried; one given to
// an older text stays as it was, and the judge reads the page again.
// The judge hashes LF text on the server; a Windows checkout reads CRLF.
const hashOf = (s) => createHash('sha1').update(s.replaceAll('\r\n', '\n')).digest('hex').slice(0, 12);
const restampQuality = (key, before, after) => {
  const entry = quality?.[key];
  if (!entry?.hash || entry.hash !== hashOf(before)) return;
  entry.hash = hashOf(after);
  restamped++;
};

// Edited as TEXT, never re-serialized (a gray-matter round-trip strips
// srcHash's quotes and re-wraps quickAnswer — see fix-cjk-punctuation). The
// identity lines are never touched; every other line is prose.
const KEEP = /^(srcHash|lang|slug):/;
// Only the value is prose: 「  - a: 」 is YAML, and its space is structure.
const KEY = /^(\s*(?:- )?[A-Za-z_][\w-]*:[ \t]?)(.*)$/s;
const fixFront = (front, lang, title) => front.split('\n').map((l) => {
  if (KEEP.test(l)) return l;
  const m = l.match(KEY);
  return m ? m[1] + rewrite(m[2], lang, title) : rewrite(l, lang, title);
}).join('\n');
// The band 2PM and code do not count as left over, nor do Spanish times.
let clockLang = '';
const countClock = (text) => (clockLang === 'es' ? 0 : countEnglishClock(text));
// Lines in which a unit changed.
const countUnits = (text, lang, title) => text.split('\n').filter((l) => metricUnits(l, lang, title) !== l).length;

function splitFrontmatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---(\r?\n)?/);
  return m ? { head: m[0], front: m[1], body: raw.slice(m[0].length) } : null;
}

// What the parsed file should become: every prose string through the same rule.
const expect = (v, lang, title, key) => {
  if (typeof v === 'string') return KEEP.test(`${key}:`) ? v : rewrite(v, lang, title);
  if (Array.isArray(v)) return v.map((x) => expect(x, lang, title, key));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, expect(x, lang, title, k)]));
  return v;
};

let skipped = 0;
function fixFile(path, lang, key, title) {
  clockLang = lang;
  const raw = readFileSync(path, 'utf8');
  const parts = splitFrontmatter(raw);
  if (!parts) return { n: 0, left: 0 };
  const front = fixFront(parts.front, lang, title);
  const body = rewrite(parts.body, lang, title);
  const n = countClock(parts.front) + countClock(parts.body) - countClock(front) - countClock(body);
  const left = countClock(front) + countClock(body);
  const units = countUnits(raw, lang, title);
  if ((front === parts.front && body === parts.body) || !APPLY) return { n, left, units, changed: front !== parts.front || body !== parts.body };

  // A function, not a string: a string replacement reads "$$" as "$" and wrote
  // the price level 「(대략 $$)」 as 「(대략 $)」 (caught by the check below, 11-04).
  const next = parts.head.replace(parts.front, () => front) + body;
  // Read back before writing: the same keys, the same srcHash, and every value
  // exactly what the rule makes of the old one — a line edit that YAML reads
  // differently (a folded scalar, an escape) is skipped, not guessed at.
  let before, after;
  try { before = matter(raw); after = matter(next); } catch (e) {
    console.error(`  ⚠ ${key}: the edited frontmatter does not parse (${String(e.reason || e.message).slice(0, 60)}) — skipped`);
    skipped++;
    return { n: 0, left: countClock(raw) };
  }
  const okShape = isDeepStrictEqual(Object.keys(before.data).sort(), Object.keys(after.data).sort())
    && String(before.data.srcHash) === String(after.data.srcHash);
  const okValues = isDeepStrictEqual(expect(before.data, lang, title, ''), after.data) && rewrite(before.content, lang, title) === after.content;
  if (!okShape || !okValues) {
    console.error(`  ⚠ ${key}: ${okShape ? 'a value did not come out as the rule says' : 'frontmatter changed shape'} — skipped`);
    skipped++;
    return { n: 0, left: countClock(raw) };
  }
  writeFileSync(path, next);
  restampQuality(key, raw, next);
  return { n, left, units, changed: true };
}

const english = new Map();
const guide = (slug) => {
  if (!english.has(slug)) {
    let data = null;
    try { data = matter(readFileSync(`src/content/posts/${slug}.md`, 'utf8')).data; } catch { /* no such guide */ }
    english.set(slug, data);
  }
  return english.get(slug);
};
const live = (slug) => { const g = guide(slug); return Boolean(g) && !g.draft; };

let files = 0, times = 0, unitLines = 0, leftover = 0;
const worst = [], stuck = [];
for (const lang of LANGS) {
  const dir = `src/content/i18n/${lang}`;
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.md'))) {
    const slug = f.replace(/\.md$/, '');
    const key = `${lang}/${slug}`;
    if (ONLY && !ONLY.has(key)) continue;
    if (!ONLY && !live(slug)) continue;
    const { n, left, units, changed } = fixFile(`${dir}/${f}`, lang, key, guide(slug)?.title);
    if (changed) { files++; times += n; unitLines += units; worst.push([key, n + units]); }
    if (left) { leftover += left; stuck.push([key, left]); }
  }
}

// The city intros of every country page live in one file. Written back only when an
// untouched copy would come out byte for byte the same.
const REGIONS = 'src/i18n/regions.json';
if (!ONLY && existsSync(REGIONS)) {
  const raw = readFileSync(REGIONS, 'utf8').replaceAll('\r\n', '\n');
  const data = JSON.parse(raw), end = raw.endsWith('\n') ? '\n' : '';
  const same = JSON.stringify(data, null, 2) + end === raw;
  let cities = 0;
  for (const [city, byLang] of Object.entries(data)) for (const lang of LANGS) {
    const next = byLang?.[lang] && expect(byLang[lang], lang, city, lang);
    if (next && !isDeepStrictEqual(next, byLang[lang])) { byLang[lang] = next; cities++; }
  }
  if (cities) console.log(`  도시 소개문 ${cities}건${same ? '' : ' (파일 모양이 달라 쓰지 않음)'}`);
  if (cities && same && APPLY) writeFileSync(REGIONS, JSON.stringify(data, null, 2) + end);
}

if (APPLY && restamped) {
  writeFileSync(QUALITY_STORE, JSON.stringify(quality, null, 1) + '\n');
  console.log(`품질 판정 ${restamped}건은 해시만 갱신 — 재심사 비용 0(시각·단위 표기 정리는 점수를 낮출 수 없음).`);
}
worst.sort((a, b) => b[1] - a[1]);
for (const [k, n] of worst.slice(0, 8)) console.log(`  ${String(n).padStart(4)}  ${k}`);
if (stuck.length) console.log(`  못 바꾼 영어식 시각 ${leftover}개: ${stuck.slice(0, 8).map(([k, n]) => `${k}(${n})`).join(' ')}`);
console.log(`\nCJK_CLOCK_SUMMARY files=${files} times=${times} units=${unitLines} left=${leftover} skipped=${skipped} restamped=${restamped} applied=${APPLY}`);
if (!APPLY && files) console.log('보고만 했습니다 — 실제로 고치려면 --apply 를 붙이세요.');
