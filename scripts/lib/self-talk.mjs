// A guide writes about the place, never about itself.
//
// "Prices aren't listed here", "this guide doesn't cover the evening service",
// "we can't confirm the start time", "Google currently lists it as open 9 to
// 5": 680 live guides carried a sentence like that on 2026-12-24, 116 of them
// among the 381 published since 8 December. It is the honesty rule obeyed out
// loud. Told not to invent what it was not given, the model reports the gap
// instead, and a reader learns only that something is missing.
//
// NOT part of TELLS (lib/ai-tells.mjs) on purpose: tellSpans hands every
// published TELLS hit to repair-prose, a paid rewrite of the whole body, sixty
// a week. This list is asked at birth, and the draft's own sentences are sent
// back in ONE small request (a few hundred tokens), not the whole guide.
import { sentencesOf, sentenceList, applySentences } from './sentence-swap.mjs';
import { doorsTurned } from './door-claims.mjs';

const NEG = "(?:\\b(?:no|not|none|nothing|never|neither|nor)\\b|n['’]t\\b)";
const SELF = '(?:guide|article|page|write-?up)';

// Every pattern was counted against 4,565 live guides before it went in
// (2026-12-24): the nine self-referring ones hit 810 of the 936 sentences found
// by hand and nothing else.
export const SELF_TALK = [
  // "this guide leaves the price out", "our page sticks to the dates"
  `\\b(?:this|our) ${SELF}\\b[^.!?\\n]{0,90}?(?:\\b(?:no|not|none|nothing|never|neither|nor|cannot|without|rather than|omits?|skips?|leaves? (?:out|it|them|that|those)|sticks? to|avoids?)\\b|n['’]t\\b)`,
  `(?:\\b(?:no|not|none|nothing|never|neither|nor|rather than|instead of)\\b|n['’]t\\b)[^.!?\\n]{0,110}?\\b(?:in|on|by|for|from|of) (?:this|our) ${SELF}\\b`,
  // "not listed here", "no setlist is given here"; but "first shown here in
  // 1930" and "knees don't have to be covered here" are about the place.
  `${NEG}[^.!?\\n]{0,110}?(?<!\\bbe )\\b(?:covered|published|listed|given|printed|reproduced|repeated|stated|confirmed|verified|named|quoted|detailed|described|set out)(?: [a-z]+)? here\\b(?! (?:in|by|for|on|at|since|until|as)\\b)`,
  `${NEG}[^.!?\\n]{0,80}?\\bappears? here\\b`,
  // the editors' "we"
  "\\bwe(?:['’]ve not| (?:do|can|could|have|did|are|wo)(?:n['’]t| not)| ca(?:n['’]t|nnot)|['’]re not|['’]d rather| would rather)(?: (?:be|been|have|had|yet|able|to|any|a|reliable|equivalent|specific|current|exact)){0,5} (?:weekday|crowd|confirmed|figures?|data|listed|listing|list|quote|quoting|publish(?:ed|ing)?|print(?:ed|ing)?|state|repeat|confirm|verif(?:y|ied)|vouch|guess|describe|invent|promise|name|send you there)\\b",
  '\\bwe (?:have|had) no (?:[a-z]+ ){0,2}(?:figures?|data|forecast|information|details?)\\b',
  '\\bwe (?:can|could) (?:confirm|verify|vouch for|describe)\\b',
  "\\bwe (?:can(?:['’]t|not)|won['’]t|wouldn['’]t) (?:give|tell) you\\b",
  '\\bwhen (?:we|this (?:guide|article|page)|this) (?:was |were )?(?:wrote|written|checked)\\b',
  // "a start time wasn't confirmed at the time of writing"; "lists daily hours
  // of 7:30am to 10pm at the time of writing" is a dated fact and stays.
  "(?:was|were|is|are|had|has|have)(?:n['’]t| not)(?: been| yet| yet been)? (?:confirmed|published|announced|verified|released|listed)[^.!?\\n]{0,70}\\b(?:at (?:the )?time of writing|as of (?:this )?writing)\\b",
  "\\b(?:at (?:the )?time of writing|as of (?:this )?writing)\\b[^.!?\\n]{0,70}(?:was|were|is|are|had|has|have)(?:n['’]t| not)(?: been| yet| yet been)? (?:confirmed|published|announced|verified|released|listed)\\b",
].map((s) => new RegExp(s, 'i'));

// Where the fact was read, instead of the fact. "Google Maps puts the pin on
// the wrong side of the river" is about the trip and stays: only opening
// hours and reviews are asked about.
const TIME = '\\b\\d{1,2}(?::\\d\\d)?\\s?(?:am|pm)\\b';
const DOOR = '\\b(?:open|opens|opening|clos(?:e|es|ed|ing)|shut|shuts|hours|lock-out)\\b';
const WEEKDAY = '\\b(?:mon|tues|wednes|thurs|fri|satur|sun)days?\\b';
const WEEK = 'week\\b(?![\'’]s (?:schedule|programme|program|menu|listings?|line-?up|plan|timetable))';
export const SOURCE_TALK = [
  '\\beditorial (?:summary|description|note)\\b',
  '\\bBestTime\\b',
  '\\b(?:crowd|foot-?traffic|footfall|visitor)[ -](?:data|forecasts?|patterns?)\\b[^.!?\\n]{0,40}\\b(?:shows?|puts?|says?|suggests?|has|have|marks?|points?)\\b',
  '\\bthe forecast (?:puts|shows|has|marks) (?:the )?(?:quiet|calm|busy|busiest|quietest|calmest|crowds?|weekday|weekend)',
  '\\bGoogle(?: Maps| Places)?(?:[\'’]s listing| listing)? (?:currently |now |also |still )?(?:lists?|shows?|gives?|says|records|files|has|marks|puts)\\b[^.!?\\n]{0,70}\\b(?:hours|open|opens|opening|closed|closes|closing|rat(?:ed|ing)|reviews?)\\b',
  '\\b(?:the|this|its|this week[\'’]s|the current)(?: Google)? listing (?:currently |now |also )?(?:says|shows|describes|gives|lists|puts|notes|calls|names)\\b(?! (?:which|whether))',
  '\\b(?:its|the|their|currently) listed (?:opening )?hours\\b',
  // "check the Google listing before you go", "these are the hours Google shows right now"
  '\\bGoogle(?: Maps)?(?:[\'’]s)? listing\\b',
  '\\bhours\\b[^.!?\\n]{0,40}\\bGoogle\\b[^.!?\\n]{0,20}\\b(?:shows?|lists?|gives?|has)\\b',
  // The writer is shown one week of hours and used to say so. "The desk has this
  // week's schedule" is a tip and stays, and so does "the band plays here this week".
  `${DOOR}[^.!?\\n]{0,70}\\b(?:this|the current) ${WEEK}`,
  `\\b(?:this|the current) ${WEEK}(?:['’]s)?[^.!?\\n]{0,70}(?:${DOOR}|${TIME})`,
].map((s) => new RegExp(s, 'i'));

// A heading is read as a promise. "The 9pm advantage" stood over a museum that
// shuts at 8 and "Beating the 4pm weekday close" over a cathedral that is open
// all day (2026-12-25: 92 such headings in 91 guides to places, most of them made
// from one odd day in one week's list or from the first hour of a forecast). Only
// in a guide to a place: "Saturday 8pm: the final" is what an event page is for.
const HOUR_HEADING = new RegExp(`${TIME}|${WEEKDAY}[^\\n]{0,40}${DOOR}|${DOOR}[^\\n]{0,40}${WEEKDAY}|${WEEKDAY}[^\\n]{0,12}\\b(?:rule|problem|trap|window|gap|catch|exception|half-hour)\\b`, 'i');

const ALL = [...SELF_TALK, ...SOURCE_TALK];

/** The words that make a sentence talk about the guide or its sources, or null. */
export function selfTalkMatch(sentence) {
  for (const re of ALL) { const m = String(sentence ?? '').match(re); if (m) return m[0].replace(/\s+/g, ' ').trim(); }
  return null;
}

/** The clock time or closing day a heading promises, or null. */
export const hourHeading = (heading) => String(heading ?? '').match(HOUR_HEADING)?.[0].trim() ?? null;

/**
 * Every such sentence in a draft, with the paragraph it sits in (lib/sentence-swap),
 * and in a guide to a place every heading that carries an hour.
 */
export const selfTalkItems = (out, { event = false } = {}) => sentencesOf(out, (s, heading) => Boolean(selfTalkMatch(s) || (heading && !event && hourHeading(s))));

/**
 * The one small request: only the sentences, with their paragraphs.
 * `event`: the timeless rule of an event page. Without it the tip below asks
 * for the very "check the official site" that rule forbids.
 */
export function selfTalkPrompt(items, { style = '', event = '' } = {}) {
  return `These sentences come from a finished travel guide. Each one talks about the guide itself, about what its writer does not know, or about where a fact was read. A reader wants the place, not that.

For every number, give the sentence that should stand in its place:
- Say only what is true of the place or useful on the day, taken from the sentence or its paragraph. Add nothing: no new fact, name, time or number.
- Something nobody knows is simply not mentioned. If the sentence tells readers where to find it (the gate, the venue's Instagram, the official site), keep that ${event ? 'as a fact, never as an instruction: "The organiser publishes the running order on its site."' : 'as a plain tip: "Check its Instagram for the day\'s hours."'}
- A fact is stated as the fact, not as something read somewhere: "Google currently lists it as open 9am to 5pm" becomes "It opens at 9am and closes at 5pm".
- The guide is read for years: "this week" is never in it, and what is true of one week only is left out.
- A heading (a paragraph that starts with #) that carries a clock time or a closing day becomes a heading about the same section without it: "Beating the 4pm weekday close" becomes "When the doors are open". When the hour is the sight itself (a sunrise, a drum roll at midnight), give the heading back unchanged.
- Do not repeat what another sentence of the paragraph already says. If nothing useful is left, give an empty string and the sentence is cut.
- If a sentence really is about the place and only looks like the others, give it back unchanged.
- Keep any markdown (bold, links) that still applies.${style ? `\n- ${style}` : ''}${event ? `\n- ${event}` : ''}

${sentenceList(items)}`;
}

/** Put the replacements in; one that still talks about the guide is refused. `facts`: names a replacement may use. */
export const applySelfTalk = (out, items, answers, { refuse = () => null, facts = '' } = {}) => applySentences(out, items, answers, {
  facts,
  refuse: (text, item) => { const still = selfTalkMatch(text) ?? (item.heading ? hourHeading(text) : null); return still ? `still talks about the guide ("${still}")` : doorsTurned(text, item.sentence) ?? refuse(text, item); },
});
