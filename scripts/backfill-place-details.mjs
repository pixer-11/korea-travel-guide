// One-off/idempotent: add reservation `phone` + `openingHours` to EXISTING venue
// posts that predate those fields. New posts get them inline from generate.mjs;
// this backfills the rest with ONE Details call per post (real Google Places
// data — never invented). Posts without a place.id, or already carrying phone
// AND hours, are skipped. Leaves prose untouched.
//
//   node scripts/backfill-place-details.mjs                 # dry-run (still calls the API to preview)
//   node scripts/backfill-place-details.mjs --apply         # write changes
//   node scripts/backfill-place-details.mjs --limit 10      # cap posts processed (quota-safe trial)
//   node scripts/backfill-place-details.mjs --slugs=a,b,c   # only these post ids (filename minus .md),
//                                                            # in the given order, ignoring alphabetical
//                                                            # scan order; --limit still applies after
//                                                            # this filter. Everything else unchanged.
//
// When --slugs is NOT given, candidates used as a stop or rain-swap by any
// src/content/itineraries/*.md are processed first (alphabetical within that
// group), then everything else alphabetically — those venues power the
// itinerary pages' closed-day warning chips, so they matter more than an
// arbitrary A-Z sweep reaching them eventually. Only the ORDER changes: skip
// rules, --limit, and the quota-streak stop are untouched.
import { isAlwaysVisitable } from './lib/always-visitable.mjs';
import './lib/env.mjs'; // MUST be first — loads .env before places.mjs reads the API key
import { editFrontmatter, readFrontmatter, DELETE } from './lib/frontmatter-edit.mjs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { existsSync, readFileSync } from 'node:fs';
import { fetchPlaceReviewSignals } from './lib/places.mjs';
import { clampBusynessInRaw } from './lib/busyness-clamp.mjs';
import { officeHoursReason } from './lib/public-place-hours.mjs';
import { noteArrived } from './lib/hours-recheck.mjs';
import { holdAsClosed } from './lib/closed-hold.mjs';

const DIR = fileURLToPath(new URL('../src/content/posts/', import.meta.url));
const ITINERARIES_DIR = fileURLToPath(new URL('../src/content/itineraries/', import.meta.url));
const APPLY = process.argv.includes('--apply');
const LIMIT = (() => {
  const i = process.argv.indexOf('--limit');
  return i !== -1 ? Number(process.argv[i + 1]) : Infinity;
})();
// Draw from the shared daily Places ledger rather than trusting --limit
// alone. The workflow passes 80 while the whole day's Details cap is 100, and
// with publish + quality + refresh also drawing, the four together were asking
// for 111+ (found 2026-08-05). The declared limit still applies — this only ever
// lowers it.
const { claim: claimPlaces, record: recordPlaces, describe: describePlaces } = await import('./lib/places-budget.mjs');
const placesBudget = await claimPlaces('backfill');
const EFFECTIVE_LIMIT = Math.min(LIMIT, placesBudget.allowance);
console.log(describePlaces('backfill', placesBudget));

const SLUGS = (() => {
  const arg = process.argv.find((a) => a.startsWith('--slugs='));
  if (!arg) return null;
  return arg
    .slice('--slugs='.length)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
})();

// YAML single-quote a scalar (only ' needs escaping, as '').
const yq = (s) => `'${String(s).replace(/'/g, "''")}'`;

/** Is the phone question settled: a number, or a reason why there is none? */
export const hasPhoneAnswer = (place) => place?.phone != null || place?.phoneOmitted != null;

// Pure ordering helper (unit-tested): moves any file whose slug is in
// prioritySet to the front (sorted alphabetically within that group),
// leaving everyone else in their existing relative order. An empty/missing
// prioritySet is a no-op — the input order comes back untouched.
export function orderCandidates(files, prioritySet) {
  if (!prioritySet || prioritySet.size === 0) return files;
  const isPriority = (f) => prioritySet.has(f.replace(/\.md$/, ''));
  const priority = files.filter(isPriority).sort((a, b) => a.localeCompare(b));
  const rest = files.filter((f) => !isPriority(f));
  return [...priority, ...rest];
}

// Every slug used as a stop or rain-swap across the live itineraries. Never
// throws — a missing/empty directory or a malformed itinerary file just
// yields fewer (or zero) priority slugs, which makes orderCandidates a no-op
// and the script behaves exactly as it did before this feature existed.
async function loadItineraryPrioritySlugs() {
  const slugs = new Set();
  let files;
  try {
    files = (await readdir(ITINERARIES_DIR)).filter((f) => f.endsWith('.md'));
  } catch {
    return slugs;
  }
  for (const f of files) {
    try {
      const raw = await readFile(join(ITINERARIES_DIR, f), 'utf8');
      const end = raw.indexOf('\n---', 3);
      if (end === -1) continue;
      const fm = yaml.load(raw.slice(4, end));
      for (const day of fm?.itinerary ?? []) {
        for (const stop of day?.stops ?? []) {
          if (stop?.slug) slugs.add(stop.slug);
        }
        if (day?.rainSwapSlug) slugs.add(day.rainSwapSlug);
      }
    } catch {
      // malformed itinerary frontmatter — skip it, never throw
    }
  }
  return slugs;
}

async function main() {
  let files = (await readdir(DIR)).filter((f) => f.endsWith('.md'));
  if (SLUGS) {
    // Precision mode: resolve exactly the requested post ids, in the order given,
    // regardless of where they'd otherwise fall in the alphabetical scan — so
    // --limit (applied below, after this filter) can't cut them off.
    const bySlug = new Map(files.map((f) => [f.replace(/\.md$/, ''), f]));
    const missing = SLUGS.filter((s) => !bySlug.has(s));
    if (missing.length) console.log(`  ⚠ --slugs: no post file for: ${missing.join(', ')}`);
    files = SLUGS.map((s) => bySlug.get(s)).filter(Boolean);
  } else {
    const prioritySlugs = await loadItineraryPrioritySlugs();
    files = orderCandidates(files, prioritySlugs);
    const priorityCount = files.filter((f) => prioritySlugs.has(f.replace(/\.md$/, ''))).length;
    if (priorityCount) console.log(`Priority: ${priorityCount} itinerary stop(s) queued first`);
    // Within the non-itinerary rest: venues that plausibly HAVE a phone and
    // hours (restaurants, cafes) before open spaces (attractions: coastlines,
    // plazas, bridges). The alphabetical sweep spent weeks asking Google about
    // the Amalfi Coast's phone number while cafes with real listings waited at
    // the back of the alphabet (1 fill per 25 calls, two days running, 08-20).
    // Stable partition: order inside each group is unchanged.
    const CAT_LIKELY = { restaurant: 0, trendy: 0, 'hidden-gem': 1 };
    const catRank = new Map(files.map((f) => {
      const t = readFileSync(join(DIR, f), 'utf8');
      const cat = t.match(/^category:\s*["']?([\w-]+)/m)?.[1];
      return [f, CAT_LIKELY[cat] ?? 2];
    }));
    const isPrio = (f) => prioritySlugs.has(f.replace(/\.md$/, ''));
    files = [...files].sort((a, b) => (isPrio(a) ? -1 : catRank.get(a)) - (isPrio(b) ? -1 : catRank.get(b)));
  }
  // Places Google has NO phone/hours for, so asking again tomorrow buys the
  // same empty answer: on 2026-08-20 the alphabetical sweep spent 24 of the
  // day's 25 Details calls re-asking yesterday's no-data venues and filled 1.
  // Recorded with a 60-day rest (venues do register phones eventually);
  // an actual fill clears the entry. Same discipline as photo-retry.json.
  const NODATA_FILE = 'data/details-nodata.json';
  const noDataLog = existsSync(NODATA_FILE) ? JSON.parse(await readFile(NODATA_FILE, 'utf8')) : {};
  const NODATA_REST_DAYS = 60;

  let updated = 0, skipNoPlace = 0, already = 0, noData = 0, processed = 0, quotaHits = 0, apiErrors = 0, closed = 0;
  // Fills on posts older than 48h are BACKLOG work; fills on fresh posts are
  // routine top-up. The owner spotted the deadlock (2026-08-02): daily
  // publishing feeds a trickle of fillable venues forever, so a streak counted
  // on TOTAL fills would postpone the country-fill handover indefinitely —
  // the handover question is "is the old debt paid?", not "did anything new
  // arrive yesterday?". fill-phase counts its streak on this number instead.
  let updatedBacklog = 0;
  const BACKLOG_AGE_MS = 48 * 3600 * 1000;
  // Places Details returns null on 429 (places.mjs logs it and does NOT throw), which
  // used to land in the noData bucket — so an exhausted-quota run reported "117 no new
  // data" as if those venues simply had no phone listed, and kept firing doomed calls
  // for the rest of the list. Count it separately and give up after a short streak.
  //
  // It also used to return that same bare null for a 403/404/500, so EVERY failure was
  // filed under "quota-429" — a key that lacks Places API access reads exactly like an
  // exhausted day, and the fix for one is nothing like the fix for the other. Pass
  // reportFailure so the two are counted, logged, and reported apart; only a genuine
  // 429 is worth retrying tomorrow, which is what the workflow's retire step keys off.
  const QUOTA_STREAK_STOP = 5;
  let failStreak = 0, lastFailure = null;
  const withHours = []; // guides that got their hours in this run

  for (const f of files) {
    if (processed >= EFFECTIVE_LIMIT) break;
    const p = join(DIR, f);
    const t = await readFile(p, 'utf8');

    // Isolate the `place:` frontmatter block (top-level key + its 2-space children).
    // CRLF-safe: many posts use \r\n, which a bare \n pattern would miss.
    const block = t.match(/^place:\r?\n((?:[ ]{2}.*\r?\n)+)/m);
    if (!block) { skipNoPlace++; continue; }
    const placeBody = block[1];

    const id = placeBody.match(/^[ ]{2}id:[ \t]*(.+)/m)?.[1]?.replace(/[\r\n]+$/, '').trim();
    if (!id) { skipNoPlace++; continue; }

    const priorNoData = noDataLog[id];
    if (priorNoData && (Date.now() - Date.parse(priorNoData.at)) < NODATA_REST_DAYS * 864e5) { noData++; continue; }

    // Read what the post already has from the PARSED frontmatter, not from the
    // regex slice above: that slice is a run of two-space lines and it STOPS at
    // the first blank line inside the block. On 2026-09-17 a hand edit left one
    // blank line in the Koh Samui café's place block, so the slice ended early,
    // this test read "no phone" on a post that had one, and the run appended a
    // SECOND phone key. Duplicate mapping keys are fatal to js-yaml: four hours
    // later the fill/generate job died on that file and lost the night's posts.
    const parsedPlace = readFrontmatter(t)?.place ?? null;
    // phoneOmitted: left out on purpose, with the reason (see hoursOmitted below).
    const hasPhone = parsedPlace ? hasPhoneAnswer(parsedPlace) : /^[ ]{2}phone(Omitted)?:/m.test(placeBody);
    // hoursOmitted counts as having hours: it marks a post whose hours are
    // absent ON PURPOSE — Google filed a different entity's schedule under the
    // attraction (Bromo, 2026-08-14: the park office's weekday desk hours on a
    // pre-dawn sunrise site; the gate held the post and the hours fixer could
    // only make the prose more wrong). Both the skip rule and the inject below
    // read this flag, so neither can resurrect the wrong schedule.
    const hasHours = parsedPlace
      ? (Array.isArray(parsedPlace.openingHours) || parsedPlace.hoursOmitted != null)
      : (/^[ ]{2}openingHours:/m.test(placeBody) || /^[ ]{2}hoursOmitted:/m.test(placeBody));
    if (hasPhone && hasHours) { already++; continue; }

    processed++;
    let raw;
    try {
      raw = await fetchPlaceReviewSignals(id.replace(/^['"]|['"]$/g, ''), { reportFailure: true });
    } catch (e) {
      console.log(`  ⚠ ${f}: ${e.message}`);
      continue;
    }
    // `failure` set = the Details call itself failed; null = no API key configured.
    // Anything else is a real answer from Google.
    if (raw === null || raw.failure != null) {
      const kind = raw === null ? 'no-api-key' : raw.failure;
      if (kind === 429) quotaHits++; else apiErrors++;
      lastFailure = kind;
      if (++failStreak >= QUOTA_STREAK_STOP) {
        console.log(
          kind === 429
            ? `\n⛔ Places Details quota exhausted (${failStreak} consecutive 429s) — stopping early.`
            : `\n⛔ Places Details failing with ${kind} (${failStreak} in a row) — stopping early. ` +
              `Not reported as a quota hit; check the key has Places API (New) enabled with no ` +
              `referrer/IP restriction. Note a drained project also returns 403 intermittently ` +
              `alongside its 429s, so check the day's quota before assuming a key problem.`
        );
        break;
      }
      continue;
    }
    failStreak = 0;

    // A venue Google says is closed must never get phone/hours written onto it —
    // quarantine it (draft: true, same pattern as the photo quarantine) so the
    // site stops recommending it. This fires ONLY on a real API answer; every
    // failure path (429/403/network) exited above, so a transient error can
    // never unpublish anything. The weekly refresh job does the same for posts
    // that already have both fields and therefore never reach this loop.
    if (raw.businessStatus && raw.businessStatus !== 'OPERATIONAL' && !isAlwaysVisitable(id)) {
      closed++;
      console.log(`  🚫 ${f}: ${raw.businessStatus} — quarantined (draft), not backfilled`);
      if (APPLY) {
        // 사유와 상태를 함께 적는다(lib/closed-hold.mjs). 이미 초안이어도 적는다 —
        // 사진을 기다리던 초안에 옛 OPERATIONAL 이 남으면 사진 순찰이 닫힌 곳을 올린다.
        try { await writeFile(p, holdAsClosed(t, raw.businessStatus), 'utf8'); }
        catch (err) { console.log(`  ⚠️ ${f}: draft 플래그를 안전하게 못 세움 — ${err.message}`); }
      }
      continue;
    }

    const phone = raw?.phone;
    const hours = raw?.openingHours;
    if ((!phone || hasPhone) && (!hours?.length || hasHours)) {
      noData++;
      noDataLog[id] = { at: new Date().toISOString(), f };
      console.log(`  – ${f}: nothing new (resting ${NODATA_REST_DAYS}d)`);
      continue;
    }

    // Build the lines to append inside the place block (only what's missing).
    let inject = '';
    if (phone && !hasPhone) inject += `  phone: ${yq(phone)}\n`;
    if (hours?.length && !hasHours) {
      // An office's desk hours under a park or a street: say why there are none
      // instead, and the post counts as done (lib/public-place-hours).
      const office = officeHoursReason(raw, hours);
      inject += office ? `  hoursOmitted: ${yq(office)}\n`
        : `  openingHours:\n` + hours.map((h) => `    - ${yq(h)}`).join('\n') + '\n';
    }
    if (!inject) { noData++; noDataLog[id] = { at: new Date().toISOString(), f }; continue; }

    delete noDataLog[id];
    updated++;
    const pub = t.match(/^pubDate:\s*['"]?([0-9T:.Z+-]+)/m)?.[1];
    const isBacklog = !pub || (Date.now() - Date.parse(pub)) > BACKLOG_AGE_MS;
    if (isBacklog) updatedBacklog++;
    console.log(`  ✓ ${f}${phone && !hasPhone ? ' +phone' : ''}${hours?.length && !hasHours ? ` +${hours.length}h hours` : ''}${isBacklog ? '' : ' (new post top-up)'}`);

    if (APPLY) {
      // Append the new lines to the END of the place block (before the next top-level key).
      const nl = placeBody.includes('\r\n') ? '\r\n' : '\n';
      const newBlock = `place:${nl}${placeBody}${inject.replace(/\n/g, nl)}`;
      let out = t.replace(/^place:\r?\n(?:[ ]{2}.*\r?\n)+/m, newBlock);
      // A post can carry busyness from DAYS before its hours arrive here — the
      // moment both exist, any quiet/busy hour outside the doors must go, or the
      // page advertises a visit window when the venue is shut.
      const clamp = clampBusynessInRaw(out);
      if (clamp.changed) {
        out = clamp.raw;
        console.log(`    ⏰ busyness clamped to the new hours: ${clamp.notes.join('; ')}`);
      }
      // Last gate before the write: the result must still parse. This script
      // edits frontmatter as TEXT, and text surgery on someone else's file can
      // always land somewhere unexpected — better to skip one post and say so
      // than to commit a file that stops the pipeline (2026-09-17).
      if (out !== t) {
        try {
          readFrontmatter(out);
          if (!readFrontmatter(out)?.place) throw new Error('place block lost');
        } catch (e) {
          console.log(`  ⚠ ${f}: refusing to write — the edit would not parse (${e.message})`);
          updated--;
          continue;
        }
        await writeFile(p, out, 'utf8');
        if (/^ {2}openingHours:/m.test(inject)) withHours.push(f);
      }
    }
  }

  // Report the spend so the next job in the chain divides what is actually
  // left, rather than what it hopes is left.
  await recordPlaces('backfill', processed);
  if (APPLY) await writeFile(NODATA_FILE, JSON.stringify(noDataLog, null, 1) + '\n', 'utf8');
  // Their text was written without hours: fix-hours-claims reads it against the
  // new ones. A guide that only got a phone number is none of its business.
  if (withHours.length) {
    const CURSOR = 'data/refresh-cursor.json';
    const cursor = existsSync(CURSOR) ? JSON.parse(await readFile(CURSOR, 'utf8')) : { checked: {} };
    cursor.moved ??= {};
    for (const f of withHours) noteArrived(cursor.moved, f, new Date().toISOString().slice(0, 10));
    await writeFile(CURSOR, JSON.stringify(cursor, null, 2) + '\n', 'utf8');
  }

  console.log(
    // NOTE: 'updated N' must stay FIRST on this line — the workflow greps the
    // first 'updated <num>' occurrence; 'backlog-updated' is appended after.
    `\nBACKFILL RESULT: updated ${updated}, backlog-updated ${updatedBacklog}, already-complete ${already}, no-new-data ${noData}, ` +
    `no-place ${skipNoPlace}, closed-quarantined ${closed}, quota-429 ${quotaHits}, api-error ${apiErrors}` +
    (apiErrors ? ` (last: ${lastFailure})` : '') +
    // 'processed 25 of 1253' read as "filled 25 of 1,253 that need it" (owner,
    // 08-20) — 1,253 was every file scanned, mostly complete. Report the two
    // numbers that actually mean something: today's paid calls, and how many
    // posts still need a fill and are askable (not resting in the no-data log).
    `, api-calls ${processed}, remaining-askable ${remainingAskable()} (${APPLY ? 'APPLIED' : 'dry-run'}).`
  );

  // Local reads only — free. Counts posts still missing phone or hours whose
  // venue is not resting in the no-data log.
  function remainingAskable() {
    let n = 0;
    for (const f of files) {
      try {
        const t = readFileSync(join(DIR, f), 'utf8');
        const block = t.match(/^place:\r?\n((?:[ ]{2}.*\r?\n)+)/m);
        if (!block) continue;
        const id = block[1].match(/^[ ]{2}id:[ \t]*(.+)/m)?.[1]?.replace(/[\r\n]+$/, '').trim();
        if (!id) continue;
        const prior = noDataLog[id];
        if (prior && (Date.now() - Date.parse(prior.at)) < NODATA_REST_DAYS * 864e5) continue;
        if (!/^[ ]{2}phone(Omitted)?:/m.test(block[1]) || !/^[ ]{2}(openingHours|hoursOmitted):/m.test(block[1])) n++;
      } catch {}
    }
    return n;
  }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  await main();
}
