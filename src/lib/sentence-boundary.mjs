// Where a sentence really ends — shared by both meta-description clippers.
//
// Both of them used to take the last ". " inside the character budget as a
// sentence end. An address does that too. lyon-jardin-des-curiosites opened
// "…in Lyon's Fourvière district (8 Pl. de l'Abbé Larue, 69005) with sweeping
// views…" and shipped as
//   "…in Lyon's Fourvière district (8 Pl. 4.7★ (2,109 reviews) — what visitors
//    say, hours, and tips."
// — clipped inside the street abbreviation, the bracket left hanging, and the
// rating badge welded onto the fragment (found 2026-08-10 by the validator's
// TRUNCATED-DESCRIPTION gate, which only caught it because the paren was
// unbalanced; an abbreviation with no bracket around it clips just as wrong
// and ends in a period, so it passes silently).
//
// This was known: backfill-descriptions.mjs has carried a note since the
// bandung-wheels case ("…Martadinata No.") saying re-clipping a healthy
// description breaks it. That was a workaround at ONE call site — generate.mjs
// kept producing the fault on every new post. This is the fix at the source.
//
// A candidate terminator is a real sentence end only when the token before it
// is not a known abbreviation or a bare initial, and the text it would leave
// behind closes every bracket it opened.

// Abbreviations that ALWAYS have something following them — a street name, a
// mountain, a number, a person. A dot here is never the end of a sentence.
// Bare initials ("J. M. Barrie", "R.E. Martadinata") behave the same way.
//
// The list held no street word of Kazakhstan's or Mexico's: "…in Semey,
// Kazakhstan, sits at ул. 4.6★ (378 reviews)" (ул. Достоевского 118) and
// "restaurant at Av. 10 Ote. 4.1★" (10 Oriente, number 2) were live until
// 2026-12-26. The words added that day are the ones the site's own addresses
// use IN FRONT of a name or a number, counted over all 4,918 guides; "Cd.",
// "Sk." and "Str." come after the name, like "St.", and may end a sentence.
const ALWAYS_MEDIAL = new RegExp(
  // Not the "s" of "the Ruins of St. Paul's.": that apostrophe follows a letter.
  '(?:^|[\\s(\\[«"—–-]|(?<![A-Za-zÀ-ÿ])\')(?:[A-Za-zĐđ]' +
  '|Pl|Pza|Plz|Ste|Sta|Sto|Ave|Blvd|Bd|Rte|Hwy|Apt|Bldg|Rm|Fl|Dr|Prof|Mr|Mrs|Ms|Sra|Mt|Mte|Nr|No|Nos|Núm|Jl|Jln|Soi|vs|approx|e\\.g|i\\.e|cf|ca' +
  '|Av|Avda|Boul|Chem|Cdad|Ctra|Estr|Gral|Kab|Kec|Pg|Pje|Ote|Pte|Nte' +
  // Russian and Kazakh: street, avenue, square, lane, boulevard, embankment,
  // "named after", district — and any single Cyrillic letter (г., д., ш.).
  '|[\\u0400-\\u04FF]|ул|пр|просп|пл|пер|бул|наб|им|мкр|мкрн|обл|көш|даң)\\.$');

// `St.` is both "Saint" (always medial: "framed by St. Louis Cathedral") and
// "Street" (a legitimate sentence end: "201 E Randolph St."). The word before
// it tells them apart — a street name is capitalised, the preposition before a
// saint is not. Both shapes are live on the site, which is why this one gets a
// rule instead of a list entry.
// "Groß St. Martin" and "Old Town/St. Lawrence" are saints too: both were clipped
// after "St." until 2026-12-28.
const SAINT_MEDIAL = /(?:^|[\s(\[«"'—–-])(?:[a-z]+|by|of|near|on|Groß|Gross)\s+(?:St|Ste)\.$|\/(?:St|Ste)\.$/;

// Two or three initials run together stand before a surname: "designed by I.M. Pei",
// "Jl. L. L. R.E. Martadinata". Clipped there, a search result said "a slanted silver
// cone designed by I.M. 4.3★" (2026-12-28). The ones that are a place, a time or a
// company can close a sentence ("…anywhere in the U.S.").
const INITIALS_MEDIAL = /(?:^|[\s(\[«"'—–/-])(?!(?:U\.S|U\.S\.A|U\.K|U\.A\.E|U\.N|E\.U|D\.C|L\.A|N\.Y|N\.Y\.C|N\.J|P\.R|B\.C|B\.C\.E|C\.E|A\.D|A\.M|P\.M|K\.L|H\.K|S\.A|S\.L|O\.K)\.$)(?:[A-Z]\.){2,3}$/;

/**
 * Does this text stop on an abbreviation that cannot end a sentence? A
 * finished meta description never does — "…on Jl. R.E. Martadinata No." is a
 * clip, not a sentence — so the validator can use this to catch the silent
 * half of the fault, the one with no unbalanced bracket to give it away.
 *
 * Deliberately silent on the endings that CAN close a sentence ("Rountree
 * Jr.", "Randolph St.") — a false alarm here sends a healthy post to an LLM
 * rewriter or a quarantine gate, which costs more than the miss.
 */
// A lone capital after a label word is a name, not an initial: "…on Metro Line
// B.", "Exit A.", "Terminal C." end sentences. The bare-initial rule read
// "The nearest station is EUR Palasport on Metro Line B." as cut off, and the
// ended-event repair refused the Bob Dylan Rome guide for it (2026-11-06).
const LABELLED_LETTER = /(?:^|[\s(\[«"'—–-])(?:[Ss]iglo|Line|Exit|Gate|Terminal|Platform|Track|Pier|Concourse|Hall|Pavilion|Zone|Area|Sector|Block|Building|Tower|Wing|Lot|Car|Coach|Section|Stand|Row|Door|Entrance|Level|Floor|Stage|Plan|Phase|Route|Category|Type|Group|Class|Grade)\s+[A-Z]\.$/;

// "…a viewing deck at 450 m.", "abierta de 6 a 22 h.": a unit behind its number.
const MEASURE_END = /\d\s?[mhgl]\.$/;
const medial = (head) => !MEASURE_END.test(head) && (ALWAYS_MEDIAL.test(head) || SAINT_MEDIAL.test(head) || INITIALS_MEDIAL.test(head));

export const endsInAbbreviation = (s) => {
  const t = s.trim();
  return !LABELLED_LETTER.test(t) && medial(t);
};

// Only where the text ENDS. Mid-text, "Building B. Lee Hall" is a name, and a
// clipper cutting there would leave "…inside Building B." (Codex, 11-06) — so
// the clippers keep treating a lone capital as medial.
const ABBREV_BEFORE_DOT = (head, atEnd) => !(atEnd && LABELLED_LETTER.test(head)) && medial(head);

export const bracketsBalanced = (s) =>
  (s.match(/[(（[［]/g) || []).length === (s.match(/[)）\]］]/g) || []).length;

/**
 * Is `text[i]` (a `.`/`!`/`?`) the end of a sentence rather than an
 * abbreviation dot or a clip that would strand an open bracket?
 */
export function isSentenceEnd(text, i) {
  const ch = text[i];
  if (ch !== '.' && ch !== '!' && ch !== '?') return false;
  // A terminator run through to the end of the candidate is fine; otherwise
  // whitespace (or a closing quote then whitespace) has to follow.
  const rest = text.slice(i + 1);
  if (rest && !/^['"”’)\]]*(\s|$)/.test(rest)) return false;
  const head = text.slice(0, i + 1);
  if (ch === '.' && ABBREV_BEFORE_DOT(head, !rest.trim())) return false;
  return bracketsBalanced(head);
}

/**
 * Index of the last real sentence end at or after `min` within `cut`,
 * or -1 when there is none.
 */
export function lastSentenceEnd(cut, min = 0) {
  for (let i = cut.length - 1; i >= min; i--) {
    if (isSentenceEnd(cut, i)) return i;
  }
  return -1;
}

/**
 * Index of the first real sentence end at or after `from` in `text`,
 * or -1 when there is none.
 */
export function nextSentenceEnd(text, from) {
  for (let i = from; i < text.length; i++) {
    if (isSentenceEnd(text, i)) return i;
  }
  return -1;
}

/**
 * Last resort for a fragment that still holds an unclosed bracket: drop the
 * opening bracket and everything after it, then close the fragment cleanly.
 */
export function closeDanglingBracket(s) {
  if (bracketsBalanced(s)) return s;
  const trimmed = s
    .replace(/\s*[(（[［][^)）\]］]*$/, '')
    .replace(/[\s,;:.\-–—]+$/, '')
    .trim();
  if (!trimmed) return s;
  return /[.!?…]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}
