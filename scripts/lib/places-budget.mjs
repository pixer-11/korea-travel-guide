// ─────────────────────────────────────────────────────────────
//  SHARED PLACES DETAILS BUDGET
//
//  Google caps Place Details at 100 calls/day for this project. Four jobs spend
//  from that one pot, and until 2026-08-05 each simply had its own limit with no
//  knowledge of the others: publish 16 + backfill-details 80 + quality-audit 15
//  = 111 on an ordinary day, before the country fill added 25-75 more. They run
//  nose-to-tail, so the last one always found the pot empty. The measured
//  casualty was closure detection: data/refresh-cursor.json held ONE entry, i.e.
//  the weekly sweep checked 1 of 536 venue posts before its first 429 and
//  stopped. Venues that have permanently closed can sit live indefinitely.
//
//  So the jobs now draw from a recorded daily ledger instead of assuming.
//
//  Shares are STATIC — an earlier comment promised "a job that finishes under
//  its share leaves the remainder for whoever runs next", and claim() never
//  implemented it (Codex audit 2026-08-28 caught the gap; the old test even
//  asserted the static behavior under a spillover name). Rather than invent a
//  carryover protocol at midnight, the shares were REBALANCED for the throttle
//  era (publish is 5 posts/day and backfill is 0, so their old shares sat
//  idle while refresh needed ~30 weeks per rotation):
//
//  REVISITED 2026-09-10, as that note asked, now that the verdict is in: the
//  throttle was judged `backfired` and volume is back to 16 posts + 25 backfill
//  per day. The throttle-era split had 41 posts/day competing for 25 Details
//  while refresh held 50 — and backfill's own header warns that if posts arrive
//  incomplete faster than the backfill absorbs them, "the gap grows every day
//  and never closes". The missing field is openingHours, which is what the
//  /tools/whats-closed page and the itinerary closed-day warnings read: the
//  tool pages that earn ~3.5x a post.
//
//    publish        40   16 new posts + the fill run, ~1 Details each
//    backfill       25   drains the incomplete queue instead of watching it grow
//    refresh        20   closure detection still runs daily; the rotation is
//                        slower, and closure ALSO has a free signal now — the
//                        photo patrol no longer republishes a non-OPERATIONAL
//                        venue (2026-09-10)
//    quality        15   address/photo cleanup, the most deferrable
//
//  REBALANCED 2026-11-17 (owner approved): publish 40 → 25, refresh 20 → 35.
//  The 2,637 venue posts took 132 days per rotation at 20/day, which is longer
//  than validate-content's 120-day STALE-RECHECK alarm — so the alarm fired on
//  a rotation that was running perfectly, and 557 posts had never been
//  re-checked at all. Meanwhile publish was measured spending 10/day of its 40
//  (11-10..11-15), and 5/day since the 11-16 cut to 5 posts. At 35/day the
//  rotation is ~75 days. Cost of the trade: a discovery day that wants more
//  than 25 Details (11-09 spent 37) is capped, and those posts arrive without
//  hours and are picked up by backfill the next day — which is what backfill
//  is for. The table above is the 09-10 split, kept for its reasoning.
//
//  The 09-10 table was the split backfill.yml documented as the pre-throttle intent.
//  Nothing here talks to Google — it records intent, and the existing 429
//  guards remain the real backstop. Re-read at the 2026-10-07 volume check.
// ─────────────────────────────────────────────────────────────
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const LEDGER = fileURLToPath(new URL('../../data/places-budget.json', import.meta.url));
export const DAILY_CAP = Number(process.env.PLACES_DAILY_CAP || 100);
export const SHARES = { publish: 25, backfill: 25, refresh: 35, quality: 15 };

// ── Text Search — the SECOND pot (2026-08-23) ────────────────────────────
// The Details ledger above assumed Text Search was "75k/day, effectively
// free" (backfill.yml). It is not: on 2026-08-23 Google answered 429 for
// quota metric SearchTextRequests after ~110 searches, with this ledger
// reading 0/100 — the 16:19 publish run alone spent them (14 posts + 97
// targets whose candidates had no verifiable photo, one search each), and
// the 18:46 bulk run was refused on its first query. Same shape as Details:
// a daily cap, shares per job, the remainder handed down. `publish` is the
// scheduled 16:19 run, `fill` the bulk run that follows it.
export const SEARCH_DAILY_CAP = Number(process.env.PLACES_SEARCH_DAILY_CAP || 100);
export const SEARCH_SHARES = { publish: 55, fill: 35, other: 10 };

// Google's daily quotas reset at midnight Pacific Time, not UTC — 16:00 KST
// in summer, 17:00 KST in winter. Keyed by the UTC date, the ledger read
// "19/100" at 10:33 KST on 2026-10-12 while Google had already refused the
// day: the pilot runs between 09:00 and 16:00 KST believed in a fresh budget
// that the previous afternoon's publish and bulk runs had spent. The day here
// is Google's day.
export const quotaDay = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
const today = () => quotaDay();

async function load() {
  try {
    const j = JSON.parse(await readFile(LEDGER, 'utf8'));
    if (j.date === today()) { j.search ||= { spent: 0, byJob: {} }; return j; }
  } catch { /* first run, or a new day */ }
  return { date: today(), spent: 0, byJob: {}, search: { spent: 0, byJob: {} } };
}

// The quota day each job claimed its searches on, for recordSearch below.
const claimedOn = new Map();

/** How many Text Search calls `job` may make right now (same rules as claim()). */
export async function claimSearch(job) {
  const share = SEARCH_SHARES[job] ?? SEARCH_SHARES.other;
  const led = await load();
  const remainingToday = Math.max(0, SEARCH_DAILY_CAP - led.search.spent);
  const alreadyMine = led.search.byJob[job] || 0;

  // Carry over what the earlier jobs did not spend. The header above promised
  // this and claim() stayed static, so on 2026-09-09 the fill run stopped dead
  // on its 35 while 29 of publish's 55 sat unspent all day: publish converted
  // 16 posts from 26 searches, the fill 5 from 35, and the day's second batch
  // was refused its budget rather than its results. Nothing is taken from a job
  // that has not run — only the part of an EARLIER job's share it left behind,
  // and the day's hard cap is still the real ceiling.
  //
  // "Earlier" has to be measured, not assumed. In winter Google's day turns at
  // 17:00 KST, so the 16:37 publish closes one day and the night's fill opens
  // the next: from 11-01 the fill read "90 searches" with publish's untouched
  // 55 inside it. An idle queue hid that; a new country's fill could spend all
  // 90 and leave the next publish 10. A search recorded today is the proof a job
  // ran. A run that searched nothing records nothing, so the fill then keeps its
  // own share, which is the safe side.
  const EARLIER = { fill: ['publish'], other: ['publish', 'fill'] };
  const inherited = (EARLIER[job] ?? []).reduce((n, prior) => {
    const priorSpent = led.search.byJob[prior] || 0;
    if (!priorSpent) return n;
    const priorShare = SEARCH_SHARES[prior] ?? 0;
    return n + Math.max(0, priorShare - priorSpent);
  }, 0);

  claimedOn.set(job, led.date);
  const allowance = Math.max(0, Math.min(share + inherited - alreadyMine, remainingToday));
  return { allowance, spentToday: led.search.spent, remainingToday, inherited };
}

/** Record the Text Search calls a job actually made. */
export async function recordSearch(job, used) {
  if (!Number.isFinite(used) || used <= 0) return;
  const led = await load();
  led.search.spent += used;
  // A run that claimed before Google's midnight and finished after it (11-02:
  // claimed 07:37Z, recorded 08:01Z) still counts toward the new day's cap, but
  // it is not that job's run for the new day: under its own name it would shrink
  // the next share and pass as the proof the fill inherits on.
  const key = claimedOn.has(job) && claimedOn.get(job) !== led.date ? 'overnight' : job;
  led.search.byJob[key] = (led.search.byJob[key] || 0) + used;
  led.updated = new Date().toISOString();
  await writeFile(LEDGER, JSON.stringify(led, null, 1) + '\n', 'utf8');
}

export function describeSearch(job, { allowance, spentToday }) {
  return `Places 검색 예산: ${job} 몫 ${allowance}회 (오늘 사용 ${spentToday}/${SEARCH_DAILY_CAP})`;
}

/**
 * How many Details calls `job` may make right now: its own share, capped by
 * the day's remaining total. (No carryover between jobs — see the header.)
 * Returns 0 when the pot is dry, which callers should treat as "do nothing
 * today", not as an error. `mine` is what this job has spent today already: 0
 * left with nothing of it mine means the others took the share.
 */
export async function claim(job) {
  const share = SHARES[job];
  if (!share) throw new Error(`unknown Places job "${job}" — add it to SHARES`);
  const led = await load();
  const remainingToday = Math.max(0, DAILY_CAP - led.spent);
  const alreadyMine = led.byJob[job] || 0;
  const allowance = Math.max(0, Math.min(share - alreadyMine, remainingToday));
  return { allowance, spentToday: led.spent, remainingToday, mine: alreadyMine };
}

/** Record what a job actually used, so the next job in the chain sees it. */
export async function record(job, used) {
  if (!Number.isFinite(used) || used <= 0) return;
  const led = await load();
  led.spent += used;
  led.byJob[job] = (led.byJob[job] || 0) + used;
  led.updated = new Date().toISOString();
  await writeFile(LEDGER, JSON.stringify(led, null, 1) + '\n', 'utf8');
}

/** Human-readable one-liner for the Telegram reports. */
export function describe(job, { allowance, spentToday }) {
  return `Places 예산: ${job} 몫 ${allowance}회 (오늘 사용 ${spentToday}/${DAILY_CAP})`;
}
