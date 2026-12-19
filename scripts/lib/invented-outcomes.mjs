// ─────────────────────────────────────────────────────────────
//  INVENTED OUTCOMES — a prediction may not become a result
//
//  On 2026-09-02 fix-ended-event-tense.mjs ran over 41 ended event guides to
//  remove stale promises ("check the official page closer to July"). It shifted
//  the tense — and while it was at it, it turned what the pre-event text had
//  PREDICTED or ADVISED into things that HAPPENED: "expect fans to fly in from
//  across the Gulf" became "Fans flew in from across the Gulf"; "the free
//  IMPACT shuttle is the easiest option" became "the shuttle ran … the
//  option most concertgoers used"; "NJ Transit runs special trains" became
//  "ran special event trains". Nobody here attended. Nobody checked. The
//  guard in that tool measured length, headings and the promise regexes — it
//  had no idea what a claimed outcome looks like, so 34 guides shipped with
//  invented pasts. Same class as the 08-22 "details were published on the
//  official site" defect in src/lib/ended-event-claims.mjs, one shape wider.
//
//  Two halves live here:
//   · inventedOutcomes(original, rewritten) — for a rewrite: which sentences
//     of the output claim an outcome the input never stated.
//   · ownEditionOutcomes(text, eventYear) — for an article as it stands: which
//     sentences claim an outcome of THIS edition. Every event guide is written
//     before the event, so such a claim is unverified wherever it came from;
//     the 09-03 second pass found "was scheduled" in one field and "took
//     place" in the next of the same article, because the first repair only
//     revisited what the two commits had touched.
// ─────────────────────────────────────────────────────────────
import { isSentenceEnd } from '../../src/lib/sentence-boundary.mjs';

// The verbs the 09-02 rewrites reached for when they turned a plan into a
// result. Deliberately literal — these are the shapes the corpus actually
// contained, plus the generic "success" family. Add a branch when a new one is
// measured; do not widen to every past tense, because "opened at 6pm" from
// "opens at 6pm" is a fact the source already carried.
export const OUTCOME_VERB = /\b(?:ran|took place|drew|flew in|rolled into|turned out|packed|sold out|was the option|applied|leaned into|built after dark|offered a mix|was a success|went ahead|went smoothly|attendees (?:found|used|reported))\b/gi;

// The wider net for an article read on its own (no "before" to compare with):
// the list above plus the plain past-tense shapes the 09-03 pass found sitting
// next to "was scheduled" — "took place", "was held", "played", "brought
// together", "wrapped up". A sentence carrying one of these is an outcome of
// THIS edition unless it is exempted below. "packed" and "applied" are left
// out here on purpose: as adjectives ("packed grounds", "the rule applied")
// they are not outcomes, and this list gates a rewrite, not a report.
export const OWN_EDITION_VERB = /\b(?:ran|took place|was held|were held|was staged|were staged|drew|attracted|flew in|rolled into|turned out|sold out|was the option|leaned into|built after dark|offered a mix|was a success|went ahead|went smoothly|kicked off|wrapped up|brought together|played to|played (?:the|a|an|at|in|two|three|\w+ (?:Stadium|Dome|Arena|Hall))\b|attendees (?:found|used|reported))\b/gi;

// A line break ends a sentence too. Headings and list items carry no full
// stop, so without it "## Dates … - **Dates:** 28 and 29 November 2026 … -
// **Organiser:** …" and the paragraph under the list, "Earlier Buenos Aires
// editions were held at large open-air sites", read as ONE sentence: it named
// 2026 and said "were held", so the guard called a line of history an outcome
// of this edition and refused a correct rewrite (Primavera Sound Buenos Aires,
// 2026-11-30). The newline stays inside its piece, so join('') still gives the
// text back exactly — fix-ended-event-tense measures lengths that way.
export function splitSentences(text) {
  const out = [];
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n' || isSentenceEnd(text, i)) { out.push(text.slice(start, i + 1)); start = i + 1; }
  }
  if (start < text.length) out.push(text.slice(start));
  return out;
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const norm = (s) => s.replace(/\s+/g, ' ').trim();
// "Drew" is also a first name. "the New York duo of Alex Pall and Drew Taggart"
// read as "drew", so the guard refused a correct rewrite of The Chainsmokers in
// Mumbai and would have paid Opus for it again on every run (2026-12-19). Only
// a capital D before another capitalised word is a name; the mask keeps the
// length, so match positions still point into the sentence, and a real claim
// later in the same sentence ("Drew Taggart's set sold out") is still found.
const maskNames = (s) => s.replace(/\bDrew(?=\s+\p{Lu})/gu, '____');

// Which edition is a sentence talking about? Years, and the relative words
// that stand in for one. "The 2025 edition sold out" and "the 2026 edition
// sold out" are different claims; only the first can license the second's verb
// if — and this was the 09-03 bypass — the check knows to look.
const YEAR = /\b(?:19|20)\d{2}\b/g;
const RELATIVE = /\b(?:last|previous|prior|earlier|past|next|this)\s+(?:year|years|edition|editions)\b/gi;
export function editionMarkers(sentence) {
  const s = String(sentence);
  const years = s.match(YEAR) || [];
  const rel = (s.match(RELATIVE) || []).map((m) => m.toLowerCase().replace(/\s+/g, ' ').replace(/s$/, ''));
  return new Set([...years, ...rel]);
}
const sameEdition = (a, b) => {
  const ma = editionMarkers(a), mb = editionMarkers(b);
  if (!ma.size && !mb.size) return true;
  for (const m of ma) if (mb.has(m)) return true;
  return false;
};

/**
 * Sentences of `rewritten` that assert an outcome `original` never stated.
 * A verb phrase counts as "already stated" only when a sentence of the
 * original contains the same phrase as a whole word AND refers to the same
 * edition (years / "last year" / "previous edition" agree, or neither side
 * names one). "The 2025 edition sold out" licenses "the 2025 edition sold
 * out"; it does not license "the 2026 edition sold out".
 *
 * @returns {{ sentence: string, verb: string }[]}  empty when clean
 */
export function inventedOutcomes(original, rewritten) {
  const sourceSentences = splitSentences(String(original || '')).map((s) => maskNames(norm(s)));
  const hits = [];
  for (const raw of splitSentences(String(rewritten || ''))) {
    const sentence = norm(raw);
    for (const m of maskNames(sentence).matchAll(OUTCOME_VERB)) {
      const verb = m[0];
      const re = new RegExp(`\\b${escapeRe(norm(verb))}\\b`, 'i');
      if (sourceSentences.some((s) => re.test(s) && sameEdition(s, sentence))) continue;
      hits.push({ sentence, verb });
      break;
    }
  }
  return hits;
}

// A sentence that is about the past in general, not about this edition:
// history ("has hosted", "had previously raced"), habit ("usually", "tend to",
// "typically"), or an edition other than this one.
const HISTORY = /\b(?:has|have|had)\s+(?:\w+\s+){0,2}(?:hosted|held|run|played|drawn|sold|been|staged|leaned|attracted|kicked|wrapped|taken)\b|\b(?:historically|in the past|in past editions|past editions|previous editions|earlier editions|traditionally)\b|\b(?:usually|typically|often|generally|tends? to|tended to|routinely|regularly|every year|each year|annually)\b/i;
// Earlier editions as the SUBJECT of the verb, with words between:
// "Earlier Buenos Aires editions were held at large open-air sites", "Diljit's
// earlier Indian tours drew huge demand" are history (2026-11-30). Only when
// the phrase stands right before the verb with no comma: as an aside it says
// nothing about who did the verb — "Unlike the past two years, tickets sold
// out in minutes" and "Like past Seoul editions, it sold out" are claims about
// this edition (review, 11-30). Tested on the text before the verb.
const HISTORY_SUBJECT = /\b(?:past|previous|earlier|prior|former)\s+(?:[\p{L}\p{N}'’-]+\s+){0,3}(?:editions|tours|years|instalments|installments)(?:\s+[\p{L}\p{N}'’-]+){0,2}\s*$/iu;

/**
 * Sentences of `text` that claim an outcome of the event's OWN edition.
 * A sentence is left alone when it names a different year, uses a relative
 * marker ("last year", "previous edition"), or reads as history/habit.
 *
 * @param {string} text
 * @param {string|number} eventYear  the edition's year, e.g. "2026"
 * @returns {{ sentence: string, verb: string }[]}
 */
export function ownEditionOutcomes(text, eventYear) {
  const year = String(eventYear || '');
  const hits = [];
  for (const raw of splitSentences(String(text || ''))) {
    const sentence = norm(raw);
    // exec on a non-global copy: with the g flag, match() drops the index.
    const m = new RegExp(OWN_EDITION_VERB.source, 'i').exec(maskNames(sentence));
    if (!m) continue;
    // The history exemption reads the WHOLE sentence, so one historical clause
    // used to carry an own-edition outcome out with it: "The venue has hosted
    // the festival since 2011, and the 2026 festival sold out in under an hour"
    // was exempt (Codex 3차, 2026-09-03). A sentence that names this edition is
    // making a claim about it whatever else it also says.
    const own = editionMarkers(sentence);
    const namesThisEdition = own.has(year) || [...own].some((k) => /^this (?:year|edition)$/.test(k));
    if ((HISTORY.test(sentence) || HISTORY_SUBJECT.test(sentence.slice(0, m.index))) && !namesThisEdition) continue;
    // A conditional is advice, not a report ("flexibility if one date sold
    // out"); and a dancer's "feet turned out" is a posture, not a turnout.
    if (/\bif\b/i.test(sentence.slice(0, m.index)) || /\b(?:feet|toes)\s+turned out\b/i.test(sentence)) continue;
    const otherEdition = [...own].some((k) => (/^\d{4}$/.test(k) ? k !== year : !/^this (?:year|edition)$/.test(k)));
    if (otherEdition && !own.has(year)) continue;
    hits.push({ sentence, verb: m[0] });
  }
  return hits;
}

// ── upcoming events written in the past (2026-10-15) ──────────
// The other half of the same mistake: a guide published BEFORE its event that
// already reports it — "Stray Kids … was held on December 5, 2026", "BIGBANG
// … played three nights at Tokyo Dome on December 13-15, 2026". The writer's
// rule "every sentence must still be true the day after" was being met with
// the past tense; 17 upcoming guides went live that way.
//
// Narrow on purpose, and self-contained rather than built on
// ownEditionOutcomes (review, 10-15: that one reads only the first verb of a
// sentence, and keeps sentences that also name other years):
//   · only verbs that report the edition as a whole;
//   · only in a sentence that names this edition's year and NO other year —
//     "played Tokyo Dome in 2017 and returns on December 13, 2026" is history;
//   · every such verb in the sentence, not just the first;
//   · not after is/are/has/will… ("is played at the Tempodrom", "has played
//     the UK"), and not a score ("each game played to 21");
//   · line by line, so a markdown heading carrying the year cannot lend it to
//     the sentence under it.
const SCHEDULE_PAST = /\b(?:took place|was held|were held|was staged|were staged|ran|played|performed)\b/gi;
const NOT_PAST = new RegExp(String.raw`\b(?:is|are|be|been|being|has|have|had|will|would|to|it's)\s+(?:\w+\s+)?$`, 'i');
export function upcomingPastTense(text, eventYear) {
  const year = String(eventYear || '');
  if (!/^\d{4}$/.test(year)) return [];
  const hits = [];
  for (const line of String(text || '').split('\n')) {
    if (/^\s*#/.test(line)) continue;
    for (const raw of splitSentences(line)) {
      const sentence = raw.replace(/\s+/g, ' ').trim();
      const years = sentence.match(/\b(?:19|20)\d{2}\b/g) || [];
      if (!years.includes(year) || years.some((y) => y !== year)) continue;
      for (const m of sentence.matchAll(SCHEDULE_PAST)) {
        if (NOT_PAST.test(sentence.slice(0, m.index))) continue;
        if (/^played\s+to\s+\d/i.test(sentence.slice(m.index))) continue;
        // "the men's and women's finals played on the same day": a participle
        // after the thing played, not a report that it happened.
        if (/\b(?:matches|games|finals|rounds|sets|races|heats|fixtures|songs|ties)\s+$/i.test(sentence.slice(0, m.index))) continue;
        hits.push({ sentence, verb: m[0] });
        break;
      }
    }
  }
  return hits;
}

// The other half of the mirror: an event that HAS happened, still announced as
// coming. "The JTBC Seoul Marathon takes place in Seoul on November 1, 2026"
// stood in the description on 11-02, the day after, and in 30 of 266 ended
// guides. FUTURE_PROMISE looks for promises about the event (lineups, ticket
// sales), not the plain schedule sentence, so the English stayed and each
// translation of it came back "열립니다" for the translation audit to catch.
// Same narrowness as upcomingPastTense: a sentence that names this edition —
// its year and no other, or (with no year at all) a day of the event's month —
// and is not about a recurring habit ("is held every October").
// A movement verb counts only when a place follows ("comes to Hong Kong", "comes
// to the Alhambra") — "Phnom Penh comes to remember him" is not a schedule.
// Checked case-sensitively after the match, since the verb list is not.
const PLACE = /^\s+(?:the\s+)?[A-Z]/;
const MOVEMENT = /^(?:comes|come|returns|return|will return|heads|lands|arrives)\s/i;
// "runs" and "set/scheduled/slated for" are schedules only when a date follows:
// "the course runs from City Hall", "the site is set for redevelopment" are not.
const DATED = /^(?:runs|is set|is scheduled|is slated)\b/i;
const WHEN = new RegExp(String.raw`^\s+(?:the\s+|a\s+)?(?:\d|(?:mon|tues|wednes|thurs|fri|satur|sun)day|${['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'].join('|')}|late|early|mid)`, 'i');
const SCHEDULE_PRESENT = /\b(?:takes place|take place|will take place|is held|are held|will be held|kicks off|kick off|is staged|are staged|is set for|is scheduled for|is slated for|(?:is|are) (?:set|scheduled|slated|expected) to (?:take place|be held|be staged|run|return)|runs (?:from|on|through|until)|(?:comes|come|returns|return|will return|heads|lands|arrives)\s+(?:to|in))\b/gi;
// "was set to return to Bangkok", "the group's first return to the city".
const NOT_PRESENT = /\b(?:to|was|were|had|the|a|an|first|their|its|his|her)\s+$/i;
const RECURRING = /\b(?:every|each|annually|yearly|usually|typically|traditionally|normally|generally|often)\b/i;
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
/** eventMonth: the start month, or [start, end] for an event that crosses one. */
export function endedPresentTense(text, eventYear, eventMonth) {
  const year = String(eventYear || '');
  if (!/^\d{4}$/.test(year)) return [];
  const months = [].concat(eventMonth).map((m) => MONTHS[Number(m) - 1]).filter(Boolean);
  const alt = [...new Set(months)].join('|');
  const dayOfMonth = alt ? new RegExp(String.raw`\b(?:(?:${alt})\s+\d{1,2}|\d{1,2}\s+(?:${alt}))\b`, 'i') : null;
  const hits = [];
  for (const line of String(text || '').split('\n')) {
    if (/^\s*#/.test(line)) continue;
    for (const raw of splitSentences(line)) {
      const sentence = raw.replace(/\s+/g, ' ').trim();
      const years = sentence.match(/\b(?:19|20)\d{2}\b/g) || [];
      if (years.some((y) => y !== year)) continue;
      if (!years.length && !(dayOfMonth && dayOfMonth.test(sentence))) continue;
      if (RECURRING.test(sentence)) continue;
      const m = [...sentence.matchAll(SCHEDULE_PRESENT)].find((x) => !NOT_PRESENT.test(sentence.slice(0, x.index))
        && (!MOVEMENT.test(x[0]) || PLACE.test(sentence.slice(x.index + x[0].length)))
        && (!DATED.test(x[0]) || /\bto\b/.test(x[0]) || WHEN.test(sentence.slice(x.index + x[0].length))));
      if (m) hits.push({ sentence, verb: m[0] });
    }
  }
  return hits;
}
