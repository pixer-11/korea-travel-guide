// We inspect every ingredient and almost never the finished plate.
//
// Of the 37 audits in this folder, three read dist/. The rest read markdown
// frontmatter, translation JSON and data files — the INPUTS. So a defect that
// only exists after the templates run is invisible to all of them, and the
// only thing that ever finds one is a person opening the live site. That is
// the whole reason a fresh pair of eyes keeps coming back with "new" defects
// that have in fact been shipping for weeks.
//
// The 2026-09-10 site diagnosis is the proof. Of its eight P0 items, five were
// this shape and every one of them survived a green CI:
//
//   {city} / {years} printed literally      — the i18n string and its caller
//                                             disagreed; no source file is wrong
//   a section rendered as heading + nothing — a lazily-mounted widget's empty div
//   img with an empty src
//   an affiliate link whose date had passed
//   a page with no h1, or with two
//
// Every one is obvious in the built HTML and invisible in the source. So this
// reads the built HTML.
//
// Rules for what goes in here: a finding must be mechanical, must not need a
// judgement call, and must not fire on anything we do deliberately. Anything
// fuzzier belongs in a checker of its own where its false positives can be
// tuned without switching this one off.
//
//   node scripts/audit-rendered-pages.mjs            (needs dist/ — run after a build)
//   node scripts/audit-rendered-pages.mjs --limit 300  (spot check while iterating)
import { readdirSync, readFileSync, existsSync } from 'fs';
import { requireExamined } from './lib/examined.mjs';
import { strayAsterisks } from './lib/stray-asterisks.mjs';
import { labelSlips } from './lib/label-slips.mjs';

const NL = String.fromCharCode(10);
const LIMIT = (() => {
  const i = process.argv.indexOf('--limit');
  return i > 0 ? Number(process.argv[i + 1]) || 0 : 0;
})();

// A build that "succeeded" with no dist is a build we could not check, not a
// site with no defects (2026-09-07 class repair).
if (!existsSync('dist')) {
  console.log('RENDER-UNCHECKED: dist/ 없음 — 아무것도 검사하지 못했다. 빌드 먼저.');
  process.exit(1);
}

// ---- what we strip before looking at anything ----
// Script and style bodies are not page text: JSON-LD is full of braces, and
// inline CSS is full of everything. Strip them first or every page "fails".
const stripCode = (h) =>
  h
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');

// A tag ends at the first `>` that is NOT inside an attribute's quotes. Naive
// `<[^>]*>` gets this wrong the moment a title contains an angle bracket, and
// ours do: an ITZY tour is called `<TUNNEL VISION>`, so its alt text reads
//   alt="Gira mundial de ITZY <TUNNEL VISION>"
// which is perfectly valid HTML — inside quotes, `<` and `>` are ordinary
// characters — and which the naive pattern chops in half. That cost this audit
// three false findings on its first real run, which is exactly the shape that
// gets an audit ignored.
const TAG = (name) => new RegExp(`<${name}\\b(?:[^>"']|"[^"]*"|'[^']*')*>`, 'gi');
const ANY_TAG = /<\/?[a-zA-Z][a-zA-Z0-9-]*(?:[^>"']|"[^"]*"|'[^']*')*>|<\/[a-zA-Z][^>]*>/g;

const textOf = (h) => stripCode(h).replace(ANY_TAG, ' ');

// ---- rule 1: an i18n placeholder printed instead of filled ----
// `{city}`, `{years}`, `{n}`, `{country}` … The shape is deliberately tight —
// a lowercase identifier alone inside braces — because prose legitimately
// contains braces in other shapes and we must not fire on those.
const PLACEHOLDER = /\{[a-z][a-zA-Z0-9_]{0,20}\}/g;

// ---- rule 2: images ----
const IMG = TAG('img');
// An attribute's value, or null when the tag does not carry it. HTML spells a
// value three ways — "double", 'single', unquoted — and also allows a bare
// attribute with no value, which means the empty string. Astro renders alt=""
// as a bare `alt`; until 2026-09-14 this reader called that "missing" and
// flagged 260 correctly decorative placeholder images.
//
// The tag is read attribute by attribute, each quoted value consumed whole, so
// a word INSIDE a value is never taken for an attribute name. The first version
// of this fix searched for " alt" anywhere in the tag, and a Codex review showed
// it reading src="" out of title="Use src for the image" and alt="" out of
// src="/photos/the alt view.webp" (2026-09-14). data-alt is its own name.
const ATTRS = /\s([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
const attr = (tag, name) => {
  const inner = String(tag).replace(/^<[^\s>\/]+/, '').replace(/\/?>$/, '');
  const want = name.toLowerCase();
  for (const m of inner.matchAll(ATTRS)) {
    if (m[1].toLowerCase() === want) return m[2] ?? m[3] ?? m[4] ?? '';
  }
  return null;
};

// ---- rule 3: affiliate date parameters that have gone stale ----
// The site is rebuilt daily, so a date parameter is only ever wrong if someone
// hardcoded it. Compared against the BUILD's own date, not a fixed string.
const DATE_PARAM = /(?:checkIn|checkOut|check_in|check_out|depart_date|return_date)=(\d{4}-\d{2}-\d{2})/g;
// The day the pages were rendered for (astro.config.mjs writes it), not the
// day this audit happens to run. 2026-11-01: the build started 23:12 UTC on
// 10-31, this audit ran after midnight, and 55 hub pages were reported for an
// "October" heading that was correct on the day they were built
// (audit-feed-noindex.mjs has read the stamp since 10-03).
const stamped = existsSync('dist/build-day.txt') ? readFileSync('dist/build-day.txt', 'utf8').trim() : '';
const today = /^\d{4}-\d{2}-\d{2}$/.test(stamped) ? stamped : new Date().toISOString().slice(0, 10);

// ---- rule 4: exactly one h1 ----
const H1 = /<h1\b[^>]*>/gi;

// ---- rule 5: a hub meant to share a photograph, sharing the brand card ----
// On 2026-09-12 the six tool hubs were wired to real photos, the dev server
// showed all six, every unit test passed — and the deploy shipped six brand
// cards. The helper read the markdown through import.meta.url, and that path
// only resolves when the module runs from source; bundled, it returned
// undefined, and a missing photo falls back to the default BY DESIGN. So it
// failed silently everywhere except in the built HTML. Nothing but this file
// could have caught it, which is the same lesson as the other four rules.
//
// The list is the POLICY, so it is written out rather than inferred: a hub with
// real guides under it unfurls as one of their photographs, and a page about
// us or about the rules unfurls as the brand card. /about/, /methodology/,
// /privacy/, /terms/, /newsletter/, /my-trip/, /free/trip-checklist/, /api/,
// /flights/ and the abstract essentials topics are DELIBERATELY on the default
// — a photograph of a temple over the privacy policy would be worse, not
// better. If that ever changes, this regex is the one place to change it.
const OG_MUST_BE_REAL =
  /^\/(?:[a-z]{2}\/)?(?:tools\/(?:when-to-go|best-time|whats-closed|holiday-overlap|esim|widget)|itinerary|destinations|regions|events)\/index\.html$/;
const OG_TAG = /<meta\b(?:[^>"']|"[^"]*"|'[^']*')*property="og:image"(?:[^>"']|"[^"]*"|'[^']*')*>/i;

// ---- rule 6: an events hub heading that names a month already gone ----
// The hubs filed every card under the month its run STARTS, so a six-month
// exhibition that opened in June sat under "June 2026" at the top of a page
// titled "Upcoming events" — in September (2026-09-14). Long museum runs make
// this the normal case, not an accident.
//
// Detecting it in five locales without parsing five date formats: build the
// exact labels the site itself would print for every month from three years
// ago to last month, with the same Intl call and the same locale codes, and
// flag a heading that IS one of them. No parsing, no locale guesswork, and a
// heading for this month or any future month can never match.
const EVENTS_PAGE = /^\/(?:[a-z]{2}\/)?events\//;
const PAST_MONTH_LABELS = (() => {
  const out = new Set();
  const now = new Date(`${today}T12:00:00Z`);
  for (const code of ['en', 'ko', 'ja', 'es', 'zh-Hans']) {
    for (let back = 1; back <= 36; back++) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
      out.add(d.toLocaleDateString(code, { month: 'long', year: 'numeric', timeZone: 'UTC' }));
    }
  }
  return out;
})();
const KICKER = /<h2\b(?:[^>"']|"[^"]*"|'[^']*')*class="kicker"(?:[^>"']|"[^"]*"|'[^']*')*>([^<]*)<\/h2>/gi;

// Pages that are fragments by design, not documents.
// A guide page, in any language. Roundups and hubs live elsewhere.
const POST_PAGE = /^\/(?:[a-z]{2}\/)?posts\//;
const ARTICLE_HERO = /class="article-hero\b/;

const SKIP_DIRS = new Set(['embed', 'wall', '_astro', 'og', 'api']);

const findings = [];
const seen = new Map(); // rule → count, so one broken template is one line
let pages = 0;

function record(rule, page, detail) {
  const list = seen.get(rule) ?? [];
  list.push({ page, detail });
  seen.set(rule, list);
}

function check(page, html) {
  pages++;
  const text = textOf(html);
  const body = stripCode(html);

  for (const m of text.matchAll(PLACEHOLDER)) record('PLACEHOLDER', page, m[0]);

  // ---- rule 9: emphasis marks printed as asterisks ----
  // 267 Korean, Japanese and Chinese article files were showing them on
  // 2026-12-24; every source file was valid markdown, so nothing but the
  // built page could say so.
  for (const s of strayAsterisks(html)) record('STRAY-ASTERISK', page, s);

  // ---- rules 10-12: "1 guides", "e-Visa · e-Visa", "Lighthouse ( )" ----
  // About 700 of them on 2026-12-24, on 200 pages (lib/label-slips).
  for (const [rule, what] of labelSlips(html, /^\/(ko|ja|es|zh)\//.exec(page)?.[1] ?? 'en')) record(rule, page, what);

  for (const tag of body.match(TAG('img')) ?? []) {
    const src = attr(tag, 'src');
    if (src === null || src.trim() === '') record('IMG-NO-SRC', page, tag.slice(0, 80));
    else if (attr(tag, 'alt') === null) record('IMG-NO-ALT', page, src.slice(0, 70));
  }

  for (const m of body.matchAll(DATE_PARAM)) {
    if (m[1] < today) record('STALE-DATE', page, m[0]);
  }

  const h1s = (html.match(H1) ?? []).length;
  if (h1s !== 1) record('H1-COUNT', page, `h1 ${h1s}개`);

  // ---- rule 7: at most one <main> ----
  // BaseLayout wraps every page in <main id="main">. The "What's closed" tool
  // opened a second <main> inside it (found 2026-09-14): two main landmarks,
  // which assistive technology announces as two separate pages. Counted in the
  // code-stripped body so a "<main" inside a script string cannot trip it.
  const mains = (body.match(/<main\b/gi) ?? []).length;
  if (mains > 1) record('MAIN-COUNT', page, `main ${mains}개`);

  if (EVENTS_PAGE.test(page)) {
    for (const m of body.matchAll(KICKER)) {
      const label = m[1].trim();
      if (PAST_MONTH_LABELS.has(label)) record('PAST-MONTH-HEAD', page, label);
    }
  }

  // ---- rule 8: a guide opens with a hero, photo or not ----
  // Nine guides are live with no photograph on purpose, and until 2026-09-22
  // they opened with the title and then straight into the body — on a site
  // where every other guide opens with a picture, that read as a page that had
  // failed to load. They now wear a typeset plate (TypesetPlate.astro). Both
  // shapes carry `article-hero`, so a guide page with neither means the
  // fallback was dropped somewhere and the empty slot is back — which no unit
  // test can see, because it only exists once the template has run.
  if (POST_PAGE.test(page) && !ARTICLE_HERO.test(body)) record('POST-NO-HERO', page, '(사진도 표지도 없다)');

  if (OG_MUST_BE_REAL.test(page)) {
    const tag = html.match(OG_TAG)?.[0] ?? '';
    const url = attr(tag, 'content') ?? '';
    if (!url || /og-default/.test(url)) record('OG-DEFAULT', page, url || '(og:image 없음)');
  }
}

(function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (LIMIT && pages >= LIMIT) return;
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) walk(p);
    } else if (e.name.endsWith('.html')) {
      check(p.replace(/^dist/, ''), readFileSync(p, 'utf8'));
    }
  }
})('dist');

const LABEL = {
  PLACEHOLDER: '치환되지 않은 템플릿 변수가 화면에 그대로 나온다',
  'IMG-NO-SRC': 'src 가 비어 있는 img 태그',
  'IMG-NO-ALT': 'alt 가 없는 img 태그',
  'STALE-DATE': '제휴 링크의 날짜 파라미터가 과거다',
  'H1-COUNT': 'h1 이 정확히 하나가 아니다',
  'OG-DEFAULT': '사진을 공유하기로 한 허브가 브랜드 기본 카드를 공유하고 있다',
  'PAST-MONTH-HEAD': '예정 이벤트 목록에 이미 지나간 달 제목이 붙어 있다',
  'MAIN-COUNT': '한 페이지에 <main> 이 둘 이상 있다',
  'STRAY-ASTERISK': '강조 표시(*)가 글자로 그대로 보인다',
  'ONE-PLURAL': '하나인데 복수로 적혔다 ("1 guides")',
  'NAME-TWICE': '같은 이름이 나란히 두 번 나온다',
  'HOLLOW-BRACKET': '속이 빈 괄호가 보인다',
  'POST-NO-HERO': '가이드가 사진도 활자 표지도 없이 제목 바로 본문으로 시작한다',
};

let total = 0;
for (const [rule, list] of seen) {
  total += list.length;
  // One broken template shows up on hundreds of pages; naming three of them
  // and the count is what a person can act on. A wall of 1,200 identical
  // lines is the shape that gets an audit switched off.
  const sample = list.slice(0, 3).map((x) => `${x.page} (${x.detail})`);
  findings.push(`RENDERED-PAGE-${rule}: ${LABEL[rule]} — ${list.length}건${NL}    ${sample.join(NL + '    ')}`);
}

for (const f of findings) console.log(f);
requireExamined(pages, '렌더된 페이지', 'dist 가 비었나? 빌드가 정말 끝났는지 확인할 것');
console.log(total
  ? `${NL}❌ ${pages}개 페이지에서 ${total}건. 원인은 대개 템플릿 한 곳이다.`
  : `${NL}✓ ${pages}개 페이지 — 미치환 변수·빈 이미지·지난 날짜·h1 이상 없음.`);
process.exit(total ? 1 : 0);
