#!/usr/bin/env node
// GEOCODE PLACELESS POSTS — attaches a real `place:` block (Google Places
// verified) to posts that were generated "placeless" (neighborhood/venue
// guides with no place.id, so no lat/lng and no itinerary-page join). Every
// attach is confidence-gated so a same-named venue in the WRONG city (e.g.
// "Oxomoco" exists in both Tokyo and Brooklyn) can never get attached.
//
// Facts-only rule: every field written into `place:` comes verbatim from the
// Places API response. We never invent an id, address, or coordinate.
//
//   node scripts/geocode-placeless.mjs --dry-run             # plan only, no API call
//   node scripts/geocode-placeless.mjs --dry-run --region=Seoul
//   node scripts/geocode-placeless.mjs --region=Seoul --limit=5
//   node scripts/geocode-placeless.mjs                        # all placeless posts, all regions
//   node scripts/geocode-placeless.mjs --lookup --limit=60    # write down what Google knows
//       (open, closed, moved, address, hours, site) in data/logs/placeless-lookup.json
//       and change no post. A venue already looked up is not asked again; --slugs=a,b
//       names them. 2026-12-27: 178 public café and restaurant guides had no place.id,
//       so nothing ever re-checked them, and two had been closed since September.
import './lib/env.mjs'; // MUST be first — loads .env before places.mjs reads the API key
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import yaml from 'js-yaml';
import matter from 'gray-matter';
import { searchPlaces } from './lib/places.mjs';
import { SEARCH_DAILY_CAP, claimSearch, recordSearch } from './lib/places-budget.mjs';
import { haversineKm } from '../src/lib/itinerary.mjs';

const POSTS_DIR = fileURLToPath(new URL('../src/content/posts/', import.meta.url));

const CITY_RADIUS_KM = 40;

// ── CLI args ─────────────────────────────────────────────────────────────
const argv = process.argv.slice(2);
export const DRY_RUN = argv.includes('--dry-run');
export const REGION = (argv.find((a) => a.startsWith('--region=')) || '').split('=')[1] || null;
const limitRaw = (argv.find((a) => a.startsWith('--limit=')) || '').split('=')[1];
export const LIMIT = limitRaw ? Number(limitRaw) : Infinity;
const LOOKUP = argv.includes('--lookup');
const SLUGS = new Set(((argv.find((a) => a.startsWith('--slugs=')) || '').split('=')[1] || '').split(/[,\s]+/).filter(Boolean));
const LOOKUP_FILE = fileURLToPath(new URL('../data/logs/placeless-lookup.json', import.meta.url));
// Text Searches a lookup leaves for the day's publish run, which has used at most 10
// since the cut to five posts a day (55 once in November).
const LEFT_FOR_PUBLISH = 25;

// ── pure helpers (unit-tested in geocode-placeless.test.mjs) ───────────────

// Trim a title down to whatever's left after removing wrapping quote chars.
export function stripQuotes(s) {
  return String(s || '').trim().replace(/^['"“”‘’]+|['"“”‘’]+$/g, '').trim();
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// "Ikseon-Dong in Seoul" + "Seoul" → "Ikseon-Dong"
// "CAFE 3 STRIPES SEOUL" + "Seoul" → "CAFE 3 STRIPES SEOUL" (no trailing " in {region}" to strip)
export function titleMainPart(title, region) {
  let t = stripQuotes(title);
  if (region) {
    const r = escapeRegExp(String(region).trim());
    // "{Venue}: {Region} Travel Guide" — generate.mjs's standard venue-post
    // title. Stripped before the "in {Region}" form because the two never
    // co-occur and this one carries a colon the other pattern won't match.
    t = t.replace(new RegExp(`:\\s*${r}\\s+travel\\s+guide$`, 'i'), '').trim();
    t = t.replace(new RegExp(`\\s+in\\s+${r}$`, 'i'), '').trim();
  }
  return stripQuotes(t);
}

export function buildQuery(title, region) {
  return `${titleMainPart(title, region)} ${region}`.trim();
}

const STOPWORDS = new Set(['in', 'the', 'a', 'of', 'and', 'cafe', 'cafes', 'restaurant', 'street', 'market']);

// lowercase, hyphen/space-insensitive, punctuation stripped.
function normTokens(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/-/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

// lowercase, NFKD-fold diacritics away, strip EVERY non-alphanumeric
// (spaces, hyphens, apostrophes, parens, ...) — used for the separator/
// spacing-variant substring check below, e.g. "Euljiro" vs "Eulji-ro" or
// "Saladaeng" vs "Sala Daeng Road" should read as the same string.
function foldAlnum(text) {
  return String(text || '')
    .normalize('NFKD')
    .replace(/\p{Mn}/gu, '') // strip combining diacritical marks left behind by NFKD (Unicode "Mark, nonspacing")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

// Below this length on the SHORTER (post-fold) side, a token-boundary
// substring match is still too likely to be a coincidence — don't use it.
// (Round 3: raised from 5 to 8 after "Villa" ⊂ "Villaggio Italian
// Restaurant" false-accepted at 5.)
const MIN_SUBSTRING_LEN = 8;

// A leftover token right after the matched run that looks like a numeric
// sub-unit qualifier ("5-ga", "3rd", "No. 3", "#12", ...) means the result
// is a more SPECIFIC (and possibly wrong-coordinate) sub-block of the named
// place, not the place itself — e.g. "Euljiro" must not match "Eulji-ro
// 5-ga" (a specific numbered block of a long street). A plain trailing word
// like "Road"/"Street"/"Village" is not a sub-unit and stays allowed.
const SUBUNIT_RE = /^(\d|no\.?\d|#\d)/i;

// lowercase + NFKD-fold diacritics away; used to build the token-run
// prefixes of a name without collapsing them into one string (each token
// stays separately identifiable so we can find the leftover after a match).
function foldedTokensOf(text) {
  return String(text || '')
    .normalize('NFKD')
    .replace(/\p{Mn}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

// The longer name's tokens, folded, plus every "leading run" concatenation
// of them: for "Sala Daeng Road" → tokens ["sala","daeng","road"], runs
// ["sala", "saladaeng", "saladaengroad"]. A run is, by construction, always
// a true prefix of the fully-folded string AND aligned to a token boundary
// — this is what makes it safe against mid-word matches like "The Alley"
// inside "The Alleyway Café" (no run of the latter ever equals "thealley").
function leadingRunFolds(text) {
  const tokens = foldedTokensOf(text);
  const runs = [];
  let acc = '';
  for (const t of tokens) {
    acc += t;
    runs.push(acc);
  }
  return { tokens, runs };
}

// Gate (b): PASS if either —
//  1. ≥50% of the significant tokens of titleMainPart appear in the result's
//     displayName, OR displayName's tokens are a subset of the title's; OR
//  2. after folding both sides to bare lowercase alphanumerics (diacritics
//     stripped, every separator removed) the two strings are EXACTLY equal
//     — a pure separator/spacing/diacritic variant of the identical name
//     ("Euljiro" / "Eulji-ro", "Émile" / "Emile"). No length minimum here:
//     an exact match isn't a substring coincidence, so there's nothing to
//     guard against; or
//  3. the SHORTER folded side (≥ MIN_SUBSTRING_LEN chars) equals one of the
//     LONGER side's leading token-run folds — i.e. the shorter name is a
//     token-boundary-anchored PREFIX of the longer one, never a mid-word
//     fragment — AND the longer side's next token after that match isn't a
//     numeric sub-unit qualifier. This is what accepts "Saladaeng" inside
//     "Sala Daeng Road" while still rejecting "The Alley" inside "The
//     Alleyway Café" (no token boundary lines up) and "Euljiro" inside
//     "Eulji-ro 5-ga" (the leftover "5" is a sub-unit, a different, more
//     specific place than the one meant).
export function nameGatePass(tmp, region, displayName) {
  const regionTokens = new Set(normTokens(region));
  const titleTokens = normTokens(tmp).filter((t) => !STOPWORDS.has(t) && !regionTokens.has(t));
  const nameTokens = normTokens(displayName);
  if (!titleTokens.length || !nameTokens.length) return false;
  const nameTokenSet = new Set(nameTokens);
  const hits = titleTokens.filter((t) => nameTokenSet.has(t)).length;
  const overlapRatio = hits / titleTokens.length;
  const titleTokenSet = new Set(titleTokens);
  const subsetOk = nameTokens.every((t) => titleTokenSet.has(t) || STOPWORDS.has(t) || regionTokens.has(t));
  if (overlapRatio >= 0.5 || subsetOk) return true;

  const foldedTitle = foldAlnum(tmp);
  const foldedName = foldAlnum(displayName);
  if (!foldedTitle || !foldedName) return false;

  if (foldedTitle === foldedName) return true;

  const titleIsShorter = foldedTitle.length <= foldedName.length;
  const shorter = titleIsShorter ? foldedTitle : foldedName;
  const longerOriginal = titleIsShorter ? displayName : tmp;
  if (shorter.length < MIN_SUBSTRING_LEN) return false;

  const { tokens, runs } = leadingRunFolds(longerOriginal);
  const matchIdx = runs.indexOf(shorter);
  if (matchIdx === -1) return false;

  const leftover = tokens[matchIdx + 1];
  if (leftover && SUBUNIT_RE.test(leftover)) return false;

  return true;
}

// Gate (c): if businessStatus is present it must not be a CLOSED_* value.
export function businessStatusOk(status) {
  if (!status) return true;
  return !/^CLOSED/i.test(status);
}

// Full confidence gate — all three checks must pass, in spec order (a)(b)(c).
// centroid is { lat, lng } | null (null ⇒ address-match only for gate a).
export function evaluateGate({ titleMainPart: tmp, region, result, centroid }) {
  const addr = String(result?.address || '');
  const addressHasRegion = region ? addr.toLowerCase().includes(String(region).toLowerCase()) : false;
  let km = null;
  if (!addressHasRegion && centroid && typeof result?.lat === 'number' && typeof result?.lng === 'number') {
    km = haversineKm(centroid.lat, centroid.lng, result.lat, result.lng);
  }
  const withinRadius = km != null && km < CITY_RADIUS_KM;
  if (!addressHasRegion && !withinRadius) {
    const detail = !centroid
      ? 'no centroid available for this region (address-only match required)'
      : km != null
        ? `${Math.round(km)}km from centroid (>${CITY_RADIUS_KM}km)`
        : 'result has no usable coordinates';
    return { pass: false, reason: `city mismatch — address "${result?.address || '?'}" doesn't mention "${region}" and ${detail}` };
  }
  if (!nameGatePass(tmp, region, result?.name)) {
    return { pass: false, reason: `name mismatch — "${tmp}" vs result name "${result?.name}"` };
  }
  if (!businessStatusOk(result?.businessStatus)) {
    return { pass: false, reason: `closed (businessStatus=${result.businessStatus})` };
  }
  return { pass: true, reason: 'ok' };
}

export function computeCentroid(coords) {
  if (!coords || !coords.length) return null;
  const lat = coords.reduce((s, c) => s + c.lat, 0) / coords.length;
  const lng = coords.reduce((s, c) => s + c.lng, 0) / coords.length;
  return { lat, lng };
}

// region → { lat, lng } | null, computed from every OTHER post in that
// region that already carries place.lat/lng (non-draft only).
export function buildCentroids(posts) {
  const byRegion = new Map();
  for (const p of posts) {
    if (p.fm.draft) continue;
    const pl = p.fm.place;
    const region = p.fm.region;
    if (!region || !pl || typeof pl.lat !== 'number' || typeof pl.lng !== 'number') continue;
    if (!byRegion.has(region)) byRegion.set(region, []);
    byRegion.get(region).push({ lat: pl.lat, lng: pl.lng });
  }
  const centroids = new Map();
  for (const [region, coords] of byRegion) centroids.set(region, computeCentroid(coords));
  return centroids;
}

// A block with no `id` counts as placeless. The id is the key every later job
// re-queries Google with (backfill-place-details, refresh, the itinerary join),
// so a block without one is a dead end no other script can repair — and it can
// hold seeded, never-verified values (seoul-gwangjang-market shipped with
// 'googleMapsUrl: ...?cid=example', a link that resolves to nothing).
export function isTarget(fm) {
  return Boolean(fm) && !fm.place?.id && !fm.draft && fm.category !== 'event';
}

// Every field Places itself returns. On a re-verify these are REPLACED wholesale
// from the API response — never merged with what was in the file — so a stale or
// seeded value can't survive. A field absent from the response is absent from
// the block, rather than falling back to the old value.
const VERIFIED_KEYS = new Set([
  'id', 'name', 'address', 'rating', 'userRatingsTotal', 'googleMapsUrl', 'businessStatus', 'lat', 'lng',
]);

// Normalized places.mjs result → the exact `place:` block shape used
// elsewhere in the repo (see e.g. los-angeles-griffith-observatory.md).
//
// `existing` is the block already in the post, passed only when re-verifying an
// id-less one. Anything in it that Places does NOT return is carried over: the
// `busyness` object comes from BestTime.app (paid, keyed by its own venueId),
// and phone/openingHours come from a separate Details call — dropping them here
// would delete data this script has no way to rebuild.
export function buildPlaceBlock(result, existing = null) {
  const place = { id: result.id, name: result.name, address: result.address };
  if (result.rating != null) place.rating = result.rating;
  if (result.userRatingsTotal != null) place.userRatingsTotal = result.userRatingsTotal;
  place.googleMapsUrl = result.googleMapsUrl;
  if (result.businessStatus) place.businessStatus = result.businessStatus;
  place.lat = result.lat;
  place.lng = result.lng;
  for (const [k, v] of Object.entries(existing ?? {})) {
    if (!VERIFIED_KEYS.has(k)) place[k] = v;
  }
  return place;
}

// Insert `place` right after `gallery` (or `heroImage` if there's no
// gallery key) to match the field order generate.mjs already writes.
// Falls back to appending at the end. Every other key/value is untouched.
// Re-verifying an id-less post means `fm` ALREADY has a place key. Copying it
// through the loop would overwrite the freshly built block with the stale one
// (object keys are unique, last write wins), so the old key is skipped and the
// new block takes its slot in the original key order.
export function insertPlaceIntoFrontmatter(fm, place) {
  const keys = Object.keys(fm);
  const afterKey = keys.includes('gallery') ? 'gallery' : keys.includes('heroImage') ? 'heroImage' : null;
  const out = {};
  let inserted = false;
  for (const k of keys) {
    if (k === 'place') {
      if (!inserted) {
        out.place = place; // keep the block where the post already had it
        inserted = true;
      }
      continue;
    }
    out[k] = fm[k];
    if (afterKey && k === afterKey && !inserted) {
      out.place = place;
      inserted = true;
    }
  }
  if (!inserted) out.place = place;
  return out;
}

// ── file IO ──────────────────────────────────────────────────────────────

export async function loadPosts(dir = POSTS_DIR) {
  const files = (await readdir(dir)).filter((f) => f.endsWith('.md'));
  const out = [];
  for (const file of files) {
    const filePath = join(dir, file);
    const raw = await readFile(filePath, 'utf8');
    let parsed;
    try {
      parsed = matter(raw);
    } catch {
      continue; // unparsable frontmatter — not our problem to fix here
    }
    if (!parsed.data) continue;
    out.push({ file, filePath, fm: parsed.data, body: parsed.content, raw });
  }
  return out;
}

// Re-serializes the WHOLE frontmatter object via yaml.dump — the same
// convention already used by backfill-photos-alt.mjs, discover-events.mjs,
// build-itineraries.mjs et al. This is NOT a surgical splice of just the
// `place:` block; every frontmatter key gets re-emitted (key order is
// preserved via insertPlaceIntoFrontmatter, and values round-trip through
// js-yaml load→dump). `body` (prose/images) is passed through byte-for-byte.
//
// yaml.dump always emits '\n'. Posts in this repo are CRLF (~2/3) or LF
// depending on how they were originally written, and a straight concat of
// LF frontmatter + a CRLF body produces a mixed-line-ending file (the exact
// hazard scripts/backfill-place-details.mjs already guards against). Detect
// the SOURCE file's line ending from `sourceRaw` (defaults to `body` when
// not given) and normalize the ENTIRE output — frontmatter and body — to it.
export async function writePostFile(filePath, fm, body, sourceRaw = body) {
  const nl = String(sourceRaw).includes('\r\n') ? '\r\n' : '\n';
  let out = `---\n${yaml.dump(fm, { lineWidth: -1, noRefs: true, sortKeys: false })}---\n${body}`;
  if (nl === '\r\n') {
    // Normalize every line ending to CRLF without ever doubling up on lines
    // that already came in as CRLF (from the untouched body).
    out = out.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n');
  } else {
    // Source is LF-only — strip any stray \r so the whole file stays LF.
    out = out.replace(/\r\n/g, '\n');
  }
  await writeFile(filePath, out, 'utf8');
}

const slugOf = (p) => p.file.replace(/\.md$/, '');

/**
 * Which guides a run touches. Naming slugs narrows an attach run too: without it every
 * id-less guide is "re-verified", and some hold the owner's own hours and address on purpose.
 */
export function pickTargets(posts, { slugs = new Set(), region = null, limit = Infinity } = {}) {
  return posts
    .filter((p) => isTarget(p.fm) && (!slugs.size || slugs.has(slugOf(p))))
    .filter((p) => !region || String(p.fm.region || '').toLowerCase() === region.toLowerCase())
    .slice(0, limit);
}

/** The lookup's list: the same, less what is answered already. */
export function lookupTargets(posts, { seen = {}, limit = Infinity, ...rest } = {}) {
  return pickTargets(posts, rest).filter((p) => !seen[slugOf(p)]).slice(0, limit);
}

async function lookup(allPosts, centroids) {
  let seen = {};
  try { seen = JSON.parse(await readFile(LOOKUP_FILE, 'utf8')); } catch { /* the first run */ }
  const { spentToday } = await claimSearch('other');
  const room = Math.max(0, SEARCH_DAILY_CAP - spentToday - LEFT_FOR_PUBLISH);
  const targets = lookupTargets(allPosts, { slugs: SLUGS, region: REGION, seen, limit: Math.min(LIMIT, room) });
  let asked = 0;
  const tally = {};
  for (const t of targets) {
    const region = t.fm.region;
    const tmp = titleMainPart(t.fm.title, region);
    const query = buildQuery(t.fm.title, region);
    let results;
    asked++;
    try {
      results = await searchPlaces(query, { max: 3, fields: 'lookup' });
    } catch (e) {
      console.log(`SKIPPED (search error: ${String(e.message).slice(0, 160)}): ${t.file}`);
      if (/\b429\b|RESOURCE_EXHAUSTED/.test(e.message)) break; // the day is spent
      continue;
    }
    const rows = results.map(({ photos, editorialSummary, ...r }) => ({
      ...r, gate: evaluateGate({ titleMainPart: tmp, region, result: r, centroid: centroids.get(region) || null }).reason,
    }));
    seen[slugOf(t)] = { at: new Date().toISOString().slice(0, 10), query, results: rows };
    const word = rows[0] ? (rows[0].gate === 'ok' ? 'ok' : rows[0].gate.split(/ [—(]/)[0]) : 'nothing found';
    tally[word] = (tally[word] || 0) + 1;
    console.log(`${word}: ${t.file} ← ${rows[0]?.name ?? '-'} · ${rows[0]?.businessStatus ?? '-'} · ${rows[0]?.rating ?? '-'}`);
  }
  await recordSearch('other', asked);
  await writeFile(LOOKUP_FILE, JSON.stringify(seen, null, 1) + '\n', 'utf8');
  console.log(`\nGEOCODE RESULT: looked up ${asked} (${Object.entries(tally).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}), ${Object.keys(seen).length} on file, room was ${room}`);
}

// ── main ─────────────────────────────────────────────────────────────────

async function main() {
  const allPosts = await loadPosts();
  const centroids = buildCentroids(allPosts);
  if (LOOKUP) return lookup(allPosts, centroids);

  const targets = pickTargets(allPosts, { slugs: SLUGS, region: REGION, limit: LIMIT });

  if (DRY_RUN) {
    console.log(
      `DRY RUN — ${targets.length} placeless target(s)${REGION ? ` in ${REGION}` : ' across all regions'} (no API calls):\n`
    );
    for (const t of targets) {
      const query = buildQuery(t.fm.title, t.fm.region);
      const centroidNote = centroids.has(t.fm.region) ? '' : ' [no centroid — address-match only]';
      console.log(`  · ${t.file} — title="${t.fm.title}" region=${t.fm.region} query="${query}"${centroidNote}`);
    }
    console.log(
      `\nGEOCODE RESULT: attached 0, skipped 0 of ${targets.length} (dry-run — no API calls made)`
    );
    return;
  }

  let attached = 0;
  let skipped = 0;
  for (const t of targets) {
    const region = t.fm.region;
    const tmp = titleMainPart(t.fm.title, region);
    const query = buildQuery(t.fm.title, region);

    let results;
    try {
      results = await searchPlaces(query, { max: 1 });
    } catch (e) {
      console.log(`SKIPPED (search error: ${e.message}): ${t.file}`);
      skipped++;
      continue;
    }
    const result = results?.[0];
    if (!result) {
      console.log(`SKIPPED (no search results for "${query}"): ${t.file}`);
      skipped++;
      continue;
    }

    const centroid = centroids.get(region) || null;
    const gate = evaluateGate({ titleMainPart: tmp, region, result, centroid });
    if (!gate.pass) {
      console.log(`SKIPPED (${gate.reason}): ${t.file}`);
      skipped++;
      continue;
    }

    const existing = t.fm.place ?? null;
    const place = buildPlaceBlock(result, existing);
    const nextFm = insertPlaceIntoFrontmatter(t.fm, place);
    await writePostFile(t.filePath, nextFm, t.body, t.raw);
    // Distinguish the two cases in the committed log, since a re-verify
    // REPLACES values that were already on the page (and a human reviews
    // every run of this workflow).
    const carried = existing ? Object.keys(existing).filter((k) => !VERIFIED_KEYS.has(k)) : [];
    console.log(
      existing
        ? `RE-VERIFIED (id-less block replaced${carried.length ? `, kept ${carried.join('/')}` : ''}): ${t.file} ← ${result.name}`
        : `ATTACHED: ${t.file} ← ${result.name}`
    );
    attached++;
  }

  console.log(`\nGEOCODE RESULT: attached ${attached}, skipped ${skipped} of ${targets.length}`);
}

const isMain = (() => {
  try {
    return import.meta.url === pathToFileURL(process.argv[1]).href;
  } catch {
    return false;
  }
})();
if (isMain) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
