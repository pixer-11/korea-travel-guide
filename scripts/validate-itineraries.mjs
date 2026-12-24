// Itinerary accuracy gate. This is the site's #1 rule enforced in code: no wrong
// information reaches an itinerary page. The core checks live in ONE place —
// validateItineraryData() below — used both by this file's CLI (standalone run
// in publish.yml, or against a fixture dir) AND by scripts/build-itineraries.mjs
// (validateItineraryFile(), called on the TEMP file before the atomic rename, so
// a bad regeneration can never replace a good live itinerary). Report/exit-code
// style copied from scripts/validate-content.mjs — print every issue, exit 1 if
// any were found.
//
//   node scripts/validate-itineraries.mjs                       # real content dirs
//   node scripts/validate-itineraries.mjs --fixture=<dir>       # a fixture dir (tests) —
//       <dir> must contain posts/, itineraries/, itineraries-i18n/ subfolders,
//       same layout as src/content/.
import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { dwellMinutes, walkLeg, misplacedStops, DAY_MIN_MINUTES } from '../src/lib/itinerary.mjs';
import { findProseViolations } from '../src/lib/prose-guard.mjs';
import { itineraryTextHash } from './lib/itinerary-file.mjs';

// Mirrors the TRANSIT_FLAT_MIN / DAY_BUDGET_MIN constants in src/lib/itinerary.mjs
// (not exported from there, so kept in sync by hand). src/lib/itinerary.mjs is the
// source of truth — if those numbers change there, change them here too.
const TRANSIT_FLAT_MIN = 30;
const DAY_BUDGET_MIN = 600;
// Floor: a day that fills less than 4 hours isn't a "day plan" regardless of
// whether its numbers are internally consistent. Added 2026-07-28: a stale
// seoul-3-days.md totalled 90 minutes for a full day (every dwellMin was a
// pre-fix under-count) and nothing caught it, because the prose checks only
// compare prose against the file's OWN dwellMin, not against what the solver
// computes today. See DWELL-STALE/LEG-STALE below for the direct fix; this is
// the cheap independent sanity net.
// The check stays independent; the NUMBER is imported from itinerary.mjs
// (2026-08-12). It used to be declared here as a deliberate non-mirror, and
// the solver simply did not enforce it — so the solver kept emitting a
// 229-minute day that this line rejected every night for four days running.
// A floor nothing upstream is required to clear is a permanent failure, not a
// sanity net.

// Prose-leak patterns (clock times / prices / opening-hours language never
// belong in AI connective prose — the page renders those facts from data,
// never from written text) live in src/lib/prose-guard.mjs, shared with
// scripts/build-itineraries.mjs so the two can never drift apart.
function scanProseLeak(issues, file, field, text) {
  const t = String(text ?? '');
  if (!t) return;
  if (findProseViolations(t).length) {
    issues.push(`PROSE-LEAK: ${file} — ${field}`);
  }
}

// ── round 2 (2026-07-28): structural/factual-consistency checks ────────────
// These catch prose that CONTRADICTS the file's own YAML — no invented facts,
// just prose that no longer agrees with the numbers/structure sitting next to
// it. Built against a real fact-check pass; the defects that motivated each
// check are noted inline.

// --- 1. STOP-COUNT-CLAIM ----------------------------------------------------
// Real defect: bangkok-3-days.md FAQ said "each day is built around four
// stops" while the actual per-day stop counts were 4/3/3 — true for day one
// only, not "each day".
const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const NUM_TOKEN = `(?:${Object.keys(NUMBER_WORDS).join('|')}|\\d+)`;
const STOPS_CLAIM_RE = new RegExp(`\\b${NUM_TOKEN}[- ]stops?\\b`, 'gi');
const DAYS_CLAIM_RE = new RegExp(`\\b${NUM_TOKEN}[- ]days?\\b`, 'gi');

function parseNumberToken(tok) {
  if (/^\d+$/.test(tok)) return Number(tok);
  return NUMBER_WORDS[tok.toLowerCase()] ?? null;
}

// "The last two days", "over the next two days": part of the trip, not its
// length (12-25, four hand-read answers were refused for saying it).
const PART_OF_TRIP = /\b(?:first|last|next|other|final|remaining|following|middle|both|these|those)\s+$/i;
// "Give Angkor two days", in an answer or a day's intro: an advice about one
// place. The same count said of the trip is still a claim about the plan.
const WHOLE_TRIP = /^\s*(?:itinerary|plan|trip|route|course|stay|visit|in\b)/i;

// Scans title/description/quickAnswer/faq[].a/days[].intro for "N stops" or
// "N days" style claims and checks them against the file's own structure — a
// stops-claim must hold for EVERY day to count as true (a uniform claim), a
// days-claim is checked against d.days.
function checkStopCountClaims(file, d, issues) {
  const days = Array.isArray(d.itinerary) ? d.itinerary : [];
  const dayStopCounts = days.map((day) => (Array.isArray(day?.stops) ? day.stops.length : 0));
  const actualDays = Number(d.days) || days.length;

  const fields = [
    ['title', d.title],
    ['description', d.description],
    ['quickAnswer', d.quickAnswer],
    ...(d.faq || []).map((f, i) => [`faq[${i}].a`, f?.a]),
    ...days.map((day, i) => [`itinerary[${i}].intro`, day?.intro]),
  ];

  const seen = new Set();
  const flagOnce = (key, msg) => { if (!seen.has(key)) { seen.add(key); issues.push(msg); } };

  for (const [field, text] of fields) {
    const t = String(text ?? '');
    if (!t) continue;

    for (const m of t.matchAll(STOPS_CLAIM_RE)) {
      const numTok = /(?:\d+|[a-z]+)/i.exec(m[0])[0];
      const n = parseNumberToken(numTok);
      if (n == null || !dayStopCounts.length) continue;
      if (!dayStopCounts.every((c) => c === n)) {
        flagOnce(`stops:${field}:${m[0]}`, `STOP-COUNT-CLAIM: ${file} — ${field} claims "${m[0].trim()}" but per-day stop counts are [${dayStopCounts.join(', ')}]`);
      }
    }

    for (const m of t.matchAll(DAYS_CLAIM_RE)) {
      const numTok = /(?:\d+|[a-z]+)/i.exec(m[0])[0];
      const n = parseNumberToken(numTok);
      if (n == null) continue;
      if (n < actualDays) {
        if (PART_OF_TRIP.test(t.slice(0, m.index))) continue;
        if (/^(?:faq|itinerary)\[/.test(field) && !WHOLE_TRIP.test(t.slice(m.index + m[0].length))) continue;
      }
      if (n !== actualDays) {
        flagOnce(`days:${field}:${m[0]}`, `STOP-COUNT-CLAIM: ${file} — ${field} claims "${m[0].trim()}" but the itinerary has ${actualDays} day(s)`);
      }
    }
  }
}

// --- 2. DURATION-CONTRADICTION ---------------------------------------------
// Real defects: Chatuchak's why said "the several hours budgeted" for a
// 90-minute dwellMin; Cheonggyecheon's why said "hour-long" for a 120-minute
// dwellMin. Small local table — deliberately coarse, this is a contradiction
// check, not a duration parser (src/lib/itinerary.mjs's dwellMinutes() is the
// parser; this only needs to catch prose that flatly disagrees with a number).
function parseDurationClaim(text) {
  const t = String(text || '');
  let m;
  if ((m = /\bhour-long\b/i.exec(t))) return { phrase: m[0], minutes: 60 };
  if ((m = /\ba\s+couple\s+of\s+hours\b/i.exec(t))) return { phrase: m[0], minutes: 120 };
  if ((m = /\bseveral\s+hours\b/i.exec(t))) return { phrase: m[0], minutes: 210 }; // "several" ≥ 180; representative midpoint
  if ((m = /\bhalf(?:\s+a)?[- ]?day\b/i.exec(t))) return { phrase: m[0], minutes: 240 };
  if ((m = /\b(?:a\s+)?quick\s+(?:stop|visit)\b/i.exec(t))) return { phrase: m[0], minutes: 30 };
  if ((m = /\b(\d+(?:\.\d+)?)\s*hours?\b/i.exec(t))) return { phrase: m[0], minutes: Math.round(Number(m[1]) * 60) };
  if ((m = /\b(\d+)\s*-?\s*minutes?\b/i.exec(t))) return { phrase: m[0], minutes: Number(m[1]) };
  return null;
}

// "Differs by more than 50%" measured against the SMALLER of the two figures —
// an exact double (60 vs 120, 90 vs ~180 — both real defects above) reads as a
// 100% difference under this measure, so it's unambiguously caught rather than
// landing exactly on a 50%-of-the-larger-value boundary.
function relativeDurationDiff(claimedMin, dwellMin) {
  const lo = Math.min(claimedMin, dwellMin);
  if (lo <= 0) return Infinity;
  return Math.abs(claimedMin - dwellMin) / lo;
}

// "An 11-minute walk", "walk 14 minutes to", "ten minutes on foot": the way
// between two stops, not the visit. It was read as the visit's length, so a
// right sentence was refused; and nothing asked whether the walk was the one
// the plan has (12-25).
const WALK_NUMBERS = { ...NUMBER_WORDS, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20 };
const WALK_NUM = `(\\d+|${Object.keys(WALK_NUMBERS).join('|')})`;
const WALK_CLAIMS = [
  new RegExp(`\\b${WALK_NUM}[- ]minutes?(?:['’]s?)?[- ](?:easy |short |uphill |downhill )?(?:walk|stroll|climb)\\b`, 'gi'),
  new RegExp(`\\b(?:walk|stroll)(?:s|ed|ing)?\\s+(?:for\\s+|just\\s+|only\\s+|another\\s+|about\\s+|around\\s+|roughly\\s+)*${WALK_NUM}\\s+minutes?\\b`, 'gi'),
  new RegExp(`\\b${WALK_NUM}\\s+minutes?\\s+(?:away|on foot|by foot|downhill|uphill)\\b(?!\\s+(?:by|on|in)\\s+(?!foot\\b))`, 'gi'),
];
// "Twenty minutes away by train", "a 25-minute cable car ride": neither a walk nor the visit.
// "Twenty minutes in the museum" is the visit, so the vehicle has to be named.
const VEHICLE = '(?:bus|minibus|coach|train|metro|subway|underground|tube|tram|trolleybus|streetcar|light rail|monorail|funicular|cable car|gondola|taxi|cab|car|ride-?hail|grab|uber|tuk-?tuk|rickshaw|songthaew|motorbike|scooter|bike|bicycle|ferry|boat|water taxi|vaporetto|shuttle|mrt|mtr|bts|lrt|public transport|transit|rail|road)';
const RIDE_CLAIMS = [
  new RegExp(`\\b${WALK_NUM}[- ]minutes?(?:['’]s?)?\\s+(?:away\\s+)?(?:by|on|in)\\s+(?:an?\\s+|the\\s+)?(?:[\\w-]+\\s+)?${VEHICLE}\\b`, 'gi'),
  new RegExp(`\\b${WALK_NUM}[- ]minutes?(?:['’]s?)?[- ](?:[\\w-]+[- ]){0,2}(?:ride|drive|crossing|journey|flight)\\b`, 'gi'),
];
export function walkClaims(text) {
  const t = String(text || '');
  return WALK_CLAIMS.flatMap((re) => [...t.matchAll(re)]).map((m) => ({
    phrase: m[0],
    minutes: /^\d+$/.test(m[1]) ? Number(m[1]) : WALK_NUMBERS[m[1].toLowerCase()],
    // "About 15 minutes" may stand for 13 or 17.
    loose: /\b(?:about|around|roughly|nearly|almost|some)\s+(?:an?\s+)?$/i.test(t.slice(0, m.index)) || /\b(?:about|around|roughly)\b/i.test(m[0]),
  }));
}
const withoutWalks = (text) => [...WALK_CLAIMS, ...RIDE_CLAIMS].reduce((t, re) => t.replace(re, ' '), String(text || ''));

/** The minutes on foot from stop i of a day to stop j, or null when part of the way is a ride. */
function walkBetween(stops, i, j) {
  let sum = 0;
  for (let k = i; k < j; k++) {
    const leg = stops[k]?.walkToNext;
    if (!leg || leg.transit || leg.minutes == null) return null;
    sum += Number(leg.minutes);
  }
  return sum;
}

const plainName = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’‘]/g, "'").replace(/\s*\([^)]*\)/g, '').replace(/^the\s+/, '').trim();
/** The names a stop goes by: the start of its guide's title and the venue's own name. */
const namesOf = (post) => [...new Set([String(post?.data?.title ?? '').split(/[:：]/)[0], post?.data?.place?.name].map(plainName))].filter((n) => n.length >= 5);

/**
 * Every walk a text states against the legs of its day. `at` is the stop a reason belongs to
 * (null for a whole day's text): its own walks are the one in and the one out. A sentence that
 * names two stops speaks of the way between those two, so "five minutes from the cathedral"
 * may not pass because some other leg takes five. Sums count only for stops further apart, or
 * where the sentence says it adds up.
 */
function checkWalkClaims(file, where, text, days, at, postsById, issues) {
  for (const sentence of String(text || '').split(/(?<=[.!?])\s+/)) {
    const claims = walkClaims(sentence);
    if (!claims.length) continue;
    const said = plainName(sentence);
    const together = /\b(?:in total|altogether|all told|combined|in all|together)\b/i.test(sentence);
    const allowed = new Set();
    const namedOn = days.map((stops) => stops.flatMap((s, i) => (i === at || namesOf(postsById?.get(s?.slug)).some((n) => said.includes(n)) ? [i] : [])));
    // An answer about the whole trip that names two stops of one day speaks of that day only,
    // unless it states more walks than the names we know can account for ("eight minutes from
    // the Citadel to Sultan Hassan and three from Khan el-Khalili to Al-Azhar Mosque").
    const theirs = namedOn.reduce((sum, n) => sum + Math.max(0, n.length - 1), 0) >= claims.length;
    for (const [di, stops] of days.entries()) {
      const named = namedOn[di];
      if (theirs && named.length < 2) continue;
      const pairs = named.length >= 2 ? named.flatMap((i, k) => named.slice(k + 1).map((j) => [i, j]))
        : stops.flatMap((_, i) => (i ? [[i - 1, i]] : [])).filter(([i, j]) => at == null || i === at || j === at);
      if (together) stops.forEach((_, i) => { for (let j = i + 1; j < stops.length; j++) pairs.push([i, j]); });
      for (const [i, j] of pairs) { const m = walkBetween(stops, i, j); if (m != null) allowed.add(m); }
    }
    for (const c of claims) {
      const slack = c.loose ? Math.max(3, c.minutes * 0.2) : 1;
      if ([...allowed].some((m) => Math.abs(m - c.minutes) <= slack)) continue;
      issues.push(`WALK-CONTRADICTION: ${file} — ${where} says "${c.phrase}" but the walks there are [${[...allowed].join(', ') || 'none'}] minutes`);
    }
  }
}

function checkDurationContradiction(file, di, s, issues) {
  const claim = parseDurationClaim(withoutWalks(s?.why));
  if (!claim) return;
  const dwell = Number(s?.dwellMin);
  if (!Number.isFinite(dwell) || dwell <= 0) return;
  if (relativeDurationDiff(claim.minutes, dwell) > 0.5) {
    issues.push(`DURATION-CONTRADICTION: ${file} — day ${di + 1} stop "${s.slug}" why says "${claim.phrase}" (~${claim.minutes} min) but dwellMin is ${dwell}`);
  }
}

// --- 3 & 4. AREA-CLAIM-UNSUPPORTED / UNIVERSAL-AREA-CLAIM -------------------
// Real defects: tokyo day 1 named an area a stop (Ise Sueyoshi, near
// Roppongi/Omotesando) wasn't actually in; bangkok day 3 claimed to "stay" in
// Sukhumvit/Ekkamai while one stop (Saladaeng, at Silom/Rama IV) was attested
// in neither. Shared candidate-area extraction below is deliberately
// conservative — favors missing a real claim over flagging harmless prose
// (verified against all three real launch-city files while building this).
const AREA_SUFFIX_RE = /\b([A-Z][a-zA-Z]+-(?:dong|gu|ro|gil|cho|ku|jo|machi|ch[oō]me))\b/g;
const AREA_AND_LIST_RE = /\b([A-Z][a-zA-Z]{2,})\s+and\s+([A-Z][a-zA-Z]{2,})(?:'s)?\s+(?:neighbou?rhoods?|districts?|areas?|side)\b/gi;
const AREA_SLASH_PAIR_RE = /\b([A-Z][a-zA-Z]{2,})\/([A-Z][a-zA-Z]{2,})(?:\/([A-Z][a-zA-Z]{2,}))?\b/g;

function splitSentences(text) {
  return String(text || '').split(/(?<=[.!?])\s+/).filter(Boolean);
}

// Strips wrapping punctuation and a trailing possessive but KEEPS internal
// hyphens and accented letters — a plain [^A-Za-z] strip mangles real place
// names ("Usadan-ro" -> "Usadanro", "Sensō-ji" -> "Sensji"), which produced
// garbage candidates that could never match anything (a false positive, not a
// real defect). \p{L} is any Unicode letter, so "ō" survives.
function cleanCapWord(raw) {
  let w = String(raw || '').replace(/^[^\p{L}]+/u, '').replace(/[^\p{L}]+$/u, '');
  w = w.replace(/['’]s$/iu, '').replace(/[^\p{L}]+$/u, '');
  return w;
}
const CAP_WORD_RE = /^[A-Z][\p{L}-]+$/u;

function extractAreaCandidates(label, intro) {
  const candidates = new Set();
  const combined = `${label || ''}. ${intro || ''}`;

  for (const m of combined.matchAll(AREA_SUFFIX_RE)) candidates.add(m[1]);
  for (const m of combined.matchAll(AREA_AND_LIST_RE)) { candidates.add(m[1]); candidates.add(m[2]); }
  for (const m of combined.matchAll(AREA_SLASH_PAIR_RE)) {
    candidates.add(m[1]); candidates.add(m[2]);
    if (m[3]) candidates.add(m[3]);
  }

  // Multi-word capitalized phrases (2+ consecutive Capitalized Words), skipping
  // each sentence's first word — that word is almost always "Day"/"This"/"The"/
  // "It's"/a label's opening flourish word, not a place reference.
  for (const sentence of splitSentences(combined)) {
    const words = sentence.split(/\s+/);
    for (let i = 1; i < words.length; i++) {
      const w = cleanCapWord(words[i]);
      if (!CAP_WORD_RE.test(w)) continue;
      const phrase = [w];
      let j = i + 1;
      while (j < words.length) {
        const w2 = cleanCapWord(words[j]);
        if (CAP_WORD_RE.test(w2)) { phrase.push(w2); j++; } else break;
      }
      if (phrase.length >= 2) candidates.add(phrase.join(' '));
    }
  }

  return candidates;
}

function filterAreaCandidates(candidates, city, country, stopTitles) {
  const out = new Set();
  const cityWords = new Set(String(city || '').toLowerCase().split(/\s+/).filter(Boolean));
  const countryWords = new Set(String(country || '').toLowerCase().split(/\s+/).filter(Boolean));
  for (const term of candidates) {
    if (!term) continue;
    if (term === city || term === country) continue;
    // A phrase like "Sensō-ji Tokyo" is really just "Sensō-ji, in Tokyo" —
    // drop the city/country word rather than treat the whole phrase as an
    // unattested area claim.
    const words = term.toLowerCase().split(/\s+/);
    if (words.some((w) => cityWords.has(w) || countryWords.has(w))) continue;
    if (stopTitles.some((t) => t.toLowerCase().includes(term.toLowerCase()))) continue;
    out.add(term);
  }
  return out;
}

// The venue's OWN account of its area — address is the hard fact, but a
// post's description/quickAnswer/body are all real, human-legible prose about
// that venue too (e.g. "sit together in Bangkok's Old City near the Chao
// Phraya River" lives in a post's `description` frontmatter field, not its
// markdown body — checking body alone missed it and produced a false
// AREA-CLAIM-UNSUPPORTED on real content).
function attestationText(post) {
  if (!post) return '';
  const d = post.data || {};
  const addr = d.place?.address || '';
  const desc = d.description || '';
  const qa = d.quickAnswer || '';
  const body = post.body || '';
  return `${addr} ${desc} ${qa} ${body}`;
}

// Exact phrase match first; for a genuine multi-word phrase, fall back to "any
// significant (4+ char) word of the phrase appears" — a decorative label like
// "Yoyogi Nights" shouldn't need the literal string "Yoyogi Nights" to appear
// in a post's address to count as supported, just "Yoyogi" somewhere.
function isAttested(term, texts) {
  if (texts.some((t) => t.includes(term))) return true;
  const words = term.split(/\s+/).filter((w) => w.length >= 4);
  if (words.length > 1) return words.some((w) => texts.some((t) => t.includes(w)));
  return false;
}

const UNIVERSAL_AREA_PATTERNS = [
  /\ball (?:in|around|within)\b/i,
  /\bstays? (?:in|inside|east of|west of|north of|south of)\b/i,
  /\bentirely in\b/i,
  /\bthroughout\b/i,
];

// Small connector words a universal-claim phrase commonly has between it and
// the area name ("stays entirely in THE Harborview district").
const UNIVERSAL_CONNECTOR_WORDS = new Set(['the', 'in', 'within', 'around', 'near']);

// check3's general candidate extraction deliberately ignores lone single
// capitalized words (too noisy generally — see extractAreaCandidates). But
// right after a UNIVERSAL claim phrase, a single word IS a high-confidence
// area name ("stays entirely in Harborview") — position, not capitalization
// alone, is the signal here, so this extraction is scoped to check 4 only.
function extractUniversalAreaTerms(text) {
  const terms = new Set();
  for (const pattern of UNIVERSAL_AREA_PATTERNS) {
    const re = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g');
    for (const m of text.matchAll(re)) {
      const rest = text.slice(m.index + m[0].length);
      const clause = rest.split(/[.!?]/)[0] || '';
      for (const raw of clause.trim().split(/\s+/)) {
        const w = cleanCapWord(raw);
        if (CAP_WORD_RE.test(w)) { terms.add(w); continue; }
        if (UNIVERSAL_CONNECTOR_WORDS.has(raw.toLowerCase().replace(/[^a-z]/g, ''))) continue;
        break; // first non-connector, non-capitalized word ends the area-name run
      }
    }
  }
  return terms;
}

function checkAreaClaims(file, day, di, postsById, city, country, issues) {
  const stops = Array.isArray(day?.stops) ? day.stops : [];
  const stopPosts = stops.map((s) => ({ slug: s?.slug, post: postsById.get(s?.slug) }));
  const stopTitles = stopPosts.map(({ post }) => post?.data?.title || '').filter(Boolean);
  const candidates = filterAreaCandidates(extractAreaCandidates(day?.label, day?.intro), city, country, stopTitles);

  const resolvedStops = stopPosts.filter(({ post }) => post);
  if (!resolvedStops.length) return; // nothing to check attestation against

  // 3. AREA-CLAIM-UNSUPPORTED — at least ONE stop of the day must attest each candidate.
  if (candidates.size) {
    const allTexts = resolvedStops.map(({ post }) => attestationText(post));
    for (const term of candidates) {
      if (!isAttested(term, allTexts)) {
        issues.push(`AREA-CLAIM-UNSUPPORTED: ${file} — day ${di + 1} names "${term}" but no stop of that day attests it`);
      }
    }
  }

  // 4. UNIVERSAL-AREA-CLAIM — if the day claims to stay entirely within these
  // area(s), EVERY stop (not just one) must attest at least one of them.
  const text = `${day?.label || ''}. ${day?.intro || ''}`;
  if (!UNIVERSAL_AREA_PATTERNS.some((re) => re.test(text))) return;
  const terms = filterAreaCandidates(new Set([...candidates, ...extractUniversalAreaTerms(text)]), city, country, stopTitles);
  if (!terms.size) return;
  for (const { slug, post } of resolvedStops) {
    const stopText = attestationText(post);
    if (![...terms].some((term) => isAttested(term, [stopText]))) {
      issues.push(`UNIVERSAL-AREA-CLAIM: ${file} — day ${di + 1} claims to stay within ${[...terms].join('/')} but stop "${slug}" isn't attested there`);
    }
  }
}

// --- 5. SLOT-TIME-CONFLICT --------------------------------------------------
// Real defects: tokyo's Ise Sueyoshi ("Evening dinner service is the standard
// time slot") was slotted lunch; bangkok's Somsak (bar-club energy, "after
// 9pm") was slotted afternoon.
//
// src/lib/itinerary.mjs DOES export a preferredSlot(post) helper (added for the
// solver's own R2 day-planning heuristic), and the brief for this check said to
// import and reuse it rather than write a second copy. It was tried first here
// — but it matches on the BARE words "evening"/"dinner"/"night" anywhere in a
// post's body, which is right for a soft planning nudge (worst case: a slightly
// suboptimal running order) but wrong for a hard CI gate. Tested against the
// three real launch-city files, it false-positived on the majority of stops —
// e.g. seoul-gwangjang-market's guide recommends going in the MORNING
// specifically to beat "the evening wave of tour groups", which preferredSlot
// reads as an evening-preference signal because it only checks for the word
// "evening", not what the sentence around it says. That's the opposite of
// this check's job (a hard, low-false-positive contradiction gate), so this
// check uses its own narrower patterns instead — the ones actually specified
// for this check (dinner/evening EXCLUSIVITY language, "after Npm", "bar-club"
// energy — not just any mention of an evening activity).
// NOTE on "after Npm": the brief for this check specified /\bafter \d{1,2}
// ?pm\b/i as a fourth evening-only signal (from bangkok-somsak's "bar-club
// energy, especially after 9pm"). Tried as specified — it also matched
// seoul-ikseon-dong ("the bar scene picks up after 7pm on weekend nights",
// describing one evening aspect of a mixed day/night neighbourhood the
// itinerary correctly visits at lunch) and seoul-cheonggyecheon ("joggers use
// the lower path at dawn and after 9pm" — a BOTH-ends-of-day usage note, not
// an evening-only claim). Both are real posts, not fixtures, so this is a
// measured false-positive rate, not a hypothetical. For bangkok-somsak
// specifically the "bar-club" pattern below already fires on the same
// sentence, so dropping "after Npm" loses no real detection from the
// documented defects while removing two confirmed false positives.
const EVENING_ONLY_PATTERNS = [
  /\bdinner\s*(?:only|service is the standard)\b/i,
  /\bevening[- ]only\b/i,
  /\bbar[- ]club\b/i,
];
const MORNING_ONLY_PATTERNS = [
  /\bbreakfast[- ]only\b/i,
  /\bbrunch[- ]only\b/i,
  /\bmorning[- ]only\b/i,
];

function slotSignal(post) {
  const text = `${post?.data?.title || ''} ${post?.body || ''}`;
  if (EVENING_ONLY_PATTERNS.some((re) => re.test(text))) return 'evening';
  if (MORNING_ONLY_PATTERNS.some((re) => re.test(text))) return 'morning';
  return null;
}

function checkSlotTimeConflict(file, di, s, post, issues) {
  if (!post) return;
  const signal = slotSignal(post);
  if (signal === 'evening' && s.slot !== 'evening') {
    issues.push(`SLOT-TIME-CONFLICT: ${file} — day ${di + 1} stop "${s.slug}" reads as evening-only but is slotted "${s.slot}"`);
  } else if (signal === 'morning' && s.slot === 'evening') {
    issues.push(`SLOT-TIME-CONFLICT: ${file} — day ${di + 1} stop "${s.slug}" reads as breakfast/brunch-only but is slotted "evening"`);
  }
}

// --- 5b. STOP-MISPLACED -----------------------------------------------------
// The part of the day is advice, and the solver's own rules say when it is bad advice: the
// door is shut when the plan arrives, the place has nothing to offer at that hour, the
// evening follows straight on lunch, or an earlier part of the day comes after a later one.
// 43 of 412 stops were labelled with a part of the day in which they are shut (2026-12-24),
// and every check here passed them. Asked of the solver, so there is one copy of the rules.
function checkMisplaced(file, di, stops, postsById, issues) {
  const plan = stops.map((s) => ({ post: postsById?.get(s?.slug), slot: s?.slot }));
  if (!plan.length || plan.some((s) => !s.post)) return; // MISSING-POST has said it
  const wrong = new Set(misplacedStops(plan));
  plan.forEach(({ post, slot }, i) => {
    if (wrong.has(post.id)) issues.push(`STOP-MISPLACED: ${file} — day ${di + 1} stop "${stops[i].slug}" is planned for the ${slot}, a time that does not suit it or its hours — regenerate`);
  });
}

// "An attraction rated 4.7 by visitors, included as a stop on this route" stood where a
// reason belongs, on fifteen stops, because an empty reason is what the check looked for.
const EMPTY_REASON = /\bincluded as a stop on this route\b|^A recommended [\w-]+ stop on this route|^An?\s+[\w-]+\s+(?:rated\s+[\d.]+\s+by\s+visitors|on\s+the\s+way)\.?$/i;

// --- 6. TRANSIT-MINUTES-PRESENT --------------------------------------------
// The solver sets walkToNext.minutes to null for a transit leg (src/lib/
// itinerary.mjs walkLeg() — "we never estimate actual transit times"). Any
// non-null minutes on a transit leg is a regression reintroducing a walking-
// pace estimate for a subway/ferry hop we can't stand behind.
function checkTransitMinutes(file, di, s, issues) {
  const leg = s?.walkToNext;
  if (leg && leg.transit === true && leg.minutes !== null && leg.minutes !== undefined) {
    issues.push(`TRANSIT-MINUTES-PRESENT: ${file} — day ${di + 1} stop "${s.slug}" walkToNext is transit but minutes=${leg.minutes} (should be null)`);
  }
}

// --- 7. DWELL-STALE / 8. LEG-STALE ------------------------------------------
// dwellMin and walkToNext are a CACHE of what src/lib/itinerary.mjs's solver
// computes from the source posts — never an independent source of truth. If
// the solver's dwellMinutes()/walkLeg() logic changes (as it did — a
// dwellMinutes fix corrected Gyeongbokgung from a wrongly-parsed 30 min to a
// real 150 min) but a file was generated before that fix, its cached numbers
// go stale and NOTHING else in this file would ever notice — every other
// check here compares prose/structure against the file's OWN numbers, never
// against what the solver would say today. Real defect (2026-07-28):
// seoul-3-days.md day 3 totalled 90 minutes of sightseeing for a full day
// because every dwellMin was still the pre-fix under-count, and this
// validator reported "clean". dwellMinutes()/walkLeg() are imported directly
// from src/lib/itinerary.mjs — never reimplemented here — so there is
// exactly one copy of that math.
const KM_TOLERANCE = 0.1; // float noise only; the values are otherwise deterministic given identical lat/lng

function checkDwellStale(file, di, s, post, issues) {
  if (!post) return;
  const fresh = dwellMinutes(post);
  const cached = Number(s?.dwellMin);
  if (fresh !== cached) {
    issues.push(`DWELL-STALE: ${file} — day ${di + 1} stop "${s.slug}" dwellMin is ${cached} but the source post computes ${fresh} today — regenerate`);
  }
}

// `post` is the current stop's resolved post; `nextPost` is the following
// stop's (undefined for the last stop of a day, where walkToNext is null).
function checkLegStale(file, di, s, post, nextPost, issues) {
  const leg = s?.walkToNext;
  if (!leg || !post || !nextPost) return; // a null leg on the last stop of a day is a shape, not a staleness question
  const fresh = walkLeg(post, nextPost);
  const kmStale = Math.abs(Number(leg.km) - fresh.km) > KM_TOLERANCE;
  const legMinutesNull = leg.minutes === null || leg.minutes === undefined;
  const freshMinutesNull = fresh.minutes === null;
  const minutesStale = legMinutesNull !== freshMinutesNull || (!freshMinutesNull && Number(leg.minutes) !== fresh.minutes);
  const transitStale = Boolean(leg.transit) !== Boolean(fresh.transit);
  if (kmStale || minutesStale || transitStale) {
    issues.push(`LEG-STALE: ${file} — day ${di + 1} stop "${s.slug}" walkToNext is km=${leg.km}/minutes=${leg.minutes}/transit=${leg.transit} but the source posts compute km=${fresh.km}/minutes=${fresh.minutes}/transit=${fresh.transit} today — regenerate`);
  }
}

// --- 9/10. RAIN-SWAP-IS-STOP / RAIN-SWAP-DUPLICATE --------------------------
// The solver now enforces both of these (a rain swap is a genuinely UNUSED
// venue, and each day's swap is distinct city-wide) — the validator checks
// them too so a regression in that logic can't silently ship a rain swap
// that IS the day's own stop, or the same swap venue repeated across days.
function checkRainSwap(file, di, day, allStopSlugs, seenRainSwaps, issues) {
  const rainSlug = day?.rainSwapSlug;
  if (!rainSlug) return;
  if (allStopSlugs.has(rainSlug)) {
    issues.push(`RAIN-SWAP-IS-STOP: ${file} — day ${di + 1} rainSwapSlug "${rainSlug}" is also a stop slug in this itinerary`);
  }
  if (seenRainSwaps.has(rainSlug)) {
    issues.push(`RAIN-SWAP-DUPLICATE: ${file} — day ${di + 1} rainSwapSlug "${rainSlug}" repeats a rain swap already used on an earlier day`);
  }
  seenRainSwaps.add(rainSlug);
}

export async function walkMd(dir, rel = '') {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) { out.push(...(await walkMd(p, `${rel}${e.name}/`))); continue; }
    if (e.name.endsWith('.md')) out.push({ path: p, rel: `${rel}${e.name}` });
  }
  return out;
}

// Returns {data, body} — body is needed by the area-attestation and
// slot-conflict checks (post prose, not just frontmatter facts).
export async function readPost(path) {
  const raw = await readFile(path, 'utf8');
  const end = raw.indexOf('\n---', 3);
  if (end === -1) return null;
  let data;
  try {
    data = yaml.load(raw.slice(4, end));
  } catch {
    return null;
  }
  if (!data) return null;
  return { data, body: raw.slice(end + 4).trim() };
}

// Kept for callers that only want the frontmatter (itinerary/i18n files never
// need a body, only posts do).
export async function readFrontmatter(path) {
  const parsed = await readPost(path);
  return parsed ? parsed.data : null;
}

// Loads every post under `dir` into {id, data, body} triples.
export async function loadPostsFrom(dir) {
  const out = [];
  for (const { path, rel } of await walkMd(dir)) {
    const parsed = await readPost(path);
    if (!parsed) continue;
    out.push({ id: rel.replace(/\.md$/, ''), data: parsed.data, body: parsed.body });
  }
  return out;
}

// ── THE core check — pure, no IO. Validates one itinerary's already-parsed
// frontmatter object against a posts index. This is the single implementation
// every caller (CLI sweep below, and build-itineraries.mjs pre-rename gate)
// goes through — there is no second copy of these rules anywhere else.
// `postsById` maps post id -> {id, data, body}. ──────────────────────────────
export function validateItineraryData(file, data, postsById) {
  const issues = [];
  const d = data || {};
  const isDraftItinerary = d.draft === true;
  // Taken down by the nightly run because a place is gone: that place is why, not a fault.
  const parked = isDraftItinerary && d.parked === true;

  scanProseLeak(issues, file, 'title', d.title);
  scanProseLeak(issues, file, 'description', d.description);
  scanProseLeak(issues, file, 'quickAnswer', d.quickAnswer);
  (d.faq || []).forEach((f, i) => {
    scanProseLeak(issues, file, `faq[${i}].q`, f?.q);
    scanProseLeak(issues, file, `faq[${i}].a`, f?.a);
  });

  checkStopCountClaims(file, d, issues);
  const stopsByDay = (Array.isArray(d.itinerary) ? d.itinerary : []).map((day) => (Array.isArray(day?.stops) ? day.stops : []));
  for (const [field, text] of [['description', d.description], ['quickAnswer', d.quickAnswer], ...(d.faq || []).map((f, i) => [`faq[${i}].a`, f?.a])]) checkWalkClaims(file, field, text, stopsByDay, null, postsById, issues);
  stopsByDay.forEach((stops, di) => checkWalkClaims(file, `itinerary[${di}].intro`, d.itinerary[di]?.intro, [stops], null, postsById, issues));

  const days = Array.isArray(d.itinerary) ? d.itinerary : [];
  const seenSlugs = new Set();
  const dupSlugs = new Set();
  const allStopSlugs = new Set(days.flatMap((day) => (Array.isArray(day?.stops) ? day.stops : []).map((s) => s?.slug).filter(Boolean)));
  const seenRainSwaps = new Set();

  days.forEach((day, di) => {
    if (!String(day?.label ?? '').trim()) issues.push(`EMPTY-LABEL: ${file} — day ${di + 1}`);
    if (!String(day?.intro ?? '').trim()) issues.push(`EMPTY-INTRO: ${file} — day ${di + 1}`);
    scanProseLeak(issues, file, `itinerary[${di}].label`, day?.label);
    scanProseLeak(issues, file, `itinerary[${di}].intro`, day?.intro);

    checkRainSwap(file, di, day, allStopSlugs, seenRainSwaps, issues);
    if (postsById) checkAreaClaims(file, day, di, postsById, d.city, d.country, issues);

    const stops = Array.isArray(day?.stops) ? day.stops : [];
    if (stops.length < 3 || stops.length > 5) {
      issues.push(`DAY-STOP-COUNT: ${file} — day ${di + 1} has ${stops.length} stop(s) (need 3-5)`);
    }

    let dayTotalMin = 0;

    stops.forEach((s, si) => {
      const slug = s?.slug;
      if (!slug) { issues.push(`MISSING-SLUG: ${file} — day ${di + 1} stop ${si + 1}`); return; }

      if (seenSlugs.has(slug)) dupSlugs.add(slug);
      seenSlugs.add(slug);

      const post = postsById ? postsById.get(slug) : null;
      if (!post) {
        if (!parked) issues.push(`MISSING-POST: ${file} — stop slug "${slug}" has no matching post`);
      } else {
        const pd = post.data || {};
        // A PARKED itinerary (draft) is already off the site, so a stop that is
        // also unpublished is the expected state, not a defect — build-itineraries
        // parks a city's plan precisely when quarantine takes one of its stops
        // (2026-08-03). Reporting it kept the run red with nothing to fix.
        if (pd.draft && !isDraftItinerary) issues.push(`DRAFT-POST: ${file} — stop slug "${slug}" resolves to a draft post`);
        const pl = pd.place || {};
        if (typeof pl.lat !== 'number' || typeof pl.lng !== 'number') {
          issues.push(`MISSING-COORDS: ${file} — stop slug "${slug}" has no numeric place.lat/lng`);
        }
        if (!parked && String(pl.businessStatus || '').startsWith('CLOSED')) {
          issues.push(`CLOSED-VENUE: ${file} — stop slug "${slug}" businessStatus is "${pl.businessStatus}"`);
        }
        if (s.slot === 'lunch' && pd.category !== 'restaurant') {
          issues.push(`LUNCH-NOT-RESTAURANT: ${file} — stop slug "${slug}" (day ${di + 1}) is category "${pd.category}", not restaurant`);
        }
        checkSlotTimeConflict(file, di, s, post, issues);
        checkDwellStale(file, di, s, post, issues);
        const nextSlug = stops[si + 1]?.slug;
        const nextPost = nextSlug ? postsById?.get(nextSlug) : null;
        checkLegStale(file, di, s, post, nextPost, issues);
      }

      const why = String(s?.why ?? '').trim();
      if (!why || EMPTY_REASON.test(why)) issues.push(`EMPTY-WHY: ${file} — day ${di + 1} stop "${slug}"${why ? ' only says that it is a stop' : ''}`);
      scanProseLeak(issues, file, `itinerary[${di}].stops[${si}].why`, s?.why);
      checkDurationContradiction(file, di, s, issues);
      checkWalkClaims(file, `day ${di + 1} stop "${slug}" why`, s?.why, [stops], si, postsById, issues);
      checkTransitMinutes(file, di, s, issues);

      dayTotalMin += Number(s?.dwellMin) || 0;
      const leg = s?.walkToNext;
      if (leg) {
        dayTotalMin += leg.transit ? TRANSIT_FLAT_MIN : (Number(leg.minutes) || 0);
        if (leg.transit === false && Number(leg.km) > 2) {
          issues.push(`WALK-TOO-FAR: ${file} — day ${di + 1} stop "${slug}" walkToNext.km=${leg.km} but transit=false (>2km)`);
        }
      }
    });

    if (!isDraftItinerary) checkMisplaced(file, di, stops, postsById, issues);

    if (dayTotalMin > DAY_BUDGET_MIN) {
      issues.push(`DAY-BUDGET-EXCEEDED: ${file} — day ${di + 1} totals ${dayTotalMin} min (budget ${DAY_BUDGET_MIN})`);
    }
    if (dayTotalMin < DAY_MIN_MINUTES) {
      issues.push(`DAY-TOTAL-TOO-SHORT: ${file} — day ${di + 1} totals ${dayTotalMin} min (floor ${DAY_MIN_MINUTES})`);
    }
  });

  for (const slug of dupSlugs) issues.push(`DUPLICATE-SLUG: ${file} — "${slug}" appears more than once across the itinerary`);

  return issues;
}

// Same single-implementation treatment for a translation file — validated
// against its source itinerary's stopsHash plus its own prose-sanity/leak rules.
export function validateI18nEntry(file, data, itById) {
  const issues = [];
  const d = data || {};
  const source = d.slug ? itById.get(d.slug) : null;

  if (!source) {
    issues.push(`ORPHAN-TRANSLATION: ${file} — no source itinerary "${d.slug}"`);
  } else if (d.sourceHash !== source.stopsHash && source.draft !== true) {
    // A PARKED itinerary (draft: true — too few qualifying stops at the moment)
    // is off the site, and translate-itineraries.mjs deliberately skips drafts,
    // so its translations sit at whatever hash they had when it was parked.
    // That is not a defect: publish.yml runs build-itineraries BEFORE
    // translate-itineraries, so the night the city re-qualifies and the page
    // goes live, its translations are regenerated in the same run. Flagging it
    // meant Seoul and Bangkok sent four identical warnings every single night
    // about pages no reader can reach (2026-08-05).
    issues.push(`STALE-TRANSLATION: ${file}`);
  } else if (d.sourceText && d.sourceText !== itineraryTextHash(source) && source.draft !== true) {
    issues.push(`STALE-TRANSLATION: ${file} — the English was written again on the same plan`);
  }

  scanProseLeak(issues, file, 'title', d.title);
  scanProseLeak(issues, file, 'description', d.description);
  scanProseLeak(issues, file, 'quickAnswer', d.quickAnswer);
  (d.faq || []).forEach((f, i) => {
    scanProseLeak(issues, file, `faq[${i}].q`, f?.q);
    scanProseLeak(issues, file, `faq[${i}].a`, f?.a);
  });
  (d.days || []).forEach((day, i) => {
    if (!String(day?.label ?? '').trim()) issues.push(`EMPTY-LABEL: ${file} — days[${i}]`);
    if (!String(day?.intro ?? '').trim()) issues.push(`EMPTY-INTRO: ${file} — days[${i}]`);
    scanProseLeak(issues, file, `days[${i}].label`, day?.label);
    scanProseLeak(issues, file, `days[${i}].intro`, day?.intro);
  });
  for (const [slug, why] of Object.entries(d.whys || {})) {
    if (!String(why ?? '').trim()) issues.push(`EMPTY-WHY: ${file} — whys[${slug}]`);
    scanProseLeak(issues, file, `whys[${slug}]`, why);
  }
  for (const [slug, why] of Object.entries(d.rainWhys || {})) scanProseLeak(issues, file, `rainWhys[${slug}]`, why);

  return issues;
}

// ── file-based entry point for scripts/build-itineraries.mjs ───────────────
// Validates a SINGLE itinerary file (typically a not-yet-renamed temp file) and
// returns its issues array (empty = clean). Pass `posts` (an already-loaded
// {id, data, body}[] array, e.g. the city's posts the caller has in memory) to
// avoid re-reading every post off disk; otherwise posts are loaded from
// `postsDir` (defaults to the real src/content/posts/). `label` overrides the
// file label used in issue strings — useful because a temp path looks like
// "seoul-3-days.md.tmp-1234-5678" and the caller usually wants the clean name.
export async function validateItineraryFile(filePath, { posts, postsDir, label } = {}) {
  const postsList = posts || await loadPostsFrom(postsDir || fileURLToPath(new URL('../src/content/posts/', import.meta.url)));
  const postsById = new Map(postsList.map((p) => [p.id, p]));
  const parsed = await readPost(filePath);
  const fileLabel = label || basename(filePath);
  if (!parsed) return [`PARSE-ERROR: could not parse frontmatter in ${fileLabel}`];
  return validateItineraryData(fileLabel, parsed.data, postsById);
}

// ── CLI ──────────────────────────────────────────────────────────────────
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

async function main() {
  const fixtureArg = process.argv.find((a) => a.startsWith('--fixture='));
  const FIXTURE_DIR = fixtureArg ? fixtureArg.slice('--fixture='.length) : null;
  const ROOT = FIXTURE_DIR
    ? resolve(process.cwd(), FIXTURE_DIR)
    : fileURLToPath(new URL('../src/content/', import.meta.url));

  const postsList = await loadPostsFrom(join(ROOT, 'posts'));
  const postsById = new Map(postsList.map((p) => [p.id, p]));

  const issues = [];

  const itineraries = [];
  for (const { path, rel } of await walkMd(join(ROOT, 'itineraries'))) {
    const parsed = await readPost(path);
    if (!parsed) { issues.push(`PARSE-ERROR: could not parse frontmatter in itineraries/${rel}`); continue; }
    itineraries.push({ id: rel.replace(/\.md$/, ''), file: `itineraries/${rel}`, data: parsed.data });
  }
  for (const it of itineraries) issues.push(...validateItineraryData(it.file, it.data, postsById));

  const i18nEntries = [];
  for (const { path, rel } of await walkMd(join(ROOT, 'itineraries-i18n'))) {
    const parsed = await readPost(path);
    if (!parsed) { issues.push(`PARSE-ERROR: could not parse frontmatter in itineraries-i18n/${rel}`); continue; }
    i18nEntries.push({ file: `itineraries-i18n/${rel}`, data: parsed.data });
  }
  const itById = new Map(itineraries.map((it) => [it.id, it.data]));
  for (const entry of i18nEntries) issues.push(...validateI18nEntry(entry.file, entry.data, itById));

  if (issues.length) {
    console.log(`❌ ${issues.length} itinerary issue(s) across ${itineraries.length} itinerary file(s) + ${i18nEntries.length} translation file(s):\n`);
    for (const i of issues) console.log(`  • ${i}`);
    process.exit(1);
  }
  if (itineraries.length === 0) {
    console.log('✓ no itinerary files found — nothing to validate yet.');
  } else {
    console.log(`✓ ${itineraries.length} itinerary file(s) + ${i18nEntries.length} translation file(s) clean.`);
  }
}

if (isMain) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
