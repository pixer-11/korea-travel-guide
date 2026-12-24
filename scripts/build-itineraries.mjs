#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────
//  BUILD ITINERARIES — assembles src/content/itineraries/<city-slug>-<n>-days.md
//  from qualifying venue posts. The SOLVER (src/lib/itinerary.mjs) computes every
//  fact a reader sees (stop order, dwell minutes, walk legs, rain swap) — this
//  script only asks Claude for CONNECTIVE PROSE (day labels/intros, per-stop
//  "why", FAQ), and that prose is closed-world: the model may reference only the
//  venues/facts this script hands it, never invent a venue, price, time, or hour.
//
//  Idempotent: the solver is given the plan the site shows and mends it, so an
//  unchanged plan (same stopsHash) is skipped. As long as the plan is the same the
//  text stays and only numbers move; a plan with other stops, or the same stops in
//  another order or part of the day, gets a new text. (A change of one or two stops
//  used to keep the old text: a new stop was then "included as a stop on this route"
//  and the day still opened at a place it no longer had.)
//
//  Safety: every generated file is written to a temp path, sanity-checked, and
//  only then atomically renamed over the target — a bad regeneration can never
//  destroy a previously-good (possibly live) itinerary. Generated prose is
//  scanned for (a) the rain-swap venue name leaking outside rainWhys and
//  (b) clock-time/opening-hours/price language; either triggers one retry, then
//  either a soft downgrade (rain-swap dropped to null) or a hard failure for
//  that city (existing file left untouched either way).
//
//  Before that rename, the temp file also runs through the FULL accuracy gate
//  (scripts/validate-itineraries.mjs — stop resolution, dup/budget/lunch/walk
//  rules, area/duration/structure-contradiction checks, prose sanity+leak scan).
//  If every issue reported is PROSE-FIXABLE
//  (STOP-COUNT-CLAIM, DURATION-CONTRADICTION, WALK-CONTRADICTION,
//  AREA-CLAIM-UNSUPPORTED, UNIVERSAL-AREA-CLAIM, PROSE-LEAK,
//  EMPTY-LABEL/INTRO/WHY), the builder
//  re-prompts Claude ONCE more with each issue quoted verbatim (plus the
//  current text of the field it refers to) and asks for a full corrected
//  resubmission — then re-validates. Any STRUCTURAL issue (MISSING-POST,
//  DRAFT-POST, MISSING-COORDS, CLOSED-VENUE, DAY-STOP-COUNT, DAY-BUDGET-
//  EXCEEDED, WALK-TOO-FAR, TRANSIT-MINUTES-PRESENT, DUPLICATE-SLUG, or
//  anything else not on the prose-fixable list) skips correction and fails
//  immediately, same as before. Either way, a final failure logs
//  "VALIDATE-FAILED <id>", deletes the temp file, leaves the existing target
//  (if any) untouched, and sets a failing exit code. Model-call budget per
//  variant is 3 calls of WORK: up to 2 for the prose guard (generateProse)
//  plus at most 1 more for this correction pass. Each of those may be asked
//  a second time if the reply comes back MALFORMED (withShapeRetry), so the
//  worst case is 6 — but that ceiling is only ever reached by a run that was
//  already failing, and a malformed reply used to cost the whole city its
//  day (2026-09-21, Seoul 5d, "model output missing faq array").
//
//  Prompt payload (per stop): title, category, VERIFIED ADDRESS (place.address,
//  plus place.name when it differs from the title), quickAnswer, closedDays,
//  quiet-window summary, dwell minutes, walk-to-next. The address exists so the
//  model can't generalize one stop's neighbourhood to a whole day it doesn't
//  share — a real defect found in a 2026-07-28 fact-check pass. Each day header
//  also lists that day's exact stop count/slot shape AND its distinct "Areas
//  covered" (extracted from the stops' own addresses) — the model is told to
//  use ONLY those area names and to name the day's cross-area movement rather
//  than claim a single neighbourhood unless every stop actually shares it.
//
//  Usage:
//    node scripts/build-itineraries.mjs                          # sweep everything
//    node scripts/build-itineraries.mjs --city=Seoul              # one city, all variants
//    node scripts/build-itineraries.mjs --city=Seoul --days=3     # one city, one variant
//    node scripts/build-itineraries.mjs --city=NewCity --force-new-city
//        # manual run for a brand-new (non-launch) city: bypasses the ≤2-new-
//        # cities/7-days anti-spam cap, which otherwise applies to --city= too.
//    node scripts/build-itineraries.mjs --force
//        # force full prose regeneration even when the plan is unchanged (which
//        # would normally keep the existing prose) — use after a prompt-payload
//        # change like this one, so already-published files pick up the new
//        # facts/instructions. The plan itself is kept.
// ─────────────────────────────────────────────────────────────
import './lib/env.mjs';
import Anthropic from '@anthropic-ai/sdk';
import './lib/claude-meter.mjs'; // counts this file's Claude spend into the cost ledger
import { readdir, readFile, writeFile, mkdir, rm, rename } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { slugify } from './lib/slugify.mjs';
import { quietWindowSummaryWithinHours } from './lib/quiet-window.mjs';
import { buildItinerary, qualifyingPosts, gateFor, closedDaysOf } from '../src/lib/itinerary.mjs';
import { findProseViolations } from '../src/lib/prose-guard.mjs';
import { validateItineraryData, validateItineraryFile } from './validate-itineraries.mjs';
import { HOUSE_STYLE } from './lib/prose-style.mjs';
import { findToolSpill, restoreSpilledFields } from './lib/tool-spill.mjs';
import { goneReason, itinerarySlugs, NO_GUIDE } from './lib/itinerary-file.mjs';

const POSTS_DIR = fileURLToPath(new URL('../src/content/posts/', import.meta.url));
const OUT_DIR = fileURLToPath(new URL('../src/content/itineraries/', import.meta.url));
const STATE_FILE = fileURLToPath(new URL('../data/itineraries-state.json', import.meta.url));
const MODEL = process.env.ITINERARY_MODEL || 'claude-sonnet-5';
// One knob for both model calls (generation and the correction pass), so the
// budget can be read off and moved in one place. A 5-day variant asks for
// roughly twice the prose of a 3-day one — five labels+intros and ~20 per-stop
// whys instead of three and ~10 — against the same figure, which made a budget
// overrun the obvious suspect for Seoul's 5-day failures. Measured, it wasn't:
// three consecutive 5-day calls came back at out=2708/2582/2642 of 4000, a
// third of the budget unspent every time (2026-09-21). Left at 4000 on that
// evidence rather than raised on the hunch.
const MAX_TOKENS = Number(process.env.ITINERARY_MAX_TOKENS || 4000);

const LAUNCH_CITIES = ['Seoul', 'Tokyo', 'Bangkok'];
const MAX_NEW_CITIES_PER_WEEK = 2;
// Which city comes next when more of them have enough guides than the week has room for:
// those whose guides readers already find in search (Bing, 2026-12-24: Taipei 42 clicks,
// Ulaanbaatar 25, Xi'an 19, Okinawa and Toronto 8), then the alphabet. Twenty-one stood in
// line that day, which is ten weeks.
const FIRST_IN_LINE = ['Taipei', 'Ulaanbaatar', "Xi'an", 'Okinawa', 'Toronto'];
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const DAY_VARIANTS = [3, 5]; // only variants the solver + content gates support

const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split('=')[1];
const ONLY_CITY = arg('city');
const ONLY_DAYS = arg('days') ? Number(arg('days')) : null;
const FORCE_NEW_CITY = process.argv.includes('--force-new-city');
const FORCE = process.argv.includes('--force');

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY, maxRetries: 6 });

// ── load posts (same frontmatter/body split as translate-posts.mjs) ─────────
async function loadPosts() {
  const files = (await readdir(POSTS_DIR)).filter((f) => f.endsWith('.md'));
  const posts = [];
  for (const f of files) {
    const raw = await readFile(join(POSTS_DIR, f), 'utf8');
    const end = raw.indexOf('\n---', 3);
    if (end === -1) continue;
    let fm;
    try { fm = yaml.load(raw.slice(4, end)); } catch { continue; }
    if (!fm) continue;
    const body = raw.slice(end + 4).trim();
    posts.push({ id: f.replace(/\.md$/, ''), data: fm, body });
  }
  return posts;
}

// ── closed-world facts we hand the model per stop (nothing else) ───────────
// lib/quiet-window.mjs: every quiet RUN, never first-hour-to-last-hour, and
// never an hour the venue is shut for. "Weekends" is one bucket to BestTime but
// two different days to a venue: a stop quiet 11am-2pm on Sunday can be locked
// at 11am on Saturday, and the model is told to trust this line as fact
// (2026-09-21, the same defect Codex found in 77 pins).
function quietWindowSummary(post) {
  return quietWindowSummaryWithinHours(post.data.place?.busyness, post.data.place?.openingHours);
}

// What the page says about a stop the model left out. It used to be "An attraction rated
// 4.7 by visitors, included as a stop on this route", and fifteen stops on thirteen pages
// told the reader nothing else (2026-12-25). The guide's own quick answer opens with what
// the place is, so its first sentence that quotes no hours or prices goes there instead,
// or one of its description. Nothing at all is left empty for the validator to refuse: "An
// attraction rated 4.7 by visitors." is the same filler with its second half cut off.
export function fallbackWhy(post) {
  for (const text of [post?.data?.quickAnswer, post?.data?.description]) {
    const own = (String(text ?? '').match(/[^.!?]+[.!?]+(?=\s|$)/g) ?? []).map((s) => s.trim())
      .find((s) => s.length >= 40 && s.length <= 320 && !/★|\breviews?\)|^what visitors say\b/i.test(s) && !findProseViolations(s).length);
    if (own) return own;
  }
  return ''; // EMPTY-WHY: the one correction pass writes it, or the page is not replaced
}

function countryFor(cityPosts) {
  const counts = new Map();
  for (const p of cityPosts) {
    const c = p.data.country || 'South Korea';
    counts.set(c, (counts.get(c) || 0) + 1);
  }
  let best = 'South Korea', bestN = -1;
  for (const [c, n] of counts) if (n > bestN) { best = c; bestN = n; }
  return best;
}

// What is wrong with the solved plan itself, before a model is asked to write about it. A
// plan the validator refuses is refused whatever its text says, and that text was paid for
// first: up to three calls a night for a page that could not be saved.
export function structuralIssues({ label, city, country, days, result, posts }) {
  const plan = {
    city, country, days, title: '', description: '', quickAnswer: '', faq: [],
    itinerary: result.days.map((d) => ({ label: '', intro: '', rainSwapSlug: d.rainSwapSlug, stops: d.stops.map((s) => ({ ...s, why: '' })) })),
  };
  return validateItineraryData(label, plan, new Map(posts.map((p) => [p.id, p])), posts).filter((i) => !isProseFixable([i]));
}

export function stopSlugSet(daysArr) {
  return new Set(daysArr.flatMap((d) => d.stops.map((s) => s.slug)));
}

export function symmetricDiffSize(a, b) {
  let n = 0;
  for (const x of a) if (!b.has(x)) n++;
  for (const x of b) if (!a.has(x)) n++;
  return n;
}

// The plan as its text tells it: which stops, in which order, in which part of the day.
// The parts used to be left out, so a garden that moved from the evening to the afternoon
// kept a text that ended the day there at dusk, in five languages.
export function stopsHashOf(daysArr) {
  const raw = daysArr.map((d) => d.stops.map((s) => `${s.slug}@${s.slot}`).join(',')).join('|');
  return createHash('sha1').update(raw).digest('hex');
}

// ── prompt assembly (closed-world: only what's built here reaches the model) ─
function walkDesc(leg) {
  if (!leg) return 'last stop of the day';
  if (leg.transit) return `${leg.km}km — beyond walking distance, take transit`;
  return `${leg.km}km, ~${leg.minutes} min walk`;
}

// Best-effort "area" extraction from a verified Places address: the
// comma-separated segment immediately before the one containing the city
// name. Google Places addresses are consistently shaped "..., <district/
// area>, <city> <postal>, <country>" — this reads the district Google itself
// identified rather than guessing. Returns null (never invents an area) when
// the address is missing or too short to extract from confidently.
export function areaFromAddress(address, city) {
  const addr = String(address || '').trim();
  if (!addr) return null;
  const parts = addr.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  const cityLower = String(city || '').toLowerCase();
  if (cityLower) {
    const cityIdx = parts.findIndex((p) => p.toLowerCase().includes(cityLower));
    if (cityIdx > 0) return parts[cityIdx - 1];
  }
  return parts[1] || null; // fallback: skip the street-number/first segment
}

// Distinct area names a day's stops cover, in stop order, from verified
// addresses only (never invented).
export function dayAreas(day, bySlug, city) {
  const areas = [];
  const seen = new Set();
  for (const s of day.stops) {
    const post = bySlug.get(s.slug);
    const area = areaFromAddress(post?.data?.place?.address, city);
    if (area && !seen.has(area)) { seen.add(area); areas.push(area); }
  }
  return areas;
}

export function dayBlock(day, idx, bySlug, city) {
  const stopLinesAll = day.stops.map((s) => {
    const post = bySlug.get(s.slug);
    const closed = closedDaysOf(post?.data?.place?.openingHours);
    const quiet = quietWindowSummary(post);
    const title = post?.data?.title || s.slug;
    const placeName = post?.data?.place?.name;
    const address = post?.data?.place?.address;
    const stopLines = [`  - [${s.slot}] "${title}" (slug: ${s.slug})`];
    // Only surface the raw Places `name` when it actually differs from the
    // post title — otherwise it's a redundant duplicate of the line above.
    if (placeName && placeName.trim().toLowerCase() !== title.trim().toLowerCase()) {
      stopLines.push(`      venue name: ${placeName}`);
    }
    stopLines.push(
      `      category: ${post?.data?.category || 'unknown'}`,
      // Verified location — without this the model has no way to know where a
      // stop actually is, and will generalize one stop's neighbourhood to the
      // whole day (2026-07-28 fact-check finding: Ise Sueyoshi, near
      // Roppongi/Omotesando, got described as "in the Yoyogi/Harajuku area";
      // Saladaeng, at Silom/Rama IV, got described as "Sukhumvit and Ekkamai").
      `      address: ${address || '(no address on file — do not guess or name a neighbourhood for this stop)'}`,
      `      quick answer: ${post?.data?.quickAnswer || '(none provided)'}`,
      `      closed days: ${closed.length ? closed.join(', ') : 'none listed'}`,
      `      quiet window: ${quiet || '(no data)'}`,
      `      dwell: ${s.dwellMin} minutes`,
      `      walk to next stop: ${walkDesc(s.walkToNext)}`,
    );
    return stopLines.join('\n');
  });

  const rainPost = day.rainSwapSlug ? bySlug.get(day.rainSwapSlug) : null;
  const rainLine = rainPost
    ? `  Rain-day alternative: "${rainPost.data.title}" (slug: ${day.rainSwapSlug}, category: ${rainPost.data.category})`
    : '  Rain-day alternative: none available';

  // Explicit stop count + slot list in the day header — without this the
  // model assumes every day is shaped like the others (2026-07-28 fact-check
  // finding, bangkok-3-days.md: FAQ claimed "each day is built around four
  // stops" when only day 1 actually had four; days 2-3 had three).
  const slots = day.stops.map((s) => s.slot).join(', ');
  const header = `Day ${idx + 1} — ${day.stops.length} stop${day.stops.length === 1 ? '' : 's'} (${slots}):`;

  // Precomputed distinct areas this day actually covers, so the model has a
  // closed list of area names to use instead of inferring/guessing one.
  const areas = dayAreas(day, bySlug, city);
  const areasLine = areas.length
    ? `  Areas covered: ${areas.join(', ')}`
    : '  Areas covered: (no verified addresses available for this day\'s stops — do not name any area for this day)';

  return [header, areasLine, ...stopLinesAll, rainLine].join('\n');
}

// One line per day + an explicit overall shape, so the model can't assume a
// uniform day count/structure it was never given.
function structureSummary(daysArr) {
  const perDay = daysArr
    .map((d, i) => `day ${i + 1} has ${d.stops.length} stop${d.stops.length === 1 ? '' : 's'} (${d.stops.map((s) => s.slot).join(', ')})`)
    .join('; ');
  return `OVERALL STRUCTURE: ${daysArr.length} day(s) — ${perDay}.`;
}

// Required verbatim (spec 2026-07-27, Task 3 brief).
const SAFETY_INSTRUCTION =
  'Write label+intro per day and a 1-2 sentence \'why\' per stop plus 3-5 FAQ entries. ' +
  'You may ONLY reference the venues and facts listed. Never introduce a venue, price, ' +
  'time, or claim not present in the input. Never state opening hours in prose (the page ' +
  'shows them from data).';

// Added in the review-fix round: rain-swap isolation + price + a nudge away
// from "open/close" phrasing that the mechanical prose guard below also checks.
const EXTRA_GUARDRAILS =
  'The rain-day alternative venue named for a day (if any) may be mentioned ONLY inside that ' +
  'day\'s rainWhys entry — it must never appear in any stop\'s "why", any day\'s "label" or ' +
  '"intro", the title, description, quickAnswer, or any FAQ answer. Never state a price or ' +
  'currency amount anywhere. Avoid the words "open", "opens", "close", "closes", or "opening ' +
  'hours" entirely, even in a non-schedule sense (say "wraps up" instead of "closes out", for example).';

// The accuracy validator reads "two or more capitalized words in a row" as a
// claimed place name (AREA-CLAIM-UNSUPPORTED). That premise only holds while
// the prose is sentence case — in Title Case an ordinary descriptive phrase
// like "Riverside Museums" or "Industrial Alleyways" is indistinguishable from
// an invented neighbourhood, and gets rejected on sight.
//
// Nothing ever said so. The prompt only DEMONSTRATED sentence case, in one
// example label, and the model title-cased some fraction of the time. All 51
// day labels shipped so far are sentence case, which looked like a house style
// but was survivorship — the title-cased ones were killed by the validator and
// never reached disk. A 5-day variant rolls five labels instead of three, so
// Seoul's first 5-day build lost that coin flip twice in one day (2026-09-21:
// "Han-side Museums", then "Riverside Museums" + "Industrial Alleyways" on the
// local reproduction).
//
// Stated as a rule, the validator keeps its full strength: a genuinely invented
// area name is a proper noun and stays capitalized.
const DAY_LABEL_CASE_RULE =
  'CAPITALIZATION: write every day label and day intro in sentence case — capitalize the first word ' +
  'and real proper nouns (place names, venue names) ONLY. Never use Title Case For Ordinary Words: ' +
  'write "Namsan heights to riverside museums", not "Namsan Heights to Riverside Museums". A ' +
  'capitalized multi-word phrase is read as a claim that a place by that name exists and that the ' +
  'day\'s stops are all in it.';

// Added after a fact-verification pass on real generated prose (2026-07-28)
// found two defect classes the guard above never checked: (1) generalizing
// one stop's neighbourhood to a whole day it doesn't share (Tokyo: Ise
// Sueyoshi is near Roppongi/Omotesando, but day one got called "the
// Yoyogi/Harajuku area"; Bangkok: Saladaeng is at Silom/Rama IV, but day
// three got called "Sukhumvit and Ekkamai" across its label, intro,
// description, quickAnswer, AND an FAQ answer), and (2) neighbourhood/"near
// X" claims and duration wording not actually grounded in the given facts.
// Updated to reference each day's precomputed "Areas covered" list.
const LOCATION_ACCURACY_RULES =
  'Each stop\'s location (address) is given above, and each day header lists that day\'s distinct ' +
  '"Areas covered" — the ONLY area names you may use for that day. Never write a universal \'all in\', ' +
  '\'stays within\', or \'entirely in X\' phrasing unless X is that day\'s ONLY listed area; when a day ' +
  'lists more than one area, name the movement between them (e.g. \'starts in X, then crosses to Y\'). ' +
  'Neighbourhood, district, and "near X" claims count as facts just like prices or hours: they must come ' +
  'from a stop\'s given address, that stop\'s own quick answer text, or the day\'s "Areas covered" list — ' +
  'never from outside knowledge or by generalizing one stop\'s area to the whole day.\n' +
  DAY_LABEL_CASE_RULE;

// Added after the same fact-verification pass found the model asserting
// structural facts (stop counts) it was never given and getting them wrong
// (Bangkok FAQ: "each day is built around four stops" when only day one
// actually had four), plus duration wording contradicting the given dwell
// time (Chatuchak's `why` said "the several hours budgeted" for a 90-minute
// dwell). Strengthened in round 4: the validator's STOP-COUNT-CLAIM check
// flags ANY "N stops" mention that isn't uniformly true across every day —
// even a correctly-scoped, individually-true claim like "day one has 4
// stops" still trips it, because the check can't tell scoped claims from
// universal ones from the text alone. Rather than rely on the model always
// phrasing around that limitation, forbid stating a specific stop-count
// number anywhere — same closed-world treatment as hours/prices, and the
// page renders the exact count from data regardless.
const STRUCTURE_AND_DURATION_RULES =
  'Do not state a specific NUMBER of stops for any single day or for the whole trip, anywhere ' +
  '(title, description, quickAnswer, FAQ, or any day intro) — say "a fuller day" or "a lighter day" ' +
  'instead of naming a count; the page renders the exact stop counts from data. The number of DAYS ' +
  '(e.g. "3-day itinerary") is fine to state since it is given above and always applies uniformly. ' +
  'Each stop\'s dwell time (in minutes, given above) is the authoritative visit length — any duration ' +
  'wording in prose ("about an hour", "a couple of hours", "the whole afternoon") must be consistent ' +
  'with that number, never vaguer or larger than it suggests. A walk between two stops may be given in ' +
  'minutes only as the figure listed for it above.';

const WHOLE_ANSWER_RULES =
  'Every stop listed above needs its own entry in "whys", keyed by its exact slug: what the visitor does or ' +
  'sees there, and why at that point of the day. Match each stop\'s part of the day as given (morning, lunch, ' +
  'afternoon, evening): never call a stop the end of the day, the evening or a first stop unless it is. Speak ' +
  'to the traveller about the city, not about "this itinerary" or what it includes. Do not say which days ' +
  'have a rain-day alternative: the page shows that itself, and it can change.';

export function buildPrompt({ city, country, days, daysArr, bySlug, retryIssues, title }) {
  const blocks = daysArr.map((d, i) => dayBlock(d, i, bySlug, city)).join('\n\n');
  let prompt = `You are writing connective prose for a ${days}-day travel itinerary in ${city}, ${country}, for a travel website.

${structureSummary(daysArr)}

VENUES AVAILABLE (closed world — this is the ONLY source of truth; do not use outside knowledge):
${blocks}

INSTRUCTIONS
${SAFETY_INSTRUCTION}
${EXTRA_GUARDRAILS}
${LOCATION_ACCURACY_RULES}
${STRUCTURE_AND_DURATION_RULES}
${WHOLE_ANSWER_RULES}
${title ? `THE PAGE ALREADY HAS A TITLE, and people find it in search by that title: "${title}". Return it word for word, unless this plan has made it untrue.\n` : ''}
Also write:
- title: an SEO page title for this ${days}-day ${city} itinerary
- description: a 1-2 sentence meta description
- quickAnswer: a short answer-first summary paragraph describing the shape of the trip (day count, general areas/labels) — no invented facts
- For each day: a short evocative label (e.g. "Palaces & hanok lanes") and a 2-3 sentence intro connecting that day's stops
- whys: an entry for EVERY stop slug listed above, a 1-2 sentence reason it's on the itinerary, grounded only in the info given for that stop
- rainWhys: for each day that lists a rain-day alternative, one sentence on why that swap works if it rains, grounded only in its category/title
- faq: 3-5 general FAQ entries about doing this ${days}-day ${city} itinerary (pacing, getting around, timing) — do not invent facts not given above`;

  if (retryIssues && retryIssues.length) {
    const quoted = retryIssues
      .map((v) =>
        v.pattern
          ? `- field "${v.field}" matched a forbidden pattern (${v.pattern}): "${String(v.text || '').slice(0, 160)}"`
          : `- field "${v.field}" (day ${v.dayIndex + 1}) named the rain-swap venue "${v.term}" outside of rainWhys`
      )
      .join('\n');
    prompt += `\n\nYOUR PREVIOUS ANSWER VIOLATED THE RULES ABOVE. Resubmit a complete, corrected answer (every ` +
      `field, not just the fixed ones) that fixes:\n${quoted}\n\nDo not restate any opening hours, clock times, ` +
      `or prices anywhere. Do not name the rain-swap venue anywhere except rainWhys.`;
  }
  return `${prompt}\n\n${HOUSE_STYLE}`;
}

const TOOL = {
  name: 'submit_itinerary',
  description: 'Return the itinerary connective prose and metadata.',
  input_schema: {
    type: 'object',
    properties: {
      title: { type: 'string' },
      description: { type: 'string' },
      quickAnswer: { type: 'string' },
      days: {
        type: 'array',
        description: 'One entry per day, same order as the input.',
        items: {
          type: 'object',
          properties: { label: { type: 'string' }, intro: { type: 'string' } },
          required: ['label', 'intro'],
        },
      },
      whys: {
        type: 'object',
        description: 'Map of stop slug -> 1-2 sentence why, one entry per stop slug listed in the input.',
      },
      rainWhys: {
        type: 'object',
        description: 'Map of stop slug (the rain-alternative slug) -> 1 sentence why it works as a rain swap.',
      },
      faq: {
        type: 'array',
        items: {
          type: 'object',
          properties: { q: { type: 'string' }, a: { type: 'string' } },
          required: ['q', 'a'],
        },
      },
    },
    required: ['title', 'description', 'quickAnswer', 'days', 'whys', 'faq'],
  },
};

// Validates the SHAPE of Claude's response against what the solver actually
// produced. Throws (never silently coerces) on any mismatch, so a malformed
// response fails this attempt loudly instead of writing a bad file.
export function validateAiOutput(out, daysArr) {
  if (!out || typeof out !== 'object') throw new Error('model returned no tool_use input');
  if (typeof out.title !== 'string' || !out.title) throw new Error('model output missing title');
  if (typeof out.description !== 'string' || !out.description) throw new Error('model output missing description');
  if (typeof out.quickAnswer !== 'string' || !out.quickAnswer) throw new Error('model output missing quickAnswer');
  if (!Array.isArray(out.days) || out.days.length !== daysArr.length) {
    throw new Error(`model returned ${Array.isArray(out?.days) ? out.days.length : 'no'} day(s), expected ${daysArr.length}`);
  }
  out.days.forEach((d, i) => {
    if (!d || typeof d.label !== 'string' || typeof d.intro !== 'string') {
      throw new Error(`model day[${i}] missing label/intro`);
    }
  });
  if (!Array.isArray(out.faq)) throw new Error('model output missing faq array');
  const validSlugs = new Set(daysArr.flatMap((d) => (d.stops || []).map((s) => s.slug)));
  const whys = out.whys && typeof out.whys === 'object' ? out.whys : {};
  for (const slug of Object.keys(whys)) {
    if (!validSlugs.has(slug)) {
      // The model sometimes shortens a slug whose region prefix doubles the
      // venue name: it keyed a why as "jurong-lake-gardens" when the stop is
      // "jurong-jurong-lake-gardens", and this throw then failed the WHOLE
      // city (Singapore's first-ever build, 2026-08-13) over a why that was
      // otherwise correct. A mis-keyed why is recoverable when exactly one
      // real stop ends with it; an unrecognizable one is just dropped — the
      // stop falls back to fallbackWhy() like any other missing why. Failing
      // the city is reserved for prose that would put wrong FACTS on the
      // page, which an extra dictionary key is not.
      const matches = [...validSlugs].filter((v) => v.endsWith(`-${slug}`) || v === slug);
      if (matches.length === 1 && !(matches[0] in whys)) {
        console.log(`   ↳ why keyed "${slug}" remapped to its unique stop "${matches[0]}"`);
        whys[matches[0]] = whys[slug];
      } else {
        console.log(`   ↳ why keyed "${slug}" matches no stop — dropped (stop keeps its fallback why)`);
      }
      delete whys[slug];
      continue;
    }
  }
}

// "model output missing faq array" says nothing about WHY the reply came back
// a field short, and the two explanations want opposite fixes. A forced
// tool_use response that runs out of budget arrives as a PARTIAL input object
// whose LAST schema field (faq) is simply absent — and claude-sonnet-5 reasons
// by default, spending those tokens BEFORE any answer text, so a bigger
// variant genuinely is likelier to be cut off. An ordinary malformed reply
// looks identical from here. Seoul's first 5-day build died on this line on
// 2026-09-21 with no way to tell which it was; stop_reason and the token split
// now ride along on every model-shape failure, and they said tool_use with a
// third of the budget to spare, which is what ruled truncation out.
function modelStopDetail(msg) {
  const u = msg?.usage || {};
  const parts = [`stop_reason=${msg?.stop_reason ?? 'unknown'}`];
  if (u.input_tokens != null) parts.push(`in=${u.input_tokens}`);
  if (u.output_tokens != null) parts.push(`out=${u.output_tokens}/${MAX_TOKENS}`);
  return parts.join(' ');
}

function parseModelReply(msg, daysArr) {
  if (process.env.ITINERARY_DEBUG_USAGE) console.log(`   · model call: ${modelStopDetail(msg)}`);
  const out = msg.content.find((c) => c.type === 'tool_use')?.input;
  try {
    // The reply that reads "missing quickAnswer" usually has it: written into
    // the end of `description` behind the model's own closing tag (Tokyo 5d,
    // 3 calls in 5 on 2026-11-14; the run asked twice, got it twice, and the
    // city went without its rebuild). Put it back before judging the shape —
    // no call, no guess — and refuse whatever plumbing is still left.
    const restored = restoreSpilledFields(out, ['title', 'description', 'quickAnswer']);
    if (restored.length) console.log(`     ↩ model wrote ${restored.join(', ')} inside the field before it; put back`);
    validateAiOutput(out, daysArr);
    const spill = findToolSpill(out);
    if (spill.length) throw new Error(`tool-call spill in ${spill.join(', ')}`);
  } catch (e) {
    // What the reply DID carry: a key that is simply absent and a key swallowed
    // by the field before it (the model closing one field and opening the next
    // in XML inside a value) fail on the same line and want different fixes.
    const keys = out && typeof out === 'object' ? Object.keys(out).join(',') : 'none';
    const spill = out && typeof out === 'object' ? findToolSpill(out) : [];
    // The spill that restoreSpilledFields did NOT undo, as written: its shape is
    // the only thing that says how to undo the next one.
    const seen = spill.length && typeof out[spill[0]] === 'string'
      ? ` shape=${JSON.stringify(out[spill[0]].slice(Math.max(0, out[spill[0]].search(/<\/?[A-Za-z_:]+/) - 20)).slice(0, 110))}`
      : '';
    throw new Error(`${e.message} (${modelStopDetail(msg)} keys=${keys}${spill.length ? ` spill-in=${spill.join('+')}` : ''}${seen})`);
  }
  return out;
}

// A reply whose SHAPE is wrong gets asked once more, and only once.
//
// On 2026-09-21 Seoul's first-ever 5-day build died on
// `model output missing faq array` and took the whole city down with it
// (the `ERROR processing Seoul` path aborts every remaining variant). It was
// not truncation — the reproduction measured out=2708/4000, two-thirds of the
// budget unspent — just a reply that came back a field short. Asking again
// costs one call; not asking costs the city its day, every day, while still
// paying for the call that failed.
//
// Strictly one retry: a model that answers the same prompt wrongly twice is
// not going to be talked round on the third, and this runs unattended.
export async function withShapeRetry(attempt, { variantId }) {
  try {
    return await attempt();
  } catch (e) {
    console.log(`  ⚠ ${variantId} — model reply was malformed (${e.message}); asking once more`);
    return attempt();
  }
}

async function callClaude({ city, country, days, daysArr, bySlug, retryIssues, title }) {
  const msg = await client.messages.create({
    model: MODEL,
    max_tokens: MAX_TOKENS,
    tools: [TOOL],
    tool_choice: { type: 'tool', name: 'submit_itinerary' },
    messages: [{ role: 'user', content: buildPrompt({ city, country, days, daysArr, bySlug, retryIssues, title }) }],
  });
  return parseModelReply(msg, daysArr);
}

const callClaudeWithRetry = (args) => withShapeRetry(() => callClaude(args), { variantId: args.variantId });

// ── prose guards (pure, no IO — used both at generation time and by tests) ──
function collectProseFields(aiOut) {
  const out = [];
  out.push({ field: 'title', value: aiOut.title });
  out.push({ field: 'description', value: aiOut.description });
  out.push({ field: 'quickAnswer', value: aiOut.quickAnswer });
  (aiOut.faq || []).forEach((f, i) => {
    out.push({ field: `faq[${i}].q`, value: f?.q });
    out.push({ field: `faq[${i}].a`, value: f?.a });
  });
  (aiOut.days || []).forEach((d, i) => {
    out.push({ field: `days[${i}].label`, value: d?.label });
    out.push({ field: `days[${i}].intro`, value: d?.intro });
  });
  const whys = aiOut.whys || {};
  for (const [slug, why] of Object.entries(whys)) {
    out.push({ field: `whys[${slug}]`, value: why });
  }
  return out;
}

// PROSE_GUARD_PATTERNS + findProseViolations now live in src/lib/prose-guard.mjs
// (shared with scripts/validate-itineraries.mjs so the two can never drift).

function scanAiOutputProse(aiOut) {
  const violations = [];
  for (const { field, value } of collectProseFields(aiOut)) {
    for (const hit of findProseViolations(value)) {
      violations.push({ field, pattern: hit.pattern, text: value });
    }
  }
  return violations;
}

const STOPWORDS = new Set(['the', 'and', 'of', 'at', 'in', 'on', 'a', 'an', 'to', 'for', 'by', 'with']);

// A leak is prose that lets the reader NAME the rain venue. Terms are the full
// title plus every adjacent PAIR of its significant words — never a lone word,
// unless the whole name is one word ("Balthazar").
//
// It used to emit each significant word on its own, and the words of a real
// venue name are ordinary English: "American Museum of Natural History" made
// "natural" a term, so an intro saying "natural light" dropped that day's rain
// option. New York lost all three of its rain swaps that way on 2026-08-12 —
// "natural", "ocean" and "strand" each cost a day. This is the second time the
// same over-match has been patched: `cityName` is still excluded because
// titles are often "<Venue> in <City>", but excluding city words only fixed
// the one word we had noticed. The pair rule fixes the class — "natural
// history" identifies the venue, "natural" alone identifies nothing.
export function rainVenueTerms(title, cityName) {
  const t = String(title || '').trim();
  if (!t) return [];
  const cityWords = new Set(String(cityName || '').toLowerCase().split(/\s+/).filter(Boolean));
  const words = t.toLowerCase().split(/\s+/).filter((w) => w.length >= 4 && !STOPWORDS.has(w) && !cityWords.has(w));
  const terms = [t.toLowerCase()];
  if (words.length === 1) terms.push(words[0]);
  for (let i = 0; i < words.length - 1; i++) terms.push(`${words[i]} ${words[i + 1]}`);
  return [...new Set(terms)];
}

// Scans every written prose field for each day's rain-swap venue name/main
// token. Pure given (aiOut, daysArr, bySlug, cityName) — used both live and by tests.
export function findRainSwapLeaks(aiOut, daysArr, bySlug, cityName) {
  const violations = [];
  const fields = collectProseFields(aiOut);
  daysArr.forEach((day, dayIndex) => {
    if (!day.rainSwapSlug) return;
    const rainPost = bySlug.get(day.rainSwapSlug);
    const terms = rainVenueTerms(rainPost?.data?.title, cityName);
    if (!terms.length) return;
    for (const { field, value } of fields) {
      const text = String(value || '').toLowerCase();
      if (terms.some((t) => text.includes(t))) {
        violations.push({ field, term: rainPost.data.title, dayIndex });
      }
    }
  });
  return violations;
}

// After the leak-guard drops one or more days' rainSwapSlug to null, any FAQ
// answer about rain-contingency planning can no longer be trusted (round 4
// fact-check finding: a generation's FAQ still claimed "day one has a listed
// rain-day alternative" after that exact swap got dropped in the same pass —
// the FAQ text didn't name the venue, so it never tripped findRainSwapLeaks,
// but it was still wrong relative to the shipped rainSwapSlug: null). Rather
// than try to surgically edit model prose, replace the rain FAQ answer with a
// deterministically-accurate one built straight from the FINAL rainSwapSlug
// state — this can never go stale because it isn't generated text, just a
// plain description of the data. Mutates aiOut.faq in place; no-op if there's
// no rain-related FAQ entry to fix, or nothing was dropped.
export function fixRainFaqIfStale(aiOut, daysArr, droppedDayIdx) {
  if (!droppedDayIdx || !droppedDayIdx.size) return;
  const faq = Array.isArray(aiOut.faq) ? aiOut.faq : null;
  if (!faq) return;
  // An answer that names no day ("where there is an indoor place, you'll find it listed") is
  // as true without the swap as with it.
  const rainQIdx = faq.findIndex((f) => /\brain/i.test(String(f?.q || '')) && /\b(?:days?\s+(?:\d|one|two|three|four|five)|(?:first|second|third|fourth|fifth|last|final)\s+day|(?:every|each)\s+day\s+(?:has|have|comes|includes|lists|offers|gives)|(?:all|both)\s+(?:\w+\s+)?days)\b/i.test(String(f?.a || '')));
  if (rainQIdx === -1) return;

  const withSwap = daysArr.map((d, i) => (d.rainSwapSlug ? i + 1 : null)).filter(Boolean);
  let answer;
  if (withSwap.length) {
    const dayWord = withSwap.length > 1 ? 'Days' : 'Day';
    const dayList = withSwap.length > 1 ? `${withSwap.slice(0, -1).join(', ')} and ${withSwap[withSwap.length - 1]}` : String(withSwap[0]);
    const haveWord = withSwap.length > 1 ? 'each have' : 'has';
    const restCount = daysArr.length - withSwap.length;
    const restClause = restCount > 0 ? ` Pack an umbrella for the ${restCount === 1 ? 'other day' : 'other days'}.` : '';
    answer = `${dayWord} ${dayList} ${haveWord} an alternative for a wet day, shown under the day's stops.${restClause}`;
  } else {
    answer = 'Pack an umbrella: the stops stay the same in the rain.';
  }
  faq[rainQIdx] = { ...faq[rainQIdx], a: answer };
}

// One Claude call, then guard + at most one retry. Time/price violations that
// survive the retry FAIL the whole variant (caller leaves any existing file
// untouched). A rain-swap leak that survives the retry is downgraded — that
// day's rainSwapSlug is dropped to null (mutating daysArr in place) rather
// than shipping the leak, and any stale rain-FAQ answer is fixed to match.
async function generateProse({ city, country, days, daysArr, bySlug, variantId, title }) {
  let out = await callClaudeWithRetry({ city, country, days, daysArr, bySlug, variantId, title });
  let proseIssues = scanAiOutputProse(out);
  let rainIssues = findRainSwapLeaks(out, daysArr, bySlug, city);

  if (proseIssues.length || rainIssues.length) {
    console.log(`  ⚠ ${variantId} — guard found ${proseIssues.length} hours/price + ${rainIssues.length} rain-leak issue(s) on first pass; retrying once`);
    // Which field, and what in it: the count alone left nothing to read when the
    // retry then came back a field short (Tokyo 5d, 2026-11-14).
    for (const v of proseIssues) console.log(`     · ${v.field} — ${v.pattern}: "${String(v.text || '').slice(0, 140)}"`);
    out = await callClaudeWithRetry({ city, country, days, daysArr, bySlug, variantId, title, retryIssues: [...proseIssues, ...rainIssues] });
    proseIssues = scanAiOutputProse(out);
    rainIssues = findRainSwapLeaks(out, daysArr, bySlug, city);
  }

  if (proseIssues.length) {
    for (const v of proseIssues) console.error(`PROSE-GUARD FAILED: ${variantId} — ${v.pattern} in ${v.field}: "${v.text}"`);
    throw new Error(`prose guard failed for ${variantId} after retry (${proseIssues.length} issue(s))`);
  }

  if (rainIssues.length) {
    const badDayIdx = new Set(rainIssues.map((r) => r.dayIndex));
    for (const idx of badDayIdx) {
      console.log(`  ⚠ ${variantId} — dropping rain-swap for day ${idx + 1} (venue name leaked into written prose after retry)`);
      daysArr[idx].rainSwapSlug = null;
    }
    fixRainFaqIfStale(out, daysArr, badDayIdx);
  }

  return out;
}

// ── validator-driven self-correction (round 4) ──────────────────────────────
// Issue-type allowlist: only these can plausibly be fixed by asking the model
// to rewrite its wording. Everything else (MISSING-POST, DRAFT-POST,
// MISSING-COORDS, CLOSED-VENUE, DAY-STOP-COUNT, DAY-BUDGET-EXCEEDED,
// WALK-TOO-FAR, TRANSIT-MINUTES-PRESENT, DUPLICATE-SLUG, SLOT-TIME-CONFLICT,
// LUNCH-NOT-RESTAURANT, MISSING-SLUG, STOP-MISPLACED, PARSE-ERROR, ...) is a
// structural/solver-side fact the prose writer has no ability to change —
// never retried, fails immediately exactly as before.
const PROSE_FIXABLE_TYPES = new Set([
  'STOP-COUNT-CLAIM',
  'DURATION-CONTRADICTION',
  'WALK-CONTRADICTION',
  'AREA-CLAIM-UNSUPPORTED',
  'UNIVERSAL-AREA-CLAIM',
  'PROSE-LEAK',
  'EMPTY-LABEL',
  'EMPTY-INTRO',
  'EMPTY-WHY',
]);

function issueType(issue) {
  const m = /^([A-Z-]+):/.exec(String(issue || ''));
  return m ? m[1] : null;
}

// True only when there's at least one issue AND every one of them is on the
// prose-fixable allowlist — a single structural issue in the mix disqualifies
// the whole batch from correction (matches "never retry those" exactly).
export function isProseFixable(issues) {
  return Array.isArray(issues) && issues.length > 0 && issues.every((i) => PROSE_FIXABLE_TYPES.has(issueType(i)));
}

function getByPath(fm, path) {
  if (path === 'title') return fm.title;
  if (path === 'description') return fm.description;
  if (path === 'quickAnswer') return fm.quickAnswer;
  let m;
  if ((m = /^faq\[(\d+)\]\.(a|q)$/.exec(path))) return fm.faq?.[Number(m[1])]?.[m[2]];
  if ((m = /^itinerary\[(\d+)\]\.label$/.exec(path))) return fm.itinerary?.[Number(m[1])]?.label;
  if ((m = /^itinerary\[(\d+)\]\.intro$/.exec(path))) return fm.itinerary?.[Number(m[1])]?.intro;
  return undefined;
}

function findStopWhy(fm, dayNum, slug) {
  const stop = fm.itinerary?.[dayNum - 1]?.stops?.find((s) => s.slug === slug);
  return stop?.why;
}

// Best-effort extraction of {field, text} context for a validator issue
// string, so the correction re-prompt can show the model the FULL current
// sentence to rewrite, not just the flagged sub-phrase. Falls back to no
// context (the issue string alone is already specific) if the message shape
// doesn't match a recognized pattern.
export function contextForIssue(fm, issue) {
  let m;
  if ((m = /— (title|description|quickAnswer|faq\[\d+\]\.[aq]|itinerary\[\d+\]\.(?:intro|label))\b/.exec(issue))) {
    const path = m[1];
    return [{ field: path, text: getByPath(fm, path) }];
  }
  if ((m = /day (\d+) stop "([^"]+)"/.exec(issue))) {
    const day = Number(m[1]), slug = m[2];
    return [{ field: `day ${day} stop "${slug}" why`, text: findStopWhy(fm, day, slug) }];
  }
  if ((m = /— day (\d+)\b/.exec(issue))) {
    const day = Number(m[1]);
    return [
      { field: `itinerary[${day - 1}].label`, text: fm.itinerary?.[day - 1]?.label },
      { field: `itinerary[${day - 1}].intro`, text: fm.itinerary?.[day - 1]?.intro },
    ];
  }
  return [];
}

// The correction call has to resubmit every field, so a single flagged day
// intro came back with all its stop descriptions rewritten. Ho Chi Minh City's
// 3-day page needed one district name changed and was refused twice because
// the rewrite invented "half day" for a zoo whose kept text said nothing of the
// kind (2026-11-09). A description no issue named already passed the validator:
// it stays as it was. When an issue cannot be pinned to a field, nothing is
// known to be clean, so the whole correction is taken.
export function keepUnflaggedWhys(previous, corrected, issues, fm) {
  const out = { ...(corrected || {}) };
  if (!issues.every((issue) => contextForIssue(fm, issue).length)) return out;
  for (const [slug, why] of Object.entries(previous || {})) {
    if (why && !issues.some((issue) => issue.includes(`stop "${slug}"`))) out[slug] = why;
  }
  return out;
}

// Restated here, not just in the base prompt, for the reason the clock-time
// rules were: the correction call is focused on the listed issues and drops
// everything it isn't looking at. Measured on the 2026-09-21 Seoul 5-day
// reproduction, one correction pass fixed its single issue and invented TWO
// new title-cased day labels on the way out — the base prompt's capitalization
// rule was in the message and still lost to the issue list right above it.
export const CORRECTION_PROSE_RULES =
  `ABSOLUTE PROSE RULES (violating any of these gets this answer rejected too):\n` +
  `- NO clock times anywhere in prose, intros or FAQ answers — no "9am", "18:00", "around noon arrivals at 11:30". Times live in structured data only; write "early morning", "late afternoon", "in the evening".\n` +
  `- NO opening-hours claims ("opens at", "closes on", "closed on Mondays", "open until late", "last entry").\n` +
  `- NO prices with currency symbols or codes.\n` +
  `- Day labels and day intros in SENTENCE CASE — capitalize the first word and real proper nouns only. "Namsan heights to riverside museums", never "Namsan Heights to Riverside Museums"; a capitalized multi-word phrase is read as a claimed place name and rejected.\n\n`;

// The ONE extra correction call (see cap note at the top of the file). Reuses
// buildPrompt's base (same closed-world venue data) and appends the
// validator's exact issues plus each one's current field text, asking for a
// full corrected resubmission.
async function callClaudeForCorrection({ city, country, days, daysArr, bySlug, fm, issues, title }) {
  const contextBlocks = issues
    .map((issue) => {
      const ctx = contextForIssue(fm, issue).filter((c) => c.text != null && c.text !== '');
      const ctxLines = ctx.map((c) => `    current "${c.field}": "${String(c.text).slice(0, 300)}"`).join('\n');
      return `- ${issue}${ctxLines ? '\n' + ctxLines : ''}`;
    })
    .join('\n');

  const prompt = buildPrompt({ city, country, days, daysArr, bySlug, title }) +
    `\n\nYOUR PREVIOUS ANSWER WAS REJECTED BY THE ACCURACY VALIDATOR (it checks your prose against the venue ` +
    `data above only — never against outside knowledge). Fix EXACTLY these issues and change nothing else:\n${contextBlocks}\n\n` +
    // The rewrite kept tripping the prose guard: each correction removed one
    // clock time and introduced another somewhere else (faq answers, a day
    // intro), so the pass failed on a different field every attempt and the
    // Seoul itinerary could not regenerate at all. The guard's rules were in
    // the main prompt but not restated here, where the model is focused on the
    // listed issues.
    CORRECTION_PROSE_RULES +
    `Resubmit a complete, corrected answer (every field, not just the fixed ones).`;

  const msg = await client.messages.create({
    model: MODEL,
    max_tokens: MAX_TOKENS,
    tools: [TOOL],
    tool_choice: { type: 'tool', name: 'submit_itinerary' },
    messages: [{ role: 'user', content: prompt }],
  });
  return parseModelReply(msg, daysArr);
}

// ── frontmatter assembly ─────────────────────────────────────────────────
function assembleFrontmatter({ city, country, days, result, aiOut, whysMap, stopsHash, existingPubDate, existingDraft, existingParked, bySlug }) {
  const now = new Date().toISOString();
  const fm = {
    city,
    country,
    days,
    title: aiOut.title,
    description: aiOut.description,
    quickAnswer: aiOut.quickAnswer,
    pubDate: existingPubDate || now,
    stopsHash,
    faq: Array.isArray(aiOut.faq) ? aiOut.faq.filter((f) => f?.q && f?.a) : [],
    itinerary: result.days.map((d, i) => ({
      label: aiOut.days?.[i]?.label || `Day ${i + 1}`,
      intro: aiOut.days?.[i]?.intro || '',
      stops: d.stops.map((s) => ({
        slug: s.slug,
        slot: s.slot,
        why: whysMap[s.slug] || fallbackWhy(bySlug.get(s.slug)),
        dwellMin: s.dwellMin,
        walkToNext: s.walkToNext,
      })),
      rainSwapSlug: d.rainSwapSlug,
    })),
    aiGenerated: true,
    // Preserve an EDITOR's manual draft:true across regenerations, but not an
    // automatic park. `parked: true` is written by the auto-park path below and
    // marks "the city fell under its gate" — a condition this very rebuild
    // proves is over, since we only get here when the gate is cleared again.
    // Without the distinction the park was permanent: Seoul recovered to 14
    // qualifying posts and stayed 301'd for days (2026-08-05).
    draft: existingDraft === true && existingParked !== true,
  };
  if (existingPubDate) fm.updatedDate = now;
  return fm;
}

// Writes to a TEMP path only. The real target file is never touched here.
async function writeItineraryTemp(filePath, fm) {
  const fmOut = yaml.dump(fm, { lineWidth: -1, noRefs: true, sortKeys: false });
  const md = `---\n${fmOut}---\n\n`;
  await mkdir(OUT_DIR, { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  await writeFile(tmpPath, md, 'utf8');
  return tmpPath;
}

// Validates the TEMP file only — confirms every stop slug resolves to a real
// post. On failure the temp file is deleted and the function returns false;
// the caller must NOT rename over the real target, so a validation failure
// can never destroy a previously-good (possibly live) itinerary.
async function sanityCheckTemp(tmpPath, label) {
  let parsed;
  try {
    const raw = await readFile(tmpPath, 'utf8');
    const end = raw.indexOf('\n---', 3);
    parsed = yaml.load(raw.slice(4, end));
  } catch (e) {
    await rm(tmpPath, { force: true });
    console.error(`FATAL: ${label} failed to parse after writing (${e.message}) — write aborted, existing file (if any) left untouched.`);
    return false;
  }
  for (const d of parsed.itinerary || []) {
    for (const s of d.stops || []) {
      if (!existsSync(join(POSTS_DIR, `${s.slug}.md`))) {
        await rm(tmpPath, { force: true });
        console.error(`FATAL: ${label} referenced nonexistent post "${s.slug}" — write aborted, existing file (if any) left untouched.`);
        return false;
      }
    }
  }
  return true;
}

// Runs the full accuracy gate (validateItineraryFile, the SAME implementation
// the standalone CLI uses) against a just-written temp file. Clean → renamed
// atomically over the target. Any issue → temp file deleted, target left
// exactly as it was (untouched if it existed, never created if it didn't).
// Exported so tests can exercise this guarantee without going through the
// Claude-calling generation pipeline.
export async function commitOrRejectTemp(tmpPath, filePath, { posts, label }) {
  const issues = await validateItineraryFile(tmpPath, { posts, label });
  if (issues.length) {
    await rm(tmpPath, { force: true });
    console.error(`VALIDATE-FAILED ${label} — ${issues.length} issue(s):`);
    for (const issue of issues) console.error(`  • ${issue}`);
    return { ok: false, issues };
  }
  await rename(tmpPath, filePath); // atomic: only now does the real target change
  return { ok: true, issues: [] };
}

async function persistState(state) {
  await mkdir(fileURLToPath(new URL('../data/', import.meta.url)), { recursive: true });
  await writeFile(STATE_FILE, JSON.stringify(state, null, 2) + '\n', 'utf8');
}

/**
 * A page that cannot be mended goes off the site when one of its places is unpublished,
 * deleted or closed. Quarantining wrong-venue photos (2026-08-03) dropped Bangkok and Seoul
 * under the 3-day gate while their pages still routed readers through the guides taken down,
 * and the whole site build died on it. `parked` tells this from an editor's own draft, so the
 * run that can fill the days again publishes it. Returns whether it parked the page.
 */
export async function parkIfStopGone(filePath, gone) {
  if (!existsSync(filePath)) return false;
  const raw = await readFile(filePath, 'utf8');
  const cut = raw.indexOf('\n---', 3);
  const fm = yaml.load(raw.slice(4, cut));
  if (!fm || fm.draft === true) return false;
  const lost = itinerarySlugs(fm).filter((s) => gone.has(s));
  if (!lost.length) return false;
  fm.draft = true;
  fm.parked = true;
  await writeFile(filePath, `---\n${yaml.dump(fm, { lineWidth: -1, noRefs: true, sortKeys: false })}---\n${raw.slice(cut + 4).replace(/^\r?\n/, '')}`, 'utf8');
  console.log(`  🚫 ${basename(filePath, '.md')} — parked (draft): ${lost.map((s) => `${s} (${gone.get(s)})`).join(', ')}`);
  return true;
}

// ── one city × days variant ──────────────────────────────────────────────
async function processVariant({ city, country, days, cityPosts, gone = new Map() }) {
  const citySlug = slugify(city);
  const filePath = join(OUT_DIR, `${citySlug}-${days}-days.md`);
  const variantId = `${city} ${days}d`;
  const bySlug = new Map(cityPosts.map((p) => [p.id, p]));

  const label = `${citySlug}-${days}-days.md`;

  let existing = null;
  if (existsSync(filePath)) {
    const raw = await readFile(filePath, 'utf8');
    const end = raw.indexOf('\n---', 3);
    try { existing = yaml.load(raw.slice(4, end)); } catch { existing = null; }
  }
  // `days` is a NUMBER in a valid file ("days: 3"); only an array counts, or a damaged
  // cache with no itinerary crashed here on .flatMap before --force could rebuild it.
  const published = Array.isArray(existing?.itinerary) ? existing.itinerary
    : Array.isArray(existing?.days) ? existing.days : [];

  const result = buildItinerary(cityPosts, { days, keep: published });
  if (!result.ok) {
    console.log(`  · ${variantId} — skipped: ${result.reason}`);
    await parkIfStopGone(filePath, gone);
    return { created: false, isNewFile: false, planned: false };
  }
  const stopsHash = stopsHashOf(result.days);
  const samePlan = existing?.stopsHash === stopsHash;

  // A PARKED itinerary has to be reconsidered even when its stops are byte-for-byte
  // identical to the parked version — "the quarantined stop came back" changes
  // nothing else. Skipping on an unchanged hash is exactly why Seoul stayed dead:
  // parked 08-03, recovered to 14 qualifying posts (gate is 12) with all 12 stops
  // republished, and every run since printed "unchanged, skipping" while the live
  // URL 301'd to /itinerary/. Two of the site's three itineraries were down.
  // The hash covers WHICH stops, not how long each one is. A stop's dwellMin
  // comes from its post's prose, so when the post — or the parser reading it —
  // changes, the number moves while the hash stays put, and this skipped the
  // file every night while validate-itineraries reported DWELL-STALE every
  // morning with nothing acting on it (busan-3-days, 2026-09-09: 120 stored,
  // 60 computed). A moved dwell is a change; regenerate the same as new stops.
  const existingStops = published.flatMap((d) => d?.stops ?? []);
  const dwellMoved = existingStops.length > 0 && result.days.some((d) =>
    d.stops.some((s) => {
      const prev = existingStops.find((e) => e?.slug === s.slug);
      // A stop with no stored dwell at all is stale too — the validator says so
      // every morning, and skipping it here was the same silent loop again.
      return prev && (prev.dwellMin == null || Number(prev.dwellMin) !== Number(s.dwellMin));
    }));
  // The rain-day swap a page names can be taken down or closed like any stop. The other way
  // round is no change: a day may have been left without one because the text named the venue.
  const rainGone = published.some((d, i) => d?.rainSwapSlug && d.rainSwapSlug !== result.days[i]?.rainSwapSlug);
  // The way from one stop to the next: LEG-STALE was reported every morning with nothing
  // acting on it, the same silent loop as the dwell above.
  const legOf = (s) => (s?.walkToNext ? `${s.walkToNext.km}/${s.walkToNext.minutes}/${s.walkToNext.transit}` : '');
  const legMoved = samePlan && published.some((d, i) => d.stops.some((s, j) => legOf(s) !== legOf(result.days[i].stops[j])));
  if (!FORCE && samePlan && existing.parked !== true && !dwellMoved && !rainGone && !legMoved) {
    console.log(`  = ${variantId} — unchanged, skipping`);
    return { created: false, isNewFile: false };
  }
  if (samePlan && dwellMoved) console.log(`  ↻ ${variantId} — a stop's dwell moved, regenerating`);
  if (samePlan && rainGone) console.log(`  ↻ ${variantId} — a rain-day swap is gone, regenerating`);
  if (samePlan && legMoved) console.log(`  ↻ ${variantId} — the way between two stops changed, regenerating`);

  const broken = structuralIssues({ label, city, country, days, result, posts: cityPosts });
  if (broken.length) {
    console.error(`VALIDATE-FAILED ${label} — the plan itself has ${broken.length} issue(s), nothing written and no text ordered:`);
    for (const issue of broken) console.error(`  • ${issue}`);
    process.exitCode = 1;
    await parkIfStopGone(filePath, gone);
    return { created: false, isNewFile: false, planned: false };
  }

  let aiOut = null;
  let whysMap = {};

  if (samePlan && !FORCE) {
    console.log(`  ~ ${variantId} — same plan, keeping its text`);
    for (const d of published) for (const s of d.stops || []) whysMap[s.slug] = s.why;
    aiOut = {
      title: existing.title,
      description: existing.description,
      quickAnswer: existing.quickAnswer,
      faq: [...(existing.faq ?? [])],
      days: published.map((d) => ({ label: d.label, intro: d.intro })),
    };
    // A day shown without a swap keeps none, and a new swap must not be a venue the text
    // already talks about.
    result.days.forEach((d, i) => { if (!published[i]?.rainSwapSlug) d.rainSwapSlug = null; });
    for (const { dayIndex } of findRainSwapLeaks({ ...aiOut, whys: whysMap }, result.days, bySlug, city)) result.days[dayIndex].rainSwapSlug = null;
    // The answer about rain may count on a swap that is gone.
    fixRainFaqIfStale(aiOut, result.days, new Set(result.days.flatMap((d, i) => (published[i]?.rainSwapSlug && !d.rainSwapSlug ? [i] : []))));
  } else {
    if (existing) {
      const moved = symmetricDiffSize(stopSlugSet(published), stopSlugSet(result.days));
      console.log(`  ~ ${variantId} — ${FORCE ? '--force' : moved ? `${moved} stop(s) in or out` : 'the same stops at other times'}, writing its text again`);
    }
    aiOut = await generateProse({ city, country, days, daysArr: result.days, bySlug, variantId, title: existing?.title });
    whysMap = aiOut.whys || {};
  }

  let fm = assembleFrontmatter({
    city, country, days, result, aiOut, whysMap, stopsHash,
    existingPubDate: existing?.pubDate || null,
    existingDraft: existing?.draft,
      existingParked: existing?.parked,
    bySlug,
  });

  const isNewFile = !existing;
  let tmpPath = await writeItineraryTemp(filePath, fm);
  let ok = await sanityCheckTemp(tmpPath, label);
  if (!ok) {
    process.exitCode = 1;
    return { created: false, isNewFile: false };
  }

  // Pre-flight validate (read-only inspection — doesn't touch the temp file)
  // so we can attempt ONE prose correction before the authoritative
  // commitOrRejectTemp call below. Only retries when every reported issue is
  // prose-fixable; a single structural issue skips straight to rejection.
  const preflightIssues = await validateItineraryFile(tmpPath, { posts: cityPosts, label });
  if (preflightIssues.length && isProseFixable(preflightIssues)) {
    console.log(`  ⚠ ${variantId} — validator found ${preflightIssues.length} prose-fixable issue(s); correcting once`);
    for (const issue of preflightIssues) console.log(`    · ${issue}`);
    let correctedOut;
    try {
      correctedOut = await withShapeRetry(
        () => callClaudeForCorrection({ city, country, days, daysArr: result.days, bySlug, fm, issues: preflightIssues, title: existing?.title }),
        { variantId },
      );
    } catch (e) {
      // Malformed/incomplete correction response — treat exactly like "the
      // correction attempt didn't fix it": delete the temp, leave any
      // existing target untouched, non-zero exit. Never leak the pre-
      // correction temp file (it doesn't end in .md so it can never leak
      // into the Astro content collection, but it's still cruft).
      await rm(tmpPath, { force: true });
      console.error(`VALIDATE-FAILED ${label} — correction attempt threw: ${e.message}`);
      process.exitCode = 1;
      return { created: false, isNewFile: false };
    }
    const correctedWhysMap = keepUnflaggedWhys(whysMap, correctedOut.whys, preflightIssues, fm);
    fm = assembleFrontmatter({
      city, country, days, result, aiOut: correctedOut, whysMap: correctedWhysMap, stopsHash,
      existingPubDate: existing?.pubDate || null,
      existingDraft: existing?.draft,
      existingParked: existing?.parked,
      bySlug,
    });
    await rm(tmpPath, { force: true });
    tmpPath = await writeItineraryTemp(filePath, fm);
    ok = await sanityCheckTemp(tmpPath, label);
    if (!ok) {
      process.exitCode = 1;
      return { created: false, isNewFile: false };
    }
  }

  const { ok: validated } = await commitOrRejectTemp(tmpPath, filePath, { posts: cityPosts, label });
  if (!validated) {
    process.exitCode = 1;
    return { created: false, isNewFile: false };
  }

  if (isNewFile) console.log(`NEW_ITINERARY: ${city} ${days}d`);
  else console.log(`  ✅ ${variantId} — updated`);

  return { created: true, isNewFile };
}

/** slug → why it is gone, for every place a published itinerary names. */
async function goneStops(posts) {
  const byId = new Map(posts.map((p) => [p.id, p]));
  const out = new Map();
  if (!existsSync(OUT_DIR)) return out;
  for (const f of (await readdir(OUT_DIR)).filter((x) => x.endsWith('.md'))) {
    const raw = await readFile(join(OUT_DIR, f), 'utf8');
    let fm = null;
    try { fm = yaml.load(raw.slice(4, raw.indexOf('\n---', 3))); } catch { continue; }
    for (const slug of itinerarySlugs(fm)) {
      const why = goneReason(byId.get(slug));
      if (why) out.set(slug, why);
    }
  }
  return out;
}

/**
 * The places that may have a plan of their own. A district of a city-state is
 * not one: Cotai and Central had reached twelve guides each, and "3 days in
 * Cotai" was one solvable plan away from being published beside the Macau pages
 * that already lead through it (12-25).
 */
export function itineraryRegions(posts, cityStates) {
  return [...new Set(posts.filter((p) => !cityStates.has(p.data.country) || p.data.region === p.data.country).map((p) => p.data.region).filter(Boolean))];
}

// ── main ──────────────────────────────────────────────────────────────────
async function main() {
  const allPosts = await loadPosts();

  // CITY-STATES are one trip, not fifteen. Singapore's 46 guides are spread over
  // "Singapore" plus fourteen neighbourhoods (Marina Bay 4, Little India 5,
  // Orchard Road 4 …), so on a per-region count only "Singapore" itself ever
  // approached the 12-post gate — and the country with the third-most guides on
  // the site had no itinerary at all (found 2026-08-12, while adding Hong Kong,
  // which would have walked into the same wall with fifteen districts).
  //
  // Detected from the data rather than hardcoded: a country that lists its own
  // name among its regions IS the city (Singapore, Hong Kong); South Korea does
  // not list "South Korea", so nothing else is affected. A reader planning three
  // days in Singapore wants Marina Bay AND Chinatown in one route, which is
  // exactly what pooling gives them.
  let cityStates = new Set();
  try {
    const { countries } = JSON.parse(
      await readFile(fileURLToPath(new URL('../data/countries.json', import.meta.url)), 'utf8'),
    );
    cityStates = new Set(countries.filter((c) => (c.regions || []).includes(c.name)).map((c) => c.name));
  } catch { /* no config → per-region behaviour, which is the old default */ }
  const regions = itineraryRegions(allPosts, cityStates);
  /** Posts that belong to one itinerary unit: a whole city-state, or one region. */
  const postsOf = (city) =>
    cityStates.has(city)
      ? allPosts.filter((p) => (p.data.country ?? '') === city)
      : allPosts.filter((p) => p.data.region === city);
  // The places the published pages name that are unpublished, closed or deleted: a page
  // that cannot be mended without one of them is parked (parkIfStopGone).
  const gone = await goneStops(allPosts);

  let state = {};
  try { state = JSON.parse(await readFile(STATE_FILE, 'utf8')); } catch { /* first run */ }

  const nowMs = Date.now();
  const recentNew = Object.values(state).filter((d) => nowMs - new Date(d).getTime() < WEEK_MS).length;
  let newSlotsLeft = Math.max(0, MAX_NEW_CITIES_PER_WEEK - recentNew);

  const citySlugOf = (r) => slugify(r);
  const cityHasAnyFile = (r) => {
    const cs = citySlugOf(r);
    return DAY_VARIANTS.some((d) => existsSync(join(OUT_DIR, `${cs}-${d}-days.md`)));
  };

  let cities;
  if (ONLY_CITY && allPosts.some((p) => p.data.region === ONLY_CITY) && !regions.includes(ONLY_CITY)) {
    console.error(`REFUSED --city=${ONLY_CITY}: a district of a city-state has no plan of its own, its places are in the city's`);
    process.exitCode = 1;
    cities = [];
  } else if (ONLY_CITY) {
    // The weekly new-city cap applies to manual --city= runs too, unless
    // explicitly overridden — otherwise a manual run is a silent bypass.
    const isNewNonLaunch = !LAUNCH_CITIES.includes(ONLY_CITY) && !cityHasAnyFile(ONLY_CITY) && !(citySlugOf(ONLY_CITY) in state);
    if (isNewNonLaunch && newSlotsLeft <= 0 && !FORCE_NEW_CITY) {
      console.log(`SKIP new city "${ONLY_CITY}" — weekly new-city cap (${MAX_NEW_CITIES_PER_WEEK}/7d) reached (pass --force-new-city to override)`);
      cities = [];
    } else {
      cities = [ONLY_CITY];
    }
  } else {
    const place = (r) => (FIRST_IN_LINE.includes(r) ? FIRST_IN_LINE.indexOf(r) : FIRST_IN_LINE.length);
    const others = regions.filter((r) => !LAUNCH_CITIES.includes(r)).sort();
    cities = [
      ...LAUNCH_CITIES,
      ...others.filter(cityHasAnyFile), // has a page: no cap, and no gate to clear again
      ...others.filter((r) => !cityHasAnyFile(r) && gateFor(qualifyingPosts(postsOf(r)).length).threeDay).sort((a, b) => place(a) - place(b)),
    ];
  }

  let anyCreated = false;
  // The cap used to be spent on whoever came first in the alphabet, page or no page: Central
  // and Cotai, whose days cannot be filled, took both places every night from 12-10 on, and
  // twenty-one cities behind them waited. A place is spent when a page comes of it. One more
  // text than there are places may be ordered in a night, so a city whose text is refused
  // every time does not hold up the line either.
  let triesLeft = newSlotsLeft + 1;

  for (const city of cities) {
    const isNew = !ONLY_CITY && !LAUNCH_CITIES.includes(city) && !cityHasAnyFile(city);
    if (isNew && (newSlotsLeft <= 0 || triesLeft <= 0)) {
      console.log(`SKIP new city "${city}" — ${newSlotsLeft <= 0 ? `weekly new-city cap (${MAX_NEW_CITIES_PER_WEEK}/7d) reached` : 'enough texts ordered for one night'}`);
      continue;
    }
    let ordered = false;
    try {
      const cityPosts = postsOf(city);
      if (!cityPosts.length) { console.log(`  · ${city} — no posts found for this region, skipping`); continue; }
      const q = qualifyingPosts(cityPosts);
      const gates = gateFor(q.length);
      const country = countryFor(cityPosts);
      const citySlug = citySlugOf(city);

      // The gates are for a page the site does not have yet; one it has is mended (12-25).
      const variants = (ONLY_DAYS ? [ONLY_DAYS] : DAY_VARIANTS)
        .filter((d) => (d === 5 ? gates.fiveDay : d === 3 ? gates.threeDay : true) || existsSync(join(OUT_DIR, `${citySlug}-${d}-days.md`)));
      if (!variants.length) {
        console.log(`  · ${city} — ${q.length} qualifying post(s), no day-variant gate cleared yet`);
        continue;
      }

      console.log(`\n${city}, ${country} — ${q.length} qualifying post(s), variants: ${variants.join(', ')}`);
      // A city already established (has a file, or already has a state entry,
      // or is a launch city) never needs its new-city slot recorded again.
      let recordedNewCity = LAUNCH_CITIES.includes(city) || citySlug in state || cityHasAnyFile(city);
      for (const days of variants) {
        ordered = true; // unless the solver finds no plan, and says so
        const { created, isNewFile, planned = true } = await processVariant({ city, country, days, cityPosts, gone });
        ordered = planned;
        if (isNew && created) newSlotsLeft--;
        if (created) anyCreated = true;
        // Persist the new-city timestamp IMMEDIATELY, not at end-of-run — a
        // later city's failure must not lose this one's cap accounting.
        if (created && isNewFile && !recordedNewCity) {
          state[citySlug] = new Date().toISOString();
          recordedNewCity = true;
          await persistState(state);
        }
      }
    } catch (e) {
      console.error(`ERROR processing ${city}: ${e.message}`);
      process.exitCode = 1;
      // one city's failure must not abort the sweep
      continue;
    } finally {
      if (isNew && ordered) triesLeft--;
    }
  }

  // A page can wait a night for its new text (the model down, a sentence refused): the site
  // leaves an unpublished stop out by itself. It cannot build a page that names a guide which
  // no longer exists, so such a page comes off, whatever kept it from being written again.
  const deleted = new Map([...gone].filter(([, why]) => why === NO_GUIDE));
  const asked = (f) => (!ONLY_CITY || f.startsWith(`${slugify(ONLY_CITY)}-`)) && (!ONLY_DAYS || f.endsWith(`-${ONLY_DAYS}-days.md`));
  for (const f of existsSync(OUT_DIR) ? await readdir(OUT_DIR) : []) if (f.endsWith('.md') && asked(f)) await parkIfStopGone(join(OUT_DIR, f), deleted);

  // Guarantee the state file exists even on a run that never wrote it above
  // (e.g. launch-cities-only, or zero new-city slots consumed).
  if (!existsSync(STATE_FILE)) await persistState(state);

  console.log(`\nDone.${anyCreated ? '' : ' Nothing changed.'}`);
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  main().catch((e) => { console.error(e); process.exitCode = 1; });
}
