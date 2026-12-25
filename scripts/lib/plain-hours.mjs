// Opening hours are said the way they usually are.
//
// "At the moment it opens 9am–5pm every day of the week." The writer was told
// that the hours it gets are "the schedule for THIS WEEK" and that one week is
// no year-round fact, and it said so out loud: on 2026-12-25 519 of 4,574 live
// guides carried 1,230 such sentences, up to five in one guide. A guide is read for
// years. The word tells nobody anything (the hours box beside the text is
// refreshed on its own), and a page full of it reads as if a machine had typed it.
//
// Only the word goes, and only from a sentence that gives hours. No model, no
// new wording: "It currently opens at 9am" is "It opens at 9am".
import { splitSentences } from './invented-outcomes.mjs';

const NOW = '(?:currently|at the moment|right now|at present)';
const TIME = '\\b\\d{1,2}(?:[:.]\\d\\d)?\\s?[ap]\\.?m\\b\\.?|\\b\\d{1,2}:\\d\\d\\b|\\b(?:noon|midnight)\\b';
const DAYS = '\\b(?:mon|tues|wednes|thurs|fri|satur|sun)days?\\b|\\bweek(?:day|end)s?\\b|\\bdaily\\b|\\bevery day\\b|\\b(?:seven|7) days\\b|\\b24[ -]hours?\\b';
const DOORS = '\\b(?:open|opens|opening|clos(?:e|es|ed|ing)|shut|shuts|hours|last (?:entry|admission|orders?))\\b';
const has = (s, re) => new RegExp(re, 'i').test(s);
// A repair, a strike, a festival: there the word can be the news itself.
const NEWS = '\\b(?:repair\\w*|renovat\\w*|restor\\w*|refurbish\\w*|re-?buil\\w*|reconstruct\\w*|construction|scaffold\\w*|mainten\\w*|damag\\w*|flood\\w*|fire|storm\\w*|strike|landslide|until further notice|temporar\\w*|suspend\\w*|undergoing|(?:is|are) being)\\b';
/** A list mark, a bold label and an opening quote may stand in front of the first word. */
const LEAD = '^(\\s*(?:(?:[-*+]|\\d+[.)]|>)\\s+)?(?:\\*\\*[^*]+\\*\\*:?\\s+)?["\'“‘(*_]*)';

function plainSentence(s) {
  if (!has(s, `\\b${NOW}\\b`) || has(s, NEWS)) return s;
  if (!has(s, TIME) && !(has(s, DAYS) && has(s, DOORS))) return s;
  // "At the moment the doors open, the queue moves" is the instant, not the present.
  const instant = /^\W*at the moment ((?:the|its?|a)\b[^,\d]*\b(?:open|close|shut)s?\b[^,\d]*),\s+(?:the|an?|you|your|people|crowds?|everyone|queues?|lines?|staff)\b/i.exec(s);
  if (instant && !has(instant[1], DAYS)) return s;
  return s
    .replace(new RegExp(`${LEAD}(${NOW})(?! (?:of|when|that|you)\\b),?\\s+(\\S)`, 'i'), (m, lead, now, c) => lead + (/^\p{Lu}/u.test(now) ? c.toUpperCase() : c))
    .replace(new RegExp(`,\\s+${NOW},`, 'gi'), ',')
    .replace(new RegExp(`\\s+${NOW}(?=\\s*(?:[.,;:!?)]|$))`, 'gi'), '')
    .replace(new RegExp(`\\s+${NOW}(?! (?:of|when|that|you|on (?:show|display|view)|showing|hosting|housing|home|under)\\b)(?=\\s)`, 'gi'), '');
}

/** @param {string} text  a field or a whole Markdown body */
export function plainHours(text) {
  if (typeof text !== 'string' || !has(text, `\\b${NOW}\\b`)) return text;
  return text.split('\n').map((line) => (/^\s*#/.test(line) ? line : splitSentences(line).map(plainSentence).join(''))).join('\n');
}
