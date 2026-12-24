#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────
//  FRESHNESS JOB — keeps existing posts up to date.
//  Re-checks each post's venue against Google Places and:
//    • updates rating, review count, price, address
//    • stamps updatedDate (a real "freshness" signal for SEO/AI)
//    • AUTO-UNPUBLISHES venues that are no longer OPERATIONAL
//      (sets draft: true) — so the site never recommends a closed place.
//
//  Quota discipline (Place Details is hard-capped at ~100/day, shared
//  with publish/backfill):
//    • REFRESH_LIMIT caps Details calls per run (default 40). The env
//      var existed in refresh.yml for weeks before anything read it —
//      every run was unbounded.
//    • data/refresh-cursor.json records WHEN each post was last checked;
//      candidates run oldest-checked-first, so the weekly run rotates
//      through the whole catalogue instead of restarting alphabetically
//      (posts m–z had never been re-checked before the cursor existed).
//    • A 429 stops the run immediately (throwOnQuota) instead of burning
//      the rest of the list on doomed calls.
//
//  Failure rule: a fetch that fails leaves the post UNTOUCHED and its
//  cursor entry unrecorded, so it stays at the front of next run's queue.
//  Only a real API answer can unpublish anything.
//
//  Runs unattended. Without keys it reports what it would do and exits.
// ─────────────────────────────────────────────────────────────
import { isAlwaysVisitable } from './lib/always-visitable.mjs';
import { hoursAreOurs } from './lib/hours-owner.mjs';
import { sortRefreshCandidates } from './lib/refresh-order.mjs';
import './lib/env.mjs';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import matter from 'gray-matter';
import { belowFloor, FLOOR, HOLD_REASON } from './lib/rating-floor.mjs';
import { parseSlugTargets, isTargeted } from './lib/refresh-targets.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const POSTS_DIR = join(__dirname, '..', 'src', 'content', 'posts');
const CURSOR_PATH = join(__dirname, '..', 'data', 'refresh-cursor.json');

const HAS_KEYS = !!process.env.GOOGLE_MAPS_API_KEY;
// `--slugs=a,b` (or REFRESH_SLUGS) re-checks named posts instead of taking the
// next slice of the rotation. An empty value means the rotation, so the daily
// cron is unaffected — see lib/refresh-targets.mjs for why this exists.
const SLUG_TARGETS = parseSlugTargets(process.argv, process.env);
const today = new Date().toISOString().slice(0, 10);
// Details calls per run. Default matches refresh.yml; REFRESH_LIMIT=0 is a
// misconfiguration, not "unlimited" — unlimited is how the quota drained before.
const LIMIT = Number(process.env.REFRESH_LIMIT) > 0 ? Number(process.env.REFRESH_LIMIT) : 40;
// The declared limit was never the real one. This job runs LAST of the four
// Places consumers, and the other three were spending 111 of the day's 100
// Details calls before it began: data/refresh-cursor.json held exactly ONE
// entry — the weekly sweep checked 1 of 536 venue posts, hit 429, and stopped.
// Closure detection is the only path that unpublishes a venue that has shut
// down, so it was effectively off. It now draws a reserved share of the daily
// budget (plus whatever earlier jobs left unspent) instead of racing for scraps.
const { claim: claimPlaces, record: recordPlaces, describe: describePlaces } = await import('./lib/places-budget.mjs');
const placesBudget = await claimPlaces('refresh');
const EFFECTIVE_LIMIT = Math.min(LIMIT, placesBudget.allowance);
console.log(describePlaces('refresh', placesBudget));

async function loadCursor() {
  try {
    const c = JSON.parse(await readFile(CURSOR_PATH, 'utf8'));
    return c && typeof c.checked === 'object' && c.checked ? c : { checked: {} };
  } catch {
    return { checked: {} }; // first run, or a corrupt file — start rotating from scratch
  }
}

async function main() {
  const files = (await readdir(POSTS_DIR)).filter((f) => f.endsWith('.md'));
  console.log(`\n🔄  Freshness job — ${files.length} post(s) · limit ${EFFECTIVE_LIMIT} (declared ${LIMIT}) · ${HAS_KEYS ? 'LIVE' : 'DRY-RUN (no key)'}`);

  if (!HAS_KEYS) {
    console.log('  ℹ️  Set GOOGLE_MAPS_API_KEY to refresh live data. Nothing changed.\n');
    return;
  }
  const { getPlaceById } = await import('./lib/places.mjs');
  if (SLUG_TARGETS.size) console.log(`🎯 targeted run — ${[...SLUG_TARGETS].join(", ")}`);
  const cursor = await loadCursor();

  // Candidates = posts with a place.id, longest-unlooked-at first: the last
  // re-check, or the publication date where there has been none — the clock
  // the STALE-RECHECK alarm reads. See lib/refresh-order.mjs.
  const candidates = [];
  for (const file of files) {
    const full = join(POSTS_DIR, file);
    const parsed = matter(await readFile(full, 'utf8'));
    if (!isTargeted(file, SLUG_TARGETS)) continue;
    if (parsed.data.place?.id) candidates.push({ file, full, parsed, pubDate: parsed.data.pubDate });
  }
  sortRefreshCandidates(candidates, cursor.checked);

  let updated = 0, unpublished = 0, checked = 0, quotaStop = false;
  for (const { file, full, parsed } of candidates) {
    if (checked >= EFFECTIVE_LIMIT) break;
    const place = parsed.data.place;

    checked++; // every Details attempt spends quota, successful or not
    let fresh;
    try {
      fresh = await getPlaceById(place.id, { throwOnQuota: true });
    } catch (e) {
      // Quota is a run-level condition, not a per-post one: every further call
      // would fail the same way, so stop and let next week resume from the
      // cursor (this post stays unrecorded and therefore first in line).
      console.log(`\n⛔ Places Details quota hit after ${checked - 1} call(s) — stopping early. ${e.message.slice(0, 120)}`);
      quotaStop = true;
      break;
    }
    if (!fresh) { console.log(`  ⏭️   ${file} — could not fetch (left untouched, will retry next run)`); continue; }
    cursor.checked[file] = today;

    let changed = false;
    for (const key of ['rating', 'userRatingsTotal', 'priceLevel', 'address', 'businessStatus']) {
      if (fresh[key] !== undefined && fresh[key] !== place[key]) { place[key] = fresh[key]; changed = true; }
    }
    // Opening hours were never refreshed for any post, ever — this list simply
    // omitted them, while places.mjs had been returning them on every Details
    // call all along (found 2026-08-05). 355 posts carried a snapshot frozen at
    // publication, and it drives the fact box, the closed-day chips on itinerary
    // pages and the busyness clamp. Serialise to compare: it is an array, so
    // `!==` above would report a change every single time.
    // …except where hoursOmitted says the absence is deliberate: Google filed
    // a different entity's schedule under the attraction (Bromo, 2026-08-14 —
    // the park office's weekday desk hours on a pre-dawn sunrise site), so a
    // refresh would faithfully restore data that is wrong about the place.
    // hoursSource is the same promise with hours: we typed them in from the
    // official page because Google's are wrong (Giza, 2026-12-24).
    if (Array.isArray(fresh.openingHours) && fresh.openingHours.length
        && !hoursAreOurs(place)
        && JSON.stringify(fresh.openingHours) !== JSON.stringify(place.openingHours)) {
      place.openingHours = fresh.openingHours;
      changed = true;
    }

    if (fresh.businessStatus && fresh.businessStatus !== 'OPERATIONAL' && !parsed.data.draft && !isAlwaysVisitable(place.id)) {
      parsed.data.draft = true; // auto-unpublish closed venues
      changed = true;
      unpublished++;
      console.log(`  🚫  unpublished (${fresh.businessStatus}): ${file}`);
    }

    // 2026-09-22: 방법론 페이지가 독자에게 "평점 4.0 이상"을 약속하는데,
    // 그 약속을 지키는 장치가 없었다 — 생성기는 태어날 때만 보고, 이후 평점이
    // 떨어져도 아무것도 내리지 않았다. 폐업과 같은 경로로 내리되, heldReason 을 남겨
    // 평점이 회복하면 수리 순찰이 다시 올릴 수 있게 한다(lib/rating-floor.mjs 의 떨림 방지).
    if (!parsed.data.draft && belowFloor(parsed.data.place?.rating)) {
      parsed.data.draft = true;
      parsed.data.heldReason = HOLD_REASON;
      changed = true;
      unpublished++;
      console.log(`  ⭐  unpublished (rating ${parsed.data.place.rating} < ${FLOOR}): ${file}`);
    }

    if (changed) {
      parsed.data.updatedDate = today;
      await writeFile(full, matter.stringify(parsed.content, parsed.data), 'utf8');
      updated++;
      console.log(`  ✅  refreshed: ${file}`);
    }
  }

  // Persist progress even on a quota stop — the posts already checked must not
  // be re-spent next week.
  await writeFile(CURSOR_PATH, JSON.stringify(cursor, null, 2) + '\n', 'utf8');

  // Tell the ledger what was actually spent, so tomorrow's chain divides the
  // budget from a real number rather than an assumption.
  await recordPlaces('refresh', checked);

  const behind = candidates.filter(({ file }) => !cursor.checked[file]).length;
  console.log(`\n📦  Done. checked ${checked - (quotaStop ? 1 : 0)} of ${candidates.length} place post(s) (${behind} never checked), ${updated} updated, ${unpublished} unpublished.\n`);
}

main().catch((e) => { console.error(e); process.exit(1); });
