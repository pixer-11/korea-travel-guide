// What a sentence says about the doors: which minute, opening or closing, on
// which days.
//
// Repaired sentences are held against the table with it (hours-sentences.mjs).
// Looking at the numbers alone is not enough: "It opens at 6pm" for a place that
// CLOSES at 6pm has no number in it that the table lacks, and neither has "open
// daily, 9:30am to 5:30pm" for one that is shut on Mondays (Codex, 2026-12-24).
// A sentence this cannot read makes no claim; it never guesses. Read over every
// published guide on that day it found 8,383 such times, and 99% stood in the
// guide's own table in that role; most of the rest are another door's.
import { parseHoursLine } from '../audit-hours-claims.mjs';
import { clockTimes } from './clock-times.mjs';

export const WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const list = (days) => (days.length === 7 ? 'every day' : days.join(', '));

// ── the table ────────────────────────────────────────────────
/**
 * weekday → { closed, allDay, opens, closes, bounds, end, spans }: the sets are
 * minutes after midnight, `end` is the last closing time (past 1440 when it is
 * after midnight), `spans` the stretches [from, to] the doors are open.
 */
export function byDay(hours) {
  const out = new Map();
  for (const l of hours ?? []) {
    const p = parseHoursLine(l);
    if (!p) continue;
    const opens = new Set(p.ranges.map(([a]) => a % 1440)), closes = new Set(p.ranges.map(([, b]) => b % 1440));
    out.set(p.day, { closed: p.closed, allDay: p.ranges.some(([a, b]) => b - a >= 1440), opens, closes, bounds: new Set([...opens, ...closes]), end: Math.max(0, ...p.ranges.map(([, b]) => b)), spans: p.ranges });
  }
  return out;
}

// ── the days ─────────────────────────────────────────────────
const NAME = '(mon|tues|wednes|thurs|fri|satur|sun)days?';
const ONE_DAY = new RegExp(String.raw`\b${NAME}\b`, 'gi');
const DAY_RANGE = new RegExp(String.raw`\b${NAME}\s*(?:to|through|until|till|–|—|-)\s*${NAME}\b`, 'gi');
const dayOf = (word) => WEEK.find((d) => d.toLowerCase().startsWith(word.toLowerCase()));
// "Mon–Sat", "(Fri/Sat)": short names count beside a dash, a slash or a bracket,
// where "sun" and "sat" cannot be the words they also are.
const SHORT = 'mon|tues?|weds?|thurs?|thu|fri|sat|sun';
const SHORT_DAY = new RegExp(String.raw`(?:(?<=[–—/&(,-]\s?)|(?=\w+\s?[–—/&)-]))\b(${SHORT})\b`, 'gi');

/** The weekdays a sentence names; "Tuesday to Sunday" and "weekends" spelled out. */
export function namedDays(sentence) {
  const s = String(sentence).replace(SHORT_DAY, (_, w) => dayOf(w.slice(0, 3)));
  const days = new Set();
  for (const m of s.matchAll(ONE_DAY)) days.add(dayOf(m[1]));
  for (const m of s.matchAll(DAY_RANGE)) {
    const to = WEEK.indexOf(dayOf(m[2]));
    for (let i = WEEK.indexOf(dayOf(m[1])), n = 0; n < 7; i = (i + 1) % 7, n++) { days.add(WEEK[i]); if (i === to) break; }
  }
  if (/\bweekdays?\b/i.test(s)) WEEK.slice(0, 5).forEach((d) => days.add(d));
  if (/\bweekends?\b/i.test(s)) WEEK.slice(5).forEach((d) => days.add(d));
  return WEEK.filter((d) => days.has(d));
}

const EVERY_DAY = /\bevery day\b|\bdaily\b|\b(?:seven|7) days\b/i;
// "Closed on Monday and open 10am–5pm every other day": the times belong to the
// days the sentence does not name.
const OTHER_DAYS = /\bevery other day\b|\b(?:other|most|some|those|these|all|remaining) (?:days|nights|evenings|weekdays|weekends)\b|\brest of the week\b|\bexcept\b|\bapart from\b|\bother than\b|\botherwise\b/i;
const DAY_OFF = new RegExp(String.raw`\b(?:closed|closes|shuts?)\b(?![^.;]{0,14}\d)[^.;]{0,24}\b${NAME}\b|\b${NAME}\b[^.;,]{0,16}\b(?:closed|shut|off)\b(?![^.;]{0,6}\d)`, 'i');

/** The weekdays a sentence is about: the whole week when it names none, or names the day off. */
export function daysNamed(sentence) {
  const s = String(sentence), days = namedDays(s);
  return days.length && !EVERY_DAY.test(s) && !OTHER_DAYS.test(s) && !DAY_OFF.test(s) ? days : [...WEEK];
}

// ── the times ────────────────────────────────────────────────
// Words that may stand between a door word and its time without making it the
// time of something else: "open daily from around 9am", "closes on Fridays at 8pm".
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|march|april|may|june|july|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
// One separator at a time, a number only as a whole ("1:99" is one, never "1" and
// "99"), and no word that is also a word in -ly ("early"): two ways to read a link
// double the work with every link of a long list.
const LINK = new RegExp(String.raw`^(?:[\s,(:/&*_–—-]|\b(?:at|by|from|between|about|around|sharp|[a-z]{3,}ly|usual|same|simple|regular|every|each|both|all|day|days|week|year(?:-round)?|night|morning|mornings|evening|evenings|on|in|the|a|of|and|or|to|through|until|till|is|are|run|runs|keeps?|going|start|starts|begin|begins|end|ends|finish|finishes|as|late|later|earlier|only|just|again|for|lunch|dinner|breakfast|time|times|hours?|doors?|gates?|set|listed|posted|seven|except|apart from|weekdays?|weekends?|summer|winter|spring|autumn|fall|season|months?|noon|midnight|midday|${SHORT}|am|pm|[ap]\.m\.|(?<!\d)\d{1,2}(?::\d{2}(?!\d)|(?!:?\d))(?:am|pm)?)(?![a-z])|${NAME}|\b${MONTH}\b)*$`, 'i');
const DOOR_WORD = /\blast (?:entry|entries|admissions?)\b|\b(?:re-?)?open(?:s|ed|ing)?\b|\bclos(?:es|ed|ing|ure)\b|\bclose\b(?!\s+(?:to|by|at hand)\b)|\bshut(?:s|ting)?\b|\bhours\b/gi;
// "The busiest weekend hours run from 9am to 3pm" are not the doors'.
const OTHER_HOURS = /\b(?:bus(?:y|ier|iest)|calm(?:er|est)?|quiet(?:er|est)?|peak|off-peak|rush|hot(?:ter|test)?|warm(?:er|est)?|cool(?:er|est)?|best|good|golden|evening|morning|afternoon|midday|lunch|dinner|brunch|daylight|daytime|night|early|late|later|last|first|final|few|two|three|four|several|crowd(?:ed|s)?|prime|popular|comfortable|heaviest|after-work|avoid|\d+)(?:\s+[\w-]+){0,2}\s*$/i;
const PAIR = /^\s*(–|—|-|to|until|till|through|and)\s*$/i;
const UNTIL = /\b(?:until|till|to|through)\s*(?:about|around|roughly|nearly|as late as)?\s*$/i;
const NOT = /(?:\b(?:not|only|never|nothing|no longer)|n['’]t)\b[^.;,]{0,24}$/i;
// What follows a stretch of time that is a lull or a crowd and not a schedule.
const A_STRETCH = /^\)?\s*(?:weekday |weekend |weekly )?(?:window|slot|stretch|lull|gap|peak|rush|period|block|is|are|was|tends?|stays?|draws?|sees?|brings?)\b/i;

// The days a time is given for, when they stand right beside it: "Tuesday to
// Sunday from 9am", "closes at 5pm on Mondays", "On Sundays the museum closes at".
const DAY_WORDS = String.raw`(?:[\s,(/&–—-]|\b(?:on|at|the|every|each|all|and|to|through|until|till|or|week|a|both|nights?)\b|\bfrom(?=\s+${NAME})|\b${NAME}\b|\bweekdays?\b|\bweekends?\b|\bdaily\b|\bday\b|\b(?:seven|7) days\b|\b(?:${SHORT})\b)`;
const DAYS_AFTER = new RegExp(`^${DAY_WORDS}+`, 'i');
const DAYS_BEFORE = new RegExp(String.raw`(?:^|[,;:.(]\s*|\b(?:because|since|and|but|while|though|although|so|as)\s+)(${DAY_WORDS}+)(?:(?:the|its|it|they|doors?|gates?)\b[\s\w'’-]{0,34})?$`, 'i');
const NEXT_PART = new RegExp(String.raw`[,;]|\band\b(?!\s+(?:on\s+)?${NAME.replace('(', '(?:')})`, 'i');
const spelled = (part) => (EVERY_DAY.test(part) && !OTHER_DAYS.test(part) ? [...WEEK] : namedDays(part));
/** The day words right behind a time. "…2–5pm, and on weekends it switches to…": those open the next clause. */
function daysAfter(rest) {
  const part = DAYS_AFTER.exec(rest)?.[0] ?? '';
  if (!/\b(?:the|its)\s*$/i.test(part) && !/^(?:it|they|there|you|hours?|doors?|gates?)\b/i.test(rest.slice(part.length))) return part;
  const cut = [...part.matchAll(/[,;(]|\band(?=\s+(?:on|at|every|the)\b)|\bbut\b/gi)].at(-1);
  return cut ? part.slice(0, cut.index) : part;
}
/** The weekdays something in a sentence, from `start` to `end`, is said for; empty when it is tied to none. */
export const daysBeside = (s, start, end) => [DAYS_BEFORE.exec(s.slice(0, start))?.[1], daysAfter(s.slice(end))].map((x) => spelled(x ?? '')).find((x) => x.length) ?? [];
// "Closes at 5pm except on weekends, when it closes at 6pm": the first time is
// for the days not named, the second for the named ones.
const EXCEPT = new RegExp(String.raw`\b(?:except|apart from|other than)\b(?:\s+(?:for|on|at))?(${DAY_WORDS}+)`, 'i');
const exception = (s) => {
  const m = EXCEPT.exec(s), days = m ? namedDays(m[1]) : [];
  return days.length ? { at: m.index, days } : null;
};

/**
 * The opening, closing and last-entry times a sentence gives.
 * @param {string} sentence
 * @returns {{ role: 'opens' | 'closes' | 'last', text: string, index: number, mins: number[], days: string[], till?: number[] }[]}
 *   `days`: the weekdays it is given for, empty when the sentence ties it to none;
 *   `till`: the closing minutes when the two are given as one stretch, "9am–5pm"
 */
export function doorTimes(sentence) {
  const s = String(sentence ?? '');
  const times = clockTimes(s);
  const words = [...s.matchAll(DOOR_WORD)]
    .filter((m) => !/^hours$/i.test(m[0]) || !OTHER_HOURS.test(s.slice(Math.max(0, m.index - 60), m.index)))
    .map((m) => ({ at: m.index, end: m.index + m[0].length, w: m[0].toLowerCase() }));
  const out = [];
  let prev = null; // { word, opens, closes }: what the last times of this door word were
  for (let k = 0; k < times.length; k++) {
    const t = times[k], next = times[k + 1], end = t.index + t.text.length;
    const gap = next ? PAIR.exec(s.slice(end, next.index))?.[1].toLowerCase() : null;
    const pair = Boolean(gap) && (gap !== 'and' || /\bbetween\s*$/i.test(s.slice(0, t.index)));
    if (pair) k++;
    const stop = pair ? next.index + next.text.length : end;
    const word = words.filter((x) => x.end <= t.index).at(-1);
    const same = prev && word && prev.word === word;
    const add = (role, x, days = [], till = null) => { out.push({ role, text: x.text, index: x.index, mins: x.mins, days, ...(till && { till }) }); prev = { ...(prev?.word === word ? prev : {}), word, end: stop, [role]: x.mins[0] }; };
    const said = pair ? null : /^\s*(opening|close|closing|closure|last (?:entry|admission))\b(?!\s*(?:window|hours|period))/i.exec(s.slice(end)), noun = said?.[1].toLowerCase();
    // "The 10am opening on Thursday": the day stands behind the noun, or before it all.
    if (noun) { add(noun === 'opening' ? 'opens' : /^last/.test(noun) ? 'last' : 'closes', t, daysBeside(s, t.index, end + said[0].length)); continue; }
    if (!word) continue;
    const link = s.slice(word.end, t.index), before = s.slice(0, word.at);
    if (!LINK.test(link) || /\b24[\s-]?hours?\b/i.test(link) || /^\s*hour\b/i.test(s.slice(stop))) continue;
    // "Opens 10am–5pm, and mornings from 10am to 11am are calm": no longer the doors.
    if (same && /\b(?:morning|afternoon|evening|night|hour)s?\b/i.test(s.slice(prev.end, t.index))) continue;
    if (/^last/.test(word.w)) { if (!pair && !same) add('last', t, spelled(`${link} ${daysAfter(s.slice(stop))}`)); continue; }
    const shuts = /^(?:clos|shut)/.test(word.w) && !/\bopen(?:ing)? to $/i.test(before);
    // "The 5pm close", "before close", but not "it doesn't close until 2am".
    const named = /^(?:opening|closing|closure)$/.test(word.w)
      || (word.w === 'close' && /\b(?:the|a|its|their|before|after|at|until|till|by|near|from)\s+(?:[\w:.]+\s+)?$/i.test(before));
    // "between opening and 11am", "the 4pm close, a 2:30pm arrival".
    if (named && /^\s*,?\s*(?:and|or|a|the)\b/i.test(link)) continue;
    // "right at opening, 9am to 11am", "the last hour before closing, 5–6pm": a time to come.
    const moment = (named && /\b(?:at|before|after|from|since|until|till|to|by|near|around)\s+(?:[\w/-]+\s+){0,3}$/i.test(before))
      || (/^(?:opens|closes)$/.test(word.w) && /\b(?:before|after|when|as|until|till)\s+(?:it|they|(?:the|each|every)\s+[\w-]+)\s+$/i.test(before) && pair);
    const until = UNTIL.test(link);
    // "5pm on Mondays and 8pm on Fridays": Monday stays with the time before it.
    const tied = same ? [s.slice(prev.end, t.index).split(NEXT_PART).at(-1)] : [link, DAYS_BEFORE.exec(before)?.[1]];
    const days = [...tied, daysAfter(s.slice(stop))].map((x) => spelled(x ?? '')).find((x) => x.length) ?? [];
    if (named && until) continue; // "from opening until 11am"
    if (pair) {
      if (A_STRETCH.test(s.slice(stop))) continue;
      if (moment) add(shuts ? 'closes' : 'opens', shuts ? next : t);
      else if (!shuts || same) { add(shuts ? 'closes' : 'opens', t, days, shuts ? null : next.mins); add(shuts ? 'opens' : 'closes', next, days); }
      // "Closed 1pm–3pm" is a break; "closed Mondays and runs 9am–5pm", "opens later and closes earlier, 11am to 4pm" are not.
      else if (!/\b(?:and|or|runs?|early|late|earlier|later)\b/i.test(link)) { add('closes', t); add('opens', next); }
      continue;
    }
    if (moment) add(shuts ? 'closes' : 'opens', t);
    else if (/\b(?:end|finish)(?:e?s)?\b/i.test(link)) add('closes', t, days);
    else if (/\b(?:start|begin)s?\b/i.test(link)) add('opens', t, days);
    else if (until) {
      if (shuts) add(same || /\bruns?\b/i.test(link) || NOT.test(before) ? 'closes' : 'opens', t, days);
      else add(word.w !== 'hours' && NOT.test(before) ? 'opens' : 'closes', t, days);
    } else if (!shuts && /\bfrom\s*(?:about|around|roughly)?\s*$/i.test(link)) add('opens', t, days);
    else if (same) {
      // "9am–4:40pm (10am on Mondays)", "8am to 10pm (11pm on Fridays)": the end it lies nearer to.
      const far = (x) => (x === undefined ? Infinity : Math.min(Math.abs(x - t.mins[0]), 1440 - Math.abs(x - t.mins[0])));
      add(far(prev.opens) <= far(prev.closes) ? 'opens' : 'closes', t, days);
    } else add(shuts ? 'closes' : 'opens', t, days);
  }
  const ex = exception(s);
  if (ex) {
    for (const c of out) {
      // "…except on weekends, when it closes at 6pm", but "every day except Monday, 9am–8pm".
      const its = c.index > ex.at && (out.some((x) => x.role === c.role && x.index < ex.at) || /\b(?:when|where|with|then)\b/i.test(s.slice(ex.at, c.index)));
      const rest = c.days.filter((d) => !ex.days.includes(d));
      if (its) c.days = c.days.length ? c.days : ex.days;
      else c.days = rest.length ? rest : WEEK.filter((d) => !ex.days.includes(d));
    }
  }
  return out;
}

/** The weekdays a sentence says the doors are open on, with or without a time: "open daily", "opens Tuesday to Sunday". */
function openDays(s) {
  if (/\?["”')*_]*\s*$/.test(s) || DAY_OFF.test(s) || OTHER_DAYS.test(s.replace(EXCEPT, ' '))) return [];
  const without = exception(s)?.days ?? [], days = new Set();
  for (const m of s.matchAll(/\bopens?\b(?![ -]air)(?:\s+(?:to|for)\s+(?:the\s+public|visitors|everyone))?/gi)) {
    if (!NOT.test(s.slice(0, m.index))) spelled(daysAfter(s.slice(m.index + m[0].length))).forEach((d) => days.add(d));
  }
  return WEEK.filter((d) => days.has(d) && !without.includes(d));
}

const GO_ON = new RegExp(String.raw`\b(?:visit|go|come|arrive|try|aim for|plan (?:for|on|a visit (?:for|on)))\b(?:\s+(?!around\b|non-)[\w-]+){0,4}?\s+(?:(?:on|for|at|this)\s+)?(?:an?\s+|the\s+)?(?:${NAME}|weekends?)\b(?!\s+best\b)`, 'gi');
const NO_ADVICE = /(?:\b(?:not|never|avoid\w*|skip\w*|rather than|instead of|before|check|unless|if|when|who|travell?ers|visitors)\b|n['’]t\b)[^.;]*$/i;
const A_WARNING = /^[^.;]{0,25}\b(?:closed|shut|locked|means?|expecting|find|instead)\b/i;
/** The days a sentence tells the reader to come on: "so visit on Sunday". */
const plannedDays = (s) => [...s.matchAll(GO_ON)]
  .filter((m) => !NO_ADVICE.test(s.slice(Math.max(0, m.index - 40), m.index + m[0].length)) && !A_WARNING.test(s.slice(m.index + m[0].length)))
  .map((m) => namedDays(m[0].slice(m[0].search(new RegExp(String.raw`\b(?:${NAME}|weekends?)\b`, 'i')))));

/**
 * A rewording that knows no table: a minute the sentence gave as the opening may
 * not come back as the closing. "Open 9am to 5pm" is not "opens at 5pm".
 */
export function doorsTurned(text, said) {
  const before = doorTimes(said), gave = (c, turned) => before.some((b) => (b.role !== c.role) === turned && b.mins.some((m) => c.mins.includes(m)));
  const c = doorTimes(text).find((x) => gave(x, true) && !gave(x, false));
  return c ? `${c.text} is not when it ${c.role}` : null;
}

// ── the check ────────────────────────────────────────────────
/** A minute after midnight belongs to the night before where the doors shut after it. */
export const ofTheNight = (min, day) => (day?.end > 1440 && min < Math.min(...day.opens) ? min + 1440 : min);
/** Is "9am–5pm" one stretch of that day, or do the doors shut in between? */
const inOne = (day, { mins, till }) => Boolean(day?.spans.some(([a, b]) => mins.includes(a % 1440) && till.includes(b % 1440)));
export const broken = (day, c) => Boolean(day) && !inOne(day, c) && c.mins.some((m) => day.opens.has(m)) && c.till.some((m) => day.closes.has(m));
/** The sentence tells of the break itself. */
const told = (s, claims, c) => /\b(?:breaks?|lunch|siesta|midday|noon|pauses?|gap|interval|in between|reopens?|split)\b/i.test(s)
  || claims.some((x) => x.role === 'closes' && x.mins.some((m) => m > Math.min(...c.mins) && m < Math.max(...c.till)));
// "Daily from 9am to 6pm, later on Fridays": it says itself that a day differs.
const VARIES = /\b(?:late|later|earlier|longer|shorter|extended|depending|var(?:y|ies))\b/i;
// "In summer it closes at 7pm", "8am–5pm from October 1": a time of another
// season than the table's, when its own part of the sentence says so, or the
// sentence begins with it. "Hours change with the season" says nothing of the kind.
const SEASON = new RegExp(String.raw`\b${MONTH}\b|\b(?:summer|winter|(?<!hot )spring(?!-)|autumn|ramadan|christmas|new year)\b`, 'i');
// Two month names joined by a range word: a bare "in March" is not a season.
const A_MONTH = '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const PART_OF_MONTH = String.raw`(?:(?:the\s+)?(?:end|start|beginning|middle)\s+of\s+|(?:mid|early|late)[\s-]+|\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?)?`;
const MONTH_RANGE = new RegExp(String.raw`\b${A_MONTH}\b(?:\s+\d{1,2}(?:st|nd|rd|th)?)?\s*(?:to|through|until|till|–|-)\s*${PART_OF_MONTH}${A_MONTH}\b|\bbetween\s+${PART_OF_MONTH}${A_MONTH}\b(?:\s+\d{1,2}(?:st|nd|rd|th)?)?\s+and\s+${PART_OF_MONTH}${A_MONTH}\b`, 'i');
/**
 * Is the time at `at` pinned to a range of months? Only the clause it sits in
 * counts: "From March to September, gates open at 7am; arrive at 6am for photos"
 * pins 7am, not the 6am advice after the semicolon (Codex review, 10-15).
 */
export function inMonthRange(s, at) {
  const end = s.indexOf(';', at);
  return MONTH_RANGE.test(s.slice(s.lastIndexOf(';', at) + 1, end < 0 ? s.length : end));
}
// "Doors may close early" is no month.
const inSeason = (s) => SEASON.test(s.replace(/\b(?:may|march)\b/g, ' '));
export const seasonal = (s, at) => {
  const from = [...s.slice(0, at).matchAll(/[,;.()]\s|\band\b|\bbut\b/gi)].at(-1)?.index ?? 0;
  const next = /[,;.()]\s|\band\b|\bbut\b/i.exec(s.slice(at));
  return inSeason(s.slice(0, Math.min(30, at))) || inSeason(s.slice(from, next ? at + next.index : undefined)) || inMonthRange(s, at);
};

/**
 * What is wrong with the opening and closing times a rewritten sentence gives,
 * or null.
 * @param {string} text
 * @param {{ now: string[], said?: string, old?: string[][] }} o  `now`: the table; `said`: the sentence
 *   it replaces, whose other doors (a café, a last tour) may stay; `old`: the
 *   tables the guide was written from, whose times may not
 */
export function doorProblem(text, { now, said = '', old = [] }) {
  const cur = byDay(now);
  if (!cur.size) return null;
  const claims = doorTimes(text), before = doorTimes(said), were = old.map(byDay);
  const has = (table, role, days, mins) => days.filter((d) => mins.some((m) => table.get(d)?.[role].has(m)));
  // "It is open daily", "so visit on Sunday": a day off promised without a time.
  // What the old sentence said as well, of a table that was shut on that day too, is about something else.
  const shut = (table, days) => days.filter((d) => table.get(d)?.closed);
  const always = openDays(said), promised = shut(cur, openDays(text)).filter((d) => !always.includes(d) || were.some((w) => w.has(d) && !w.get(d).closed));
  if (promised.length) return `it is closed on ${list(promised)}`;
  const planned = plannedDays(said).flat(), plan = plannedDays(text).find((days) => days.length && shut(cur, days).length === days.length && !days.every((d) => planned.includes(d) && were.some((w) => w.get(d)?.closed)));
  if (plan) return `it sends the reader there on ${list(plan)}, when it is closed`;
  for (const c of claims) {
    if (c.role === 'last') {
      const days = (c.days.length ? c.days : WEEK).filter((d) => cur.get(d) && !cur.get(d).closed && !cur.get(d).allDay);
      // Google often gives the last entry as the closing time, so the same minute
      // is fine, unless the doors used to shut later than that.
      const later = (m) => were.some((w) => days.some((d) => w.get(d)?.end > ofTheNight(m, w.get(d))));
      const inTime = (m, day) => { const at = ofTheNight(m, day); return at < day.end || (at === day.end && !later(m)); };
      if (days.length && !days.some((d) => c.mins.some((m) => inTime(m, cur.get(d))))) return `nobody gets in at ${c.text}, when it is closed`;
      if (said && !before.some((b) => b.role === 'last' && b.mins.some((m) => c.mins.includes(m)))) return `nobody gave a last entry at ${c.text}`;
      continue;
    }
    const on = has(cur, c.role, WEEK, c.mins);
    // "Open from 9am to 5pm" where the doors shut from noon to two.
    if (c.till && !told(text, claims, c)) {
      const split = (c.days.length ? c.days : WEEK).filter((d) => broken(cur.get(d), c)), whole = WEEK.some((d) => inOne(cur.get(d), c));
      if (split.length && (c.days.length || !whole)) return `the doors shut in between on ${list(split)}`;
    }
    if (on.length) {
      // "Open daily from 9:30am" where Monday is a day off, "closes at 6pm on
      // weekdays" where only Friday does. A day the sentence comes back to with
      // a time of its own is an exception and not a mistake.
      if (OTHER_DAYS.test(text.replace(EXCEPT, ' ')) || DAY_OFF.test(text)) continue;
      const own = new Set(claims.filter((x) => x !== c && x.role === c.role).flatMap((x) => x.days));
      const not = c.days.filter((d) => !on.includes(d) && !own.has(d) && cur.has(d) && !cur.get(d).allDay);
      // "On weekdays the doors open at 5pm" is fair where Tuesday is the day off.
      const off = not.filter((d) => cur.get(d).closed && (EVERY_DAY.test(text) || namedDays(text.replace(/\bweek(?:day|end)s?\b/gi, '')).includes(d)));
      const other = not.filter((d) => !cur.get(d).closed);
      if (off.length) return `it is closed on ${list(off)}`;
      if (other.length && !VARIES.test(text)) return `${c.text} is not when it ${c.role} on ${list(other)}`;
      continue;
    }
    const same = before.find((b) => b.role === c.role && b.mins.some((m) => c.mins.includes(m)));
    const stale = were.some((w) => has(w, c.role, WEEK, c.mins).length);
    if (same && (!stale || (seasonal(text, c.index) && seasonal(said, same.index)))) continue;
    return `${c.text} is not when it ${c.role}`;
  }
  return null;
}
