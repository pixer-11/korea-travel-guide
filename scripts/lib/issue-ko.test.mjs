// The Telegram digest is the owner's only view of most checks, so a message
// shape it cannot read is a warning that never arrives. These pin the two ways
// that has happened: an unmapped code, and a bullet glyph nobody stripped.
import test from 'node:test';
import assert from 'node:assert/strict';
import { koDigest, koIssueLine } from './issue-ko.mjs';

test('✗ findings are read as findings, not as "대상 미상"', () => {
  const out = koIssueLine('  ✗ DESIGN-CROWD-PALETTE: crowd chart palette regressed (busy must be #e08574)');
  assert.match(out, /혼잡도 그래프 색/);
  assert.doesNotMatch(out, /대상 미상/);
  assert.doesNotMatch(out, /[A-Za-z]{4,}\s+[A-Za-z]{3,}/, `English survived: ${out}`);
});

test('every design-uniformity code has Korean of its own', () => {
  const codes = [
    'DESIGN-CROWD-PALETTE', 'DESIGN-NEWSLETTER-CQ', 'DESIGN-ICON-PLATE',
    'DESIGN-COLOR-SCHEME', 'DESIGN-REGION-TILE', 'DESIGN-DIST-STALE',
  ];
  for (const code of codes) {
    const out = koIssueLine(`  ✗ ${code}: something in English`);
    assert.doesNotMatch(out, /점검 필요 \(코드/, `${code} is unmapped: ${out}`);
  }
});

test('an icon-plate finding names which icon', () => {
  assert.match(koIssueLine('  ✗ DESIGN-ICON-PLATE: icon plate missing for ".hotels-ico"'), /hotels-ico/);
});

// A whole-site check names no file. It used to be announced as "대상 미상",
// which reads as a second problem sitting next to the real one.
test('a finding with no file drops the empty location prefix', () => {
  assert.match(koIssueLine('✗ DESIGN-NEWSLETTER-CQ: gone'), /^• 뉴스레터/);
});

test('a clean audit run digests to nothing at all', () => {
  const clean = ['  ✓ crowd chart: busy=red, mid=beige', '  ✓ icon plate: .plan-ico', '', '✅ All design-uniformity checks passed'].join('\n');
  assert.equal(koDigest(clean), '');
});

test('a failing run still counts and shows its findings', () => {
  const dirty = [
    '  ✓ icon plate: .plan-ico',
    '  ✗ DESIGN-REGION-TILE: region tiles without a photo: 3 (Nantou, Taitung, Pasay City)',
    '  ✗ DESIGN-COLOR-SCHEME: color-scheme: dark missing from system-dark path',
    '',
    '❌ 2 uniformity check(s) failed',
  ].join('\n');
  const out = koDigest(dirty);
  assert.match(out, /문제 2건/); // the tally line is the run's own count, not a third finding
  assert.match(out, /검은 상자/);
  assert.match(out, /다크 모드/);
});

test('a validator closing tally is chrome, not a second finding', () => {
  const stdout = [
    'REGION-OUTLIER: koh-phi-phi-x.md — 36.4 km from the centre; address names Krabi',
    '',
    '1 post(s) whose region does not match their address or coordinates.',
  ].join('\n');
  const digest = koDigest(stdout);
  assert.match(digest, /^문제 1건/);
  assert.ok(!digest.includes('대상 미상'), digest);
});

// 2026-09-08: the tense audit prints two parenthesised asides after its count
// line. Neither names a file, neither is a finding, and both are English — so
// they reached the owner as two "점검 항목 — 실행 로그 확인 필요" lines above the
// two real ones. Context in parentheses is chrome, exactly like a tally.
test('a parenthesised aside is chrome, not a finding', () => {
  const stdout = [
    '64 finished, published event(s); 2 translation(s) still read as upcoming',
    '(13 finished event(s) are quarantined drafts — not published, not counted)',
    '(4 more say "before the show", which is not a tense error — not counted)',
    'ENDED-EVENT-I18N-TENSE: ko/barcelona-the-weeknd — ended 2026-09-01, still says "진행됩니다"',
    'ENDED-EVENT-I18N-TENSE: ko/bhubaneswar-meet — ended 2026-08-22, still says "진행됩니다"',
  ].join('\n');
  const digest = koDigest(stdout);
  assert.match(digest, /^문제 2건/, digest);
  assert.ok(!digest.includes('실행 로그 확인 필요') && !digest.includes('대상 미상'), digest);
});

test('a parenthesised line that names a file is still a finding', () => {
  const digest = koDigest('(see broken-post.md — the hero is missing)');
  assert.match(digest, /문제 1건/, digest);
});

// 09-25: 번역 검사 줄이 "점검 항목 — 파일"로만 나갔다. 사유가 한국어로 보여야 한다.
test('번역 검사 사유가 한국어로 나온다', () => {
  assert.equal(koIssueLine('• posts/zh/austin-texas-farmers-market-at-mueller.md: broken-bold'),
    '• zh 번역 · austin-texas-farmers-market-at-mueller — 굵게 표시(**)가 깨져 별표가 그대로 보임');
  assert.match(koIssueLine('• essentials/ko/japan.md: broken-syllable, translator-chatter'), /한글 글자가 깨져.*번역기의 잡담/);
  assert.doesNotMatch(koIssueLine('• posts/es/x.md: cjk-leak'), /점검 항목/);
});

test('대문자 사유가 섞여도 번역 검사 줄을 알아본다 (코덱스 09-26)', () => {
  const out = koIssueLine('• posts/zh/a.md: broken-bold, MISSING-SRCHASH');
  // MISSING-SRCHASH got its own Korean on 11-01; the point is both reasons show.
  assert.match(out, /굵게 표시.*원문 확인 표시\(srcHash\)/);
});

// 2026-10-05: 61 unreviewed event heroes reached the owner as "문제 248건", most
// lines "대상 미상" — every detail line and the closing advice were counted —
// and audit-rating-floor's clean ⭐ headline read as one problem.
test('detail lines (↳), ⭐ headlines and "(es)" tallies are not findings', async () => {
  const { koDigest } = await import('./issue-ko.mjs');
  const out = [
    '132 event hero(es) whose filename barely names the event; 2 of them unreviewed',
    'EVENT-HERO-IDENTITY: abu-dhabi-tarkan-live-in-abu-dhabi.md — photo: Tarkan_en_concert.JPG',
    '    ↳ post : TARKAN Live in Abu Dhabi',
    '    ↳ shared word(s): tarkan',
    'EVENT-HERO-IDENTITY: adana-world-rak-festival.md — photo: Adana_Raki_Festival2.jpg',
    '    ↳ post : World Raki Festival',
    '↳ A person has to read these: does the FILENAME describe this event, this artist?',
  ].join('\n');
  const d = koDigest(out);
  assert.match(d, /^문제 2건/);
  assert.match(d, /abu-dhabi-tarkan-live-in-abu-dhabi\.md/);
  assert.doesNotMatch(d, /대상 미상/);
  assert.equal(koDigest('⭐ 평점 기준선 감사 — 1974편 검사\n✓ 기준선 아래 공개글 없음.'), '');
});

// 2026-10-27: the price audit's real output reached the owner as "문제 2건" over
// six "점검 항목 — 대상 미상" and a "점검 항목 — 수준". Run the audit itself, not
// a hand-copied sample of it, so its next format change is caught here.
test('지어낸 가격 감사의 실제 출력이 한국어 알림으로 읽힌다', async () => {
  const { koDigest } = await import('./issue-ko.mjs');
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { spawnSync } = await import('node:child_process');
  const root = mkdtempSync(join(tmpdir(), 'money-'));
  mkdirSync(join(root, 'src/content/posts'), { recursive: true });
  const post = (q) => `---\ntitle: T\nquickAnswer: "${q}"\n---\nBody.\n`;
  writeFileSync(join(root, 'src/content/posts/bali-warung.md'), post('A plate runs about Rp 35.000.'));
  writeFileSync(join(root, 'src/content/posts/clean.md'), post('Mid-range for the area.'));
  const audit = new URL('../audit-money-claims.mjs', import.meta.url);
  const run = spawnSync(process.execPath, [audit.pathname.replace(/^\/(\w:)/, '$1')], { cwd: root, encoding: 'utf8' });
  assert.equal(run.status, 1, run.stdout + run.stderr);
  const d = koDigest(run.stdout);
  assert.match(d, /^문제 1건/);
  assert.match(d, /bali-warung\.md — 출처 없는 금액/);
  assert.doesNotMatch(d, /대상 미상|점검 항목/);
});

test('보류-공개 검사: 안내문은 문제로 세지 않는다 (2026-10-15)', () => {
  const out = '3 post(s) carry a hold; 1 of them are still published\n'
    + 'HELD-BUT-PUBLISHED: a.md — heldReason: wrong-venue-photo, but draft is not true\n\n'
    + '↳ A hold means the page must not be live. Set draft: true, or clear the reason deliberately.\n';
  const d = koDigest(out);
  assert.match(d, /^문제 1건/);
  assert.doesNotMatch(d, /대상 미상/);
});

test('예정 행사 과거형: 글 이름과 한국어 설명으로 나간다 (2026-10-15)', () => {
  const line = koIssueLine('UPCOMING-EVENT-PAST-TENSE: hong-kong-stray-kids.md — runs 2026-12-05 but says "It was held on December 5, 2026."');
  assert.match(line, /hong-kong-stray-kids\.md/);
  assert.match(line, /과거형/);
});

// 2026-10-29: "REGION SPELLING TWIN" reached the owner as "점검 항목 — 파일",
// and a sweep of every message validate-content.mjs can print found 16 more
// with no Korean. Each one, in the shape that script prints it.
test('every validate-content message shape has Korean of its own', () => {
  const f = 'cebu-city-sinulog-festival.md';
  const lines = [
    `REGION SPELLING TWIN "Cebu City" vs "Cebu" (Philippines) — one city split into two hubs; adopt "Cebu": ${f}`,
    `REGION NAME COLLISION "Chinatown" spans countries (Singapore: a.md vs Thailand: ${f}) — qualify the new region name`,
    `PLACEHOLDER region "Various" — anchor the event to its finish/start city: ${f}`,
    `EDITOR-NOTE in description: ${f} — the repair left its note where the edit belonged: "Note: x"`,
    `FILLER "A Visitor's Guide" in title (title-rule regression): ${f}`,
    `IMAGE TRACKING-QUERY — hero URL carries utm params (content blockers will hide this photo): ${f}`,
    `LLM-NOTE leaked in posts/${f} — the writer talking to itself: "Here is the repaired markdown body:"`,
    `FIELD-NAME in posts/${f}: "priceLevel" — a key of our own data stands in a sentence`,
    `BODY-H1 in posts/${f}: "# Eight days, one trophy" gives the page a second <h1> — a section starts with "##"`,
    `STUB-BODY: ${f} — 120-char article ("…end")`,
    `PROMPT-LEAK: ${f} — body opens with model scaffolding ("Here is…")`,
    `EVENT-SINGLE-DAY-RANGE: ${f} — stored as one day (2027-01-18) but the text says "8 to 18"; the calendar feed will show only the last day`,
    `EVENT-VENUE-GUESSED: ${f} — says "venue not confirmed" and still gives directions to a named station. Confirm the venue (and the CITY) or drop the directions.`,
    `WALL-OF-TEXT: ${f} — a 140-word paragraph ("…"); run scripts/reflow-paragraphs.mjs`,
    `STALE-PRICE-CLAIM: ${f} — "x" unverified since 2026-01-01 (>180 days)`,
    `STALE-NEW-CLAIM: ${f} — "newly opened" written 2025-01-01 (>365 days ago)`,
    `DOUBLE-DISCLOSURE: ${f} — the AI disclosure is in the body AND in the component`,
    `UNQUARANTINED-MISMATCH: ${f} — photo judged wrong on 2026-10-01 (x) but the post is still published`,
    `UNVERIFIED-PHOTO: ${f} — published 9 days ago and its hero has never been through the vision check`,
    // ENDED-EVENT-${label} has three labels; only FUTURE-TENSE was mapped.
    `ENDED-EVENT-FUTURE-TENSE: ${f} — ended 2026-10-28 but the body still says "will be"`,
    `ENDED-EVENT-FABRICATED-AVAILABILITY: ${f} — ended 2026-10-28 but the body still says "tickets remain"`,
    `ENDED-EVENT-ADVICE: ${f} — ended 2026-10-28 but the body still says "Confirm the date"`,
    `ENDED-EVENT-PRESENT-TENSE: ${f} — ended 2026-11-01 but the description still says "It takes place on November 1, 2026."`,
  ];
  for (const l of lines) {
    const out = koIssueLine(l);
    assert.doesNotMatch(out, /점검 항목|점검 필요 \(코드/, `unmapped: ${l.slice(0, 40)} → ${out}`);
    assert.match(out, /[가-힣]/);
  }
  assert.match(koIssueLine(lines[0]), /"Cebu"로 맞춰야/);
});

// 2026-11-01: an es translation's cut description reached the owner as
// "번역 점검 필요 (TRUNCATED-DESCRIPTION)". Every code audit-translations.mjs
// can push must have Korean.
test('every audit-translations code has Korean of its own', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../audit-translations.mjs', import.meta.url), 'utf8');
  const codes = [...new Set([...src.matchAll(/flags\.push\(\[\s*'([A-Za-z-]+)'/g)].map((m) => m[1]))];
  assert.ok(codes.length >= 8, `found only ${codes.length} codes — the pattern no longer matches the audit`);
  for (const c of codes) {
    const out = koIssueLine(`posts/es/incheon-forest-outings.md: ${c}`);
    assert.doesNotMatch(out, /번역 점검 필요/, `${c} → ${out}`);
  }
});
