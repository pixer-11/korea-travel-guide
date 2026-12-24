// ─────────────────────────────────────────────────────────────
//  REFRESH ORDER — who gets today's Place Details calls first
//
//  The post whose venue data has gone longest without a look goes first. "A
//  look" is the last re-check if there was one, and the publication date if
//  there was not: a post is written from Place Details fetched that day.
//
//  That is the clock validate-content's 120-day STALE-RECHECK alarm reads
//  (cursor date, else the post's own date), and the order has to run on the
//  same clock or the alarm fires on a rotation that is working:
//
//  2026-11-17  Never-checked posts went first, tie broken by FILENAME, so a
//              July post called "seoul-…" waited behind every newer post whose
//              name sorted earlier. Six posts published 07-20 crossed the
//              alarm while November posts were served ahead of them. The tie
//              was changed to publication date.
//  2026-11-18  Still two queues: every never-checked post, however new, went
//              before every checked one, however old. 522 never-checked posts
//              at 35 a day is 15 days, and the post checked on 08-02 crosses
//              120 days on 11-30 — a simulated run of the 11-17 order raised
//              the alarm on 11-30..12-03 for it, behind posts published last
//              week. One queue now, by the date of the last look. Simulated
//              over 400 days on the real posts: no alarm day at 35 or 30 a
//              day, with or without one day a week lost to quota.
//
//  Ties break by filename, which keeps the order stable between runs.
// ─────────────────────────────────────────────────────────────

// A date → 'YYYY-MM-DD' the way validate-content's isoDay reads it: a Date by
// its UTC day, a string by its first ten characters. Converting a quoted
// '2026-07-20T23:30:00-05:00' to UTC would call it 07-21 here and 07-20 at the
// alarm, and a day's disagreement is a post served one run late (Codex,
// 2026-11-18; no such pubDate in the corpus that day).
const day = (d) => {
  if (!d) return '';
  if (d instanceof Date) return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 10);
  const s = String(d);
  return /^\d{4}-\d{2}-\d{2}/.test(s) && !Number.isNaN(new Date(s.slice(0, 10)).getTime()) ? s.slice(0, 10) : '';
};

/**
 * The day this post's venue data was last looked at, YYYY-MM-DD.
 * '' when it has no re-check and no readable pubDate: unknown age is treated
 * as oldest, so the post gets looked at instead of being parked behind
 * everything.
 */
export function lastLooked(candidate, checked) {
  return day(checked[candidate.file]) || day(candidate.pubDate);
}

// How long one pass over the venue posts takes at `perDay` re-checks. The order
// above keeps the alarm quiet only while this stays under the alarm's 120 days,
// and the catalogue grows every day while the share is a constant somebody
// typed: on 2026-11-17 the pass was 132 days and nothing had said so until the
// alarm itself went off. validate-content raises ROTATION-SLOW past
// ROTATION_WARN_DAYS, which at 35 a day is 700 posts — months — of notice.
export const ROTATION_WARN_DAYS = 100;
export function rotationDays(venuePosts, perDay) {
  return perDay > 0 ? Math.ceil(venuePosts / perDay) : Infinity;
}

// ── THE HOURS LANE (2026-12-24) ──────────────────────────────
// A sight closes with the daylight, and Google's weekly table moves with it. The
// rotation alone meets a post every 75 to 100 days, so a palace read in October
// would print its summer closing time until February. After each turn of the
// season, part of every run goes to the sights whose hours were last read before
// it, the most visited first. Two turns serve both hemispheres: by 1 November and
// by 5 April the clocks and the timetables have changed on either side.
//
// The size is what the 120-day alarm leaves room for: simulated on the real
// 2,820 venue posts at 35 a day, 15 in the lane keep the longest wait at 97 days
// and empty it (1,369 sights) by the end of February; 25 would push it to 114.
export const SEASON_TURNS = ['04-05', '11-01'];
export const HOURS_LANE_SHARE = 15 / 35;
const LANE = new Set(['attraction', 'hidden-gem']);
// Asked, and no whole week came back: not again for three weeks, or a handful of
// such sights would hold the lane every night.
export const HOURS_RETRY_DAYS = 21;

/** The latest turn of the season that is not after `today` (YYYY-MM-DD). */
export function lastSeasonTurn(today) {
  const y = Number(String(today).slice(0, 4));
  return [y, y - 1].flatMap((n) => SEASON_TURNS.map((d) => `${n}-${d}`)).sort().filter((d) => d <= today).at(-1);
}

/** A sight with doors of its own: hours that are not "always open" and not ours. */
const hasDoors = (c) => LANE.has(c.category) && !c.draft && !c.hoursOurs
  && Array.isArray(c.hours) && c.hours.length > 0 && !c.hours.every((l) => /open 24 hours/i.test(String(l)));

/**
 * Who gets today's calls, in order. The first `limit` are the run.
 * @param {{file: string, pubDate?: string|Date, category?: string, draft?: boolean, hours?: string[], hoursOurs?: boolean, reviews?: number}[]} candidates
 * @param {{checked: Record<string, string>, hours?: Record<string, string>, hoursTried?: Record<string, string>}} cursor
 *   `hours`: filename → the day its opening hours were last read; `hoursTried`: the day they were asked for in vain
 * @param {number} limit
 * @param {string} today  YYYY-MM-DD
 */
export function refreshQueue(candidates, cursor, limit, today) {
  const turn = lastSeasonTurn(today);
  const again = new Date(Date.parse(today) - HOURS_RETRY_DAYS * 864e5).toISOString().slice(0, 10);
  const lane = candidates
    .filter((c) => hasDoors(c) && (day(cursor.hours?.[c.file]) || day(c.pubDate)) < turn && !(day(cursor.hoursTried?.[c.file]) > again))
    .sort((a, b) => (b.reviews ?? 0) - (a.reviews ?? 0) || a.file.localeCompare(b.file))
    .slice(0, Math.max(0, Math.floor(limit * HOURS_LANE_SHARE)));
  const first = new Set(lane);
  return [...lane, ...sortRefreshCandidates(candidates.filter((c) => !first.has(c)), cursor.checked)];
}

/**
 * @param {{file: string, pubDate?: string|Date}[]} candidates
 * @param {Record<string, string>} checked  filename → YYYY-MM-DD last checked
 * @returns the same array, sorted in place
 */
export function sortRefreshCandidates(candidates, checked) {
  return candidates.sort((a, b) => {
    const la = lastLooked(a, checked), lb = lastLooked(b, checked);
    if (la !== lb) return la.localeCompare(lb);
    return a.file.localeCompare(b.file);
  });
}
