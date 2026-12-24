// 차단기는 "막히는가" 와 "정상까지 막진 않는가" 둘 다 재야 한다.
//
// 특히 이 검사기는 전 사이트의 렌더 결과를 훑으므로, 오탐 하나가
// 6,600페이지에 걸쳐 터지면 아무도 안 보게 된다. 정상 통과 쪽 테스트가
// 차단 쪽만큼 중요하다.
//   node --test scripts/audit-rendered-pages.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT = join(process.cwd(), 'scripts', 'audit-rendered-pages.mjs');

function dist(pages) {
  const root = mkdtempSync(join(tmpdir(), 'rendered-'));
  mkdirSync(join(root, 'dist'), { recursive: true });
  for (const [name, html] of Object.entries(pages)) {
    const p = join(root, 'dist', name);
    mkdirSync(join(p, '..'), { recursive: true });
    writeFileSync(p, html, 'utf8');
  }
  return root;
}

const run = (cwd, ...args) => {
  try {
    return { code: 0, out: execFileSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' }) };
  } catch (e) {
    return { code: e.status ?? 1, out: String(e.stdout ?? '') };
  }
};

const ok = (body) => `<!DOCTYPE html><html><head><title>t</title></head><body><h1>Seoul</h1>${body}</body></html>`;

test('정상 페이지는 통과한다', () => {
  const root = dist({
    'index.html': ok('<p>Seoul in spring.</p><img src="/wall/a.webp" alt="Seoul">'),
    'a/index.html': ok('<p>Another page.</p>'),
  });
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /이상 없음/);
});

test('미치환 템플릿 변수를 잡는다 — /ko/tools/when-to-go 건', () => {
  const root = dist({ 'index.html': ok('<p>기온은 {city} 기준 최근 {years}년 평균값입니다.</p>') });
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /RENDERED-PAGE-PLACEHOLDER/);
});

test('하나인데 복수, 되풀이된 이름, 빈 괄호를 쪽의 언어에 맞춰 잡는다', () => {
  const root = dist({ 'es/regions/index.html': ok('<p>Avellaneda 1 guías</p><p>Inicio · Singapur · Singapur</p><h2>Faro ( )</h2>'), 'ko/index.html': ok('<p>1 guides</p>') });
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 1, r.out);
  for (const rule of ['ONE-PLURAL', 'NAME-TWICE', 'HOLLOW-BRACKET']) assert.match(r.out, new RegExp(`RENDERED-PAGE-${rule}: .* 1건`), rule);
});

test('글자로 보이는 강조 표시를 잡고, 별표가 원래 든 제목은 통과시킨다', () => {
  const root = dist({ 'ko/posts/a/index.html': ok('<div class="article-hero"></div><p>*보나 닛(bona nit)*이나</p>') });
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /RENDERED-PAGE-STRAY-ASTERISK/);
  const fine = dist({ 'ko/posts/a/index.html': ok("<div class=\"article-hero\"></div><p>F**kin' Problems</p>") });
  const g = run(fine);
  rmSync(fine, { recursive: true, force: true });
  assert.equal(g.code, 0, g.out);
});

test('JSON-LD 와 인라인 CSS 의 중괄호로는 터지지 않는다', () => {
  const root = dist({
    'index.html': ok(
      '<script type="application/ld+json">{"@type":"WebPage","name":"x"}</script>' +
      '<style>.a{color:red}.b{margin:0}</style>' +
      '<p>Real prose with no placeholder.</p>',
    ),
  });
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 0, r.out);
});

test('빈 src 와 alt 없는 img 를 잡는다', () => {
  const root = dist({
    'a/index.html': ok('<img src="" alt="x">'),
    'b/index.html': ok('<img src="/wall/b.webp">'),
  });
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /IMG-NO-SRC/);
  assert.match(r.out, /IMG-NO-ALT/);
});

test('빈 alt 는 장식용 이미지의 정당한 표기이므로 통과한다', () => {
  const root = dist({ 'index.html': ok('<img src="/wall/a.webp" alt="">') });
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 0, r.out);
});

// 이 검사기가 실제 dist 에서 처음 낸 세 건이 전부 이 모양이었다 (2026-09-11).
// 따옴표 안의 꺾쇠는 유효한 HTML이고, 태그의 끝이 아니다.
test('속성값 안의 꺾쇠로 태그를 자르지 않는다 — ITZY <TUNNEL VISION> 건', () => {
  const root = dist({
    'index.html': ok('<img src="/wall/a.webp" alt="Gira mundial de ITZY <TUNNEL VISION>">'),
  });
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 0, r.out);
});

test('제목의 꺾쇠가 본문 텍스트로 새어 오탐을 만들지도 않는다', () => {
  const root = dist({
    'index.html': ok('<a href="/x" title="ITZY <TUNNEL VISION>">tour</a><p>plain prose</p>'),
  });
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 0, r.out);
});

test('지난 날짜가 박힌 제휴 링크를 잡고, 미래 날짜는 통과시킨다', () => {
  const past = '2020-01-01';
  const future = new Date(Date.now() + 30 * 86400e3).toISOString().slice(0, 10);
  const bad = dist({ 'index.html': ok(`<a href="https://x.com/?checkIn=${past}&checkOut=${past}">stay</a>`) });
  const rb = run(bad);
  rmSync(bad, { recursive: true, force: true });
  assert.equal(rb.code, 1, rb.out);
  assert.match(rb.out, /STALE-DATE/);

  const good = dist({ 'index.html': ok(`<a href="https://x.com/?checkIn=${future}">stay</a>`) });
  const rg = run(good);
  rmSync(good, { recursive: true, force: true });
  assert.equal(rg.code, 0, rg.out);
});

test('h1 이 0개거나 2개면 잡는다', () => {
  const root = dist({
    'none/index.html': '<!DOCTYPE html><html><body><p>no heading</p></body></html>',
    'two/index.html': '<!DOCTYPE html><html><body><h1>a</h1><h1>b</h1></body></html>',
  });
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /H1-COUNT/);
});

test('embed·wall 같은 조각은 문서가 아니므로 보지 않는다', () => {
  const root = dist({ 'embed/crowd/x/index.html': '<html><body><p>fragment {n}</p></body></html>' });
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  // 볼 것이 하나도 없으므로 통과가 아니라 NOTHING-EXAMINED 여야 한다.
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /NOTHING-EXAMINED/);
});

test('dist 가 없으면 통과하지 않는다', () => {
  const root = mkdtempSync(join(tmpdir(), 'rendered-'));
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /RENDER-UNCHECKED/);
});

test('한 템플릿의 결함이 수백 페이지에 퍼져도 보고는 표본 3건 + 총계다', () => {
  const pages = {};
  for (let i = 0; i < 40; i++) pages[`p${i}/index.html`] = ok('<p>{city}</p>');
  const root = dist(pages);
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /40건/);
  // 40줄이 아니라 표본 3줄만 나온다.
  assert.ok(r.out.split('\n').filter((l) => l.includes('/index.html')).length <= 3, r.out);
});

// 2026-09-12: 도구 허브 여섯 곳이 사진 대신 브랜드 카드를 내보내고 있었는데
// 개발 서버도 단위 테스트도 전부 초록이었다. 빌드된 HTML 만이 알고 있었다.
const ogPage = (img) =>
  `<!DOCTYPE html><html><head><title>t</title>` +
  (img ? `<meta property="og:image" content="${img}">` : '') +
  `</head><body><h1>Tool</h1><p>x</p></body></html>`;

test('도구 허브가 브랜드 기본 카드를 공유하면 잡는다', () => {
  const root = dist({
    'tools/best-time/index.html': ogPage('https://wanderatlasguides.com/og-default.jpg'),
    'ko/tools/when-to-go/index.html': ogPage('https://wanderatlasguides.com/og-default.jpg'),
  });
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /OG-DEFAULT/);
});

test('og:image 가 아예 없는 도구 허브도 잡는다', () => {
  const root = dist({ 'itinerary/index.html': ogPage(null) });
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /OG-DEFAULT/);
});

test('진짜 사진을 공유하는 허브는 통과한다', () => {
  const root = dist({
    'tools/best-time/index.html': ogPage('https://wanderatlasguides.com/og/217a13db1afb3e8f.webp'),
    'ko/itinerary/index.html': ogPage('https://wanderatlasguides.com/og/bc37734375e38b3d.webp'),
  });
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 0, r.out);
});

test('규칙 대상이 아닌 페이지는 기본 카드를 써도 통과한다', () => {
  const root = dist({
    'about/index.html': ogPage('https://wanderatlasguides.com/og-default.jpg'),
    'tools/best-time/deeper/index.html': ogPage('https://wanderatlasguides.com/og-default.jpg'),
  });
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 0, r.out);
});

test('사진을 쓰기로 한 목록 허브도 규칙에 든다 (2026-09-13 확장)', () => {
  const root = dist({
    'destinations/index.html': ogPage('https://wanderatlasguides.com/og-default.jpg'),
    'ko/regions/index.html': ogPage('https://wanderatlasguides.com/og-default.jpg'),
    'ja/events/index.html': ogPage('https://wanderatlasguides.com/og-default.jpg'),
  });
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /3건/);
});

// 브랜드 카드가 맞는 자리 — 여기까지 잡으면 아무도 이 검사기를 안 켠다.
test('소개·약관·API 같은 페이지는 기본 카드를 써도 통과한다', () => {
  const root = dist({
    'about/index.html': ogPage('https://wanderatlasguides.com/og-default.jpg'),
    'ko/methodology/index.html': ogPage('https://wanderatlasguides.com/og-default.jpg'),
    'privacy/index.html': ogPage('https://wanderatlasguides.com/og-default.jpg'),
    'api/index.html': ogPage('https://wanderatlasguides.com/og-default.jpg'),
    'ko/essentials/visa/index.html': ogPage('https://wanderatlasguides.com/og-default.jpg'),
    'ko/free/trip-checklist/index.html': ogPage('https://wanderatlasguides.com/og-default.jpg'),
  });
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 0, r.out);
});

// ---- rule 6: 지나간 달 제목 (2026-09-14) ----
// 9월에 열어 본 이벤트 허브 맨 위가 "2026년 6월" 이었다. 6개월짜리 전시가
// 시작한 달에 걸려 있었기 때문. 라벨은 사이트와 똑같이 Intl 로 만들어 맞춘다.
const monthLabel = (back, code = 'en') => {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
  return d.toLocaleDateString(code, { month: 'long', year: 'numeric', timeZone: 'UTC' });
};
const hubPage = (label) =>
  `<!DOCTYPE html><html><head><title>t</title>` +
  `<meta property="og:image" content="https://wanderatlasguides.com/wall/hoi-an.webp">` +
  `</head><body><h1>Events</h1>` +
  `<section><div class="rule-head"><h2 class="kicker">${label}</h2></div></section>` +
  `</body></html>`;

test('예정 이벤트 허브에 지나간 달 제목이 있으면 막는다', () => {
  const root = dist({
    'events/index.html': hubPage(monthLabel(3)),
    'ko/events/index.html': hubPage(monthLabel(1, 'ko')),
    'ja/events/vietnam/index.html': hubPage(monthLabel(12, 'ja')),
  });
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /PAST-MONTH-HEAD/);
  assert.match(r.out, /3건/);
});

test('이번 달·다음 달 제목과 "진행 중" 제목은 통과한다', () => {
  const root = dist({
    'events/index.html': hubPage(monthLabel(0)),
    'ko/events/index.html': hubPage(monthLabel(-2, 'ko')),
    'es/events/index.html': hubPage('En curso'),
    'zh/events/index.html': hubPage(monthLabel(-1, 'zh-Hans')),
  });
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 0, r.out);
});

// 2026-11-01: 빌드는 10-31 23:12 UTC 에 시작, 이 검사는 자정 뒤에 돌아 그날
// 맞게 만든 "octubre de 2026" 55쪽을 지난 달로 신고했다. 판정 기준은 빌드가
// dist/build-day.txt 에 남긴 날짜다.
test('빌드한 날 기준으로 판정한다 — 자정을 넘겨 돌아도 그날 맞던 제목은 통과', () => {
  const root = dist({
    'es/events/australia/index.html': hubPage('octubre de 2026'),
    'build-day.txt': '2026-10-31\n',
  });
  const r = run(root);
  writeFileSync(join(root, 'dist', 'build-day.txt'), '2026-11-01\n');
  const r2 = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 0, r.out);
  assert.equal(r2.code, 1, r2.out);
  assert.match(r2.out, /PAST-MONTH-HEAD/);
});

test('이벤트 허브가 아닌 페이지의 지난 달 제목은 규칙 밖이다', () => {
  // 예: 여행기·연표처럼 과거를 말하는 것이 정상인 페이지.
  const root = dist({ 'destinations/index.html': hubPage(monthLabel(5)) });
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 0, r.out);
});

// ---- rule 7: <main> 중복 (2026-09-14) ----
test('<main> 이 둘이면 막고, 하나면 통과한다', () => {
  const two = dist({ 'guide/index.html': ok('<main id="main"><main class="wc"><p>x</p></main></main>') });
  const r1 = run(two);
  rmSync(two, { recursive: true, force: true });
  assert.equal(r1.code, 1, r1.out);
  assert.match(r1.out, /MAIN-COUNT/);

  const one = dist({ 'guide/index.html': ok('<main id="main"><div class="wc"><p>x</p></div></main>') });
  const r2 = run(one);
  rmSync(one, { recursive: true, force: true });
  assert.equal(r2.code, 0, r2.out);
});

// 2026-09-14: Astro 는 alt="" 를 값 없는 `alt` 로 쓴다. HTML 에서 둘은 같은 뜻
// (장식용 이미지)인데, 검사기가 `alt=` 만 알아봐서 사진 없는 카드 260장을
// "alt 없음"으로 잡았다. 값 없는 속성은 빈 값이다. data-alt 는 alt 가 아니다.
test('값 없는 alt 는 빈 alt 로 읽고, data-alt 만 있는 img 는 여전히 잡는다', () => {
  const okRoot = dist({
    'a/index.html': ok('<img src="/images/placeholder-market.svg" alt width="600" height="400">'),
    'b/index.html': ok("<img src='/x.webp' alt='Seoul'>"),
  });
  const r1 = run(okRoot);
  rmSync(okRoot, { recursive: true, force: true });
  assert.equal(r1.code, 0, r1.out);

  const badRoot = dist({ 'c/index.html': ok('<img src="/x.webp" data-alt="Seoul">') });
  const r2 = run(badRoot);
  rmSync(badRoot, { recursive: true, force: true });
  assert.equal(r2.code, 1, r2.out);
  assert.match(r2.out, /IMG-NO-ALT/);
});

// 코덱스 재현(2026-09-14): 따옴표 안의 단어를 속성 이름으로 읽으면 안 된다.
test('속성값 안의 단어는 속성이 아니다 — title 안의 src, src 안의 alt', () => {
  const okRoot = dist({ 'a/index.html': ok('<img title="Use src for the image" src="/x.webp" alt="Place">') });
  const r1 = run(okRoot);
  rmSync(okRoot, { recursive: true, force: true });
  assert.equal(r1.code, 0, r1.out);

  const badRoot = dist({ 'b/index.html': ok('<img src="/photos/the alt view.webp">') });
  const r2 = run(badRoot);
  rmSync(badRoot, { recursive: true, force: true });
  assert.equal(r2.code, 1, r2.out);
  assert.match(r2.out, /IMG-NO-ALT/);
});

// 2026-09-22 — 사진 없이 공개한 가이드는 활자 표지로 연다. 표지가 사라지면
// 페이지가 "제목 다음 바로 본문"으로 돌아가는데, 그건 템플릿이 돌아야만
// 보이는 결함이라 단위 테스트로는 안 잡힌다.
test('사진 없는 가이드가 표지 없이 나가면 잡는다', () => {
  const root = dist({ 'posts/seoul-dallas-pizza/index.html': ok('<p>Tucked in Mullae-dong.</p>') });
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /POST-NO-HERO/);
});

test('사진 히어로로도 활자 표지로도 통과한다 — 번역본 포함', () => {
  const root = dist({
    'posts/a/index.html': ok('<figure class="article-hero"><img src="/wall/a.webp" alt="A"></figure>'),
    'ko/posts/b/index.html': ok('<figure class="article-hero article-hero--typeset"><div class="typeset typeset--hero"><strong class="typeset-name">Dallas Pizza</strong></div></figure>'),
  });
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 0, r.out);
});

test('가이드가 아닌 페이지는 히어로를 요구하지 않는다', () => {
  const root = dist({
    'regions/seoul/index.html': ok('<p>Seoul hub.</p>'),
    'itinerary/seoul-3-days/index.html': ok('<p>Three days.</p>'),
  });
  const r = run(root);
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.code, 0, r.out);
});
