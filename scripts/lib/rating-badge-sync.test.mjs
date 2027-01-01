import test from 'node:test';
import assert from 'node:assert/strict';
import { resyncBadge, resyncDescription, readBadge, differsOnlyInBadge, translationBadgeCurrent } from './rating-badge-sync.mjs';

test('rewrites the English badge', () => {
  assert.equal(
    resyncBadge('A shaded reserve above Amalfi. 4.7★ (706 reviews) — what visitors say.', 4.8, 1204),
    'A shaded reserve above Amalfi. 4.8★ (1,204 reviews) — what visitors say.',
  );
});

test('rewrites each localized badge without touching its words', () => {
  const cases = [
    ['4.7★ (리뷰 706개) — 방문객들의 후기', '4.8★ (리뷰 1,204개) — 방문객들의 후기'],
    ['4.7★(706件のレビュー)—訪問者の声', '4.8★(1,204件のレビュー)—訪問者の声'],
    ['4.7★（706条评价）——游客怎么说', '4.8★（1,204条评价）——游客怎么说'],
    ['4.7★ (706 reseñas): lo que dicen', '4.8★ (1,204 reseñas): lo que dicen'],
  ];
  for (const [before, after] of cases) {
    assert.equal(resyncBadge(before, 4.8, 1204), after, before);
  }
});

test('keeps the digit grouping the text already used', () => {
  // A number under 1,000 is no evidence either way — group by default, or every
  // venue that crossed a thousand reviews would lose its comma.
  assert.equal(resyncBadge('4.7★（706条评价）', 4.8, 1204), '4.8★（1,204条评价）');
  assert.equal(resyncBadge('4.7★（1,024条评价）', 4.8, 1204), '4.8★（1,204条评价）');
  // Ungrouped four digits IS evidence: this text does not use separators.
  assert.equal(resyncBadge('4.7★（1024条评价）', 4.8, 1204), '4.8★（1204条评价）');
});

test('returns null when the figures already match', () => {
  assert.equal(resyncBadge('4.8★ (1,204 reviews) — more', 4.8, 1204), null);
});

test('returns null when there is no badge', () => {
  assert.equal(resyncBadge('A quiet reserve above Amalfi.', 4.8, 1204), null);
  assert.equal(resyncBadge('', 4.8, 1204), null);
  assert.equal(resyncBadge(undefined, 4.8, 1204), null);
});

test('refuses to write nonsense figures', () => {
  assert.equal(resyncBadge('4.7★ (706 reviews)', 0, 1204), null);
  assert.equal(resyncBadge('4.7★ (706 reviews)', 4.8, 0), null);
  assert.equal(resyncBadge('4.7★ (706 reviews)', undefined, undefined), null);
});

test('reads the figures a badge claims', () => {
  assert.deepEqual(readBadge('4.7★ (12,733 reviews) — x'), { rating: 4.7, total: 12733 });
  assert.deepEqual(readBadge('4.7★（706条评价）'), { rating: 4.7, total: 706 });
  assert.equal(readBadge('no badge here'), null);
});

test('badge-only difference is recognised, prose changes are not', () => {
  assert.equal(
    differsOnlyInBadge('A reserve. 4.7★ (706 reviews) — x', 'A reserve. 4.8★ (1,204 reviews) — x'),
    true,
  );
  assert.equal(
    differsOnlyInBadge('A reserve. 4.7★ (706 reviews) — x', 'A rewritten reserve. 4.8★ (1,204 reviews) — x'),
    false,
  );
  assert.equal(differsOnlyInBadge('same', 'same'), false);
});

// ── Spanish writes numbers the other way round (found 2026-08-17) ──────────
// "4,2★ (27.451 reseñas)": comma decimal, period thousands. The rating pattern
// used to be `\d(?:\.\d)?`, which matched only the "2" of "4,2" — so a resync
// started mid-number and wrote "4,4.2★ (27,451.451 reseñas)". 129 of the 398
// Spanish descriptions were exposed; it had never shipped only because
// refresh.yml was not staging src/content/i18n, which discarded every file.

test('reads a Spanish badge instead of misparsing its digits', () => {
  assert.deepEqual(readBadge('4,2★ (27.451 reseñas): opiniones'), { rating: 4.2, total: 27451 });
  assert.deepEqual(readBadge('4,7★ (710 reseñas) — qué dicen'), { rating: 4.7, total: 710 });
});

test('a Spanish badge already matching the live figures is left alone', () => {
  // The regression that mattered: this returned a corrupted string before.
  assert.equal(resyncBadge('4,2★ (27.451 reseñas): opiniones', 4.2, 27451), null);
  assert.equal(resyncBadge('4,7★ (710 reseñas) — qué dicen', 4.7, 710), null);
});

test('a Spanish badge is rewritten in Spanish, not in English', () => {
  assert.equal(
    resyncBadge('Una cueva. 4,2★ (27.451 reseñas): opiniones', 4.4, 31926),
    'Una cueva. 4,4★ (31.926 reseñas): opiniones',
  );
});

test('English keeps its own convention when Spanish is fixed alongside it', () => {
  assert.equal(
    resyncBadge('A cave. 4.2★ (27,451 reviews) — x', 4.4, 31926),
    'A cave. 4.4★ (31,926 reviews) — x',
  );
});

test('a Spanish badge-only difference is still recognised for the re-stamp', () => {
  assert.equal(
    differsOnlyInBadge('Una cueva. 4,2★ (27.451 reseñas): x', 'Una cueva. 4,4★ (31.926 reseñas): x'),
    true,
  );
});

test('a star written in words is still a badge (zh 星 / 星评分, ko 점, ja つ星)', () => {
  // 266 Chinese descriptions wrote the star this way on 2026-09-28 and kept
  // their day-one figures, because only "★" was recognised.
  const cases = [
    ['4.4星（29,423条评价）——游客怎么说', '4.5星（30,120条评价）——游客怎么说'],
    ['4.4星评分（29,423条评价）', '4.5星评分（30,120条评价）'],
    ['4.4점(리뷰 29,423건) — 방문객 후기', '4.5점(리뷰 30,120건) — 방문객 후기'],
    ['4.4つ星(レビュー29,423件)', '4.5つ星(レビュー30,120件)'],
  ];
  for (const [before, after] of cases) {
    assert.equal(resyncBadge(before, 4.5, 30120), after, before);
    assert.deepEqual(readBadge(before), { rating: 4.4, total: 29423 }, before);
  }
  assert.ok(differsOnlyInBadge('4.4星（29,423条评价）——好', '4.5星（30,120条评价）——好'));
});

test('a worded star without a decimal rating is not a badge', () => {
  assert.equal(readBadge('만족도 10점(만점 10점 중)'), null);
  assert.equal(resyncBadge('만족도 10점(만점 10점 중)', 4.5, 100), null);
});

test('a translation is current when its badge carries the live figures or it quotes none', () => {
  assert.equal(translationBadgeCurrent('4.5星（30,120条评价）——好', 4.5, 30120), true);
  assert.equal(translationBadgeCurrent('4.4星（29,423条评价）——好', 4.5, 30120), false);
  assert.equal(translationBadgeCurrent('시장 안내와 영업시간.', 4.5, 30120), true, 'no figures: nothing to be wrong');
  // Rating-shaped but unreadable: never certify it.
  assert.equal(translationBadgeCurrent('평점 4.4 (리뷰 약 29,423여 건)', 4.5, 30120), false);
});

// ── Figures written as a sentence (found 2027-01-02) ───────────────────────
// 143 of 8,420 translated descriptions had no bracket after the star. They were
// certified as current at every refresh while the count inside never moved.
const SENTENCE_CASES = [
  ['리뷰 6,590건에 평점 4.7★를 받은 이곳의 방문객 평가', '리뷰 7,012건에 평점 4.6★를 받은 이곳의 방문객 평가'],
  ['리뷰 39,143개, 평점 4.7★의 방문객 평가', '리뷰 7,012개, 평점 4.6★의 방문객 평가'],
  ['리뷰 24,262건에서 4.7★를 받은 이곳', '리뷰 7,012건에서 4.6★를 받은 이곳'],
  ['리뷰 605개 기준 4.4★이며, 방문객 후기와', '리뷰 7,012개 기준 4.6★이며, 방문객 후기와'],
  ['리뷰 13,140건에서 받은 평점은 4.8★입니다', '리뷰 7,012건에서 받은 평점은 4.6★입니다'],
  ['12,235건의 리뷰에서 4.7★를 받은 이곳', '7,012건의 리뷰에서 4.6★를 받은 이곳'],
  ['693개 리뷰에서 4.6★를 받은 이곳', '7,012개 리뷰에서 4.6★를 받은 이곳'],
  ['Tiene una valoración de 4.7★ con 10,618 reseñas.', 'Tiene una valoración de 4.6★ con 7,012 reseñas.'],
  ['Con 4.6★ y 37,076 reseñas, aquí encontrará', 'Con 4.6★ y 7,012 reseñas, aquí encontrará'],
  ['una valoración de 4.5★ sobre 15,950 reseñas', 'una valoración de 4.6★ sobre 7,012 reseñas'],
  ['y algunos consejos (4,2★, 2.143 reseñas).', 'y algunos consejos (4,6★, 7.012 reseñas).'],
  ['评分4.8★，共48,065条评价。', '评分4.6★，共7,012条评价。'],
  ['这里评分4.6★，共有131,255条评价。', '这里评分4.6★，共有7,012条评价。'],
  ['本文汇总了游客评价（4.5★，318条评论）、开放时间', '本文汇总了游客评价（4.6★，7,012条评论）、开放时间'],
  ['평점 4.7(리뷰 158개)', '평점 4.6(리뷰 7,012개)'],
  ['評価4.7（158件のレビュー）', '評価4.6（7,012件のレビュー）'],
  ['4.0星评价（17,099条点评）', '4.6星评价（7,012条点评）'],
  ['4.8★好评（1,204条评价）', '4.6★好评（7,012条评价）'],
];

test('figures written as a sentence are read and rewritten too', () => {
  for (const [before, after] of SENTENCE_CASES) {
    assert.equal(resyncBadge(before, 4.6, 7012), after, before);
    assert.deepEqual(readBadge(after), { rating: 4.6, total: 7012 }, after);
    assert.equal(resyncBadge(after, 4.6, 7012), null, 'already right: ' + after);
    assert.equal(translationBadgeCurrent(after, 4.6, 7012), true, after);
    if (before !== after) assert.equal(translationBadgeCurrent(before, 4.6, 7012), false, before);
  }
});

test('numbers that only stand near a star are not its review count', () => {
  for (const s of [
    'Museo de 4.5 km de costa con 300 piezas.',
    '馆内藏品超过3,500件，从前哥伦布时期雕塑一直到当代艺术。',
    '리뷰 3만 2천 건 이상에 평점 4.7을 기록한 곳입니다.',
    'Un 4,7★ y tres salas.',
    '이 시장에는 가게 120개가 있고 평점 4.7점입니다.',
  ]) assert.equal(readBadge(s), null, s);
});

test('a bracketed badge still wins over a sentence earlier in the text', () => {
  assert.deepEqual(readBadge('馆内藏品超过3,500件。4.8★（11,564条评价）'), { rating: 4.8, total: 11564 });
});

test('in a frontmatter only the description is rewritten', () => {
  const front = "title: '몬차 공원'\ndescription: >-\n  강변의 공원입니다. 리뷰 6,590건에 평점\n  4.7★를 받은 이곳의 후기.\nquickAnswer: 4.7★ (리뷰 6,590개)입니다.\n";
  const next = resyncDescription(front, 4.6, 7012);
  assert.equal(next, front.replace('리뷰 6,590건', '리뷰 7,012건').replace('4.7★를', '4.6★를'));
  assert.equal(resyncDescription('title: x\nquickAnswer: 4.7★ (706 reviews)\n', 4.6, 7012), null, 'no description');
  // The description may be the last key.
  assert.equal(resyncDescription('title: x\ndescription: y 4.7★ (706 reviews)', 4.6, 7012), 'title: x\ndescription: y 4.6★ (7,012 reviews)');
});
