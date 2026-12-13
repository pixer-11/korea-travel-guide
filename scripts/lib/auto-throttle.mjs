// Weekly publish-volume autopilot (owner decision 2026-12-12: "자동 생성도
// 상황봐서 니가 자동으로 올리도록 해야지", then "이 방식으로 진행").
//
// Two producers, two different questions:
//
// - Daily place posts (generate.mjs, `postsPerRun`) only earn when Google takes
//   them. The signal is how many live posts aged 30-90 days earned at least
//   one Google impression in the last 28 days (data/gsc-page-performance.json).
//   On 12-12 that was 22 of 1,427 (1.5%) against 13.4% for posts aged 90-180,
//   so new place posts are mostly spend with no return yet.
// - Event discovery (`eventsPerCountry`) is the cheaper click per dollar
//   (costDecision2 in data/publish-throttle.json: ~20x a daily post on Bing),
//   so it moves on cost alone and is the last thing cut.
//
// Every step is one unit per week, inside fixed bounds, so a bad reading can
// only move the site a little before the next one corrects it. Pure: no I/O.

export const BOUNDS = Object.freeze({
  // Floor 2: owner decision 2026-12-13 ("하루 2개로"), was 3.
  postsPerRun: { min: 2, max: 10 },
  eventsPerCountry: { min: 2, max: 4 },
});

// Monthly Claude API ceiling the owner set on 2026-10-06 ("월 $400 정도").
export const BUDGET_USD = 400;
// Room to grow: only add volume while the month is clearly under the ceiling.
export const GROW_BELOW_USD = 340;
// Daily posts earn their keep once this share of 30-90-day-old posts is seen.
export const VISIBLE_GROW = 0.1;
// Below this, daily posts are mostly unseen: shrink them toward the floor.
export const VISIBLE_SHRINK = 0.03;
// Event discovery is only cut when the month is well past the ceiling.
export const EVENTS_CUT_ABOVE_USD = 440;

const clamp = (n, { min, max }) => Math.min(max, Math.max(min, n));

/**
 * Share of live posts aged [minAge, maxAge) days on `measured` that earned at
 * least one impression in the performance window.
 * @param {{slug: string, pubDate: string, draft?: boolean}[]} posts
 * @param {Record<string, unknown>} pages slug -> performance row
 * @param {string} measured YYYY-MM-DD
 */
export function recentVisibility(posts, pages, measured, minAge = 30, maxAge = 90) {
  const day = Date.parse(measured + 'T00:00:00Z');
  let pool = 0;
  let seen = 0;
  for (const p of posts) {
    if (p.draft || !p.pubDate) continue;
    const age = Math.floor((day - Date.parse(p.pubDate.slice(0, 10) + 'T00:00:00Z')) / 86400000);
    if (!(age >= minAge && age < maxAge)) continue;
    pool++;
    if (Object.hasOwn(pages, p.slug)) seen++;
  }
  return { pool, seen, share: pool ? seen / pool : null };
}

/**
 * Claude API spend of the 30 days ending on `today` (inclusive), every workflow.
 * @param {string[]} lines raw JSONL lines of data/claude-cost.jsonl
 * @param {string} today YYYY-MM-DD
 */
export function costLast30(lines, today) {
  const from = new Date(Date.parse(today + 'T00:00:00Z') - 29 * 86400000).toISOString().slice(0, 10);
  let usd = 0;
  for (const line of lines) {
    if (!line.trim()) continue;
    let r;
    try { r = JSON.parse(line); } catch { continue; }
    const d = String(r.day || r.ts || '').slice(0, 10);
    if (d < from || d > today) continue;
    for (const m of Object.values(r.models || {})) usd += Number(m?.usd) || 0;
  }
  return Math.round(usd * 100) / 100;
}

/**
 * Next week's volume.
 * @param {{postsPerRun: number, eventsPerCountry: number}} current
 * @param {{cost30: number, visibility: number|null}} signals
 */
export function decide(current, { cost30, visibility }) {
  const posts = clamp(current.postsPerRun, BOUNDS.postsPerRun);
  const events = clamp(current.eventsPerCountry, BOUNDS.eventsPerCountry);
  let nextPosts = posts;
  let postsWhy;
  if (cost30 > BUDGET_USD) {
    nextPosts = posts - 1;
    postsWhy = `30일 비용 $${cost30} 가 한도 $${BUDGET_USD} 초과`;
  } else if (visibility == null) {
    postsWhy = '최근 글 노출 자료 없음, 유지';
  } else if (visibility < VISIBLE_SHRINK) {
    nextPosts = posts - 1;
    postsWhy = `30~90일 된 글 노출률 ${(visibility * 100).toFixed(1)}% (${VISIBLE_SHRINK * 100}% 미만)`;
  } else if (visibility >= VISIBLE_GROW && cost30 < GROW_BELOW_USD) {
    nextPosts = posts + 1;
    postsWhy = `30~90일 된 글 노출률 ${(visibility * 100).toFixed(1)}%, 비용 여유 있음`;
  } else {
    postsWhy = `노출률 ${(visibility * 100).toFixed(1)}%, 비용 $${cost30}: 유지`;
  }
  let nextEvents = events;
  let eventsWhy = '유지';
  if (cost30 > EVENTS_CUT_ABOVE_USD) {
    nextEvents = events - 1;
    eventsWhy = `30일 비용 $${cost30} 가 $${EVENTS_CUT_ABOVE_USD} 초과`;
  } else if (cost30 < GROW_BELOW_USD && events < BOUNDS.eventsPerCountry.max) {
    nextEvents = events + 1;
    eventsWhy = `비용 여유 ($${cost30})`;
  }
  return {
    postsPerRun: clamp(nextPosts, BOUNDS.postsPerRun),
    eventsPerCountry: clamp(nextEvents, BOUNDS.eventsPerCountry),
    postsWhy,
    eventsWhy,
  };
}
