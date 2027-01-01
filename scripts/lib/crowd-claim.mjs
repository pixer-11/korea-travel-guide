// Is a sentence about crowds backed by the venue's own measured crowd hours?
//
// The weekly content auditor reads every guide with a model and reports
// "invented-specifics" for a claim it thinks the writer made up. Crowd hours
// are the one fact this site has that others do not — "quietest 7am to 9am on
// weekdays" comes from BestTime measurements stored in the post's own
// frontmatter — and the auditor keeps calling those sentences invented even
// though the measurements are handed to it (that block was added 2026-09-05).
//
// Measured on the 2026-09-19 queue: 157 findings quoted a clock time and 141
// of them sat on a post whose stored busyness covers those hours. Left alone,
// repair-prose spends a model call on each one and waters down a true,
// differentiating sentence — we would be paying to delete our own data.
//
// So the model's opinion is checked against the numbers before anything is
// repaired. This is deliberately narrow: it vetoes a finding ONLY when the
// quoted hours agree with the stored measurement in the direction the sentence
// claims. A sentence that calls a measured-busy hour quiet is still a finding.

const HOUR_RE = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/gi;
const QUIET_WORDS = /\b(quiet(?:est)?|calm(?:est)?|empty|thin(?:ner|nest)?|fewest|lull|before the crowds?|beat the crowds?)\b/i;
const BUSY_WORDS = /\b(busy|busiest|peaks?|peak|crowds? (?:build|arrive|peak)|packed|queues?|lines?|thickest|heaviest|rush)\b/i;

/** Every hour mentioned, as 0-23. "10am to 3pm" → [10, 15]. */
export function hoursIn(text) {
  return [...String(text ?? '').matchAll(HOUR_RE)].map((m) => {
    const h = Number(m[1]) % 12;
    return /pm/i.test(m[3]) ? h + 12 : h;
  });
}

/** The hours a claim covers: a pair reads as a range, a single hour as itself. */
export function claimedHours(text) {
  const hs = hoursIn(text);
  if (hs.length < 2) return hs;
  const [a, b] = [hs[0], hs[hs.length - 1]];
  if (b <= a) return hs;
  // "10am to 3pm" means the hours 10,11,12,13,14 — the 3pm boundary is when it
  // ends, not an hour being described. That boundary is where the auditor and
  // the data disagreed on the Lady Bird Johnson guide (busy 10-14, prose
  // "peaks between 10am and 3pm", flagged as invented).
  return Array.from({ length: b - a }, (_, i) => a + i);
}

const set = (xs) => new Set(Array.isArray(xs) ? xs.filter((h) => Number.isInteger(h)) : []);

/**
 * True when the stored measurement SUPPORTS the sentence, so the finding is a
 * false positive and nothing should be spent repairing it.
 * Returns false when there is no data, no clock time, or no direction word —
 * those stay findings, because this function must never excuse a claim it
 * cannot check.
 */
export function crowdClaimSupported(quote, busyness) {
  if (!busyness) return false;
  const text = String(quote ?? '');
  const hours = claimedHours(text);
  if (!hours.length) return false;

  const saysQuiet = QUIET_WORDS.test(text);
  const saysBusy = BUSY_WORDS.test(text);
  if (saysQuiet === saysBusy) return false; // neither, or both — not ours to judge

  // A sentence that names one side of the week is checked against that side.
  const weekend = /\bweekend|saturday|sunday\b/i.test(text);
  const weekday = /\bweekday|weeknight|monday|tuesday|wednesday|thursday|friday\b/i.test(text);
  const pick = (wd, we) => (weekend && !weekday ? set(we) : weekday && !weekend ? set(wd) : new Set([...set(wd), ...set(we)]));
  const quiet = pick(busyness.weekdayQuiet, busyness.weekendQuiet);
  const busy = pick(busyness.weekdayBusy, busyness.weekendBusy);
  const want = saysQuiet ? quiet : busy;
  const opposite = saysQuiet ? busy : quiet;
  if (!want.size) return false;

  // Supported when every hour the sentence describes is in the measured set for
  // the direction it claims, and none of them is measured as the opposite.
  return hours.every((h) => want.has(h)) && !hours.some((h) => opposite.has(h));
}

// ── A guide's own words against a forecast it did not have ─────────────────
//
// A guide written without a forecast still says when to come: "go in the evening for
// fewer crowds". On 2026-12-28 forecasts came in for 218 such guides, and 40 of them now
// said the opposite of the box on the same page. The daily second question
// (scripts/backfill-busyness.mjs) reads the guide first and keeps a forecast that
// contradicts it out until somebody has corrected the words.

const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
// The narrower name comes first: "late afternoon" is not all of "afternoon".
const DAY_PARTS = [
  [/\b(?:mid-?morning|late morning)s?\b/gi, span(10, 11)],
  [/\b(?:early mornings?|early in the morning|first thing|sunrise|dawn|(?:just|right|soon|shortly) (?:at|after) (?:the )?opening|at opening(?: time)?|when it opens)\b/gi, span(7, 9)],
  [/\bmornings?\b/gi, span(8, 10)],
  [/\b(?:midday|noon|lunch(?:time| hour| rush| service)?)\b/gi, span(12, 13)],
  [/\bearly afternoons?\b/gi, span(13, 14)],
  [/\bmid-?afternoons?\b/gi, span(14, 16)],
  [/\blate afternoons?\b/gi, span(16, 17)],
  [/\bafternoons?\b/gi, span(14, 16)],
  [/\b(?:sunset|dusk|golden hour|early evenings?)\b/gi, span(17, 19)],
  [/\b(?:evenings?|after dinner|after dark|at night|nightfall|dinner(?:time| hour| service)?)\b/gi, span(19, 21)],
];
const SAYS_QUIET = /\b(?:quiet(?:er|est)?|calm(?:er|est)?|empt(?:y|ier|iest|ies)|thin(?:s|ner|nest)?(?: out)?|fewer|fewest|lull|less crowded|least crowded|uncrowded|without (?:the |a )?(?:crowds?|wait)|to yourself|(?:more|breathing) (?:space|room)|room to browse|most pleasant time|second-best|(?:beat|dodge|avoid|escape|skip|sidestep|miss) (?:\S+ ){0,6}?(?:crowds?|rush|queues?|lines?|groups|buses|crush|wait|traffic))\b/i;
const SAYS_BUSY = /\b(?:busy|busier|busiest|(?<!at (?:its|their) )peaks?|packed|crowded|crowds? (?:build|arrive|peak|gather|pour)|thickest|heaviest|biggest crowds|rush(?! you)|fills? up)\b/i;
// "Quieter than weekend afternoons", "before the lunch rush", "avoid the midday tour
// groups": the hours in these words are the other side of the comparison.
const OTHER_SIDE = [
  /\bthan\b.*$/i,
  // "… for the calmest wander before tour groups arrive mid-morning": mid-morning is the crowd's hour.
  /\b(?:before|ahead of)\s+(?!(?:about\s+|around\s+)?\d)[^,;.]*?\b(?:arriv|build|com(?:e|ing)|pour|roll|show|gather|fill|descend|pick)\w*\b[^,;.]*/gi,
  /\b(?:before|avoid(?:s|ing)?|dodg(?:e|es|ing)|beat(?:s|ing)?|skip(?:s|ping)?|miss(?:es|ing)?|escap(?:e|es|ing)|rather than|instead of|ahead of|outside|apart from)\s+(?:the\s+)?(?:\S+\s+){0,3}?(?:midday|noon|lunch|dinner|morning|afternoon|evening|weekend)s?(?:\s+(?:rush|crowds?|peak|heat|tour|groups?|crush|buses))*/gi,
];

const HOPED_FOR = /\b(?:expecting|(?:don['’]t|do not|never) expect|hoping for)\s+(?:an?\s+)?(?:\S+\s+)?(?:quiet|calm|empty|uncrowded)\b/gi;

// "Before 9am" speaks of the hours up to nine and "after 5pm" of those from five on. Two
// times are the range between them (claimedHours), unless an "or" stands there.
const UP_TO = /\b(?:before|until|till)\s+(?:about\s+|around\s+)?(\d{1,2})(?::\d{2})?\s*(am|pm)\b/gi;
const FROM = /\b(?:after|from|past)\s+(?:about\s+|around\s+)?(\d{1,2})(?::\d{2})?\s*(am|pm)\b/gi;
function clockHours(text) {
  if (hoursIn(text).length > 1) return /(?:am|pm)\b[^.]*?\bor\b[^.]*?\d\s*(?:am|pm)\b/i.test(text) ? text.split(/\bor\b/i).flatMap(clockHours) : claimedHours(text);
  const [h] = hoursIn(text);
  if (h === undefined) return [];
  if (text.search(UP_TO) >= 0) return [h - 2, h - 1];
  return text.search(FROM) >= 0 ? [h, h + 1] : [h];
}

/**
 * Sentences that call an hour quiet which the forecast calls busy, or the reverse.
 * The clock times and each part of the day are looked at one by one; half of the hours have
 * to disagree, so that an hour at the edge of a range is no conflict.
 * @param {string} text  the guide's English words
 * @param {{weekdayQuiet?: number[], weekdayBusy?: number[], weekendQuiet?: number[], weekendBusy?: number[]}} busyness
 * @returns {string[]}
 */
export function crowdConflicts(text, busyness) {
  const found = new Set();
  for (const sentence of new Set(String(text ?? '').split(/(?<=[.!?])\s+|\n+/))) {
    const weekend = /\b(?:weekends?|saturdays?|sundays?)\b/i;
    const weekday = /\b(?:weekdays?|weeknights?|midweek|(?:mon|tues|wednes|thurs)days?)\b/i;
    let days = null; // "On weekdays …, and in the evening …" speaks of weekdays throughout
    for (const clause of sentence.split(/;| — |, (?:but|while|whereas|though|since|because|when)\b/)) {
      let said = clause;
      for (const re of OTHER_SIDE) said = said.replace(re, ' ');
      // "The mistake is arriving at 1pm expecting a quiet look" calls nothing quiet.
      // And "arrive at 8am, before crowds build" does not call 8am busy: that word went with the other side.
      const quiet = SAYS_QUIET.test(clause.replace(HOPED_FOR, ' ')), busy = !quiet && SAYS_BUSY.test(said);
      const [end, week] = [weekend.test(said), weekday.test(said)];
      if (end !== week) days = end ? ['weekend'] : ['weekday'];
      else if (end) days = null;
      if (!quiet && !busy) continue;
      const clock = clockHours(said);
      const named = clock.length ? [clock] : [];
      for (const [re, part] of DAY_PARTS) said = said.replace(re, () => { named.push(part); return ' '; });
      for (const side of days ?? ['weekday', 'weekend']) {
        const opposite = set(busyness?.[side + (quiet ? 'Busy' : 'Quiet')]);
        if (named.some((hours) => hours.filter((h) => opposite.has(h)).length * 2 >= hours.length)) found.add(sentence.trim());
      }
    }
  }
  return [...found];
}
