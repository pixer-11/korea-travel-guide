// Content-integrity gate. Run AFTER a publish/discover step: it scans every post
// for the failure modes we've hit before and prints a report. Exit code 1 if any
// issue is found, so the workflow can fire a Telegram warning (the post is already
// committed — this makes a problem loud instead of silently living on the site).
//
//   node scripts/validate-content.mjs
//
// STRUCTURE (2026-08-04): the per-post rules live in the exported, pure
// postProblems() so scripts/validate-content.test.mjs can exercise them without
// a repo full of markdown. Everything that needs to compare posts AGAINST EACH
// OTHER (duplicates, twin events) or read other files (essentials, wall thumbs,
// the refresh cursor) stays in main(). The split exists because this file is the
// most-used checker on the site and had no tests at all: a false positive here
// quarantines a perfectly good post, and nothing would have caught it.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { unsplashNum } from './lib/images.mjs';
import { imageIdentity } from './lib/hero-url.mjs';
import { offTopicToken } from './lib/offtopic.mjs';
import { topicKey, FILLER } from './lib/topic-key.mjs';
import { liveTwinOf, noteLive, twinDecided } from './lib/live-twin.mjs';
import { readFrontmatter } from './lib/frontmatter-edit.mjs';
import { shownEscape } from './lib/stray-asterisks.mjs';
import { modelRemark, fieldNameIn, fieldNameShown } from './lib/model-remark.mjs';
import { CONNECTOR_HEAD, lostApostrophe } from './lib/titles.mjs';
import { CURRENCY_WORDS_AFTER_ADJECTIVE, CURRENCY_WORDS_ALONE, CURRENCY_ADJECTIVES, CODED_AMOUNT_PATTERN, AMOUNT_DIGITS, SYMBOL_AFTER_DIGITS } from './lib/money-claim.mjs';
import { eventKey, isEventTwin } from './lib/event-twin.mjs';
import { identityRejection } from './lib/photo-verdict.mjs';
import { clampBusynessHours } from '../src/lib/hours.mjs';
// Counts CJK by character, so a spaceless Japanese paragraph is measurable too.
import { words as paraWords } from '../src/lib/paragraphs.mjs';
import { endsInAbbreviation } from '../src/lib/sentence-boundary.mjs';
import { FUTURE_PROMISE, FABRICATED_AVAILABILITY, ADVICE_IMPERATIVE, VENUE_UNCONFIRMED, NAMED_DIRECTIONS } from '../src/lib/ended-event-claims.mjs';
import { upcomingPastTense } from './lib/invented-outcomes.mjs';
import { weekdayMismatches } from './lib/weekday-date.mjs';
import { ratingClaimProblems } from './lib/prose-rating-sync.mjs';
import { hasBodyDisclosure } from './lib/body-disclosure.mjs';
import { isWrongEve } from './lib/new-years-eve.mjs';
import { spellingTwins } from './lib/region-spelling.mjs';
import { rotationDays, ROTATION_WARN_DAYS } from './lib/refresh-order.mjs';
import { SHARES as PLACES_SHARES } from './lib/places-budget.mjs';
import { LEFTOVER } from './lib/region-intro-prose.mjs';

const DIR = fileURLToPath(new URL('../src/content/posts/', import.meta.url));

// Files the gate could not read at all. Kept separate from `issues` because
// these are not a post's problem — they are a reason the site will not build.
export const parseFailures = [];

// A frontmatter date → 'YYYY-MM-DD', whether YAML gave us a quoted string or a
// parsed Date object (unquoted dates; toISOString is safe — YAML timestamps
// without a time are read as UTC midnight).
const isoDay = (v) => (v ? (v instanceof Date ? v.toISOString() : String(v)).slice(0, 10) : '');

// Non-Latin scripts (Arabic/CJK/Thai/Japanese/Hangul/…) in a title mean Google's
// bilingual place name leaked into the English H1 — generate.mjs strips it now, so
// this catches any that slip through (or old posts).
const NON_LATIN = /[؀-ۿ一-鿿฀-๿぀-ヿ가-힯ༀ-࿿]/;

// The meta description is the page's SERP copy. clip()'s old word-trim fallback
// shipped 414 posts ending mid-clause ("…and best experienced", "…with") before
// the 2026-08-01 repair — a healthy description ends a sentence (terminal
// punctuation, optionally inside a closing quote/paren) with balanced parens.
const DESC_TERMINAL = /[.!?…](['"”’)\]]*)?$/;
const parensBalanced = (s) => (s.match(/[(（]/g) || []).length === (s.match(/[)）]/g) || []).length;

// Tool-call markup spilled into a frontmatter field. ipoh-han-chin-pet-soo
// shipped with its ENTIRE body inside quickAnswer as
// "…</quickAnswer>\n<parameter name=\"body\">You almost walk past it…" — the
// article rendered inside the quick-answer box, the real body was empty, and
// every Korean re-translation of it failed. audit-translations guards the
// translated copies; nothing guarded the English source until this.
const EN_SPILL = /<\/?(description|quickAnswer|title|body|faq|parameter|function_calls|invoke)\b|<parameter\s+name=/i;

// Business-type words are stripped before comparing photo credits to place names,
// because that is exactly how wrong-venue photos hid: "Dallas Pizza" and
// "California Pizza Kitchen" share "pizza", "Sansan Bistro" and "Sugar Bistro"
// share "bistro".
const GENERIC = new Set([
  'the', 'cafe', 'café', 'coffee', 'restaurant', 'bar', 'bistro', 'pizza', 'house',
  'shop', 'store', 'hotel', 'market', 'street', 'food', 'temple', 'museum', 'park',
  'garden', 'palace', 'tower', 'beach', 'thai', 'korean', 'japanese', 'chinese',
  'italian', 'indian', 'grill', 'kitchen', 'bakery', 'lounge', 'club', 'center',
  'centre', 'hall', 'gallery', 'tour', 'tours',
]);
const flat = (v) =>
  String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9가-힣]/g, '');
const words = (v) =>
  (String(v || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-z0-9가-힣]{3,}/g) || [])
    .filter((w) => !GENERIC.has(w));

// Price claims the prose states as fact. Kept narrow on purpose: a bare number
// ("open until 6") is not a price, and a currency symbol next to digits or a
// named-currency amount is unambiguous in every locale the site publishes in.
const PRICE_FREE = /\b(free (entry|admission|to enter|of charge)|admission is free|no (entry|admission) fee|entry is free)\b/i;
// Symbols and currency words, case-insensitive. The list follows the countries
// the site actually publishes: the UAE, India, China and Turkey guides were
// invisible to this rule, so an AED/₹/元/₺ figure could age forever without
// being flagged (found 2026-08-06) — the check was off in exactly the places
// where a stated price is least likely to hold.
const PRICE_SYMBOL = /(?:₩|\$|US\$|€|£|¥|฿|RM|₱|₫|₹|₺|₾|₮|₸|៛|Rp|S\$|HK\$|NT\$|A\$|C\$|元|圓)\s?\d[\d,.]*/i;
const PRICE_WORD = new RegExp(String.raw`\b${AMOUNT_DIGITS}\s?(?:(?:${CURRENCY_ADJECTIVES.join('|')})\s+(?:${CURRENCY_WORDS_AFTER_ADJECTIVE.join('|')})|${CURRENCY_WORDS_ALONE.join('|')})\b|${SYMBOL_AFTER_DIGITS}`, 'i');
// ISO codes are matched CASE-SENSITIVELY on purpose: "TRY" is also the English
// verb, and /i would flag "try 2 dishes" as a price claim in every food guide
// on the site. Both orders occur in the corpus ("AED 50" and "50 AED").
// The code list lives in lib/money-claim.mjs, shared with the other two checks.
const PRICE_ISO = new RegExp(CODED_AMOUNT_PATTERN);
// First matching claim, in the order the rules are declared. Exported shape is
// a string or undefined so the caller can quote what it found.
const priceClaim = (body) =>
  (PRICE_FREE.exec(body) || PRICE_SYMBOL.exec(body) || PRICE_WORD.exec(body) || PRICE_ISO.exec(body) || [])[0];
const STALE_PRICE_DAYS = 365;

// "Newly opened" is a claim with a shelf life, and it had none: live posts tell
// the reader a venue "opened in 2025" or is "brand new", with nothing to retire
// the wording. A place that opened two years ago is not new, and the sentence
// quietly turns false while every other check still reports the post healthy.
// Same shape as STALE-PRICE-CLAIM.
const NEW_CLAIM = /\b(?:newly|recently|just) opened\b|\bopened (?:in|its doors in) (?:19|20)\d{2}\b|\bbrand[- ]new\b|\bnewly (?:built|renovated|refurbished)\b|\bopened last (?:year|month)\b/i;
const STALE_NEW_DAYS = 365;
const daysBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 864e5);

/**
 * Read one post file's raw text into the shape every rule below expects.
 * Exported so tests can build a post the same way the real run does.
 * Returns null for anything unparseable or drafted (not on the site).
 */
export function parsePost(f, t) {
  // Parse the YAML frontmatter properly — a regex can't read a `credit: >-` folded
  // scalar or a quoted URL reliably, which produced empty urls → a phantom
  // "DUPLICATE image ×N" (all the empties collapsing to one key).
  let fm;
  try {
    fm = yaml.load(t.slice(4, t.indexOf('\n---', 3)));
  } catch (e) {
    // Swallowing this was how a duplicated `draft:` key reached the build on
    // 2026-08-31: the gate skipped the file, called the corpus clean, and the
    // site stopped building 40 minutes later with the fix still undelivered.
    // A file the build cannot read is the loudest finding here, not a quiet one.
    parseFailures.push(`UNPARSEABLE FRONTMATTER: ${f} — ${String(e.message).split('\n')[0].slice(0, 120)}`);
    return null;
  }
  if (!fm) {
    parseFailures.push(`EMPTY FRONTMATTER: ${f} — the file has no readable frontmatter block`);
    return null;
  }
  if (fm.draft) return null; // unpublished (e.g. quarantined awaiting a real photo) — not on the site
  return {
    f,
    region: fm.region || '',
    category: fm.category || '',
    title: fm.title || '',
    url: (fm.heroImage && fm.heroImage.url) || '',
    // Deliberately published without a hero — set only after every free source
    // came back empty for a week, or after the identity audit removed a photo
    // that turned out to be of somewhere else. Without reading it here the
    // photo rule below fires on posts whose missing photo was the correct
    // outcome, which is what happened the first time it was stripped.
    photoless: fm.photoless === true,
    credit: (fm.heroImage && fm.heroImage.credit) || '',
    license: (fm.heroImage && fm.heroImage.license) || '',
    placeId: (fm.place && fm.place.id) || '',
    placeName: (fm.place && fm.place.name) || '',
    country: fm.country || '',
    description: fm.description || '',
    quickAnswer: fm.quickAnswer || '',
    // Reader-visible, and serialised into FAQPage schema — so it needs the same
    // scrutiny as the body. It was not exposed here at all until 2026-08-05,
    // which is why the ended-event tense rule could never see it.
    faq: Array.isArray(fm.faq) ? fm.faq : [],
    eventStart: fm.eventStartDate || '',
    eventEnd: fm.eventEndDate || fm.eventStartDate || '',
    eventVenue: fm.eventVenue || '',
    gallery: (fm.gallery || []).map((g) => g && g.url).filter(Boolean),
    heroCredit: (fm.heroImage && fm.heroImage.credit) || '',
    rating: (fm.place && fm.place.rating) || 0,
    phone: (fm.place && fm.place.phone) || '',
    busyness: (fm.place && fm.place.busyness) || null,
    openingHours: (fm.place && fm.place.openingHours) || null,
    // Unquoted YAML dates arrive as Date OBJECTS; String() on those gives
    // "Tue Jul 21 2026 …", whose first 10 chars re-parse as the year 2001 —
    // which made 84 fresh posts look 25 years stale on this check's first run.
    pubDate: isoDay(fm.pubDate),
    updatedDate: isoDay(fm.updatedDate),
    body: bodyAfterFrontmatter(t),
  };
}

// Where parsePost's own body slice lives, factored out so the translation
// disclosure scan below (2026-09-07) can get the same body text without a
// second copy of this index arithmetic drifting from this one.
function bodyAfterFrontmatter(t) {
  return t.slice(t.indexOf(String.fromCharCode(10) + '---', 3) + 4);
}

/**
 * Every rule that judges ONE post on its own. Pure: same post in, same list out.
 * `today` is injectable so the ended-event rule is testable and can't quietly
 * change behaviour as the calendar moves.
 */
// A stub is worse than a wall of text: the reader bounces immediately and the
// page still carries the site's name into the results. Two live event guides
// were 50 and 298 characters for twelve days — dubai-def-leppard's whole body
// was "Def Leppard don't need". Both had been 4,300-character articles until a
// repair tool rewrote them down to nothing on 2026-08-05 and nothing noticed
// (the tool-side guard is preservesSubstance in fix-ended-event-tense.mjs; this
// is the catch-all for whichever tool does it next). The floor sits far below
// the shortest healthy guide on the site — 3,358 characters — so it only fires
// on a body that was truncated or never finished generating.
//
// Separate from postProblems() because the unit tests build one-sentence
// fixtures on purpose; a length floor is about real files, not fixtures.
export const STUB_BODY_FLOOR = 1500;
export function stubBodyProblems(posts) {
  const issues = [];
  for (const p of posts) {
    if (!p.body) continue;
    const t = p.body.trim();
    if (t.length >= STUB_BODY_FLOOR) continue;
    issues.push(`STUB-BODY: ${p.f} — ${t.length}-char article ("…${t.slice(-40).replace(/\s+/g, ' ')}")`);
  }
  return issues;
}

// Scaffolding the model was handed, shipped to the reader. bukhara-bolo-hauz-
// mosque opened with "Below is the markdown body of a published travel guide,
// …" — draft:false, on the live page and in the build output, until 2026-08-31.
// One post in 7,298 files across five languages, which is exactly how it
// survived: nothing was watching for it. Anchored to the body's first line, so
// "Below the mosque, a stepped tank…" and "Here is where most visitors turn
// back" stay clean.
// A repair pass that answered in the margin instead of editing. The ended-event
// rewrite left its own note inside a live FAQ answer — "…Central Jakarta. [This
// sentence should be deleted, as it contains only forward-looking guidance…]" —
// where it rendered on the page and in the FAQ rich result. TOOL-SPILL watched
// three fields and the FAQ was none of them (2026-09-01).
export const EDITOR_NOTE = /\[(?:this |the )?(?:sentence|paragraph|line|text|claim|statement)\b[^\]]{0,180}?(?:deleted|removed|omitted|rewritten)[^\]]{0,220}\]/i;

const PROMPT_LEAK = /^(?:Below is|Here is|Here's) the (?:markdown |full |complete )?(?:body|article|guide|text)\b|^(?:Sure|Certainly)[,!]\s|^As an AI\b/i;

export function postProblems(p, { today = new Date().toISOString().slice(0, 10), verdicts = {}, endedGraceDays = 0 } = {}) {
  const issues = [];

  if (p.body && PROMPT_LEAK.test(p.body.trimStart())) {
    issues.push(`PROMPT-LEAK: ${p.f} — body opens with model scaffolding ("${p.body.trimStart().slice(0, 60)}…")`);
  }

  if (p.region.includes('/')) issues.push(`SLASH in region "${p.region}" — breaks /regions route: ${p.f}`);
  // A placeholder region becomes a real REGION PAGE ("Multiple cities" shipped
  // as a hub titled "여러 도시" — La Vuelta, owner-caught 2026-08-09). The
  // discovery prompt now demands one real city; this is the machine-side guard.
  if (/^(multiple|various|several|nationwide|citywide|tba|tbd|unknown)\b/i.test(p.region.trim())) {
    issues.push(`PLACEHOLDER region "${p.region}" — anchor the event to its finish/start city: ${p.f}`);
  }
  const d = p.description.trim();
  // A clip that lands on an abbreviation dot ("…Jl. R.E. Martadinata No.") ends
  // in terminal punctuation with every bracket closed, so the two tests above
  // wave it through. It is the same fault — see src/lib/sentence-boundary.mjs.
  if (d && (!DESC_TERMINAL.test(d) || !parensBalanced(d) || endsInAbbreviation(d))) {
    issues.push(`TRUNCATED-DESCRIPTION: ${p.f} — ends "…${d.slice(-50)}"`);
  }
  for (const [field, v] of [['body', p.body], ['quickAnswer', p.quickAnswer], ['description', p.description],
    ['faq', Array.isArray(p.faq) ? p.faq.map((x) => `${x?.q ?? ''} ${x?.a ?? ''}`).join(' ') : '']]) {
    const m = String(v || '').match(EDITOR_NOTE);
    if (m) issues.push(`EDITOR-NOTE in ${field}: ${p.f} — the repair left its note where the edit belonged: "${m[0].slice(0, 90)}"`);
  }
  for (const [field, v] of [['description', p.description], ['quickAnswer', p.quickAnswer], ['title', p.title]]) {
    if (EN_SPILL.test(v)) issues.push(`TOOL-SPILL in ${field}: ${p.f} — "${v.match(EN_SPILL)[0]}"`);
  }
  // A venue guide with no photo is a weak page — a reader wants to see the
  // café. An EVENT guide is not: the reader searching "comiket 108" or
  // "def leppard dubai 2026" wants the date, the venue and the ticket link,
  // and those are all on the page. Enforcing a photo on events cost far more
  // than it protected: 132 posts (16.6% of the catalogue) sat unpublished
  // waiting for a performer photo no free source carries, and 68 of them were
  // within a day or two of automatic retirement — while events were the
  // site's best-performing content in Search Console (top page by
  // impressions, positions 3-8, CTR 25-100% on event queries). The rule that
  // matters is unchanged and absolute: a WRONG photo never ships. Shipping
  // none is, and always was, an acceptable outcome for an event
  // (2026-08-07 owner decision, delegated).
  //
  // A VENUE guide is still required to have one — a reader wants to see the
  // café, and every new post must arrive with a verified photo. The exception
  // is `photoless: true`, which the nightly patrol sets only after a week of
  // every free source returning nothing. That flag exists because the previous
  // answer to "no photo after a week" was to DELETE the post, and the deletion
  // of 92 such posts on 2026-07-26 took 39.9% of the site's impressions and
  // 42.9% of its clicks with it (measured against Search Console the following
  // week; average position fell 12 → 57 the next morning). A guide with no
  // hero still answers its question. A deleted guide answers nothing.
  const photoOptional = p.category === 'event' || p.photoless === true;
  if (!photoOptional && (!p.url || p.url.includes('placeholder'))) {
    issues.push(`PLACEHOLDER/no image [${p.category}]: ${p.f}`);
  } else if (photoOptional && p.url && p.url.includes('placeholder')) {
    // Photoless is allowed; wearing a placeholder as if it were a real picture
    // of the place is not.
    issues.push(`PLACEHOLDER/no image [${p.category}]: ${p.f}`);
  }
  if (NON_LATIN.test(p.title)) issues.push(`NON-LATIN script in title "${p.title.slice(0, 40)}…": ${p.f}`);
  if ((p.title.match(/\//g) || []).length >= 2) issues.push(`QUERY-LIKE title (multiple "/"): ${p.f}`);
  // "A Visitor's Guide" filler was stripped site-wide (backfill-titles.mjs) and
  // generate.mjs builds titles via lib/titles.mjs which never adds it — so ANY
  // occurrence means the title rule regressed. Also flag a city echoed twice
  // ("… Abu Dhabi: … in Abu Dhabi"), which the de-echo in makeTitle prevents.
  if (/:\s*A Visitor'?s Guide/i.test(p.title)) issues.push(`FILLER "A Visitor's Guide" in title (title-rule regression): ${p.f}`);
  // Catch a city echo that WE introduced in the suffix — i.e. the city appears in
  // both the name half (before ": ") and again in the suffix half. A city that's
  // repeated only inside the raw place name (e.g. "Gyukatsu Kyoto Katsugyu Kyoto")
  // is Google's data, not ours, so it's excluded.
  if (p.region && p.category !== 'event' && p.title.includes(': ')) {
    const reg = new RegExp(`\\b${p.region.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    const [head, ...rest] = p.title.split(': ');
    const tail = rest.join(': ');
    if (reg.test(head) && reg.test(tail)) issues.push(`CITY echoed in name + suffix ("${p.region}"): ${p.f}`);
  }

  // Obvious hero-image MISMATCHES: a keyword-collision Wikimedia file whose subject
  // is clearly unrelated to a venue. These are exactly the failures the 2026-07-24
  // image audit found (a restaurant showing a moth specimen / a dune-bashing car /
  // US-Navy admirals / a British-Museum statue / an antique print / a foreign
  // geograph shot). Flag every Wikimedia hero that hits the off-topic blocklist so
  // a new post with one gets caught at publish time instead of living on the site.
  // The article's own subject can excuse a token (cosplay on a Comiket page) — pass
  // title/place/region only, never the body, which name-drops far too much.
  if (p.url && p.license === 'wikimedia') {
    const hay = decodeURIComponent(p.url) + ' ' + p.credit;
    const subject = [p.title, p.placeName, p.region].filter(Boolean).join(' ');
    // A filename token this rule cannot place is a SUSPICION, and vision has
    // already answered the question for photos it judged. The Muséum de
    // Toulouse hero is "Grand_carré_MHNT.jpg" — MHNT is that museum's own
    // acronym (Muséum d'Histoire Naturelle de Toulouse), unknowable from
    // tokens, and the patrol had recorded MATCH: "interior with elephant and
    // pterosaur skeleton matches natural history museum". Reporting it anyway
    // trains the reader to skim a list whose whole value is that it is short.
    // Only a MATCH silences this; an unjudged photo still gets flagged.
    const seen = verdicts[`${p.f.replace(/\.md$/, '')}${String.fromCharCode(1)}${p.url}`];
    const cleared = seen && String(seen.verdict).toUpperCase() === 'MATCH';
    // An event guide with no photo of its own shows its CITY — the owner's
    // third tier (2026-09-11, fill-event-city-heroes.mjs), picked only when the
    // filename names the region. "British_Museum_Great_Court,_London" on a
    // London concert is that rule working, not a keyword collision (10-26).
    const fileOnly = decodeURIComponent(p.url).split('/').pop() || '';
    const cityTier = p.category === 'event' && p.region
      && new RegExp(`(^|[^a-z])${p.region.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '[ _-]')}([^a-z]|$)`).test(fileOnly.toLowerCase());
    if (!cleared && !cityTier && offTopicToken(hay, subject)) {
      const fileName = (decodeURIComponent(p.url).split('/').pop() || '').replace(/\.(jpg|jpeg|png|svg).*$/i, '').slice(0, 48);
      issues.push(`IMAGE MISMATCH suspect [${p.category}] "${p.region}" — off-topic hero (${fileName}): ${p.f}`);
    }
  }

  // A tracking query on an image URL is an INVISIBLE outage: content blockers
  // cancel any request carrying utm_source/utm_campaign/utm_content, so the
  // reader gets an empty frame while the server answers 200 and every automated
  // check passes. On 2026-08-10 that was the hero of 477 of 860 guides — and it
  // had been found and repaired once already, in 24 posts on 08-04, before the
  // source re-added it for six days. commons.mjs now strips it on arrival; this
  // is the tripwire that says so if it ever creeps back in by another route.
  if (p.url && /[?&]utm_(source|campaign|content|medium)=/i.test(p.url)) {
    issues.push(`IMAGE TRACKING-QUERY — hero URL carries utm params (content blockers will hide this photo): ${p.f}`);
  }

  // A title left dangling on a connector — the de-echo rule stripped the city out of
  // "Classical Gardens of Suzhou" and shipped "Classical Gardens of: Suzhou …".
  // JS \b is ASCII-only: "Panthéon: …" read as "Panth" + "on:" (2026-09-28). Letter-aware boundary.
  // Connector list shared with makeTitle (lib/titles.mjs).
  if (new RegExp(String.raw`${CONNECTOR_HEAD}\s*:\s`, 'iu').test(p.title) || /[&@+\-–—/,;|·]\s*:\s/.test(p.title)) {
    issues.push(`BROKEN TITLE (dangling connector before ":"): ${p.f} — "${p.title}"`);
  }
  // What a stripped local name leaves behind: "Kurarie ( ): Seoul Travel Guide". A band
  // may write "the () pieces tour", so only brackets around a space or a leftover
  // separator: "Kok-Saray ( - )" passed the space-only rule (2026-12-26).
  if (/[(（[][\s,;|/·–—-]+[)）\]]|（）/.test(p.title)) issues.push(`BROKEN TITLE (empty brackets): ${p.f} — "${p.title}"`);
  // "Saint Peter s Basilica" was live for months (2026-12-26).
  const torn = lostApostrophe(p.title, p.placeName);
  if (torn) issues.push(`BROKEN TITLE (apostrophe lost, "${torn}"): ${p.f} — "${p.title}"`);

  // A place.name that is really a leftover search-tag dump ("x / y restaurant / z vegan /")
  // renders in the fact box AND the schema. Length alone is NOT the signal:
  // the 96-char OFFICIAL name of Iloilo's Jaro Cathedral ("… St. Elizabeth of
  // Hungary & National Shrine of Our Lady of Candles") was held at the gate as
  // a query dump (2026-08-20). A dump has dump STRUCTURE — slash-separated
  // segments or search words — or is far past any real name's length.
  if (p.placeName && (
    p.placeName.split('/').length > 2 ||
    p.placeName.length > 140 ||
    (p.placeName.length > 90 && /\b(best|top \d|near me|things to do|cheap|open now|review)\b/i.test(p.placeName))
  )) {
    issues.push(`GARBLED place.name (looks like a search-query dump): ${p.f} — "${p.placeName.slice(0, 70)}…"`);
  }

  // An event with no machine-readable start date can't sort, expire, or emit Event
  // schema — the date is usually sitting in the prose.
  if (p.category === 'event' && !p.eventStart) issues.push(`EVENT missing eventStartDate: ${p.f}`);
  // tashkent-van-gogh ran "October 8 – June 9" for a month: the discovery step
  // gave its publish day as the start. It printed on five language pages and in
  // the events hub, and went out as Event schema (2026-11-08).
  if (p.category === 'event' && p.eventStart && p.eventEnd && isoDay(p.eventEnd) < isoDay(p.eventStart)) {
    issues.push(`EVENT-DATES-REVERSED (ends before it starts): ${p.f}`);
  }
  // /methodology promises every venue guide is a place rated 4.0 or better;
  // the generator enforces it at selection (lib/guardrails.mjs MIN_RATING) and
  // the gate quarantines a newcomer that slips under. Nothing re-read the
  // number afterwards, so tokyo-smith-wollensky sat LIVE at 3.9 from 2026-07-24
  // with a heldFinal note explaining a hold that had never been applied — the
  // promise broken on the live site while the nightly report called it decided.
  // A rating Google moves under a published post lands here too, which is the
  // point: it is a promise about what readers are sent to, not a birth check.
  if (p.rating && p.rating > 0 && p.rating < 4.0 && p.category !== 'event') {
    issues.push(`RATING BELOW FLOOR: ${p.f} — ${p.rating}, under the 4.0 the methodology page promises`);
  }
  // 35 Korean posts shipped with no country at all. Nothing crashed — the field
  // just read `undefined`, so they were skipped by the climate backfill, missing
  // from country hubs, and the Instagram card printed "Busan, undefined".
  if (!p.country) issues.push(`MISSING-COUNTRY: ${p.f} — dropped from country hubs, facts and social cards`);
  // A finished event still promising "tickets go on sale" or "the lineup will be
  // announced" reads as a live listing to anyone who lands on it from search.
  // The page already carries an "event ended" label, but the PROSE has to agree.
  // Deliberately narrow: only phrases that promise a FUTURE act of the event
  // itself. Descriptive futures ("street circuits mean the cars will run through
  // the city") are timeless and must not be flagged — checked 2026-08-04, all 11
  // ended events were clean and this rule stayed quiet on them.
  // A multi-day event stored as a single day. Five events shipped with
  // eventStartDate === eventEndDate while their own Quick Answer described a
  // range — the US Open said "August 23–September 13" and went into the
  // subscribable .ics as ONE day, the final one, so a subscriber would have
  // missed the entire tournament. The expiry logic is wrong too: a festival
  // reads as "upcoming" until its closing day (found 2026-08-06).
  //
  // Deliberately narrow: only fires when start and end are the SAME day and the
  // prose names a range that starts earlier. A one-day event with a one-day
  // range is silent, and a range this cannot parse is silent.
  if (p.category === 'event' && p.eventStart && p.eventEnd && isoDay(p.eventStart) === isoDay(p.eventEnd)) {
    const M = 'January|February|March|April|May|June|July|August|September|October|November|December';
    const MI = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
    const text = `${p.quickAnswer || ''} ${p.description || ''}`;
    const cross = text.match(new RegExp(`(${M})\\s+(\\d{1,2})\\s*(?:[–—-]|to)\\s*(${M})\\s+(\\d{1,2})`, 'i'));
    const same = cross ? null : text.match(new RegExp(`(${M})\\s+(\\d{1,2})\\s*[–—-]\\s*(\\d{1,2})`, 'i'));
    const day = isoDay(p.eventEnd);
    const endMonth = Number(day.slice(5, 7)), endDay = Number(day.slice(8, 10));
    let startsEarlier = false, quote = '';
    if (cross) {
      startsEarlier = MI[cross[1].toLowerCase()] < endMonth
        || (MI[cross[1].toLowerCase()] === endMonth && Number(cross[2]) < endDay);
      quote = cross[0];
    } else if (same) {
      startsEarlier = MI[same[1].toLowerCase()] === endMonth && Number(same[2]) < endDay;
      quote = same[0];
    }
    if (startsEarlier) {
      issues.push(`EVENT-SINGLE-DAY-RANGE: ${p.f} — stored as one day (${day}) but the text says "${quote}"; the calendar feed will show only the last day`);
    }
  }

  // Two blind spots, both found live on 2026-08-05 while this rule reported zero:
  //  · it read ONLY p.body, so the Quick Answer box and the FAQ — the two most
  //    prominent surfaces, and the FAQ is also serialised into FAQPage schema —
  //    were never examined. 9 of 11 ended events were carrying future-tense text
  //    in one of them.
  //  · the four phrases missed the commonest shapes: "once released", "closer to
  //    the event", "haven't been confirmed", "expect the lineup to drop".
  // Still deliberately narrow: it must promise a FUTURE act OF THE EVENT. A
  // timeless descriptive future ("street circuits mean the cars will run through
  // the city") is not flagged.
  // endedGraceDays (ENDED_GRACE_DAYS) is for a run that only REPORTS. The
  // repair for this class runs in publish.yml at 07:19 UTC, which re-validates
  // and alerts on whatever it could not fix. discover-events validates at
  // ~01:00 UTC, after the UTC day turns but before that repair — so on every
  // run it alerted on each event that had ended the day before (13 lines for
  // ten guides on 2026-10-05, all ended 10-04 and all due a repair six hours
  // later). The repair lists (alt-photos, publish) and the publish gate never
  // set it; they must see an event the moment it ends.
  if (p.category === 'event' && p.eventEnd && isoDay(p.eventEnd) < today && daysBetween(isoDay(p.eventEnd), today) > endedGraceDays) {
    // Every reader-visible prose surface, not just the body.
    const surfaces = [
      ['prose', p.body],
      ['quickAnswer', p.quickAnswer],
      // The meta description is the SERP copy — the first thing a searcher
      // reads. It was outside this loop until 2026-09-03, when 9 of 15 reviewed
      // ended events still said "how to plan around it" there.
      ['description', p.description],
      // ANSWERS only. A question may legitimately be phrased forward ("Where do
      // tickets go on sale?") — it is the answer that must not promise a future
      // act. Including questions flagged seoul-stray-kids-concert, whose answer
      // is a timeless "K-pop shows typically sell through Interpark or Yes24".
      ['FAQ', Array.isArray(p.faq) ? p.faq.map((x) => x?.a ?? '').join(' ') : ''],
    ];
    // Three failures, reported separately because they need different
    // repairs: a leftover promise is stale, an invented past is false, and an
    // instruction to a reader who has not gone yet ("always confirm before
    // booking") is stale advice — the editorial half of the same class.
    for (const [label, pattern] of [['FUTURE-TENSE', FUTURE_PROMISE], ['FABRICATED-AVAILABILITY', FABRICATED_AVAILABILITY], ['ADVICE', ADVICE_IMPERATIVE]]) {
      for (const [where, text] of surfaces) {
        const m = String(text || '').match(pattern);
        if (m) {
          // Folded: ADVICE_IMPERATIVE's leading \s* can take a paragraph break,
          // and a newline inside the quote split the line in two — ko-report
          // read the tail as a second issue with no file ("대상 미상", 10-05).
          issues.push(`ENDED-EVENT-${label}: ${p.f} — ended ${isoDay(p.eventEnd)} but the ${where} still says "${m[0].replace(/\s+/g, ' ').trim()}"`);
          break;
        }
      }
    }
    // NOT reported here any more (owner, 2026-12-03): the plain schedule
    // sentence still in the present — "takes place in Seoul on November 1,
    // 2026". From 11-02 it was ENDED-EVENT-PRESENT-TENSE, and the STALE= grep in
    // publish.yml / alt-photos.yml sent every such guide to an Opus rewrite and
    // four full re-translations the day it ended: 454 of 587 upcoming guides
    // would have gone that way, 306 of them in December alone ($90-100 a
    // month). The owner's rule: write the guide so nothing needs editing when
    // it ends, and when it ends only move it to the ended events. So the same
    // jury (lib/invented-outcomes endedPresentTense) is now asked at BIRTH
    // (lib/writer eventStalePresent, one retry), the page's ended box states
    // the dates, and a guide written the old way keeps its sentence. The three
    // checks above stay: a promise, an invented past and advice are false, not
    // merely dated. Do not wire this back without the owner.
  }

  // The mirror image: an event that has NOT happened, already reported as over
  // — "Stray Kids … was held on December 5, 2026" seven weeks early. 17 live
  // guides read that way on 2026-10-15; the writer now asks for one rewrite
  // (lib/writer eventPastTense), and this lists whatever that left.
  if (p.category === 'event' && p.eventEnd && isoDay(p.eventEnd) >= today) {
    const year = isoDay(p.eventStart || p.eventEnd).slice(0, 4);
    const text = [p.description, p.quickAnswer, ...(Array.isArray(p.faq) ? p.faq.map((x) => x?.a ?? '') : []), p.body].join('\n');
    const hit = upcomingPastTense(text, year)[0];
    if (hit) issues.push(`UPCOMING-EVENT-PAST-TENSE: ${p.f} — runs ${isoDay(p.eventEnd)} but says "${hit.sentence.replace(/\s+/g, ' ').slice(0, 120)}"`);
  }

  // "Saturday, February 14, 2027" is a Sunday (lib/weekday-date, 2026-12-22).
  if (p.category === 'event') {
    const text = [p.description, p.quickAnswer, ...(Array.isArray(p.faq) ? p.faq.flatMap((x) => [x?.q ?? '', x?.a ?? '']) : []), p.body].join('\n');
    const wrong = weekdayMismatches(text, p.eventStart || p.eventEnd)[0];
    if (wrong) issues.push(`EVENT-WRONG-WEEKDAY: ${p.f} — says "${wrong.quote}" but ${wrong.date} is a ${wrong.is}`);
  }

  // An event guide that says it does not know the venue, and then routes the
  // reader to a named station anyway, has dressed a guess as directions — see
  // VENUE_UNCONFIRMED for the Lang Lang case that cost a reader the right city.
  // Checked on every event guide, ended or not: the harm lands before the date.
  if (p.category === 'event') {
    const all = [p.body, p.quickAnswer, p.description, Array.isArray(p.faq) ? p.faq.map((x) => `${x?.q ?? ''} ${x?.a ?? ''}`).join(' ') : ''].join(' ');
    const admits = String(all).match(VENUE_UNCONFIRMED);
    if (admits && NAMED_DIRECTIONS.test(all)) {
      issues.push(`EVENT-VENUE-GUESSED: ${p.f} — says "${admits[0].slice(0, 60)}" and still gives directions to a named station. Confirm the venue (and the CITY) or drop the directions.`);
    }
  }

  // A rating written into the prose freezes at the moment it was written, while the
  // fact box on the same page keeps being refreshed from Google. Gwangjang Market
  // shipped "a 4.3 rating" above a box reading 4.2. Prose should characterise and
  // leave the live number to the box — the writer prompt now says so — but an older
  // post can still drift when Google updates its figure.
  //
  // The check and the repair read from ONE juror (prose-rating-sync.mjs), the way
  // the script-leak and broken-syllable checks do. The local regex this replaced
  // was narrower than the repair: it knew "4.8 stars" but not "a 4.7 average" or
  // "the rating sits at 4.9", so 12 of the 293 posts that bake a figure were never
  // checked at all — and it read the hedge "consistently sits above 4.5" as a
  // false claim when the live 4.6 makes it true.
  if (p.rating && p.body) {
    for (const c of ratingClaimProblems(p.body, p.rating)) {
      issues.push(`STALE-RATING: ${p.f} — ${c.reason}`);
    }
  }

  // tel: links dial what the phone field holds, and the site's core reader is on
  // a FOREIGN SIM — a national-format number ("054-853-0109") fails the moment
  // they tap it abroad. 236 posts shipped that way because the Details fetch
  // preferred nationalPhoneNumber. places.mjs is now international-first and
  // repair-phone-international.mjs converted the backlog; this keeps it that way.
  if (p.phone && !String(p.phone).trim().startsWith('+')) {
    issues.push(`LOCAL-PHONE: ${p.f} — "${p.phone}" has no +country-code, tel: link fails from a foreign SIM`);
  }

  // A wall of text on a phone gets scrolled past no matter how good the prose
  // is. Audited 2026-08-07 across 792 guides: 88% of paragraphs ran over 70
  // words and the worst was 236 — the writer prompt asked for under 70 and was
  // ignored, because shape is the first instruction a model drops. writer.mjs
  // and translate-posts.mjs now split at sentence boundaries mechanically, so
  // this is the tripwire for a path that forgets to. The threshold is well
  // above the 70-word target: it should only ever fire when the splitter did
  // not run at all.
  if (p.body) {
    const wall = p.body
      .replace(/\r\n/g, '\n')
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter((b) => b && !/^(?:#{1,6}\s|[-*+]\s|\d+[.)]\s|>|\||!\[|```|:::|<)/.test(b))
      .find((b) => paraWords(b) > 150);
    if (wall) {
      issues.push(
        `WALL-OF-TEXT: ${p.f} — a ${paraWords(wall)}-word paragraph ("${wall.slice(0, 45)}…"); run scripts/reflow-paragraphs.mjs`,
      );
    }
  }

  // Stored quiet/busy hours outside the venue's own opening hours: BestTime
  // measures the pavement, not the business, so unclamped data advertised
  // "weekend quiet: 6–7 PM" beside a fact box closing at 6 on 57 live pages.
  // Every write path clamps now (generate, backfill-busyness, the hours
  // backfill); this catches any new path that forgets.
  if (p.busyness) {
    const res = clampBusynessHours(p.busyness, p.openingHours);
    if (res?.changed) {
      issues.push(`BUSYNESS-OUTSIDE-HOURS: ${p.f} — quiet/busy hours fall outside opening hours (run scripts/repair-busyness-hours.mjs --apply)`);
    }
  }

  // A Foursquare photo whose credit names a DIFFERENT business than the article.
  // The vision gate cannot catch this: a real photo of a real café IS a plausible
  // café, so a picture of California Pizza Kitchen passes on a Dallas Pizza post.
  // Only the credit line knows, and nothing was reading it — four posts shipped
  // that way, including a Thai massage parlour illustrating a restaurant.
  if (p.placeName && /foursquare/i.test(p.credit)) {
    const credited = (p.heroCredit.match(/\(([^)]+)\)/) || [])[1];
    if (credited) {
      const a = flat(p.placeName), b = flat(credited);
      const sameName = a.includes(b) || b.includes(a);            // same name, different spelling
      const mine = words(p.placeName), theirs = new Set(words(credited));
      const properNounMatch = mine.length && mine.some((w) => theirs.has(w));
      if (!sameName && !properNounMatch) {
        issues.push(`PHOTO-WRONG-VENUE: ${p.f} — post is "${p.placeName}", photo credits "${credited}"`);
      }
    }
  }

  // A price the site states as fact goes stale silently — a temple that started
  // charging admission, an 80-baht plate that is now 120. Every page already
  // carries the "details can change, verify before visiting" disclosure
  // (ui.ts post.disclosureBody), so this is not about hedging the wording; it is
  // about the FIGURE aging out. 63 live posts name a price or promise free
  // entry, and the weekly refresh rotation only re-checks Google's fields — it
  // never re-reads the prose. The window is deliberately long: a claim six
  // months old is normal travel-guide practice, one past a year is a guess.
  // Silent today by construction (the oldest post is weeks old) — it arms
  // itself as the site ages, which is the point.
  if (p.body) {
    const claim = priceClaim(p.body);
    const last = p.updatedDate || p.pubDate;
    if (claim && last && daysBetween(last, today) > STALE_PRICE_DAYS) {
      issues.push(`STALE-PRICE-CLAIM: ${p.f} — "${claim}" unverified since ${last} (>${STALE_PRICE_DAYS} days)`);
    }
  }

  // "Newly opened" ages the same way a price does, and faster. Measured from
  // pubDate, NOT updatedDate: a refresh that re-checks Google's hours does not
  // re-read the sentence claiming the place is new, so letting an automated
  // touch reset this clock would keep the claim alive forever.
  if (p.body && NEW_CLAIM.test(p.body) && p.pubDate) {
    if (daysBetween(p.pubDate, today) > STALE_NEW_DAYS) {
      const claim = p.body.match(NEW_CLAIM)[0];
      issues.push(`STALE-NEW-CLAIM: ${p.f} — "${claim}" written ${p.pubDate} (>${STALE_NEW_DAYS} days ago)`);
    }
  }

  // The AI disclosure is rendered once by PostArticle.astro as a localized
  // <details>. A copy in the body means the reader sees it twice — 922 live
  // guides shipped that way until the 2026-08-31 audit. Sweeping the corpus
  // without this gate just buys the same cleanup again in six weeks.
  if (p.body && hasBodyDisclosure(p.body)) {
    issues.push(`DOUBLE-DISCLOSURE: ${p.f} — the AI disclosure is in the body AND in the component`);
  }

  // A post whose in-body photo IS its hero shows the same picture twice. The rule
  // is two DIFFERENT photos, or one — never the same one billed as two. The
  // cross-post check compares heroes BETWEEN posts, so it was structurally
  // blind to this: 17 posts shipped that way, most created by the alt-source hero
  // swap choosing an image that was already sitting in the gallery.
  if (p.url && p.gallery.includes(p.url)) {
    issues.push(`SAME-PHOTO-TWICE: ${p.f} — the in-body photo is the hero image`);
  }

  return issues;
}

// The DOUBLE-DISCLOSURE gate below (in postProblems) only ever walked
// src/content/posts/ — English. The 2026-09 sweep removed the same duplicated
// blockquote from src/content/i18n/{ko,ja,es,zh}/*.md (6,044 files), and
// translate-posts.mjs writes those files from a model, so a retranslation
// could put the blockquote straight back in with nothing to notice. This is
// the ONE rule that runs against a translation — every other rule in
// postProblems() is written against English frontmatter shapes (rating,
// phone, region, price claims aged off `pubDate`, …) and would just be noise
// read against a translation file. Same detector as the English rule
// (hasBodyDisclosure), so the two can't drift into disagreeing about what
// counts as a duplicate disclosure. Pure, so it's testable without a
// directory of files.
export function translationDisclosureProblems(files) {
  const issues = [];
  for (const { f, body } of files) {
    if (hasBodyDisclosure(body)) {
      issues.push(`DOUBLE-DISCLOSURE: ${f} — the AI disclosure is in the body AND in the component`);
    }
  }
  return issues;
}

/** 31 December written as the last night of the lunar year (除夕, 섣달그믐): see
 *  lib/new-years-eve. `englishOf`: slug → the English file, or '' when there is none. */
export function translationEveProblems(files, englishOf) {
  return files
    .filter(({ f, raw }) => isWrongEve(raw, f.split('/')[1], englishOf(f.split('/').pop())))
    .map(({ f }) => `LUNAR-EVE: ${f} — 除夕/섣달그믐 is the lunar eve, and the English guide means 31 December (跨年夜, 12월 31일)`);
}

/**
 * Cross-checks the posts against the vision audit's verdict store.
 *
 * Found the hard way on 2026-08-04: chiang-mai-the-baristro-asian-style had
 * been judged MISMATCH ("레스토랑이 아닌 뷰티 제품 진열") at 12:46 on 08-03 and
 * was still live a day later. visual-audit only started quarantining on the
 * spot later that same day, so this verdict landed in the window where a
 * MISMATCH was recorded and nothing acted on it — and the 04:35 patrol only
 * repairs posts that are already drafts, so no routine could ever reach it.
 * A known-wrong photo sitting published is the exact failure the whole photo
 * pipeline exists to prevent, and nothing was checking for the gap between
 * "we know" and "we did something".
 *
 * Pure, so the rules can be tested without a repo or an audit file.
 */
export function photoVerificationProblems(posts, store, { today = new Date().toISOString().slice(0, 10) } = {}) {
  const issues = [];
  const SEP = String.fromCharCode(1); // visual-audit joins slug and url with it
  const VENUE = new Set(['restaurant', 'trendy', 'hidden-gem', 'attraction']);
  const unverified = [];
  for (const p of posts) {
    // A held post is not "still published" — being held IS what the
    // quarantine does, so reporting it every night is an alert that lies.
    if (!VENUE.has(p.category) || !p.url || p.draft === true) continue;
    // The owner's own photograph is not a candidate awaiting a verdict — the
    // photographer stood there (scripts/pin-owner-heroes.mjs, 2026-10-22).
    if (p.license === 'editor' && p.url.startsWith('/editor-photos/')) continue;
    const slug = p.f.replace(/[.]md$/, '');
    const v = store[`${p.f.replace(/\.md$/, '')}${SEP}${p.url}`]
      // The same photo under another host or thumbnail width is the same
      // photo — one Commons file, several URLs (2026-08-31).
      || identityRejection(store, slug, p.url, p.category);
    if (v && /MISMATCH/.test(String(v.verdict))) {
      issues.push(`UNQUARANTINED-MISMATCH: ${p.f} — photo judged wrong on ${String(v.at).slice(0, 10)} (${v.reasonKo || v.reason || '?'}) but the post is still published`);
      continue;
    }
    // A brand-new post is legitimately unjudged until that night's audit runs;
    // one still unjudged days later means the audit is not reaching it.
    if (!v) {
      const age = daysBetween(p.updatedDate || p.pubDate, today);
      if (Number.isFinite(age) && age > 3) unverified.push({ f: p.f, age });
    }
  }
  for (const u of unverified.slice(0, 5)) {
    issues.push(`UNVERIFIED-PHOTO: ${u.f} — published ${u.age} days ago and its hero has never been through the vision check`);
  }
  if (unverified.length > 5) {
    issues.push(`UNVERIFIED-PHOTO: "${unverified.length}건" total — the visual audit is not keeping up (check the 21:40 run)`);
  }
  return issues;
}

async function main() {
  const files = (await readdir(DIR)).filter((f) => f.endsWith('.md'));
  const posts = [];
  // Quarantined posts are not on the site, so every rule below skips them —
  // which is also why a draft sitting on the same venue as a LIVE post was
  // invisible here until the day a patrol released it and made it a live
  // duplicate. Kept aside now, read from the same pass, no extra I/O.
  const drafts = [];
  const english = new Map();
  for (const f of files) {
    const raw = await readFile(join(DIR, f), 'utf8');
    english.set(f, raw);
    const p = parsePost(f, raw);
    if (p) { posts.push(p); continue; }
    let fm = null;
    try { fm = readFrontmatter(raw); } catch { /* parsePost already recorded it */ }
    if (fm?.draft === true) drafts.push({ f, fm });
  }

  const issues = [];
  const dupBy = (keyFn, label) => {
    const m = new Map();
    for (const p of posts) { const k = keyFn(p); if (!k) continue; (m.get(k) || m.set(k, []).get(k)).push(p); }
    for (const [k, ps] of m) if (ps.length > 1) issues.push(`${label} ×${ps.length}: ${ps.map((p) => p.f).join(', ')}`);
  };

  // Read once and handed to every post: the off-topic hero rule uses it to stay
  // quiet about photos vision has already cleared (see postProblems).
  let verdicts = {};
  try {
    verdicts = JSON.parse(
      await readFile(fileURLToPath(new URL('../data/visual-audit.json', import.meta.url)), 'utf8')
    );
  } catch { /* no audit file yet — every suspicion is reported, which is the safe default */ }

  const endedGraceDays = Number(process.env.ENDED_GRACE_DAYS) || 0;
  for (const p of posts) issues.push(...postProblems(p, { verdicts, endedGraceDays }));
  issues.push(...stubBodyProblems(posts));

  // Translations: two rules only (see translationDisclosureProblems above).
  let i18nChecked = 0;
  {
    const files = [];
    for (const lang of ['ko', 'ja', 'es', 'zh']) {
      const dir = fileURLToPath(new URL(`../src/content/i18n/${lang}/`, import.meta.url));
      let names = [];
      try { names = (await readdir(dir)).filter((f) => f.endsWith('.md')); } catch { /* language dir absent in a partial checkout */ }
      // Read a language directory concurrently — 1,511 sequential awaits per
      // language (6,044 total) is what pushed a 5s run to 8s; reading each
      // directory's files in parallel is what brought it back down.
      const read = await Promise.all(names.map(async (name) => {
        const raw = await readFile(join(dir, name), 'utf8');
        return { f: `i18n/${lang}/${name}`, raw, body: bodyAfterFrontmatter(raw) };
      }));
      files.push(...read);
    }
    i18nChecked = files.length;
    issues.push(...translationDisclosureProblems(files));
    issues.push(...translationEveProblems(files, (name) => english.get(name) ?? ''));
  }

  // Two posts about the same event on the same date in the same city = duplicate
  // coverage, and if their dates DISAGREE one of them is telling readers a lie.
  {
    // Anchored, not title-token-equal. ELEVEN live pairs — the same MAMAMOO show,
    // the same MotoGP round, the same Vuelta — slipped the old check, because
    // each twin was discovered days apart under different phrasing ("Manila
    // Stop" vs "2026 World Tour") and their sorted tokens never matched. The
    // act's anchor word, the country, and overlapping dates identify an event no
    // matter how the discovery run phrased it that day.
    // One rule with the discovery run since 2026-10-05 (lib/event-twin.mjs):
    // the anchor-only check here missed "EDC" vs "Electric Daisy Carnival",
    // a date a week off, and the same arena filed under Manila and Pasay.
    const evs = posts.filter((p) => p.category === 'event' && p.eventStart)
      .map((p) => ({ p, k: eventKey({ title: p.title, country: p.country, region: p.region, start: p.eventStart, end: p.eventEnd, venue: p.eventVenue }) }));
    for (let i = 0; i < evs.length; i++) {
      for (let j = i + 1; j < evs.length; j++) {
        const { p: a, k: ka } = evs[i], { p: b, k: kb } = evs[j];
        if (!isEventTwin(ka, kb)) continue;
        const anchor = ka.anchor || kb.anchor || 'same event';
        const sameDates = ka.start === kb.start && ka.end === kb.end;
        issues.push(sameDates
          ? `DUPLICATE event coverage (${anchor}): ${a.f}, ${b.f}`
          : `CONTRADICTORY event dates (${anchor}, ${ka.start}~${ka.end} vs ${kb.start}~${kb.end}): ${a.f}, ${b.f}`);
      }
    }
  }
  // 2026-09-04: photos are compared by identity (Commons file / Unsplash id), not URL
  // string — a 1280px and a 1920px spelling of one file, or a '(cropped)' variant, is
  // one picture. The sourcing tools switched on 09-03 (hero-url.mjs); the validator
  // was the last place still counting strings.
  dupBy((p) => (p.url && !p.url.includes('placeholder') ? imageIdentity(p.url) || unsplashNum(p.url) || p.url : ''), 'DUPLICATE image');
  dupBy((p) => p.placeId, 'DUPLICATE place.id');

  // One region name = one country. "Chinatown" exists in every big city on
  // earth; today ours is Singapore's, and the day a Bangkok-Chinatown post
  // lands, both countries' guides merge into one hub page (owner spotted the
  // ambiguity 2026-08-09 — no live collision yet, this keeps it that way).
  // The fix for a new colliding post is a qualified region ("Chinatown
  // (Bangkok)" or the local name "Yaowarat"), never sharing the bare key.
  {
    const regionCountry = new Map();
    // Spelling twins split one city into two hubs: "New York" (18 guides) and
    // "New York City" (1) rendered as separate tiles with near-identical pages
    // (owner-caught 2026-08-09). Normalise away case and a trailing "City"
    // before comparing; a twin must adopt the existing spelling to publish.
    // "Existing" = the spelling most guides carry (lib/region-spelling). It used
    // to be whichever file sorted first, which on 11-12 told seven Iloilo guides
    // to adopt one new event's "Iloilo City".
    for (const { post: p, canonical } of spellingTwins(posts)) {
      issues.push(`REGION SPELLING TWIN "${p.region}" vs "${canonical}" (${p.country}) — one city split into two hubs; adopt "${canonical}": ${p.f}`);
    }
    for (const p of posts) {
      if (!p.region) continue;
      const prev = regionCountry.get(p.region);
      if (prev && prev.country !== p.country) {
        issues.push(`REGION NAME COLLISION "${p.region}" spans countries (${prev.country}: ${prev.f} vs ${p.country}: ${p.f}) — qualify the new region name`);
      } else if (!prev) {
        regionCountry.set(p.region, { country: p.country, f: p.f });
      }
    }
  }

  // The gap between "the vision audit knows this photo is wrong" and "the post
  // came down". See photoVerificationProblems.
  try {
    const store = JSON.parse(
      await readFile(fileURLToPath(new URL('../data/visual-audit.json', import.meta.url)), 'utf8')
    );
    issues.push(...photoVerificationProblems(posts, store));
  } catch { /* no audit file yet — nothing to cross-check */ }

  // Placeholder text that reached readers. "undefined" got into 10 region entries
  // as String(undefined) and rendered in the visible intro, the meta description
  // and the FAQPage structured data on 11 live pages, because the components fall
  // back with `??` and a non-empty string is not nullish. Generated copy is checked
  // here rather than trusted, since nothing else reads these files before a build.
  try {
    const regionsPath = fileURLToPath(new URL('../src/i18n/regions.json', import.meta.url));
    const regions = JSON.parse(await readFile(regionsPath, 'utf8'));
    const BAD = /^(undefined|null|n\/a|tbd|todo)$/i;
    for (const [region, langs] of Object.entries(regions)) {
      for (const [lang, fields] of Object.entries(langs || {})) {
        if (!fields || typeof fields !== 'object') continue;
        for (const [field, value] of Object.entries(fields)) {
          // Not anchored for the shouting kind: "…3시간 30분 소요됩니다.\n\nGETTING_PLACEHOLDER"
          // passed this check for months (Hai Phong ko, 2026-12-25).
          if (typeof value === 'string' && (BAD.test(value.trim()) || !value.trim() || LEFTOVER.test(value))) {
            issues.push(`PLACEHOLDER-TEXT: regions.json ${region}/${lang}.${field} = "${value}"`);
          }
        }
      }
    }
  } catch { /* file absent in a partial checkout — not this check's business */ }

  // This used to run ONLY for posts without a place.id, on the reasoning that
  // venue posts are already de-duped by place.id above. That holds right up
  // until Google files one place under two ids — and then neither check fires.
  // On 2026-08-12 the daily publish shipped "Old Town of Lijiang" and the bulk
  // fill shipped "Lijiang Old Town" the same evening, same city, same 4.6★,
  // different place.id, and both went live. topicKey already collapsed the two
  // titles to the identical string; nothing was asking it to.
  //
  // Posts that share a place.id are skipped here so the same pair is not
  // reported twice — that case has its own line above.
  {
    const byId = new Map();
    for (const p of posts) if (p.placeId) byId.set(p.placeId, (byId.get(p.placeId) || 0) + 1);
    dupBy(
      (p) => (p.placeId && byId.get(p.placeId) > 1 ? '' : topicKey(p.title, p.region)),
      'DUPLICATE topic (near-identical post)',
    );
  }

  // The same question one step earlier: a QUARANTINED post whose venue is
  // already live. It is not a duplicate today — one of the two renders no
  // page — but it is one quarantine release away from being one, and the
  // release paths are patrols that run unattended. scripts/lib/live-twin.mjs
  // now refuses the release; this line is so the pair is visible before a
  // machine has to refuse anything, because deciding WHICH of the two to
  // keep is an editorial call, not a patrol call.
  {
    const live = { byPlaceId: new Map(), byTopic: new Map() };
    for (const p of posts) {
      noteLive(live, p.f.replace(/[.]md$/, ''), { place: { id: p.placeId }, title: p.title, region: p.region });
    }
    for (const d of drafts) {
      const slug = d.f.replace(/[.]md$/, '');
      const twin = liveTwinOf(slug, d.fm, live);
      if (twin && !twinDecided(d.fm, twin)) issues.push(`QUARANTINED TWIN: ${d.f} — ${twin}.md is live and covers the same venue`);
    }
  }

  // Essentials completeness — each non-draft country guide must carry all 6 H2
  // sections. A truncated guide (the max_tokens bug) is worse than none: the topic
  // hubs advertise these countries and a half-written page erodes trust + E-E-A-T.
  const ESS_DIR = fileURLToPath(new URL('../src/content/essentials/', import.meta.url));
  const REQUIRED_ESS = [
    '## Visa & entry', '## Getting around', '## Money & costs',
    '## Best time to visit', '## Emergencies & safety', '## Official sources',
  ];
  let essCount = 0;
  for (const f of (await readdir(ESS_DIR)).filter((f) => f.endsWith('.md'))) {
    const t = await readFile(join(ESS_DIR, f), 'utf8');
    if (/^draft:\s*true/m.test(t)) continue;
    essCount++;
    const miss = REQUIRED_ESS.filter((h) => !t.includes(h));
    if (miss.length) issues.push(`ESSENTIALS ${f} incomplete — missing: ${miss.join(', ')}`);
  }

  // Wall-thumb coverage — the crowd tool + region tiles render a BLANK card when
  // a hero's self-hosted 640px thumb is missing (hero replaced without running
  // build-wall; user caught 20+ blank cards live). Alarm on any gap.
  {
    const { createHash } = await import('node:crypto');
    const { existsSync } = await import('node:fs');
    const wallDir = fileURLToPath(new URL('../public/wall/', import.meta.url));
    let missing = 0;
    for (const p of posts) {
      if (!p.url || p.url.includes('placeholder')) continue;
      const name = createHash('sha1').update(p.url).digest('hex').slice(0, 16) + '.webp';
      if (!existsSync(join(wallDir, name))) { missing++; if (missing <= 5) issues.push(`WALL THUMB missing for ${p.f} — card renders blank (run scripts/build-wall.mjs)`); }
    }
    if (missing > 5) issues.push(`WALL THUMB missing on ${missing} post(s) total — run scripts/build-wall.mjs`);
  }

  // Re-check watchdog. The weekly refresh job rotates oldest-checked-first through
  // every place.id post (data/refresh-cursor.json records when). Before the cursor
  // existed the rotation restarted alphabetically every week, so posts m–z were
  // NEVER re-checked and a closed venue could sit live indefinitely. 480 posts at
  // 40/week is an ~84-day cycle; 120 days means the rotation has genuinely stalled
  // (cursor not advancing, workflow dead, or quota starving it) — not merely "your
  // turn hasn't come yet". Posts the cursor hasn't reached fall back to their own
  // updatedDate/pubDate, so a fresh site stays quiet and the alarm arms over time.
  {
    let cursorChecked = {};
    try {
      cursorChecked = JSON.parse(
        await readFile(fileURLToPath(new URL('../data/refresh-cursor.json', import.meta.url)), 'utf8')
      )?.checked ?? {};
    } catch { /* no cursor yet — fall back to post dates below */ }
    const STALE_RECHECK_DAYS = 120;
    const cutoff = Date.now() - STALE_RECHECK_DAYS * 864e5;
    const stale = [];
    for (const p of posts) {
      if (!p.placeId) continue;
      const last = cursorChecked[p.f] || p.updatedDate || p.pubDate;
      if (last && new Date(last).getTime() < cutoff) stale.push({ f: p.f, last });
    }
    for (const s of stale.slice(0, 5)) {
      issues.push(`STALE-RECHECK: ${s.f} — venue data not re-checked since ${s.last} (>${STALE_RECHECK_DAYS} days; weekly refresh rotation may be stuck)`);
    }
    // The count is quoted so the Korean rendering keeps it (facts() reads quotes).
    if (stale.length > 5) issues.push(`STALE-RECHECK: "${stale.length}건" overdue in total — check data/refresh-cursor.json and the refresh workflow`);

    // The alarm above only speaks once posts are already overdue, and on
    // 2026-11-17 the cause was not a stuck rotation but a slow one: 2,637 posts
    // at 20 a day is 132 days. The posts grow daily and the share does not, so
    // say it while there is still time to change the share. Live posts only
    // (drafts are not in `posts`); the 20-day margin covers them many times over.
    const venuePosts = posts.filter((p) => p.placeId).length;
    const pass = rotationDays(venuePosts, PLACES_SHARES.refresh);
    if (pass > ROTATION_WARN_DAYS) {
      issues.push(`ROTATION-SLOW: "${venuePosts}편 · 한 바퀴 ${pass}일" at ${PLACES_SHARES.refresh} re-checks a day —STALE-RECHECK fires at ${STALE_RECHECK_DAYS}; raise the refresh share in lib/places-budget.mjs`);
    }
  }

  // Unescaped tilde gate — ALL collections. CJK ranges ("4~5월") are GFM
  // strikethrough markers; a pair struck out whole paragraphs on 308 posts once and
  // then again on essentials translations because the first fix was posts-only.
  // This walks EVERY content dir so no future collection can regress silently.
  const CONTENT_ROOT = fileURLToPath(new URL('../src/content/', import.meta.url));
  async function tildeWalk(dir, rel = '') {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) { await tildeWalk(p, `${rel}${e.name}/`); continue; }
      if (!e.name.endsWith('.md')) continue;
      const raw = await readFile(p, 'utf8');
      const fmEnd = raw.indexOf('\n---', 3);
      const body = fmEnd === -1 ? raw : raw.slice(fmEnd + 4);
      // The other way round in a field: that text is printed as it is, backslash and all.
      const shown = fmEnd !== -1 && raw.slice(0, fmEnd).includes('\\') ? shownEscape(readFrontmatter(raw)) : null;
      if (shown) issues.push(`VISIBLE-BACKSLASH in ${rel}${e.name} ${shown.field}: "${shown.text}" — printed as plain text, so the reader sees the backslash`);
      // The rating is put behind the description's last sentence, so a sentence that
      // was clipped at "designed by I.M." ends in the middle and passed for whole.
      const fm = fmEnd === -1 ? '' : raw.slice(0, fmEnd);
      const described = /^description: ?[>|]/m.test(fm) ? String(readFrontmatter(raw).description ?? '') : fm.match(/^description:.*$/m)?.[0] ?? '';
      const beforeRating = /^(.*?\.)["'”»]? \d[.,]\d★/s.exec(described);
      if (beforeRating && endsInAbbreviation(beforeRating[1])) issues.push(`TRUNCATED-DESCRIPTION: ${rel}${e.name} — ends "…${beforeRating[1].slice(-50)}" before the rating`);
      if (/(^|[^\\])~/.test(body)) issues.push(`TILDE unescaped in ${rel}${e.name} body — renders as strikethrough (escape as \\~)`);
      // The page template prints the title as the one <h1>. A single "#" in a body
      // is a second one, and until 2026-12-27 only the finished-page audit saw it,
      // after the page was live (Chennai chess guide, weekly prose repair).
      const h1 = /^#[ \t]+(\S.*)$/m.exec(body);
      if (h1) issues.push(`BODY-H1 in ${rel}${e.name}: "# ${h1[1].trim().slice(0, 60)}" gives the page a second <h1> — a section starts with "##"`);
      // The writer's own transition line — "Now I have enough information to
      // write the guide." — shipped as the first paragraph of ten essentials
      // pages in five languages (2026-08-01): a web-search run interleaves
      // working notes between tool calls, and build-essentials joined every
      // text block. The generator now strips it at the source; this catches
      // any future leak the moment it lands in ANY collection, ANY language.
      // "Here is the repaired markdown body:" was one it did not know
      // (lib/model-remark.mjs, 2026-12-28).
      const said = modelRemark(body);
      if (said) issues.push(`LLM-NOTE leaked in ${rel}${e.name} — the writer talking to itself: "${said.slice(0, 90)}"`);
      // The front matter is parsed only when a key's name stands in a value.
      const key = fieldNameIn(body) || (fieldNameIn(fm.replace(/^[ \t]*(?:- )?[A-Za-z]+:/gm, '')) && fieldNameShown(readFrontmatter(raw)));
      if (key) issues.push(`FIELD-NAME in ${rel}${e.name}: "${key}" — a key of our own data stands in a sentence`);
    }
  }
  await tildeWalk(CONTENT_ROOT);

  // Reported first and on its own: a file the build cannot read is not one more
  // content issue, it is the reason nothing ships. Burying it in a list of
  // fifty warnings is how it gets skimmed past.
  if (parseFailures.length) {
    console.log(`🚨 ${parseFailures.length} file(s) the site cannot read — the build will fail on these:\n`);
    for (const p of parseFailures) console.log(`  • ${p}`);
    console.log('');
  }

  if (issues.length || parseFailures.length) {
    if (issues.length) {
      console.log(`❌ ${issues.length} content issue(s) across ${posts.length} posts + ${essCount} essentials:\n`);
      for (const i of issues) console.log(`  • ${i}`);
    }
    process.exit(1);
  }
  console.log(`✓ ${posts.length} posts clean + ${i18nChecked} translations checked for double-disclosure — no slash regions, placeholders, dup images, dup places, or near-dup topics.`);
}

// ── CLI (only when executed directly, not when imported) ─────
if (process.argv[1]?.endsWith('validate-content.mjs')) await main();
