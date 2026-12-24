#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────
//  UNATTENDED POST GENERATOR
//  For each selected target: search Places → guardrails → images
//  → draft → write .md. Anything failing a guardrail is SKIPPED.
//
//  Selection is a ROUND-ROBIN across regions & categories, so daily
//  output stays balanced instead of front-loading one region.
//
//  Queue = curated targets (data/targets.json) + auto-generated
//  region×topic combos, so it keeps producing without manual input.
//  Already-done targets are tracked in data/published.json.
//
//  DUMMY mode (DUMMY=1 or missing keys): builds from canned data so
//  you can see the whole flow without spending anything.
// ─────────────────────────────────────────────────────────────
import './lib/env.mjs'; // MUST be first — loads .env before other modules read process.env
import './lib/claude-meter.mjs'; // the writer batch below builds its own SDK client
import { underTargetLine } from './lib/under-target.mjs';
import { makeTitle, makePlacelessTitle } from './lib/titles.mjs';
import { clip, withRatingSignal } from './lib/serp.mjs';
import { readFile, writeFile, readdir, mkdir } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

import yaml from 'js-yaml';

import { slugify } from './lib/slugify.mjs';
import { topicKey } from './lib/topic-key.mjs';
import { loadYield, saveYield, recordOutcome, orderByYield, describeYield } from './lib/topic-yield.mjs';
import { pausedRegionCheck } from './lib/paused-regions.mjs';
import { closedVenueReason } from './lib/closed-venues.mjs';
import { checkPlace, isImageAllowed } from './lib/guardrails.mjs';
import { heroUrlOf, isUsedImage, markUsedImage } from './lib/hero-url.mjs';
import { qualifyingPosts } from '../src/lib/itinerary.mjs';
import { openHourSet, clampBusynessHours } from '../src/lib/hours.mjs';
import { officeHoursReason } from './lib/public-place-hours.mjs';
import { exitIfSlotServed } from './lib/slot-served.mjs';
import { stripLeadingRule } from './lib/body-normalize.mjs';

// One batch per KST day is the throttle experiment's promise (5 posts/day
// until the 09-10 verdict). On 2026-08-30 a midnight-confused publish-watchdog
// published a second batch at 01:20; without this guard the day's 16:19 cron
// would then make it a 10-post day. Guard is schedule-events-only (a manual or
// rescue dispatch always runs) and skipped for backfill's borrowed runs —
// PLACES_JOB 'fill' is the bulk pipeline, not the daily batch.
if (process.env.PLACES_JOB !== 'fill') await exitIfSlotServed('publish.yml');

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = join(__dirname, '..');
const POSTS_DIR = join(ROOT, 'src', 'content', 'posts');
const TARGETS_FILE = join(ROOT, 'data', 'targets.json');
const COUNTRIES_FILE = join(ROOT, 'data', 'countries.json');
const EVENTS_FILE = join(ROOT, 'data', 'events.json');
const PUBLISHED_FILE = join(ROOT, 'data', 'published.json');

const POSTS_PER_RUN = Number(process.env.POSTS_PER_RUN ?? 2);
const AUTO_EXPAND = process.env.AUTO_EXPAND !== '0'; // auto-generate combos unless disabled
// Venue-level dedup across the whole site: never publish the same Google place
// twice, even if reached via a different query/slug over months of auto-runs.
let USED_PLACE_IDS = new Set();
// Image-level dedup: never let two posts share the exact same hero photo (this
// is what made the two Boryeong "mud" posts look identical). Passed into
// resolveHero(), which skips any URL already in this set.
let USED_IMAGE_URLS = new Set();
// Slugs on disk and topic keys on disk, shared with the candidate loop so a
// venue that is ALREADY a post is skipped BEFORE its hero search, vision
// checks, in-body photo and LLM article are paid for. Until 2026-08-19 the
// exists / topic-twin checks ran only on the finished post — a full build
// (≈ hero search + 2-4 vision calls + writer call) thrown away per hit.
let EXISTING_SLUGS = new Set();
let USED_TOPIC_KEYS = new Set();
// place id → regions its own guide said it is not in (data/misfiled-places.json).
let MISFILED = new Map();
// Committed posts in the region gate's shape, for regionAtBirth() — read once
// per run, so this run's own guides are never each other's alibi.
let REGION_POSTS = [];
// Each country's declared regions (data/countries.json), for declaredRegionInAddress.
const DECLARED_REGIONS = new Map();
let IS_PAUSED = () => false; // set in main() from countries.json (lib/paused-regions.mjs)
// Posts whose in-body photo failed for a TRANSIENT reason this run (Commons
// 429 after retries, a fetch that threw). Retried once at the end of the run
// by retryInBodyPhotos(); a miss there is final and the weekly patrol's job.
const INBODY_RETRY = [];
let INBODY_PENDING = null; // set by the in-body block, claimed at write time (needs the slug)
let LAST_HERO_VERDICT = null; // { url, reason } of the hero the publish gate just approved
// While on, buildLivePost stops where the writer would be called and returns a
// PendingPost: the writer's arguments, and what turns its reply into the post.
// main() asks for all the drafts in one half-price batch (2026-10-10).
let DEFER_WRITER = false;
// Slugs and topic keys of guides prepared but not yet written: the next target
// in the same run must not prepare the same landmark again (it would be paid
// for and then refused as a twin when the first one lands).
const RESERVED = new Set();
// Place ids of those same in-flight drafts. USED_PLACE_IDS turns away a second
// target for the venue as "used this run" — final, so that target was marked
// done — and if the first draft then failed, neither was written and the second
// had left the queue (Codex review, 10-15). A venue still in flight is not used
// yet: it is a RESERVED skip, and a failed draft frees it.
const RESERVED_PLACES = new Set();
let LAST_SKIP_RESERVED = false; // a candidate was passed over only because it is RESERVED
class PendingPost {
  constructor(args, finish) { this.args = args; this.finish = finish; }
}
// `pre`: the batched reply to writerRequest(args), or null to ask now.
async function writeThen(args, assembleFrom) {
  const { writeArticle } = await import('./lib/writer.mjs');
  const finish = async (pre) => assembleFrom(await writeArticle({ ...args, pre }));
  return DEFER_WRITER ? new PendingPost(args, finish) : finish(null);
}

// The in-body photo for one venue post: candidates from lib/inbody-candidates
// (Commons #1, the venue's own photos, then Commons #2-#3), each vision-checked
// against the hero, hedged verdicts refused. Returns the first that passes,
// and a reason for every miss so a 429 and "no such photo" stay apart in the log.
async function pickInBodyPhoto(place, target, heroUrl, verifyGalleryImage, heroLicense = '') {
  const { venueInBodyCandidates, pickFirstPassing, isLandmarkPost } = await import('./lib/inbody-candidates.mjs');
  const why = [];
  const candidates = venueInBodyCandidates({
    name: place.name, region: target.region, country: target.country,
    lat: place.lat, lng: place.lng, heroUrl,
    landmark: isLandmarkPost(target.category, heroLicense, place.name),
  }, why);
  const picked = await pickFirstPassing(candidates, {
    used: USED_IMAGE_URLS, why, allowed: isImageAllowed,
    verify: (c) => verifyGalleryImage({
      url: c.url, heroUrl, name: place.name,
      category: target.category, region: target.region, country: target.country,
    }),
  });
  return { picked, why };
}

// SAME-RUN SECOND PASS for posts whose in-body photo was lost to a transient
// source failure. The burst that caused the 429 is over by the end of the run;
// the gate is IDENTICAL to the first attempt (commonsBest ≥1200px + venue
// photos, vision-verified, hedged = no). A miss here is final for today and
// becomes the weekly patrol's job. Returns how many posts gained a photo.
async function retryInBodyPhotos() {
  if (!INBODY_RETRY.length) return 0;
  const { verifyGalleryImage } = await import('./lib/vision-check.mjs');
  console.log(`\n🖼  in-body second pass — ${INBODY_RETRY.length} post(s) lost their photo to a transient source error; waiting 45s for the burst to pass`);
  await new Promise((r) => setTimeout(r, 45_000));
  let recovered = 0;
  for (const { slug, place, target, heroUrl, heroLicense } of INBODY_RETRY) {
    const { picked, why } = await pickInBodyPhoto(place, target, heroUrl, verifyGalleryImage, heroLicense);
    if (!picked) { console.log(`  – ${slug}: still none — ${why.join(' · ')}`); continue; }
    // Textual splice on the `gallery: []` line assemble() wrote minutes ago.
    const p = join(POSTS_DIR, `${slug}.md`);
    const raw = await readFile(p, 'utf8');
    const eol = raw.includes('\r\n') ? '\r\n' : '\n';
    const yq = (x) => `"${String(x).replace(/"/g, '\\"')}"`;
    const { entry } = picked;
    const block = ['gallery:', `  - url: ${yq(entry.url)}`, `    credit: ${yq(entry.credit)}`, `    license: ${yq(entry.license)}`, `    source: ${yq(entry.source)}`].join(eol);
    const out = raw.replace(/^gallery: \[\]\s*$/m, block);
    if (out === raw) { console.log(`  ⚠ ${slug}: no gallery anchor — left untouched`); continue; }
    await writeFile(p, out, 'utf8');
    markUsedImage(USED_IMAGE_URLS, entry.url);
    recovered++;
    console.log(`  🖼  ${slug}: recovered on second pass — ${String(picked.reason).slice(0, 70)}`);
  }
  console.log(`🖼  second pass: ${recovered}/${INBODY_RETRY.length} recovered`);
  return recovered;
}

// Monotonic per-run counter so posts built in the same run get strictly
// increasing pubDate timestamps (see assemble()). Without this, everything
// generated on one day shared a date and "Latest stories" never reordered.
let PUB_SEQ = 0;
// Details calls that FAILED (quota/network) rather than returning "this venue
// has no phone on file". This lived inside main() while the only line that
// incremented it lived inside buildLivePost — a different function — so it threw
// ReferenceError into a bare `catch {}` on every single post, and the warning it
// feeds could never print (found 2026-08-05). Module scope is what the other
// cross-function counters here already use.
let DETAILS_FAILED = 0;
// Places Details calls this run, against the day's shared allowance.
//
// The budget table has always listed "publish 40" as the largest share, but
// generate.mjs never claimed it: on 2026-08-06 the ledger recorded backfill 25
// + quality 15 and nothing for publish, while publishing had in fact spent 16
// calls outside the accounting. On an ordinary 16-post day the untracked spend
// still fits under the 100/day cap, so nothing ever broke. The country fill is
// where it would: 75 posts + 40 tracked = 115 against a hard 100, and every
// call past the cap returns 429 — meaning the posts at the end of a bulk run
// would publish with no phone and no opening hours at all, silently.
let DETAILS_BUDGET = Infinity;
let DETAILS_USED = 0;
let DETAILS_SKIPPED = 0;
// Text Search has its own daily cap (~100, discovered 2026-08-23 when the
// 16:19 run spent it all — 14 posts plus 97 photo-less targets, one search
// each — and the bulk run got 429 on its first query). Budgeted like Details:
// this run's share from the ledger, counted per searchPlaces() call, and the
// loop stops on its own BEFORE Google refuses, leaving the rest of the day's
// searches to the job that runs next. PLACES_JOB names that job
// ('publish' = scheduled 16:19, 'fill' = bulk run); the workflow sets it.
const PLACES_JOB = process.env.PLACES_JOB || 'publish';
let SEARCH_BUDGET = Infinity;
let SEARCH_USED = 0;
let STOP_REASON = '';
// Whether the last buildLivePost skip was TRANSIENT (an overloaded vision API, a
// missing key) rather than a real guardrail rejection. The distinction decides
// whether the target is burned from the queue forever — see the loop in main().
let LAST_SKIP_TRANSIENT = false;
// DUMMY = can't do real writing (no Anthropic key, or forced) → canned output.
const DUMMY = process.env.DUMMY === '1' || !process.env.ANTHROPIC_API_KEY;
// USE_PLACES = pull verified facts + real venue photos from Google Places.
// Set NO_PLACES=1 to run in "placeless" mode: Anthropic-written neighborhood/
// topic guides with free (Unsplash/placeholder) images and no venue fact box.
// Handy when Google Places billing isn't available yet — flip it back on later.
// NO_PLACES=1 is a DELIBERATE choice; a missing GOOGLE_MAPS_API_KEY is an
// ACCIDENT. They used to be the same branch, so a run whose secret had gone
// missing quietly demoted itself to placeless mode and published a full batch of
// venue-free guides with unverified free imagery — no error, no alert, and the
// Telegram report read like an ordinary night. Only the deliberate flag may take
// that path now (see the hard stop in main()).
const PLACELESS_ON_PURPOSE = process.env.NO_PLACES === '1';
const USE_PLACES = !DUMMY && !PLACELESS_ON_PURPOSE && !!process.env.GOOGLE_MAPS_API_KEY;

// Topic templates auto-extend the queue so the site can publish daily for a
// long time without hand-writing every target. They are applied to every
// ACTIVE country's regions (see data/countries.json) → global by design.
// Five templates capped every city at five posts, and an itinerary needs TWELVE
// qualifying stops (gateFor in src/lib/itinerary.mjs). That is why only Seoul
// (14) and Tokyo (12) ever had a 3-day plan while Bangkok sat parked at 10, and
// why the 102 cities added on 2026-08-05 could never have earned one. Twelve
// templates put a 3-day itinerary within reach of every city that has the venues
// for it — and the guardrails (rating ≥4.0, ≥50 reviews, dedup, vision check)
// still drop any slot a town genuinely cannot fill, so a small city simply ends
// up with fewer posts rather than worse ones.
const TOPIC_TEMPLATES = [
  { category: 'attraction', topic: 'top attraction', q: (r, c) => `top tourist attraction in ${r} ${c}` },
  { category: 'restaurant', topic: 'local restaurant', q: (r, c) => `best local restaurant in ${r} ${c}` },
  { category: 'hidden-gem', topic: 'hidden gem', q: (r, c) => `hidden gem worth visiting in ${r} ${c}` },
  { category: 'trendy', topic: 'trendy cafe', q: (r, c) => `trendy popular cafe in ${r} ${c}` },
  { category: 'restaurant', topic: 'street food', q: (r, c) => `famous street food spot in ${r} ${c}` },
  { category: 'attraction', topic: 'museum', q: (r, c) => `best museum in ${r} ${c}` },
  { category: 'attraction', topic: 'historic site', q: (r, c) => `historic landmark or temple in ${r} ${c}` },
  { category: 'attraction', topic: 'park', q: (r, c) => `best park or garden in ${r} ${c}` },
  { category: 'attraction', topic: 'viewpoint', q: (r, c) => `scenic viewpoint or observation deck in ${r} ${c}` },
  { category: 'hidden-gem', topic: 'local market', q: (r, c) => `traditional market worth visiting in ${r} ${c}` },
  { category: 'trendy', topic: 'bakery', q: (r, c) => `popular bakery or dessert shop in ${r} ${c}` },
  { category: 'trendy', topic: 'bar', q: (r, c) => `well-reviewed bar or rooftop lounge in ${r} ${c}` },
  // Three more RESTAURANT templates, added 2026-08-05 for balance rather than
  // volume. Five of the first twelve mapped to 'attraction' and only two to
  // 'restaurant', so the 51-post batch that night came out 48 attractions / 0
  // restaurants. The itinerary solver fills its lunch slot from category
  // 'restaurant' ONLY (src/lib/itinerary.mjs), so an attraction-heavy city
  // produces day plans with no meal — and the restaurant roundup hub, which
  // needs 4, could never open. Now: 5 attraction, 5 restaurant, 3 trendy,
  // 2 hidden-gem.
  { category: 'restaurant', topic: 'seafood', q: (r, c) => `best seafood restaurant in ${r} ${c}` },
  { category: 'restaurant', topic: 'noodles', q: (r, c) => `popular noodle or rice shop in ${r} ${c}` },
  { category: 'restaurant', topic: 'breakfast', q: (r, c) => `best breakfast or brunch spot in ${r} ${c}` },
  // Nine more, 2026-08-07, to make a 5-day itinerary reachable at all.
  //
  // gateFor() in src/lib/itinerary.mjs wants 24 qualifying venues in one city
  // before it will build the 5-day variant. This list generates exactly one
  // candidate per template per city, so with 15 entries the automated pipeline
  // capped every city at 15 and the gate could never be met. Today the
  // best-covered city is Bangkok at 17, and it passed 15 only because Thailand
  // carries 12 hand-curated targets. The code was offering a product it could
  // not deliver.
  //
  // Chosen to be findable rather than to pad a number: each is a category
  // Google Places actually returns for an ordinary city, and none repeats a
  // template above — an art gallery is not the museum, a night-view spot is not
  // the daytime observation deck. Balance is now 8 attraction / 7 restaurant /
  // 5 trendy / 4 hidden-gem, keeping restaurants plentiful because the
  // itinerary solver fills its lunch slot from that category alone and an
  // attraction-heavy city produces day plans with no meal in them.
  { category: 'attraction', topic: 'art gallery', q: (r, c) => `well-known art gallery in ${r} ${c}` },
  { category: 'attraction', topic: 'night view', q: (r, c) => `best night view spot in ${r} ${c}` },
  { category: 'attraction', topic: 'waterfront', q: (r, c) => `riverside or waterfront walk in ${r} ${c}` },
  { category: 'restaurant', topic: 'vegetarian', q: (r, c) => `best vegetarian restaurant in ${r} ${c}` },
  { category: 'restaurant', topic: 'grill', q: (r, c) => `popular grill or barbecue restaurant in ${r} ${c}` },
  { category: 'trendy', topic: 'concept cafe', q: (r, c) => `unique concept cafe in ${r} ${c}` },
  { category: 'trendy', topic: 'design shop', q: (r, c) => `independent design or lifestyle shop in ${r} ${c}` },
  { category: 'hidden-gem', topic: 'old quarter', q: (r, c) => `old alley or historic quarter in ${r} ${c}` },
  { category: 'hidden-gem', topic: 'bookshop', q: (r, c) => `independent bookshop worth visiting in ${r} ${c}` },
];

async function main() {
  // Stop rather than downgrade. Publishing nothing tonight is recoverable;
  // twenty placeless guides with unchecked photos are twenty pages to hunt down
  // tomorrow. Exiting non-zero also makes job-failure-alert.yml say so in Korean
  // instead of the run passing green with a quietly wrong mode.
  if (!DUMMY && !PLACELESS_ON_PURPOSE && !process.env.GOOGLE_MAPS_API_KEY) {
    console.error(
      '⛔ GOOGLE_MAPS_API_KEY is missing — refusing to publish.\n' +
      '   Without it there is no verified venue data and no real venue photo, so every\n' +
      '   post this run would be a placeless guide with an unvetted image.\n' +
      '   Fix the secret, or set NO_PLACES=1 if placeless output is genuinely intended.'
    );
    process.exit(1);
  }
  if (!existsSync(POSTS_DIR)) await mkdir(POSTS_DIR, { recursive: true });

  const { targets } = JSON.parse(await readFile(TARGETS_FILE, 'utf8'));
  const { countries } = JSON.parse(await readFile(COUNTRIES_FILE, 'utf8'));
  for (const c of countries ?? []) DECLARED_REGIONS.set(c.name, c.regions ?? []);
  IS_PAUSED = pausedRegionCheck(countries);
  const onlyCountry = (process.env.COUNTRY || '').trim(); // optional: fill one country
  let activeCountries = (countries ?? []).filter((c) => c.active);
  if (onlyCountry) {
    const aliases = { usa: 'united states', us: 'united states', america: 'united states', uk: 'united kingdom', korea: 'south korea', kr: 'south korea', jp: 'japan', nippon: 'japan' };
    const q = onlyCountry.toLowerCase();
    const target = aliases[q] || q;
    const matched = activeCountries.filter(
      (c) => c.name.toLowerCase() === target || c.slug === target || c.slug.replace(/-/g, ' ') === target
    );
    if (matched.length) activeCountries = matched;
    else console.log(`⚠️  COUNTRY "${onlyCountry}" matched no active country — generating for ALL active instead.`);
  }
  const done = await loadPublished();
  const existing = new Set(
    (await readdir(POSTS_DIR)).map((f) => f.replace(/\.md$/, ''))
  );
  USED_PLACE_IDS = await loadUsedPlaceIds();
  USED_IMAGE_URLS = await loadUsedImageUrls();
  const usedTopicKeys = await loadUsedTopicKeys();
  EXISTING_SLUGS = existing;
  USED_TOPIC_KEYS = usedTopicKeys;
  {
    const { loadRegionPosts } = await import('./lib/region-posts.mjs');
    REGION_POSTS = loadRegionPosts(POSTS_DIR);
    const { readMisfiled, barredRegions } = await import('./lib/misfiled-places.mjs');
    MISFILED = barredRegions(readMisfiled());
  }

  // Per-country fill cap. When TARGET_PER_COUNTRY is set (e.g. the backfill
  // workflow uses 58), a country that already has that many published guides is
  // dropped from the queue — so backfill self-terminates and can run forever
  // harmlessly once every country is full. Unset = no cap (normal daily runs).
  const capPerCountry = Number(process.env.TARGET_PER_COUNTRY || 0) || Infinity;
  const countryCounts = await countPostsByCountry();
  const regionCatCounts = await countPostsByRegionCategory();
  const { counts: regionQualifyingCounts, cityStates: itineraryCityStates } = await countQualifyingPostsByRegion();

  // Seasonal events: publish with priority when in season (current month or the
  // next month, for lead time), only for active countries.
  const activeNames = new Set(activeCountries.map((c) => c.name));
  const seasonal = await loadSeasonalTargets(activeNames);

  // Measured per-topic yield (data/topic-yield.json): orders the queue so the
  // day's searches go to the kinds of target that actually produce a post.
  const yieldLedger = await loadYield();
  const onlyCity = (process.env.CITY || '').trim(); // optional: fill ONE city (targets carry `region`)
  const queue = buildRotatedQueue(targets, done, activeCountries, seasonal, { capPerCountry, onlyRegion: onlyCity, countryCounts, regionCatCounts, regionQualifyingCounts, itineraryCityStates, yieldLedger });
  if (onlyCity && !queue.length) console.log(`⚠️  CITY "${onlyCity}" matched no queued target — check data/targets.json regions, that it is not in pausedRegions (data/countries.json), or that they are not all already published.`);
  // Backfill only: name the pool the queue count refers to (see lib/under-target).
  const underLine = underTargetLine(countryCounts, activeCountries, capPerCountry);
  if (underLine) console.log(underLine);
  if (USE_PLACES && !DUMMY) console.log(describeYield(yieldLedger));

  const mode = DUMMY ? 'DUMMY' : USE_PLACES ? 'LIVE + Places' : 'LIVE (no Places)';
  console.log(
    `\n🗺️  Generator — mode: ${mode} · target: ${POSTS_PER_RUN} post(s) · queue: ${queue.length} available`
  );

  let published = 0;
  // (The counter itself is module-scoped — see DETAILS_FAILED at the top. It
  // used to be declared here, which is why the line that increments it, over in
  // buildLivePost, threw ReferenceError on every post.)
  DETAILS_FAILED = 0;

  // Claim this run's share of the day's Places Details calls. Publishing gets
  // the largest share because new content is the reason the site exists; what
  // it does not spend is left for the backfill that follows it. Running out is
  // not an error — the post still publishes, just without phone/hours, and the
  // backfill picks it up tomorrow.
  try {
    const { claim, describe } = await import('./lib/places-budget.mjs');
    const b = await claim('publish');
    DETAILS_BUDGET = b.allowance;
    DETAILS_USED = 0;
    console.log(describe('publish', b));
  } catch (e) {
    // A broken ledger must never stop a publish run; fall back to unmetered,
    // which is exactly the behaviour that shipped for months.
    console.log(`  ⚠️  Places 예산 확인 실패 (${String(e.message).slice(0, 50)}) — 제한 없이 진행`);
    DETAILS_BUDGET = Infinity;
  }
  if (USE_PLACES && !DUMMY) {
    try {
      const { claimSearch, describeSearch } = await import('./lib/places-budget.mjs');
      const s = await claimSearch(PLACES_JOB);
      SEARCH_BUDGET = s.allowance;
      SEARCH_USED = 0;
      console.log(describeSearch(PLACES_JOB, s));
    } catch (e) {
      console.log(`  ⚠️  Places 검색 예산 확인 실패 (${String(e.message).slice(0, 50)}) — 제한 없이 진행`);
      SEARCH_BUDGET = Infinity;
    }
  }

  // Consecutive skips caused by an unreachable vision API, not by the venue.
  // The queue is a finite set that only ever shrinks — `done` has no delete path
  // anywhere in the repo — so an Anthropic outage during one nightly run could
  // walk the ENTIRE queue and mark every target done while publishing nothing.
  // Stopping after a handful of transient failures costs one quiet night; not
  // stopping costs months of queue that cannot be rebuilt (found 2026-08-05).
  const TRANSIENT_STOP = 5;
  let transientRun = 0, transientTotal = 0;
  // Guides prepared up to the writer, waiting for their batched draft.
  let reserved = 0;
  // One target, start to finish — or, while DEFER_WRITER is on, up to the
  // writer, returned as a PendingPost. 'full' = the run's target is met,
  // 'halt' = stop the run (budget, quota, an outage), anything else = go on.
  async function step(target) {
    if (published + reserved >= POSTS_PER_RUN) { STOP_REASON = 'target-reached'; return 'full'; }
    // Stop on our own ledger, not on Google's 429: the targets stay queued
    // and the next job still has its share of today's searches.
    if (USE_PLACES && !DUMMY && SEARCH_USED >= SEARCH_BUDGET) {
      STOP_REASON = 'search-budget';
      console.log(`  ⛔ 오늘 ${PLACES_JOB} 몫의 Places 검색 ${SEARCH_BUDGET}회를 다 썼습니다 — 여기서 멈춥니다 (남은 대상은 그대로 큐에; 다음 작업 몫은 남아 있음).`);
      return 'halt';
    }
    try {
      LAST_SKIP_TRANSIENT = false;
      LAST_SKIP_RESERVED = false;
      const post = DUMMY
        ? buildDummyPost(target)
        : USE_PLACES
        ? await buildLivePost(target)
        : await buildPlacelessPost(target);
      if (!post) {
        if (LAST_SKIP_TRANSIENT) {
          // Leave it in the queue: nothing was learned about this venue.
          transientTotal++;
          if (++transientRun >= TRANSIENT_STOP) {
            console.log(`  ⛔ ${TRANSIENT_STOP} consecutive vision-unavailable skips — stopping so the queue is not burned. Targets stay queued.`);
            return 'halt';
          }
          console.log(`  ⏳  "${target.query}" — vision unavailable, left in the queue for a retry`);
          return null;
        }
        transientRun = 0;
        // Its venue is a draft still in flight this run; whether that lands
        // is unknown yet, so nothing was learned about this target either.
        if (LAST_SKIP_RESERVED) {
          console.log(`  ⏳  "${target.query}" — its venue is already being written this run; left in the queue`);
          return null;
        }
        done.add(target.query);
        if (USE_PLACES && !DUMMY) recordOutcome(yieldLedger, target.topic, false);
        return null; // a real guardrail rejection — don't retry this daily
      }
      transientRun = 0;
      if (post instanceof PendingPost) return post;
      await land(target, post);
    } catch (err) {
      console.log(`  ⚠️  error on "${target.query}": ${err.message.slice(0, 120)}`);
      if (/\b429\b|RESOURCE_EXHAUSTED|Quota exceeded/i.test(err.message)) {
        STOP_REASON = 'quota-429';
        console.log('  ⛔ Google Places daily quota exhausted — stopping this run (targets not marked done; will retry after reset).');
        return 'halt';
      }
    }
    return null;
  }

  // A finished guide: the last duplicate checks, then the file.
  async function land(target, post) {
    if (existing.has(post.slug)) {
      done.add(target.query);
      console.log(`  ↩︎  exists: ${post.slug}`);
      return;
    }

    // Same landmark under a different place.id / word order (see
    // postTopicKey). Marked done: the landmark IS covered, just not by
    // this slug — retrying it daily would burn the same API calls forever.
    const tKey = postTopicKey(post.markdown);
    if (tKey && usedTopicKeys.has(tKey)) {
      done.add(target.query);
      console.log(`  ↩︎  topic twin of an existing post: ${post.slug}`);
      return;
    }

    // The writer, handed a venue far from the searched town, says so in the
    // guide ("… is not in Franz Josef") rather than refusing. The gate would
    // hold it — after four translations — and no patrol can fix it, since only
    // another region would. Not written; the venue is barred from this region
    // only, so a search under the right one can still find it.
    {
      const { regionDisowned } = await import('./lib/region-posts.mjs');
      const disowned = regionDisowned(post.markdown);
      if (disowned) {
        done.add(target.query);
        if (USE_PLACES && !DUMMY) recordOutcome(yieldLedger, target.topic, false);
        if (disowned.placeId) {
          const { readMisfiled, addMisfiled, writeMisfiled } = await import('./lib/misfiled-places.mjs');
          writeMisfiled(addMisfiled(readMisfiled(), { ...disowned, why: disowned.excerpt, date: new Date().toISOString().slice(0, 10) }));
          (MISFILED.get(disowned.placeId) ?? MISFILED.set(disowned.placeId, new Set()).get(disowned.placeId)).add(disowned.region);
          // Not used: a later target in this run, under the region it IS in,
          // may still write it (Codex, 11-06). MISFILED keeps it out of this one.
          USED_PLACE_IDS.delete(disowned.placeId);
        }
        console.log(`  🧭  not written: ${post.slug} — the guide itself says it is not in ${disowned.region}: "${disowned.excerpt.slice(0, 100)}"`);
        return;
      }
    }

    await writeFile(join(POSTS_DIR, `${post.slug}.md`), post.markdown, 'utf8');
    existing.add(post.slug);
    if (tKey) usedTopicKeys.add(tKey);
    done.add(target.query);
    if (USE_PLACES && !DUMMY) recordOutcome(yieldLedger, target.topic, true);
    published++;
    console.log(`  ✅  published: ${post.slug}`);
    if (INBODY_PENDING) { INBODY_RETRY.push({ slug: post.slug, ...INBODY_PENDING }); INBODY_PENDING = null; }
    if (LAST_HERO_VERDICT && post.markdown.includes(LAST_HERO_VERDICT.url)) {
      try {
        const { recordHeroVerdict } = await import('./lib/vision-check.mjs');
        await recordHeroVerdict(post.slug, LAST_HERO_VERDICT.url, 'MATCH', `publish gate: ${LAST_HERO_VERDICT.reason}`);
      } catch (e) { console.log(`  (verdict not recorded: ${String(e.message).slice(0, 60)})`); }
    }
    LAST_HERO_VERDICT = null;
  }

  // ── the writer's first draft through the Message Batches API (half price) ──
  // 2026-10-10: the writer is about a third of this script's bill and went out
  // at full price one guide at a time. Now every target is first prepared up to
  // the writer — the same Places, hero, vision and Details calls in the same
  // order — then the drafts are asked for in one batch (lib/claude-batch;
  // byte-for-byte the request writeArticle sends), and each guide is finished
  // exactly as before. A batch that is late only costs time: what is not back
  // within the cap is written directly. A prepared guide the last checks refuse
  // leaves its slot open, and the plain loop below carries on through the rest
  // of the queue the old way until the run's target is met.
  // GENERATE_BATCH=0 is the old path.
  let qi = 0;
  let halted = false;
  // A stop while PREPARING (the Places search budget or a Places 429) needs no
  // more Places calls to finish what is already prepared — the drafts the batch
  // returned are paid for and only the writer and assembly remain. Before this,
  // such a stop skipped every prepared guide (Codex review, 10-15); the old
  // sequential loop had already published them. Only a quota error while
  // FINISHING stops the finishing.
  let finishHalted = false;
  // Read before preparing: "Top up the held-back posts" runs this script late in
  // the publish job, where a batch wait could push the commit past the runner's
  // limit — there it may be 0, and everything goes direct as before.
  const { runBatch, batchWaitMin } = await import('./lib/claude-batch.mjs');
  const writerWait = batchWaitMin(Number(process.env.GENERATE_BATCH_WAIT_MIN || 25));
  if (USE_PLACES && !DUMMY && process.env.GENERATE_BATCH !== '0' && writerWait) {
    const pending = [];
    DEFER_WRITER = true;
    try {
      for (; qi < queue.length; qi++) {
        const r = await step(queue[qi]);
        if (r === 'full') break;
        if (r === 'halt') { halted = true; qi++; break; }
        if (r instanceof PendingPost) {
          // The globals the finish reads belong to THIS guide; park them with it.
          pending.push({ target: queue[qi], post: r, inbody: INBODY_PENDING, verdict: LAST_HERO_VERDICT });
          INBODY_PENDING = null; LAST_HERO_VERDICT = null;
          reserved++;
        }
      }
    } finally { DEFER_WRITER = false; }
    if (STOP_REASON === 'target-reached') STOP_REASON = '';
    if (pending.length) {
      const { writerRequest } = await import('./lib/writer.mjs');
      const { default: Anthropic } = await import('@anthropic-ai/sdk');
      // Re-read: preparing took time, and with none left the drafts go direct.
      const wait = batchWaitMin(writerWait);
      const got = wait
        ? await runBatch(
          new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 6 }),
          pending.map((p, i) => ({ id: String(i), params: writerRequest(p.post.args) })),
          { waitMin: wait },
        )
        : new Map();
      for (const [i, p] of pending.entries()) {
        reserved--;
        if (finishHalted) {
          // After a quota error nothing more is sent, as before: a draft the
          // batch returned could still need a corrective request.
          console.log(`  ⏳  "${p.target.query}" — quota stop; left in the queue`);
          for (const k of p.post.reserved ?? []) RESERVED.delete(k);
          if (p.post.placeId) { RESERVED_PLACES.delete(p.post.placeId); USED_PLACE_IDS.delete(p.post.placeId); }
          continue;
        }
        INBODY_PENDING = p.inbody; LAST_HERO_VERDICT = p.verdict;
        try {
          await land(p.target, await p.post.finish(got.get(String(i)) ?? null));
          if (p.post.placeId) RESERVED_PLACES.delete(p.post.placeId);
        } catch (err) {
          // As before: a writer failure leaves the target queued for the next run,
          // and its venue is free again for any target that comes after.
          console.log(`  ⚠️  error on "${p.target.query}": ${err.message.slice(0, 120)}`);
          for (const k of p.post.reserved ?? []) RESERVED.delete(k);
          if (p.post.placeId) { RESERVED_PLACES.delete(p.post.placeId); USED_PLACE_IDS.delete(p.post.placeId); }
          // And a quota error ends the run as it always did.
          if (/\b429\b|RESOURCE_EXHAUSTED|Quota exceeded/i.test(err.message)) {
            STOP_REASON = 'quota-429';
            halted = true;
            finishHalted = true;
          }
        } finally {
          INBODY_PENDING = null; LAST_HERO_VERDICT = null;
        }
      }
    }
  }
  for (; !halted && qi < queue.length; qi++) {
    const r = await step(queue[qi]);
    if (r === 'full' || r === 'halt') break;
  }

  await savePublished(done);
  const inbodyRecovered = await retryInBodyPhotos();
  // A failed Details call and a venue with no phone on file look identical in
  // the output, so they are counted apart: only the first kind is worth a retry.
  const failNote = DETAILS_FAILED
    ? `\n⚠️  ${DETAILS_FAILED} post(s) published WITHOUT phone/hours — the Details call FAILED (quota/network), so these are retry targets.`
    : '';
  const transientNote = transientTotal
    ? `\n⏳ ${transientTotal} target(s) left queued — the vision API was unreachable, so nothing was learned about them.`
    : '';
  // Tell the shared ledger what publishing actually spent, so the backfill and
  // the closure check that run after it see a true remaining balance.
  if (DETAILS_USED > 0) {
    try {
      const { record } = await import('./lib/places-budget.mjs');
      await record('publish', DETAILS_USED);
    } catch { /* a broken ledger must not fail a successful publish run */ }
  }
  if (SEARCH_USED > 0) {
    try {
      const { recordSearch } = await import('./lib/places-budget.mjs');
      await recordSearch(PLACES_JOB, SEARCH_USED);
    } catch { /* same: never fail the run over bookkeeping */ }
    try {
      await saveYield(yieldLedger);
      console.log(describeYield(yieldLedger));
    } catch { /* bookkeeping only */ }
  }
  if (!STOP_REASON) STOP_REASON = published >= POSTS_PER_RUN ? 'target-reached' : 'queue-empty';
  const budgetNote = DETAILS_SKIPPED
    ? `\n📇 ${DETAILS_SKIPPED} post(s) published without phone/hours — the day's Places share was spent. The backfill fills these in; nothing is lost.`
    : '';
  const inbodyNote = INBODY_RETRY.length ? `\n🖼  in-body second pass: ${inbodyRecovered}/${INBODY_RETRY.length} post(s) recovered their photo after a transient source error.` : '';
  console.log(`\n📦  Done. ${published} new post(s). ${done.size} target(s) completed total.${failNote}${budgetNote}${inbodyNote}\n`);
  // Machine-readable tail so the workflow can explain a zero HONESTLY. On
  // 2026-08-05 the run published nothing and the Telegram report blamed the
  // Places quota — the stock wording for any zero — when the real cause was
  // that the queue had run dry: every region×topic combination had been used,
  // and no amount of quota would have produced a post. The reader was told to
  // wait for a reset that would change nothing. `queue` is the count BEFORE
  // this run consumed any of it.
  console.log(`PUBLISH_SUMMARY queue=${queue.length} published=${published} targets_done=${done.size} searches=${SEARCH_USED} stop=${STOP_REASON}`);

  // Busy-times reporting. A missing key, an exhausted account and a venue that
  // simply has no forecast all produced the same silence before, which is how
  // the key going unset went unnoticed for days. Lockouts now announce
  // themselves loudly enough that the publish log and the Telegram summary
  // carry them; 'no data' stays quiet because it is normal and expected.
  try {
    const { busynessDiagnostics } = await import('./lib/besttime.mjs');
    const bd = busynessDiagnostics();
    const attempted = Object.values(bd).reduce((a, b) => a + b, 0);
    if (attempted) {
      console.log(`📊 busy-times: ${bd.ok} with data, ${bd.noData} none listed` +
        (bd.noKey ? `, ${bd.noKey} SKIPPED — BESTTIME_API_KEY not set` : '') +
        (bd.quota ? `, ${bd.quota} BLOCKED — BestTime credits exhausted or rate-limited` : '') +
        (bd.authFailed ? `, ${bd.authFailed} BLOCKED — BestTime key rejected` : '') +
        (bd.apiError || bd.network ? `, ${bd.apiError + bd.network} API/network errors` : ''));
      if (bd.noKey || bd.quota || bd.authFailed) {
        console.log('⚠️  BUSYTIMES-BLOCKED: new posts shipped WITHOUT quiet-hours data — the one dataset Google Maps does not expose.');
      }
    }
  } catch { /* reporting must never fail a publish */ }
}

// ── Queue building + round-robin rotation ────────────────────
export function buildRotatedQueue(targets, done, countries, seasonal = [], opts = {}) {
  const {
    capPerCountry = Infinity,
    // 도시 한 곳만 채운다. 5일 일정표 문턱(도시당 적격 글 24개)은 넓이가 아니라
    // 깊이를 요구하는데, 이 생성기는 국가 단위로만 겨냥할 수 있었다 — 서울 4편을
    // 얻으려고 한국을 채우면 부산·전주·강릉으로 흩어진다. 2026-07-28 에 "선행 과제"로
    // 적히고 8주간 비어 있던 자리다. 큐가 완성된 뒤 거르므로 손으로 고른 타깃이든
    // 자동 생성분이든 똑같이 걸린다.
    onlyRegion = '',
    countryCounts = new Map(),
    regionCatCounts = new Map(),
    regionQualifyingCounts = new Map(),
    itineraryCityStates = new Set(),
    yieldLedger = null,
  } = opts;
  const seen = new Set();
  const all = [];
  const addedPerCountry = new Map();
  const isPaused = pausedRegionCheck(countries);
  const add = (t) => {
    if (!t.query || seen.has(t.query) || done.has(t.query)) return;
    const ctry = t.country ?? 'South Korea';
    // A paused city takes no new place guides in any run: daily, backfill, or a
    // hand-dispatched CITY run (lib/paused-regions).
    if (isPaused(ctry, t.region)) return;
    // Stop queueing a country once it reaches the fill cap (published + already
    // queued this run). Keeps backfill from over-filling any one country.
    const projected = (countryCounts.get(ctry) || 0) + (addedPerCountry.get(ctry) || 0);
    if (projected >= capPerCountry) return;
    seen.add(t.query);
    addedPerCountry.set(ctry, (addedPerCountry.get(ctry) || 0) + 1);
    all.push(t);
  };

  // Curated targets (data/targets.json) are Korea unless they say otherwise —
  // only queue those for the countries we're generating this run.
  const activeNames = new Set(countries.map((c) => c.name));
  targets.forEach((t) => {
    const ctry = t.country ?? 'South Korea';
    if (activeNames.has(ctry)) add({ country: ctry, ...t, curated: true });
  });
  if (AUTO_EXPAND) {
    for (const c of countries) {
      for (const tpl of TOPIC_TEMPLATES) {
        for (const region of c.regions ?? []) {
          add({ country: c.name, region, query: tpl.q(region, c.name), category: tpl.category, topic: tpl.topic });
        }
      }
    }
  }

  // Fill order = fewest existing posts first (see the sort below), so under-covered
  // countries catch up; country `priority` (data/countries.json) is now only a
  // tie-breaker. Within a country we round-robin across its regions.
  const prio = new Map(countries.map((c) => [c.name, c.priority ?? 999]));
  const byCountry = new Map();
  for (const t of all) {
    const c = t.country ?? 'South Korea';
    if (!byCountry.has(c)) byCountry.set(c, []);
    byCountry.get(c).push(t);
  }
  // Fewest existing posts FIRST so under-covered countries catch up instead of the
  // biggest (Korea) always going first; country priority breaks ties. countryCounts
  // updates every run, so the order self-balances over time.
  const orderedCountries = [...byCountry.keys()].sort(
    (a, b) =>
      ((countryCounts.get(a) || 0) - (countryCounts.get(b) || 0)) ||
      ((prio.get(a) ?? 999) - (prio.get(b) ?? 999)) ||
      a.localeCompare(b)
  );
  // Cross-country round-robin: one post per country per pass (regions rotated
  // within each country). A single run therefore spreads across the under-covered
  // countries — e.g. 16 posts = one each to the 16 smallest — rather than piling
  // onto one. Countries run out of queued targets independently; the loop ends
  // when every country is drained.
  // Region totals (summed across categories) → zero/low-coverage cities FIRST
  // within each country. Jiufen/Cebu/Penang-class regions sat at 0 posts while
  // each country's capital kept growing, because plain rotation treats them
  // equally; ordering buckets fewest-first makes a country's emptiest city its
  // first pick every run, without changing cross-country fairness.
  const regionTotals = new Map();
  for (const [k, v] of regionCatCounts) {
    const r = k.slice(0, k.lastIndexOf('|'));
    regionTotals.set(r, (regionTotals.get(r) || 0) + v);
  }
  // Within one region, take the categories in turn — and start with whichever the
  // region has LEAST of. Rotation was previously region-only, so a region's
  // targets came out in template order; with 4 of the 12 templates mapping to
  // 'attraction', the 2026-08-05 batch of 51 posts was 48 attractions, 2
  // hidden-gems and 1 trendy. That starves the itinerary lunch slot (only
  // category 'restaurant' can fill it) and leaves the restaurant/cafe/hidden-gem
  // roundup hubs, which need 4 posts each, permanently below the line.
  const interleaveByCategory = (targets, region) => {
    const byCat = new Map();
    for (const t of targets) {
      const c = t.category || 'attraction';
      if (!byCat.has(c)) byCat.set(c, []);
      byCat.get(c).push(t);
    }
    const cats = [...byCat.keys()].sort(
      (a, b) => ((regionCatCounts.get(region + '|' + a) || 0) - (regionCatCounts.get(region + '|' + b) || 0))
        || a.localeCompare(b)
    );
    const out = [];
    let left = targets.length, i = 0;
    while (left > 0) {
      const b = byCat.get(cats[i++ % cats.length]);
      if (b.length) { out.push(b.shift()); left--; }
    }
    return out;
  };
  // Barren-region penalty. "Fewest posts first" alone starved Uzbekistan's
  // heritage cities (2026-08-18): Nukus/Andijan/Namangan/Termez sat at 0 posts
  // and so were asked FIRST every single run — and failed every single run (no
  // findable venue, no usable photo), each failure retiring one more query —
  // while Samarkand/Bukhara/Khiva, at 1 post each, waited behind them. 37
  // queries retired, 7 posts. So a region is ordered by ATTEMPTS (posts it has
  // + queries already spent on it without a post), not by posts alone: a city
  // that has eaten five queries and produced nothing yields to a city that has
  // been asked once and delivered. Spent queries are read straight from `done`
  // — the template strings are deterministic, so no extra bookkeeping.
  const spentOn = (cname, region) => {
    let n = 0;
    for (const tpl of TOPIC_TEMPLATES) if (done.has(tpl.q(region, cname))) n++;
    for (const t of targets) if ((t.country ?? 'South Korea') === cname && t.region === region && done.has(t.query)) n++;
    return n;
  };
  const perCountry = orderedCountries.map((cname) => {
    const rb = new Map();
    for (const t of byCountry.get(cname)) {
      if (!rb.has(t.region)) rb.set(t.region, []);
      rb.get(t.region).push(t);
    }
    const attempts = (region) => {
      const posts = regionTotals.get(region) || 0;
      return posts + Math.max(0, spentOn(cname, region) - posts);
    };
    const buckets = [...rb.entries()]
      .sort((a, b) => attempts(a[0]) - attempts(b[0]) || (regionTotals.get(a[0]) || 0) - (regionTotals.get(b[0]) || 0))
      .map(([region, v]) => interleaveByCategory(v, region));
    return { buckets, i: 0 };
  });
  const rotated = [];
  let remaining = all.length;
  while (remaining > 0) {
    for (const q of perCountry) {
      for (let k = 0; k < q.buckets.length; k++) {
        const b = q.buckets[q.i % q.buckets.length];
        q.i++;
        if (b.length) { rotated.push(b.shift()); remaining--; break; }
      }
    }
  }

  // In-season events jump to the FRONT so they publish while relevant.
  const seasonalQueue = [];
  const sseen = new Set();
  for (const e of seasonal) {
    if (!e.query || done.has(e.query) || seen.has(e.query) || sseen.has(e.query)) continue;
    sseen.add(e.query);
    seasonalQueue.push({ country: e.country, region: e.region, query: e.query, category: e.category, topic: e.topic });
  }
  // Near-roundup boost: pull forward targets whose region×category sits at 2-3
  // published posts — one more post flips a whole new city-hub page live (the
  // roundup template requires 4). Stable partition, so the fewest-first country
  // fairness above is preserved within each half.
  const ROUNDUP_CATS = new Set(['attraction', 'restaurant', 'trendy', 'hidden-gem']);
  const nearRoundup = (t) => {
    if (!t.region || !ROUNDUP_CATS.has(t.category)) return false;
    const n = regionCatCounts.get(t.region + '|' + t.category) || 0;
    return n === 2 || n === 3;
  };
  const boosted = [...rotated.filter(nearRoundup), ...rotated.filter((t) => !nearRoundup(t))];

  // Itinerary-gate boost: a region at 9-11 (or 21-23) qualifying posts is close to
  // unlocking an itinerary page — filling those first compounds (spec 2026-07-27).
  const ITINERARY_GATE_RANGES = [[9, 11], [21, 23]]; // 3 posts below gateFor()'s 12/24 thresholds
  const nearItineraryGate = (t) => {
    if (!t.region) return false;
    // City-state targets look up the POOLED count under the country name —
    // their per-region counts are deliberately not kept (see the counter).
    const key = itineraryCityStates.has(t.country ?? '') ? t.country : t.region;
    const n = regionQualifyingCounts.get(key) || 0;
    return ITINERARY_GATE_RANGES.some(([lo, hi]) => n >= lo && n <= hi);
  };
  const gateBoosted = [...boosted.filter(nearItineraryGate), ...boosted.filter((t) => !nearItineraryGate(t))];

  // Yield tiers (scripts/lib/topic-yield.mjs): the last stable partition. The
  // category interleave above starts each region with what it lacks — usually
  // restaurant/cafe, the 4 %-yield topics — so without this the day's searches
  // went to them first and the 55 % landmarks waited behind the budget.
  const yieldOrdered = yieldLedger ? orderByYield(gateBoosted, yieldLedger) : gateBoosted;
  let queueOut = [...seasonalQueue, ...yieldOrdered];
  if (onlyRegion) {
    const want = String(onlyRegion).trim().toLowerCase();
    const before = queueOut.length;
    queueOut = queueOut.filter((t) => String(t.region || '').trim().toLowerCase() === want);
    // A CITY run is a deliberate fill (the 10-10 pilot): the named places
    // someone picked go first. On 10-10 Okayama's run spent its five searches
    // on template queries ("traditional market in Okayama") while Korakuen and
    // Okayama Castle waited, and Matsuyama got two template places instead of
    // Ishiteji and Dogo Park. Stable: order inside each group is kept.
    queueOut = [...queueOut.filter((t) => t.curated), ...queueOut.filter((t) => !t.curated)];
    console.log(`CITY="${onlyRegion}" → queue ${before} → ${queueOut.length}`);
  }
  if (process.env.QUEUE_DEBUG === '1') {
    console.log('[QUEUE_DEBUG] first 20:');
    for (const t of queueOut.slice(0, Number(process.env.QUEUE_DEBUG_N ?? 20))) console.log(`  ${t.country ?? 'South Korea'} / ${t.region} / ${t.category} / ${t.topic ?? "-"}`);
  }
  return queueOut;
}

// How many published guides each country already has (from post frontmatter).
// Drives the per-country fill cap used by the backfill workflow.
// How many posts each region×category pair already has. Drives the near-roundup
// boost: a city hub page ('Best Restaurants in X') auto-builds at 4 posts, so a
// pair sitting at 2-3 is one or two posts away from a brand-new indexable page —
// the cheapest possible content win.
async function countPostsByRegionCategory() {
  const counts = new Map();
  for (const f of await readdir(POSTS_DIR)) {
    if (!f.endsWith('.md')) continue;
    const src = await readFile(join(POSTS_DIR, f), 'utf8');
    const region = (src.match(/^region:\s*"?([^"\n]+?)"?\s*$/m) || [])[1]?.trim();
    const category = (src.match(/^category:\s*"?([^"\n]+?)"?\s*$/m) || [])[1]?.trim();
    if (!region || !category) continue;
    const k = region + '|' + category;
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  return counts;
}

// Full-frontmatter parse per post, so "qualifying" here means EXACTLY what
// src/lib/itinerary.mjs's qualifyingPosts()/gateFor() mean (not draft, not a
// category:event post, numeric place.lat/lng, businessStatus not CLOSED_*) —
// imported and reused rather than re-implemented, so the generator's boost and
// the itinerary builder's gate can never drift apart. Unlike
// countPostsByRegionCategory above (a cheap region+category regex scan used
// for the near-roundup boost), this needs the full parsed place block, so it
// reads+parses every post's frontmatter with js-yaml. Powers the
// itinerary-gate boost below.
async function countQualifyingPostsByRegion() {
  const counts = new Map();
  // CITY-STATES count under the COUNTRY name, matching build-itineraries'
  // postsOf() pooling (2026-08-12) — the third consumer of this rule, found in
  // the same-class sweep after the validator turned out to be the second
  // (2026-08-13). Per-region counting here meant a city-state pooled at 22
  // qualifying posts could never receive the 21-23 five-day boost, because no
  // single district ever reads 21-23.
  let cityStates = new Set();
  try {
    const { countries } = JSON.parse(await readFile(COUNTRIES_FILE, 'utf8'));
    cityStates = new Set(countries.filter((c) => (c.regions || []).includes(c.name)).map((c) => c.name));
  } catch { /* no config → per-region counting, the old default */ }
  for (const f of await readdir(POSTS_DIR)) {
    if (!f.endsWith('.md')) continue;
    const raw = await readFile(join(POSTS_DIR, f), 'utf8');
    const end = raw.indexOf('\n---', 3);
    if (end === -1) continue;
    let fm;
    try { fm = yaml.load(raw.slice(4, end)); } catch { continue; }
    if (!fm || !fm.region) continue;
    if (!qualifyingPosts([{ data: fm }]).length) continue;
    const key = cityStates.has(fm.country ?? '') ? fm.country : fm.region;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return { counts, cityStates };
}

async function countPostsByCountry() {
  const counts = new Map();
  for (const f of await readdir(POSTS_DIR)) {
    if (!f.endsWith('.md')) continue;
    const m = (await readFile(join(POSTS_DIR, f), 'utf8')).match(/\ncountry:\s*"?([^"\n]+?)"?\s*$/m);
    const ctry = m ? m[1].trim() : 'South Korea';
    counts.set(ctry, (counts.get(ctry) || 0) + 1);
  }
  return counts;
}

// Every Google place id already published, so we never duplicate a venue.
async function loadUsedPlaceIds() {
  const ids = new Set();
  for (const f of await readdir(POSTS_DIR)) {
    if (!f.endsWith('.md')) continue;
    const m = (await readFile(join(POSTS_DIR, f), 'utf8')).match(/\n {2}id:\s*"?([^"\n]+?)"?\s*$/m);
    if (m) ids.add(m[1].trim());
  }
  return ids;
}

// Topic key of one generated post's markdown, or null if it has no title.
// The place.id and slug de-dupes both read files ON DISK, so retiring a
// duplicate (delete + 301) makes its landmark look uncovered again — the bulk
// fill rebuilt "Lijiang Old Town" on 2026-08-14, two days after it was retired,
// because Google files that landmark under a second place.id and the retired
// slug no longer existed to match. Only the topic layer survives retirement:
// the CANONICAL post is still on disk, and every twin collapses to its key.
export function postTopicKey(markdown) {
  const t = markdown.match(/^title:\s*"?(.+?)"?\s*$/m);
  const r = markdown.match(/^region:\s*"?(.+?)"?\s*$/m);
  return t && r ? topicKey(t[1], r[1]) : null;
}

// Topic key of every post already on disk — same collapse validate-content
// uses for its DUPLICATE-topic line, so detection and prevention cannot drift.
async function loadUsedTopicKeys() {
  const keys = new Set();
  for (const f of await readdir(POSTS_DIR)) {
    if (!f.endsWith('.md')) continue;
    const k = postTopicKey(await readFile(join(POSTS_DIR, f), 'utf8'));
    if (k) keys.add(k);
  }
  return keys;
}

// Every hero photo already published, so no two posts share the same one.
//
// 2026-09-03: this read the hero with the first-`  url:` regex that hero-url.mjs
// was written to replace — it captures the literal ">-" of a folded scalar and
// picks officialLink.url when field order puts it first (~113 heroes invisible
// to it), and it keyed on the exact string, so the same Commons file at another
// width or host looked unclaimed. cfc1a051 routed every other picker through
// imageKeys/isUsedImage and missed the DAILY PUBLISH path — the one that creates
// the twins. The generator now reads the hero the way the audit does and
// reserves it under every spelling.
// In-body photos are claimed too (2026-10-17): one post's second photo must not
// become another post's hero or second photo — see galleryUrlsOf in lib/images.
async function loadUsedImageUrls() {
  const { galleryUrlsOf } = await import('./lib/images.mjs');
  const urls = new Set();
  for (const f of await readdir(POSTS_DIR)) {
    if (!f.endsWith('.md')) continue;
    const raw = await readFile(join(POSTS_DIR, f), 'utf8');
    markUsedImage(urls, heroUrlOf(raw));
    for (const g of galleryUrlsOf(raw)) markUsedImage(urls, g);
  }
  return urls;
}

// In-season events (this month or next, for lead time) for active countries.
async function loadSeasonalTargets(activeNames) {
  try {
    const { events } = JSON.parse(await readFile(EVENTS_FILE, 'utf8'));
    const m = new Date().getUTCMonth() + 1; // 1-12
    const next = (m % 12) + 1;
    return (events ?? []).filter(
      (e) => activeNames.has(e.country) && (e.months?.includes(m) || e.months?.includes(next))
    );
  } catch { return []; }
}

async function loadPublished() {
  try {
    const { done } = JSON.parse(await readFile(PUBLISHED_FILE, 'utf8'));
    return new Set(done ?? []);
  } catch { return new Set(); }
}
async function savePublished(done) {
  await writeFile(PUBLISHED_FILE, JSON.stringify({ done: [...done] }, null, 2) + '\n', 'utf8');
}

// Primary local language per country, for the "do locals actually go here?"
// signal derived from review LANGUAGES (not text). English-official or highly
// multilingual countries → null, so an English review there is NOT read as a
// tourist and we never over-claim "locals' favourite".
const COUNTRY_LANG = {
  'South Korea': 'ko', Japan: 'ja', Thailand: 'th', France: 'fr', Italy: 'it',
  China: 'zh', Spain: 'es', Vietnam: 'vi', Taiwan: 'zh', Indonesia: 'id',
  Malaysia: 'ms', Turkey: 'tr',
  'United States': null, 'United Arab Emirates': null, India: null,
  Philippines: null, Singapore: null,
  // Cantonese + English are both official and reviews arrive in both, so an
  // English review is not evidence of a tourist — same reasoning as Singapore.
  'Hong Kong': null,
  Macau: null, // Cantonese and Portuguese are both official; city-state like Hong Kong
  Mongolia: 'mn', // Mongolian (Cyrillic); an English review is a visitor's (2026-10-11)
  Georgia: 'ka', // Georgian (its own script); an English review is a visitor's (2026-10-19)
  // 영어권이라 영어 리뷰가 관광객이라는 증거가 못 된다 — 미국과 같은 이유(2026-09-28).
  Australia: null,
  // 영어권이라 영어 리뷰가 관광객이라는 증거가 못 된다 — 호주와 같은 이유(2026-10-20).
  'New Zealand': null,
  // 영어권(퀘벡은 프랑스어)이라 영어 리뷰가 관광객이라는 증거가 못 된다 — 호주와 같은 이유(2026-10-21).
  Canada: null,
  // 영어권이라 영어 리뷰가 관광객이라는 증거가 못 된다 — 호주와 같은 이유(2026-09-30).
  'United Kingdom': null,
  // 독일어는 분명한 현지어 — 독일에서 영어 리뷰는 관광객이다(2026-10-02).
  Germany: 'de',
  // 스페인어가 현지어 — 멕시코에서 영어 리뷰는 관광객이다(2026-10-04).
  Mexico: 'es',
  // 스페인어가 현지어 — 페루에서 영어 리뷰는 관광객이다(2026-10-22).
  Peru: 'es',
  // 스페인어가 현지어 — 아르헨티나에서 영어 리뷰는 관광객이다(2026-10-25).
  Argentina: 'es',
  // 아랍어가 현지어 — 이집트에서 영어 리뷰는 관광객이다(2026-11-09).
  Egypt: 'ar',
  // Uzbek is unambiguously local; Russian is also widely used by locals but is
  // equally the language of the biggest tourist group, so only 'uz' counts.
  Uzbekistan: 'uz',
  // Same for Kazakh: Russian is a second everyday language there and also the
  // language of the largest visitor group, so only 'kk' counts (2026-12-22).
  Kazakhstan: 'kk',
  // Khmer is unambiguously local — an English review in Siem Reap is a tourist.
  Cambodia: 'km',
};
// This map is hand-maintained while data/countries.json is the source of truth
// for which countries exist — so a NEW country silently gets `undefined` and
// the locals'-favourite signal just turns off, with nothing saying so (that is
// exactly how Hong Kong shipped its first five posts). One line per run, only
// when something is actually missing.
try {
  const { countries: allCountries } = JSON.parse(readFileSync(fileURLToPath(new URL('../data/countries.json', import.meta.url)), 'utf8'));
  const unmapped = allCountries.filter((c) => c.active && !(c.name in COUNTRY_LANG)).map((c) => c.name);
  if (unmapped.length) console.warn(`⚠️  COUNTRY_LANG has no entry for: ${unmapped.join(', ')} — locals'-favourite detection is OFF there (add ISO 639-1 code or null to the map above)`);
} catch { /* countries.json unreadable → the publish itself will fail loudly elsewhere */ }

// Turn raw Places metadata (review LANGUAGES + star counts, text discarded) into
// honest booleans the writer must obey. Every "hidden gem / locals' favourite"
// claim is gated here on real data, never on the search query wording.
function computeLocalSignals(raw, country) {
  if (!raw) return null;
  const n = raw.userRatingsTotal || 0;
  const rating = raw.rating || 0;
  const popularity = n >= 5000 ? 'very-popular' : n >= 1200 ? 'well-known' : 'under-the-radar';
  const lang = COUNTRY_LANG[country];
  let localReviewRatio = null;
  let localsFavorite = false;
  if (lang && raw.reviewLangs?.length) {
    const local = raw.reviewLangs.filter((l) => l === lang).length;
    localReviewRatio = Math.round((local / raw.reviewLangs.length) * 100) / 100;
    localsFavorite = localReviewRatio >= 0.6 && n >= 80;
  }
  // "Hidden gem / under the radar / less touristy" is only HONEST when it's well
  // rated AND not already mobbed — otherwise the claim is gated off.
  const localSecretOk = rating >= 4.2 && n > 0 && n < 1500;
  return { popularity, venueType: raw.venueType || null, localReviewRatio, localsFavorite, localSecretOk };
}

// ── LIVE path ────────────────────────────────────────────────
async function buildLivePost(target) {
  const { searchPlaces, fetchPlaceReviewSignals } = await import('./lib/places.mjs');
  const { resolveHero, pickGallery } = await import('./lib/images.mjs');
  const { verifyHeroImage } = await import('./lib/vision-check.mjs');

  SEARCH_USED++; // one Text Search per target, budgeted in main()
  const results = await searchPlaces(target.query, { max: 5 });
  // ACCURACY-FIRST venue choice (user directive 2026-07-25): we only write about
  // a venue whose photo we can VERIFY — the venue's own self-hosted Places photo
  // or a Commons photo whose title matches name+region on ≥2 tokens. A wrong
  // photo and a photoless post are BOTH banned, so when a candidate's photo
  // can't be verified we move to the NEXT candidate venue in the same city
  // rather than publish anyway. No candidate verifies → this slot is skipped.
  let place = null;
  let hero = null;
  LAST_HERO_VERDICT = null;
  const { regionAtBirth, declaredRegionInAddress, farFromRegion } = await import('./lib/region-outlier.mjs');
  const searched = target;
  // Why each candidate fell out BEFORE the photo search. These used to drop
  // silently and the skip line still said "no verified photo" — the Sapa run
  // of 2026-10-12 blamed photos for Cat Cat Village when no candidate had
  // reached the photo step at all.
  const dropped = [];
  for (const cand of results) {
    target = searched;
    const chk = checkPlace(cand, { country: target.country });
    if (!chk.ok) { dropped.push(`${cand.name}: ${(chk.reasons || ['place check']).join('/')}`); continue; }
    // English-site guard: a name with no Latin letters would make a Hangul slug.
    if (!/[a-z0-9]/i.test(cand.name || '')) { dropped.push(`${cand.name}: no Latin name`); continue; }
    const shut = closedVenueReason(target.country, cand.name);
    if (shut) { dropped.push(`${cand.name}: ${shut}`); continue; }
    if (cand.id && RESERVED_PLACES.has(cand.id)) { LAST_SKIP_RESERVED = true; dropped.push(`${cand.name}: being written this run`); continue; }
    if (cand.id && USED_PLACE_IDS.has(cand.id)) { dropped.push(`${cand.name}: used this run`); continue; }
    // The region is the venue's, not the query's. A template search for "best
    // museum in Hac Sa Macau" answered with the Macao Museum on the peninsula,
    // and the guide was filed under Hac Sa — then the writer, seeing the
    // address disagree, invented "often listed under Hac Sa" (2026-10-08).
    // Ask the region gate now, before the slug, title and article exist.
    // A declared region with no live post yet has no peers to compare with;
    // its name in the address still says where the place is (Mongolia, 10-11).
    const moved = regionAtBirth(cand, target, REGION_POSTS)
      ?? declaredRegionInAddress(cand.address, DECLARED_REGIONS.get(target.country), target.region, {
        country: target.country,
        settled: new Set(REGION_POSTS.filter((p) => p.country === target.country && !p.draft).map((p) => p.region)),
      });
    if (moved && moved !== target.region) {
      console.log(`  🧭  "${cand.name}" — searched under ${target.region}, but its address/coordinates say ${moved}; filing it there`);
      target = { ...searched, region: moved };
    }
    // A search under Kyoto can answer with a venue in Kurashiki.
    // An event target reaching a venue here has no date and is filed as an attraction
    // below, so it is a place guide too; dated events are written by discover-events.
    if (IS_PAUSED(target.country, target.region)) { dropped.push(`${cand.name}: ${target.region} takes no new place guides`); continue; }
    // Nothing claimed it, and it is further from this region's guides than any
    // day trip the site carries, or its own guide already said it is not here.
    // Both used to be written, translated and then held (2026-11-06).
    if (cand.id && MISFILED.get(cand.id)?.has(target.region)) { dropped.push(`${cand.name}: its guide said it is not in ${target.region}`); continue; }
    {
      const km = farFromRegion(cand, target, REGION_POSTS);
      if (km) { dropped.push(`${cand.name}: ${Math.round(km)} km from ${target.region}'s guides`); continue; }
    }
    // Already a post under this slug, or the same landmark under another
    // wording? Decide NOW, before the hero search, vision checks and writer
    // call — the same two checks the finished post faces below, moved up.
    {
      const provisionalSlug = slugify(`${target.region}-${cand.name}`);
      const provisionalKey = topicKey(makeTitle(cand.name, target, cand), target.region);
      // Prepared earlier in this run but not written yet: that draft may still
      // fail, so this target is NOT covered — it stays queued (see step()).
      if (RESERVED.has(provisionalSlug) || (provisionalKey && RESERVED.has(provisionalKey))) {
        LAST_SKIP_RESERVED = true;
        console.log(`  ↩︎  "${cand.name}" — being prepared for this run already; trying next candidate`);
        continue;
      }
      if (EXISTING_SLUGS.has(provisionalSlug)) {
        console.log(`  ↩︎  "${cand.name}" — already published (${provisionalSlug}); trying next candidate`);
        continue;
      }
      if (provisionalKey && USED_TOPIC_KEYS.has(provisionalKey)) {
        console.log(`  ↩︎  "${cand.name}" — topic twin of an existing post; trying next candidate`);
        continue;
      }
    }
    let h = await resolveHero({
      namedVenue: cand.name,
      region: target.region,
      topic: target.topic,
      country: target.country,
      place: cand,
      used: USED_IMAGE_URLS,
      selfHost: true, // the venue's real Google photo, self-hosted, is priority 1
      strict: true,
    });
    // Google photos blocked at billing level → Foursquare/Flickr supply REAL
    // venue-photo candidates (same vision gate decides). Raises the strict-mode
    // pass rate so venue-post output stays high despite the Google block.
    if (!isImageAllowed(h)) {
      const { venuePhotoCandidates } = await import('./lib/photo-sources.mjs');
      const { isLandmarkPost } = await import('./lib/inbody-candidates.mjs');
      // `near` was missing here, so placeStop was EMPTY on the publishing path —
      // every city/country stopword guard in photo-sources was inert exactly where
      // new posts are created ("Bangkok Bold Kitchen" could take "Bangkok Art Cafe").
      // `landmark` too: a sight shares its name with the café beside it (El
      // Micalet), and the in-body path already refused those food namesakes. This
      // path went live only on 11-29, when the job first got the Foursquare key
      // (Codex). No hero exists yet, so only the category decides.
      for (const alt of await venuePhotoCandidates({
        name: cand.name, lat: cand.lat, lng: cand.lng,
        near: `${target.region}, ${target.country}`,
        landmark: isLandmarkPost(target.category, null, cand.name),
      })) {
        if (isUsedImage(USED_IMAGE_URLS, alt.url)) continue;
        h = alt;
        break;
      }
    }
    if (!isImageAllowed(h)) {
      console.log(`  ⏭️   "${cand.name}" — no verified photo; trying next candidate`);
      continue;
    }
    // Second gate: an AI actually LOOKS at the image. Filename/token matching
    // alone shipped a fairy-tale painting on a restaurant post; "name matches
    // but doesn't fit" is a user-directed hard reject (2026-07-26).
    const vis = await verifyHeroImage({
      url: h.url, name: cand.name, category: target.category,
      region: target.region, country: target.country,
    });
    if (!vis.ok) {
      // "The model said no" and "the model never answered" are different facts.
      // vision-check returns ok:false for BOTH, deliberately (an overloaded API
      // is not evidence a photo is right), so the caller has to tell them apart —
      // otherwise a rate-limit window burns the target out of the queue forever.
      if (/vision unavailable|no-api-key/i.test(vis.reason)) LAST_SKIP_TRANSIENT = true;
      console.log(`  👁️   "${cand.name}" — vision check rejected hero (${vis.reason}); trying next candidate`);
      continue;
    }
    // The gate also reported where the subject sits; carry it onto the hero
    // so the 16:9 frame crops toward it (faces, not chins).
    place = cand; hero = vis.focus ? { ...h, focus: vis.focus } : h;
    // Remember the approval so it can be RECORDED once the post has a slug.
    // Unrecorded, the same hero was judged again by visual-audit the next
    // evening and by the dawn patrol under AUDIT_ALL — two more vision calls
    // per new post to learn what the publish gate already knew (2026-08-19).
    LAST_HERO_VERDICT = { url: h.url, reason: vis.reason || 'approved' };
    break;
  }
  if (!place) {
    const why = dropped.length === results.length
      ? `no candidate reached the photo step (${dropped.slice(0, 3).join('; ')})`
      : 'no candidate venue with a verified photo';
    console.log(`  ⏭️   skip "${target.query}" — ${why}`);
    return null;
  }
  if (place.id) USED_PLACE_IDS.add(place.id);

  const heroImage = hero;
  // ONE in-body photo, sourced the same way the backfill does. pickGallery()
  // reads Google Places photos, which are blocked for this account, so it
  // returned nothing and every new post shipped with a single hero. Commons
  // covers landmarks; the venue's own Foursquare photos cover the cafes and
  // restaurants an encyclopedia never has. Certainty is the bar: a candidate is
  // dropped unless the gate is sure it shows THIS place, and a hedged verdict
  // ("probably", "plausibly") counts as a rejection — one correct hero is a
  // perfectly good outcome, and a doubtful second photo is worse than none.
  const gallery = [];
  INBODY_PENDING = null;
  try {
    const { verifyGalleryImage } = await import('./lib/vision-check.mjs');
    const heroUrl = hero?.url;
    // Every miss says WHY. This block used to swallow all three failure
    // modes (source error, no candidate, vision reject) in silence, so a
    // publish-time 429 from Commons and "there is genuinely no second photo"
    // were indistinguishable in the log — and the weekly patrol was the only
    // thing that ever found out the photo existed (owner, 2026-08-19).
    const { picked, why } = await pickInBodyPhoto(place, target, heroUrl, verifyGalleryImage, hero?.license || '');
    if (picked) {
      gallery.push(picked.entry);
      markUsedImage(USED_IMAGE_URLS, picked.entry.url);
      console.log(`  \u{1F5BC}  in-body photo: ${picked.reason}`);
    }
    if (!gallery.length) {
      // Transient source trouble (429/5xx after retries, a fetch that threw)
      // is a different fact from "no photo exists": the first earns a second
      // pass at the END of this run, after the burst has passed.
      // 'unusable' is no longer in this list: since 2026-09-02 a transient
      // download failure says 'vision unavailable' and 'candidate unusable'
      // is reserved for a 404 or a file that will not decode — a second pass
      // cannot fix either.
      const transient = why.some((w) => /vision unavailable|\b(429|50[234])\b|error|threw/i.test(w));
      console.log(`  \u{1F5BC}  in-body photo: none${transient ? ' (transient)' : ''} — ${why.join(' · ') || 'no candidates'}`);
      if (transient) INBODY_PENDING = { place, target, heroUrl, heroLicense: hero?.license || '' };
    }
  } catch (e) {
    console.log(`  in-body photo skipped: ${e.message.slice(0, 60)}`);
  }

  const title = makeTitle(place.name, target, place);

  // ONE extra Details call per published venue → honest "like a local" signals
  // (review languages + counts; text discarded). Never blocks publishing.
  //
  // Skipped once the day's share is spent. Stopping deliberately is much better
  // than spending past the cap: past it Google answers 429 for EVERYONE, which
  // takes down the closure detection that unpublishes shut venues, not just
  // this nicety. The backfill fills these in tomorrow.
  let localSignals = null;
  try {
    if (DETAILS_USED >= DETAILS_BUDGET) {
      throw Object.assign(new Error('places-budget spent'), { budget: true });
    }
    DETAILS_USED++;
    const raw = await fetchPlaceReviewSignals(place.id);
    localSignals = computeLocalSignals(raw, target.country);
    // Verified contact/hours from the same Details call → practical fact box.
    if (raw?.phone) place.phone = raw.phone;
    if (raw?.openingHours?.length) {
      // A park office's desk hours are not the park's (lib/public-place-hours):
      // neither the fact box nor the writer gets them.
      const office = officeHoursReason(raw, raw.openingHours);
      if (office) place.hoursOmitted = office; else place.openingHours = raw.openingHours;
    }
    // raw === null means the CALL failed (quota/network), not that the venue
    // has no phone listed. Counting the two separately is what tells a thin
    // run apart from a run full of ancient gates and public squares, which
    // legitimately have neither a phone nor posted hours.
    if (raw === null) DETAILS_FAILED++;
    if (localSignals) {
      const lf = localSignals.localsFavorite ? ' · locals-favourite' : '';
      console.log(`  📍 signals: ${localSignals.popularity}${lf}${localSignals.localSecretOk ? ' · secret-ok' : ''}`);
    }
  } catch (e) {
    // Distinguish "we chose not to call" from "the call failed" — the second
    // is a retry target, the first is normal budget behaviour and must not be
    // reported as a fault.
    if (e?.budget) DETAILS_SKIPPED++;
    /* signals are a bonus; publishing proceeds without them */
  }

  // Real foot-traffic quiet/busy hours (BestTime.app). No-op without an API key;
  // null when BestTime can't forecast the venue → we simply store nothing.
  // Events are skipped, and the reason is measured rather than assumed: across
  // the 66 published event posts the forecast hit rate is 0%. BestTime forecasts
  // PLACES from foot-traffic history, and a concert or festival is an occasion,
  // not a place with a weekly rhythm. Every one of those calls spends a credit to
  // be told "no data", so the category is excluded rather than retried daily.
  // Venue categories are worth it — restaurants 52%, cafés 48%, hidden gems 34%,
  // attractions 27%.
  if (target.category !== 'event') {
    try {
      const { fetchBusyness } = await import('./lib/besttime.mjs');
      const bz = await fetchBusyness(place.name, place.address);
      if (bz) {
        // Clamp to the venue's real opening hours BEFORE storing — this stored
        // object is what the fact box and BestTimeTool render, and unclamped it
        // advertised "weekend quiet: 6–7 PM" for a venue that closes at 6.
        // (The writer's crowdFacts below re-clamp independently; that copy never
        // reaches the frontmatter.) No parseable hours → store as fetched.
        const clamped = clampBusynessHours(bz, place.openingHours) ?? bz;
        place.busyness = { updated: new Date().toISOString().slice(0, 10) };
        for (const k of ['weekdayQuiet', 'weekdayBusy', 'weekendQuiet', 'weekendBusy']) {
          if (clamped[k]?.length) place.busyness[k] = clamped[k];
        }
        if (bz.venueId) place.busyness.venueId = bz.venueId;
        console.log(`  📊 foot-traffic: quiet(wd) ${(clamped.weekdayQuiet ?? []).join(',') || '—'}`);
      }
    } catch { /* foot-traffic is a bonus; never blocks publishing */ }
  }

  // Real foot-traffic hours are our ONE data moat (nobody else publishes this per
  // venue) — hand them to the writer in plain language so they land in the prose,
  // quickAnswer and FAQ, not just the sidebar box. Big AI-citation signal.
  // %24 so an end hour of 24 reads as 12am (midnight), not 12pm.
  const hr12 = (h) => { const x = ((h % 24) + 24) % 24; return `${x % 12 || 12}${x < 12 ? 'am' : 'pm'}`; };
  // Each run of consecutive hours is its own window. Min-to-max made one window
  // out of separate hours: quiet at 10 and 17 reached the writer as "10am–6pm",
  // the busiest stretch of the day in between, and the Blanton guide told
  // readers that was the calm time (owner, 2026-10-12; Marina Bay's 7 and 20
  // became "7am–9pm", Leipzig's 7 and 22 "7am–11pm").
  const span = (a) => {
    const xs = [...new Set(a ?? [])].sort((x, y) => x - y);
    if (!xs.length) return null;
    const runs = [];
    for (const h of xs) { const r = runs.at(-1); if (r && h === r[1] + 1) r[1] = h; else runs.push([h, h]); }
    return runs.map(([s, e]) => `${hr12(s)}–${hr12(e + 1)}`).join(' and ');
  };
  // An hour stored as both quiet and busy is busy (src/lib/busyness resolveBusyness,
  // what the page's own crowd box shows): the Blanton's 5pm was in both lists.
  const { resolveBusyness, quietToCome } = await import('../src/lib/busyness.mjs');
  const bz = place.busyness && { ...place.busyness, ...resolveBusyness(place.busyness) };
  // BestTime reports foot traffic around the venue, which does not stop when the
  // doors do — a café that opens at 11 still has a quiet 7–9am on the pavement
  // outside. The writer is told to quote these hours verbatim, so an unfiltered
  // quiet window becomes "come at 7am" for a place that is shut until 11.
  const openHours = openHourSet(place.openingHours);
  const inOpen = (a) => (!openHours ? a : (a ?? []).filter((h) => openHours.has(((h % 24) + 24) % 24)));
  const crowdFacts = bz && {
    quietestWeekday: span(quietToCome(inOpen(bz.weekdayQuiet), openHours)),
    quietestWeekend: span(quietToCome(inOpen(bz.weekendQuiet), openHours)),
    busiestWeekend: span(inOpen(bz.weekendBusy)),
  };

  const facts = {
    name: place.name,
    address: place.address,
    rating: place.rating,
    reviews: place.userRatingsTotal,
    priceLevel: place.priceLevel,
    editorialSummary: place.editorialSummary,
    region: target.region,
    country: target.country,
    // The writer was never shown the opening hours, though they were fetched
    // fifty lines above and printed in the fact box beside its prose. So it
    // guessed, and 17 published guides told readers to turn up at a time the
    // venue is shut — a Chiang Mai noodle shop recommended "for lunch, 11am-2pm"
    // when it opens at 4pm, a museum described as "closed Mondays" that opens at
    // 9 on Mondays. Nothing in the pipeline could have caught that, because the
    // model had no way to know.
    ...(place.openingHours?.length && { openingHours: place.openingHours }),
    ...(localSignals && { localSignals }),
    ...(crowdFacts && Object.values(crowdFacts).some(Boolean) && { crowdData: crowdFacts }),
  };

  const reservedKeys = DEFER_WRITER ? [slugify(`${target.region}-${place.name}`), topicKey(title, target.region)].filter(Boolean) : [];
  for (const k of reservedKeys) RESERVED.add(k);
  const out = await writeThen(
    { title, region: target.region, country: target.country, category: target.category, facts },
    ({ body, quickAnswer, faq }) => assemble(target, place, title, heroImage, gallery, { body, quickAnswer, faq }),
  );
  // Reserved only once the guide is fully prepared: a throw on the way here
  // must not leave the venue held for the rest of the run (Codex, 10-15).
  if (out instanceof PendingPost) {
    out.reserved = reservedKeys;
    out.placeId = place.id || null;
    if (place.id) RESERVED_PLACES.add(place.id);
  }
  return out;
}

// ── LIVE (no Places) path ────────────────────────────────────
// Anthropic-written neighborhood/topic guide with a free image and no venue
// fact box. Facts are intentionally general — the writer is told NOT to invent
// venue-specific details it can't verify.
async function buildPlacelessPost(target) {
  const { resolveHero } = await import('./lib/images.mjs');
  const { writeArticle } = await import('./lib/writer.mjs');

  const title = makePlacelessTitle(target);
  // Same early exit as the venue path: no writer call for a slug already on disk.
  if (EXISTING_SLUGS.has(slugify(`${target.region}-${target.topic}`))) {
    console.log(`  ↩︎  "${target.query}" — already published; skipping before the writer call`);
    return null;
  }
  const facts = {
    topic: target.topic,
    area: target.query,
    region: target.region,
    country: target.country,
    category: target.category,
    guidance:
      'No verified venue data is available for this post. Write a genuinely useful GENERAL guide to this area/topic for international visitors — what to expect, how to get around, tips, what the area is known for. Do NOT invent specific business names, exact hours, prices, or addresses.',
  };

  const { body, quickAnswer, faq } = await writeArticle({
    title, region: target.region, country: target.country, category: target.category, facts,
  });

  // Accurate-first: Wikimedia by topic+region, else country-scoped Unsplash.
  const hero = await resolveHero({
    namedVenue: null,
    region: target.region,
    topic: target.topic,
    country: target.country,
    used: USED_IMAGE_URLS,
  });
  if (!isImageAllowed(hero)) {
    console.log(`  ⏭️   skip "${target.query}" — no allowed image for a placeless guide`);
    return null;
  }
  // The SAME vision gate the venue path uses. This path had none: it matched on
  // filename tokens alone and shipped whatever came back, which is exactly how a
  // radio-software screenshot became a festival hero. There is no venue name to
  // check against here, so the gate is asked the question that does apply — is
  // this an honest photo of this kind of place in this locale — and a rejection
  // skips the slot rather than publishing an unchecked picture.
  const { verifyHeroImage } = await import('./lib/vision-check.mjs');
  const vis = await verifyHeroImage({
    url: hero.url,
    // A curated target may carry no topic; "undefined in Seoul" would be a
    // nonsense subject to ask a vision model about.
    name: `${target.topic || target.category} in ${target.region}`,
    category: target.category,
    region: target.region,
    country: target.country,
  });
  if (!vis.ok) {
    // Same rule as the venue path: an outage or a throttled download says
    // nothing about the target, so it must stay in the queue (the main loop
    // reads this flag); a real rejection may fall through to `done`.
    if (/vision unavailable|no-api-key/i.test(vis.reason)) LAST_SKIP_TRANSIENT = true;
    console.log(`  👁️   skip "${target.query}" — vision check rejected the hero (${vis.reason})`);
    return null;
  }

  return assemble(target, null, title, vis.focus ? { ...hero, focus: vis.focus } : hero, [], { body, quickAnswer, faq });
}

// ── DUMMY path ───────────────────────────────────────────────
function buildDummyPost(target) {
  const place = {
    id: `dummy_${slugify(target.query)}`,
    name: `${target.region} ${cap(target.topic)} Pick`,
    address: `Sample-ro 1, ${target.region}, Korea`,
    rating: 4.4,
    userRatingsTotal: 1200,
    priceLevel: 1,
    businessStatus: 'OPERATIONAL',
    googleMapsUrl: 'https://maps.google.com/?q=example',
    lat: 37.5665,
    lng: 126.978,
  };
  if (!checkPlace(place).ok) return null;

  const title = makeTitle(place.name, target, place);
  const img = (t) => ({ url: '/images/placeholder-market.svg', credit: 'Placeholder image', license: 'placeholder', source: 'local' });
  const heroImage = img();
  const gallery = [img(), img()];
  const body = `This is a **sample post generated in DUMMY mode** (no API credits used). In live mode this is written by Claude from verified Google Places data.

## What to know
When live, real details (address, rating, price) are injected here from Google Places — the writer is never allowed to invent them.

## How to get there
Use a T-money card on the Seoul Metro or local buses.

## Tips
Go on a weekday morning to avoid crowds.

*Details can change — always verify before visiting.*`;
  const quickAnswer = `Sample answer-first summary for ${place.name}. Live mode generates a concise, actionable 2-3 sentence answer from verified data.`;
  const faq = [
    { q: `Where is ${place.name}?`, a: `Sample address: ${place.address}. Live mode uses the verified Google Places address.` },
    { q: 'When is the best time to visit?', a: 'Weekday mornings are usually quieter. Live mode tailors this per venue.' },
  ];

  return assemble(target, place, title, heroImage, gallery, { body, quickAnswer, faq });
}

// ── shared assembly ──────────────────────────────────────────
// Tidy a raw Google place name for use in a title (drop marketing suffixes).
function cleanVenueName(name) {
  let s = String(name)
    .replace(/\s*[-–—]\s*michelin[^,]*$/i, '')       // "- Michelin Selected 2025-2026"
    .replace(/\s*\((?:michelin|selected)[^)]*\)\s*$/i, '')
    .trim();
  // Google returns BILINGUAL names in non-Latin locales, e.g.
  // "مطعم الركن اليمني للمندي Yemeni Corner Restaurant" or "翔記 Xiang Restaurant".
  // On an English site the local-script half doesn't belong in the H1/title, so
  // keep only the Latin portion (Basic/Extended Latin + Latin-Extended-Additional,
  // which preserves Vietnamese diacritics). If stripping leaves too little real
  // text, keep the original (a purely local-script name — rare, can't romanize).
  const latin = s.replace(/[^\0-ɏḀ-ỿ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (/[A-Za-z].*[A-Za-z]/.test(latin)) s = latin;
  // Tidy separators left dangling after stripping a bilingual half
  // ("Al Khayma … | مطعم …" → "Al Khayma … |" → "Al Khayma …").
  s = s.replace(/\s*[|/·–—-]+\s*$/g, '').replace(/^\s*[|/·–—-]+\s*/g, '').trim();
  return s;
}
function cap(s) { return String(s).replace(/\b\w/g, (c) => c.toUpperCase()); }

// `place` may be null (placeless mode) — then no venue fact box is emitted.
function assemble(target, place, title, heroImage, gallery, content) {
  const { body, quickAnswer, faq } = content;
  const baseName = place?.name || target.topic;
  const slug = slugify(`${target.region}-${baseName}`);
  // Full ISO TIMESTAMP (not date-only): posts built in the same run get strictly
  // increasing times via PUB_SEQ, and each run is later than the last, so the
  // homepage "Latest stories" always surfaces genuinely-new posts first.
  const today = new Date(Date.now() + PUB_SEQ++ * 1000).toISOString();
  const country = target.country || 'South Korea';
  // Prefer a real, unique meta description from the answer-first summary (better
  // SEO than the old templated one). Fall back to the template only if empty.
  const qa = (quickAnswer || '').trim().replace(/\s+/g, ' ');
  // Sentence-boundary clip + honest review-intent signal both live in
  // lib/serp.mjs (shared with backfill-descriptions.mjs so the rules never
  // drift between new posts and the back catalogue).
  const description = withRatingSignal(
    qa
      ? clip(qa)
      : place
      ? `A practical visitor's guide to ${place.name} in ${target.region}, ${country}. Verified info on location, ratings, and how to get there.`
      : `A practical visitor's guide to ${target.topic} in ${target.region}, ${country} — what to expect, how to get around, and tips for your visit.`,
    place
  );

  // An EVENT target that resolved to a PLACE is not an event post. Searching
  // "Seoul fireworks festival" in Places returns Yeouido Park — the venue, not
  // the festival — and the generator wrote a perfectly good park guide wearing
  // category:event with no eventStartDate, which the publish gate then held
  // back as invalid (2026-08-04). The article is fine; only the label is wrong.
  // A dated event never reaches this path (seasonal targets carry their dates),
  // so demoting a dateless one to `attraction` loses nothing and ships a guide
  // that would otherwise sit quarantined forever.
  let category = target.category;
  if (category === 'event' && !target.startDate && !target.eventStartDate) {
    category = 'attraction';
    console.log(`  ↪︎ event target with no date resolved to a place — filing as attraction`);
  }

  const fm = {
    title,
    description,
    country,
    region: target.region,
    category,
    pubDate: today,
    heroImage,
    gallery,
    ...(place && {
      place: {
        id: place.id,
        name: place.name,
        address: place.address,
        rating: place.rating,
        userRatingsTotal: place.userRatingsTotal,
        priceLevel: place.priceLevel,
        googleMapsUrl: place.googleMapsUrl,
        businessStatus: place.businessStatus,
        lat: place.lat,
        lng: place.lng,
        phone: place.phone,
        openingHours: place.openingHours,
        hoursOmitted: place.hoursOmitted,
        busyness: place.busyness,
      },
    }),
    tags: [target.region.toLowerCase(), target.topic],
    quickAnswer,
    faq,
    aiGenerated: true,
    draft: false,
  };

  // A bare ~ is markdown syntax, and the writer reaches for it as "about":
  // "~2 hours by direct bus" renders with a strikethrough through the number,
  // so the one fact in the line is the one thing the reader cannot read
  // (kenting-kenting-national-park, caught by validate-content on the first
  // bulk-fill batch, 2026-08-11). The translator already escapes it — the ko
  // and es files for that same post shipped a correct \~ — so only the English
  // source was ever wrong. Escape it here, where every post is written, rather
  // than asking the model to remember.
  const escapeTildes = (s) => String(s).replace(/(^|[^\\])~/g, '$1\\~');
  // The disclosure now lives ONLY in PostArticle.astro's localized <details>.
  // Emitting it here too put it on the page twice (08-31 audit).
  const markdown = `---\n${toYaml(fm)}---\n\n${escapeTildes(stripLeadingRule(body))}\n`;
  return { slug, markdown };
}

// Minimal YAML emitter (avoids adding a dependency).
function toYaml(obj, indent = 0) {
  const pad = '  '.repeat(indent);
  let out = '';
  for (const [k, v] of Object.entries(obj)) {
    if (v === null || v === undefined) continue;
    if (Array.isArray(v)) {
      if (v.length === 0) { out += `${pad}${k}: []\n`; continue; }
      out += `${pad}${k}:\n`;
      for (const item of v) {
        if (item && typeof item === 'object') {
          const entries = Object.entries(item).filter(([, iv]) => iv !== null && iv !== undefined);
          entries.forEach(([ik, iv], i) => {
            const prefix = i === 0 ? `${pad}  - ` : `${pad}    `;
            out += `${prefix}${ik}: ${quote(iv)}\n`;
          });
        } else {
          out += `${pad}  - ${quote(item)}\n`;
        }
      }
    } else if (typeof v === 'object') {
      out += `${pad}${k}:\n${toYaml(v, indent + 1)}`;
    } else {
      out += `${pad}${k}: ${quote(v)}\n`;
    }
  }
  return out;
}

function quote(v) {
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  const s = String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s; // dates stay unquoted for Astro
  return JSON.stringify(s);
}

// Guarded like scripts/build-itineraries.mjs / scripts/translate-itineraries.mjs
// — without this, merely `import`-ing this module (e.g. from a unit test, or
// any future tool that wants to reuse buildRotatedQueue) would kick off a full
// live generator run as a side effect. Confirmed the hard way: adding
// scripts/generate.test.mjs without this guard triggered a real run that spent
// Google Places quota and rewrote data/published.json just from being imported.
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
