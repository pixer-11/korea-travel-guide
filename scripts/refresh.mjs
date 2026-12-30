#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────
//  FRESHNESS JOB — keeps existing posts up to date.
//  Re-checks each post's venue against Google Places and:
//    • updates rating, review count, price, address
//    • updates the opening hours (since 2026-12-24; see lib/hours-recheck.mjs)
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
//      Its `hours` map says when a post's opening hours were last read; a
//      share of each run goes to sights last read in the other season
//      (refreshQueue in lib/refresh-order.mjs); `hoursTried` is the day a venue
//      answered without a whole week. Its `moved` map holds the table a guide was
//      written from until fix-hours-claims.mjs has read the text against the new
//      one (noteMoved in lib/hours-recheck.mjs). `gone` is the day Google was found
//      to have dropped a post's place id with no listing to take its place.
//    • A 429 stops the run immediately (throwOnQuota) instead of burning
//      the rest of the list on doomed calls; so do three requests in a row
//      that never reached Google.
//    • The cursor and the budget are written whatever ends the run, and a run
//      that read nothing exits 1 (refresh.yml commits first and fails after).
//
//  Failure rule: a fetch that fails leaves the post UNTOUCHED and its
//  cursor entry unrecorded, so it stays at the front of next run's queue.
//  Only a real API answer can unpublish anything.
//
//  Runs unattended. Without keys it reports what it would do and exits.
// ─────────────────────────────────────────────────────────────
import { isAlwaysVisitable } from './lib/always-visitable.mjs';
import { hoursAreOurs, addressIsOurs } from './lib/hours-owner.mjs';
import { noteArrived, noteMoved, readableWeek, recheckHours } from './lib/hours-recheck.mjs';
import { holidayWeekdays } from './lib/holiday-week.mjs';
import { lastLooked, refreshQueue } from './lib/refresh-order.mjs';
import { relisted } from './lib/relisted-place.mjs';
import './lib/env.mjs';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import matter from 'gray-matter';
import { belowFloor, FLOOR, HOLD_REASON } from './lib/rating-floor.mjs';
import { CLOSED_HOLD } from './lib/closed-hold.mjs';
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
const { claim: claimPlaces, record: recordPlaces, describe: describePlaces, claimSearch, recordSearch } = await import('./lib/places-budget.mjs');
const placesBudget = await claimPlaces('refresh');
const EFFECTIVE_LIMIT = Math.min(LIMIT, placesBudget.allowance);
console.log(describePlaces('refresh', placesBudget));

// Only a file that is not there is a first run. One that is there and cannot be
// read ends the job: starting afresh would write an empty cursor over it, and
// with `moved` gone nobody would read those texts against their new hours.
async function loadCursor() {
  let text;
  try { text = await readFile(CURSOR_PATH, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return { checked: {} }; throw e; }
  const c = JSON.parse(text);
  if (!c?.checked || typeof c.checked !== 'object') throw new Error(`${CURSOR_PATH} has no "checked" map`);
  return c;
}

async function main() {
  const files = (await readdir(POSTS_DIR)).filter((f) => f.endsWith('.md'));
  console.log(`\n🔄  Freshness job — ${files.length} post(s) · limit ${EFFECTIVE_LIMIT} (declared ${LIMIT}) · ${HAS_KEYS ? 'LIVE' : 'DRY-RUN (no key)'}`);

  if (!HAS_KEYS) {
    console.log('  ℹ️  Set GOOGLE_MAPS_API_KEY to refresh live data. Nothing changed.\n');
    if (process.env.GITHUB_ACTIONS) process.exitCode = 1; // the scheduled run without its key is a failure
    return;
  }
  const { getPlaceById, searchPlaces } = await import('./lib/places.mjs');
  if (SLUG_TARGETS.size) console.log(`🎯 targeted run — ${[...SLUG_TARGETS].join(", ")}`);
  const cursor = await loadCursor();

  // Candidates = posts with a place.id, longest-unlooked-at first: the last
  // re-check, or the publication date where there has been none — the clock
  // the STALE-RECHECK alarm reads. See lib/refresh-order.mjs.
  const candidates = [];
  const ownerOf = new Map(); // place id → the post that has it, whatever this run is aimed at
  for (const file of files) {
    const full = join(POSTS_DIR, file);
    const parsed = matter(await readFile(full, 'utf8'));
    if (parsed.data.place?.id) ownerOf.set(parsed.data.place.id, file);
    if (!isTargeted(file, SLUG_TARGETS)) continue;
    const { place, pubDate, category, draft } = parsed.data;
    if (place?.id) {
      candidates.push({
        file, full, parsed, pubDate, category, draft: draft === true,
        hours: place.openingHours, hoursOurs: hoursAreOurs(place), reviews: place.userRatingsTotal,
      });
    }
  }
  cursor.hours ??= {};
  cursor.hoursTried ??= {};
  cursor.moved ??= {};
  cursor.gone ??= {};
  if (!SLUG_TARGETS.size) for (const f of Object.keys(cursor.gone)) if (!candidates.some((c) => c.file === f)) delete cursor.gone[f];
  const searches = await claimSearch('other');
  let searched = 0;
  // The listing a dropped place id belongs to today, or null (lib/relisted-place.mjs).
  const findAgain = async (file, { place, region, country }) => {
    if (searched >= searches.allowance) return null;
    searched++;
    let found;
    try { found = await searchPlaces([place.name, region, country].filter(Boolean).join(', '), { max: 5, fields: 'lookup' }); }
    catch (e) { console.log(`  ⏭️   ${file} — search failed (${e.message.slice(0, 80)})`); return null; }
    const hit = relisted(place, found, region);
    const twin = hit && ownerOf.get(hit.id);
    if (twin) console.log(`  👯  ${file} — Google's listing for it is the one ${twin} has`);
    else if (!hit) console.log(`  👻  ${file} — nothing of that name on the spot; the search showed: ${found.map((f) => f.name).join(' | ') || 'nothing'}`);
    return twin ? null : hit;
  };
  const queue = refreshQueue(candidates, cursor, EFFECTIVE_LIMIT, today);

  let updated = 0, unpublished = 0, checked = 0, read = 0, withHours = 0, quotaStop = false, unanswered = 0;
  const hoursSeen = { added: 0, changed: 0, office: 0, 'shut all week': 0, holiday: 0 };
  try {
  for (const { file, full, parsed, pubDate } of queue) {
    if (checked >= EFFECTIVE_LIMIT) break;
    const place = parsed.data.place;

    checked++; // every Details attempt spends quota, successful or not
    let fresh;
    try {
      // English weekday names, or no hours reader on the site understands them.
      fresh = await getPlaceById(place.id, { throwOnQuota: true, reportGone: true, languageCode: 'en', fields: 'recheck' });
    } catch (e) {
      // Quota is a run-level condition, not a per-post one: every further call
      // would fail the same way, so stop and let next week resume from the
      // cursor (this post stays unrecorded and therefore first in line).
      if (/\b429\b/.test(e.message)) {
        console.log(`\n⛔ Places Details quota hit after ${checked - 1} call(s) — stopping early. ${e.message.slice(0, 120)}`);
        quotaStop = true;
        break;
      }
      // One dropped connection costs one post; three in a row is no connection.
      console.log(`  ⏭️   ${file} — no answer (${e.message.slice(0, 80)}), left untouched`);
      if (++unanswered >= 3) { console.log('\n⛔ three requests in a row got no answer — stopping'); break; }
      continue;
    }
    unanswered = 0;
    if (!fresh) { console.log(`  ⏭️   ${file} — could not fetch (left untouched, will retry next run)`); continue; }
    read++;
    cursor.checked[file] = today;
    let changed = false;
    if (fresh.gone) {
      fresh = await findAgain(file, parsed.data);
      if (!fresh) { cursor.gone[file] ??= today; continue; }
      console.log(`  🔁  new place id: ${file} — "${place.name}" is listed as "${fresh.name}"`);
      place.id = fresh.id;
      ownerOf.set(fresh.id, file);
      if (fresh.googleMapsUrl) place.googleMapsUrl = fresh.googleMapsUrl;
      changed = true;
    }
    delete cursor.gone[file];
    const hoursReadOn = cursor.hours[file] ?? lastLooked({ file, pubDate }, {});
    const wholeWeek = readableWeek(fresh.openingHours);
    if (wholeWeek) withHours++;

    for (const key of ['rating', 'userRatingsTotal', 'priceLevel', 'address', 'businessStatus']) {
      if (key === 'address' && addressIsOurs(place)) continue;
      if (fresh[key] !== undefined && fresh[key] !== place[key]) { place[key] = fresh[key]; changed = true; }
    }
    // Opening hours drive the fact box, the closed-day chips on itinerary pages,
    // the closed-today tool and the quiet-hour clamp. lib/hours-recheck decides:
    // hours we omitted or typed in ourselves stay (hoursOmitted, hoursSource), an
    // office's hours come off, everything else follows Google. The prose that
    // quoted the old ones is put right by fix-hours-claims in the same run.
    const hours = recheckHours(place, fresh, holidayWeekdays(parsed.data.country, today));
    // Only a whole week counts as read, and not one bent by a holiday: an answer
    // without one says nothing about the table we print, and is asked again.
    if (wholeWeek && hours.change !== 'holiday') { cursor.hours[file] = today; delete cursor.hoursTried[file]; }
    else cursor.hoursTried[file] = today;
    if (hours.change) {
      hoursSeen[hours.change]++;
      const line = (list) => (list ?? []).slice(0, 1).concat((list ?? []).slice(-1)).join(' … ').replace(/[\u2009\u202f]/g, ' ') || 'none';
      console.log(`  🕒  hours ${hours.change}: ${file} — ${line(place.openingHours)} → ${line(fresh.openingHours)}`);
      if (hours.place !== place) {
        if (place.openingHours?.length) noteMoved(cursor.moved, file, place.openingHours, hoursReadOn);
        else if (hours.change === 'added') noteArrived(cursor.moved, file, today);
        parsed.data.place = hours.place;
        changed = true;
      }
    }

    if (fresh.businessStatus && fresh.businessStatus !== 'OPERATIONAL' && !parsed.data.draft && !isAlwaysVisitable(place.id)) {
      parsed.data.draft = true; // auto-unpublish closed venues
      parsed.data.heldReason = CLOSED_HOLD; // and say why, or nothing brings it back (lib/closed-hold.mjs)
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

  } finally {
    // Persist progress whatever stopped the run — the posts already checked must
    // not be re-spent next week, and a table that moved is on disk already: lose
    // `moved` and nobody will ever read the text against it.
    await writeFile(CURSOR_PATH, JSON.stringify(cursor, null, 2) + '\n', 'utf8');

    // Tell the ledger what was actually spent, so tomorrow's chain divides the
    // budget from a real number rather than an assumption.
    await recordPlaces('refresh', checked);
    await recordSearch('other', searched);
  }

  console.log(`\nHOURS_RECHECK read=${read} with_hours=${withHours} ${Object.entries(hoursSeen).map(([k, n]) => `${k.replace(/ /g, '_')}=${n}`).join(' ')}`);
  const behind = candidates.filter(({ file }) => !cursor.checked[file]).length;
  console.log(`\n📦  Done. checked ${checked - (quotaStop ? 1 : 0)} of ${candidates.length} place post(s) (${behind} never checked), ${updated} updated, ${unpublished} unpublished.\n`);
  // 1,380 re-checks compared opening hours that had never been asked for, and
  // every run was green (found 2026-12-24). A run that had work and read nothing
  // (no quota left by the other jobs, no connection, a refused request, a name
  // nobody knows), or not one table among ten venues, is a failure and not a
  // quiet night. A second run of the day, its share spent by the first, is not.
  const nothingRead = !read && (candidates.length || SLUG_TARGETS.size) && !(EFFECTIVE_LIMIT === 0 && placesBudget.mine > 0);
  if (nothingRead || (read >= 10 && !withHours)) {
    console.error(`⛔ ${candidates.length} venue(s) to choose from, allowance ${EFFECTIVE_LIMIT}, ${checked} call(s), ${read} answer(s), ${withHours} with opening hours: this run did not do its work.`);
    process.exitCode = 1;
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
