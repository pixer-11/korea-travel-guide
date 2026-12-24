// Which sentences of a guide rest on its opening hours, and how to ask for the
// ones the new hours made false (fix-hours-claims.mjs).
//
// The repair used to rewrite the whole article: about seven cents a guide, and
// every correct sentence at the mercy of the rewrite, then four translations in
// full because nothing said which sentence had changed. From 2026-12-24 the
// daily re-check really brings new hours (lib/hours-recheck.mjs), a dozen guides
// a day in the first weeks, so only the sentences travel.
import { splitSentences } from './invented-outcomes.mjs';
import { applySentences, sentencesOf, sentenceList } from './sentence-swap.mjs';
import { selfTalkMatch } from './self-talk.mjs';
import { clockTimes } from './clock-times.mjs';
import { WEEK, broken, byDay, daysBeside, daysNamed, doorProblem, doorTimes, list, ofTheNight } from './door-claims.mjs';
import { dayGroupLabel, hourRuns24, quietWindowSummaryWithinHours } from './quiet-window.mjs';
import { busyDayGroups } from '../../src/lib/busyness.mjs';

const DAY = /\b(?:mon|tues|wednes|thurs|fri|satur|sun)days?\b|\bweek(?:end|day)s?\b|\bevery day\b|\bdaily\b|\bseven days\b|\byear[- ]round\b|\ball year\b/i;
const DOORS = /\b(?:open|opens|opened|opening|close|closes|closed|closing|shut|shuts|hours|gates?|doors?|last (?:entry|admission)|day off)\b/i;
const ANY_HOUR = /\b24[\s-]?hours?\b|\b24\/7\b|\baround the clock\b|\bday (?:and|or) night\b|\bat any hour\b|\bany time of (?:the )?(?:day|night)\b|\bnever (?:closes|shuts)\b|\balways open\b/i;
// "Go on Monday morning": the auditor (audit-hours-claims) reports it when Monday
// is a closed day, so it has to be among the sentences that travel.
const DAY_PLAN = /\b(?:mon|tues|wednes|thurs|fri|satur|sun)days?\b[^.]{0,60}\b(?:visit|go|arrive|mornings?|afternoons?|evenings?)\b|\b(?:visit|go|arrive|come|aim)\b[^.]{0,40}\b(?:mon|tues|wednes|thurs|fri|satur|sun)days?\b/i;

// "an hour before closing", "right after opening": advice tied to the door.
const BY_THE_DOOR = /\b(?:at|before|after|around|until|till|near|towards?|by|from) (?:the )?(?:opening|closing)\b(?! (?:of|to|the)\b)|\b(?:opening|closing) time\b/i;

/** A sentence that names a clock time, or says when the place opens or shuts. */
export const isHoursSentence = (s) => ANY_HOUR.test(s) || (DAY.test(s) && DOORS.test(s)) || DAY_PLAN.test(s) || clockTimes(s).length > 0;

// "The light show runs every hour until midnight", "the last train leaves at
// 10pm": a time that is not the doors', though it may be the same minute.
const OTHER_TIMES = /\b(?:(?:light|laser|sound|water|fountain|fire|night|evening|puppet) (?:and \w+ )?shows?|sparkl\w+|illuminations?|performances?|concerts?|ceremon(?:y|ies)|parades?|screenings?|feedings?|prayers?|mass(?:es)?|trains?|ferr(?:y|ies)|flights?|sunset|sunrise|sun (?:sets|rises|goes down|comes up)|tides?)\b/i;
/** The clock times of a sentence that belong to a show, a train or the sun. */
function othersTimes(sentence) {
  const doors = new Set(doorTimes(sentence).map((t) => t.index));
  let at = 0;
  return clauses(sentence).flatMap((c) => c.split(/\bor\b/)).flatMap((c) => {
    const start = sentence.indexOf(c, at);
    at = start + c.length;
    return OTHER_TIMES.test(c) ? clockTimes(c).map((t) => ({ ...t, index: start + t.index })).filter((t) => !doors.has(t.index)) : [];
  });
}

// ── what moved, day by day ───────────────────────────────────
const says = (min) => {
  const h = Math.floor(min / 60), m = min % 60;
  return min === 0 ? 'midnight' : min === 720 ? 'noon' : `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`;
};

/** One table or several, as a list of tables; the empty ones left out. */
const tablesOf = (was) => (Array.isArray(was?.[0]) ? was : [was]).filter((t) => t?.length);

/**
 * What the prose may still take from the old table, beyond what hoursProblems
 * reports: "closes at 5pm" is inside the new 9-to-6 day, so no checker calls it
 * a contradiction, and it is wrong all the same. Compared weekday by weekday:
 * "on Mondays it closes at 6pm" is stale when only the weekdays moved to 5pm.
 * These are leads and not verdicts, for a train or a café next door can leave at
 * the same minute; the model decides, and keeps the sentence when it holds.
 * @param {string[]} sentences
 * @param {string[] | string[][]} was  the hours the guide was written from. Several
 *   tables when the hours moved again before the text had been put right: a
 *   repair half done quotes the one in between
 * @param {string[]} now  the hours it carries now; empty when they were taken off
 * @returns {string[]}
 */
export function staleHints(sentences, was, now) {
  return [...new Set(tablesOf(was).flatMap((table) => leads(sentences, table, now)))];
}

function leads(sentences, was, now) {
  const old = byDay(was), cur = byDay(now);
  if (!old.size) return [];
  const gone = cur.size === 0;
  const newlyClosed = WEEK.filter((d) => cur.get(d)?.closed && old.get(d) && !old.get(d).closed);
  const newlyOpen = WEEK.filter((d) => old.get(d)?.closed && cur.get(d) && !cur.get(d).closed);
  const neverShut = WEEK.some((d) => old.get(d)?.allDay) && (gone || WEEK.some((d) => old.get(d)?.allDay && !cur.get(d)?.allDay));
  const out = [];
  for (const s of sentences) {
    const days = daysNamed(s);
    const at = `"${s.length > 90 ? `${s.slice(0, 87)}…` : s}"`;
    const others = new Set(othersTimes(s).map((t) => t.index));
    for (const t of clockTimes(s)) {
      if (others.has(t.index)) continue;
      for (const min of t.mins) {
        const moved = days.filter((d) => old.get(d)?.bounds.has(min) && !cur.get(d)?.bounds.has(min));
        if (moved.length) out.push(`${at} says ${t.text}: ${says(min)} was an opening or closing time of the old table (${list(moved)})${gone ? '' : ' and is not one now'}`);
      }
    }
    // "9am to 5pm" of a place that now shuts from noon to two: both ends still hold.
    for (const t of doorTimes(s).filter((x) => x.till)) {
      const split = (t.days.length ? t.days : days).filter((d) => broken(cur.get(d), t) && old.get(d)?.opens.size && !broken(old.get(d), t));
      if (split.length) out.push(`${at} gives ${t.text} and the closing time as one stretch; the doors now shut in between (${list(split)})`);
    }
    // "Last entry 5pm" of a place that shut at 6 and now shuts at 5.
    for (const t of doorTimes(s).filter((x) => x.role === 'last')) {
      const open = days.filter((d) => cur.get(d)?.end && !cur.get(d).allDay);
      const late = open.filter((d) => t.mins.every((m) => { const min = ofTheNight(m, old.get(d)?.end > 1440 ? old.get(d) : cur.get(d)); return min >= cur.get(d).end && min < (old.get(d)?.end ?? 0); }));
      if (late.length) out.push(`${at} gives ${t.text} as the last entry, and the doors now shut at or before that (${list(late)}): say that last entry is before closing, without a time`);
    }
    if (gone && (DOORS.test(s) || BY_THE_DOOR.test(s))) out.push(`${at} speaks of opening or closing`);
    if (neverShut && ANY_HOUR.test(s)) out.push(`${at} speaks of a place that never closes; it ${gone ? 'has no hours we know of' : 'now has hours'}`);
    if (!DAY.test(s) || !(DOORS.test(s) || DAY_PLAN.test(s))) continue;
    const shut = newlyClosed.filter((d) => days.includes(d)), opened = newlyOpen.filter((d) => days.includes(d));
    if (shut.length) out.push(`${at} speaks of ${list(shut)}, closed since the table changed`);
    if (opened.length) out.push(`${at} speaks of ${list(opened)}, open since the table changed`);
  }
  return out;
}

/**
 * Every sentence of the guide that rests on the hours. `office`: the hours came
 * off, so "arrive an hour before closing" has lost its ground as well; with a
 * new table it stays true whatever the clock says, and does not travel.
 */
export const hoursItems = (guide, { office = false } = {}) => sentencesOf(guide,
  (s) => isHoursSentence(s) || (office && BY_THE_DOOR.test(s)), ['description', 'quickAnswer', 'body']);

// ── crowds ───────────────────────────────────────────────────
const in12 = (runs) => runs.replace(/(\d{1,2}):00/g, (_, h) => `${h % 12 || 12}${h % 24 < 12 ? 'am' : 'pm'}`);

/** "quietest weekdays 10am-12pm; busiest weekends 1pm-4pm", or ''. */
export function crowdLine(busyness, hours) {
  const quiet = quietWindowSummaryWithinHours(busyness, hours);
  const busy = (busyDayGroups(busyness, hours) ?? []).slice(0, 2)
    .map((g) => [dayGroupLabel(g.days), hourRuns24(g.busy)].filter(Boolean).join(' ')).filter(Boolean).join(' · ');
  return [quiet && `quietest ${in12(quiet)}`, busy && `busiest ${in12(busy)}`].filter(Boolean).join('; ');
}

const QUIET = /\b(?:quiet|calm|empt)\w*|\bthin(?:s|ner|nest)?\b|\boff-peak\b|\bfew(?:er|est)\b|\blull\b|\buncrowded\b|\bbreathing room\b|\b(?:before|beat|beats|beating|skip|skips|miss|dodge|ahead of|without|avoid|avoids|avoiding) (?:the )?(?:[\w-]+ ){0,2}(?:crowds?|rush|queues?|lines?|peak)\b/i;
const BUSY = /\bbus(?:y|ier|iest)\b|\bcrowd(?:s|ed)?\b|\bqueues?\b|\brush\b|\bpacked\b|\bpeak(?:s|ed)?(?= (?:hours?|times?|periods?|crowds?|between|around|from|at)\b)|\bline-?ups?\b|\blines? (?:is|are|gets?|builds?|forms?)\b|\bavoid(?:ing)?\b(?=[^.;]{0,50}\d)/i;
const way = (s) => ({ quiet: QUIET.test(s), busy: BUSY.test(String(s).replace(new RegExp(QUIET, 'gi'), ' ')) });
const crowds = (s) => { const w = way(s); return w.quiet || w.busy; };
const PART_OF_DAY = /\b(?:morning|midday|middle of the day|afternoon|evening|night|sunset|dusk|sunrise|dawn|closing|last hour)s?\b/gi;
// Clauses, without breaking "between 4pm and 9pm", "8am – 6pm" or "9:30".
const clauses = (s) => String(s).split(/[,;()]|(?<!\d):|:(?!\d)|\s[—–]\s(?!\d)|\band\b(?!\s*\d)|\b(?:but|while|so|then)\b/);

// "Come at 7pm, when it is calmer", "arrive before 4pm, for crowds build after
// that": the time and the crowds sit in two clauses, and the time to come is the
// quiet one, unless the clause says not to.
const COMING = /\b(?:come|go|going|arriv\w+|visit(?:ing)?|aim(?:ing)?|try|plan|get there|turn up|show up|head|stop by|swing by|time it)\b/i;
/** Which way a clause speaks of crowds; null when it does not. */
const wayOf = (clause, sentence) => {
  if (crowds(clause)) return way(clause);
  if (!COMING.test(clause) || !crowds(sentence)) return null;
  const not = /\b(?:not|never|avoid)\b|n['’]t\b/i.test(clause);
  return { quiet: !not, busy: not };
};

const WEEKEND = /\b(?:weekends?|saturdays?|sundays?)\b/i, WEEKDAY = /\b(?:weekdays?|weeknights?|(?:mon|tues|wednes|thurs|fri)days?)\b/i;
/** The half of the week a text is about; null for both, or none. */
const halfOf = (s) => (WEEKEND.test(s) === WEEKDAY.test(s) ? null : WEEKEND.test(s) ? 'weekend' : 'weekday');

/**
 * The clauses of a sentence that speak of crowds: {c, way, times, half}. Without the
 * minutes the doors open and shut, which are looked at elsewhere (doorProblem):
 * "open until 10pm for the evening crowd" does not call the hours to ten busy.
 */
function crowdClauses(sentence) {
  const doors = new Set(doorTimes(sentence).map((t) => t.index));
  let at = 0;
  return clauses(sentence).map((c) => {
    const start = sentence.indexOf(c, at);
    at = start + c.length;
    return { c, way: wayOf(c, sentence), half: halfOf(c) ?? halfOf(sentence), times: clockTimes(c).filter((t) => !doors.has(start + t.index)) };
  }).filter((x) => x.way);
}

/**
 * The stretch of the day a clause speaks of, [from, to] in minutes: "before 3pm"
 * begins when the doors open, "after 3pm" ends when they shut (`day`).
 */
function stretch(c, t, day = { from: 0, to: 1440 }) {
  const mins = t.flatMap((x) => x.mins), before = c.slice(0, t[0].index);
  const from = Math.min(...mins), to = Math.max(...mins);
  if (t.length > 1) return [from, to];
  if (/\b(?:before|until|till|by|(?<!close )to)\s*(?:about|around|roughly)?\s*$/i.test(before)) return [Math.min(day.from, from), to];
  if (/\b(?:after|from|past|since)\s*(?:about|around|roughly)?\s*$/i.test(before)) return [from, Math.max(day.to, to)];
  return [from, to];
}

/** The stretches of the day a text calls quiet or busy: {quiet, busy, half, from, to}. */
const crowdSpans = (text) => splitSentences(text).flatMap(crowdClauses).filter((x) => x.times.length)
  .map(({ c, way: w, half, times }) => { const [from, to] = stretch(c, times); return { ...w, half, from, to }; });

/** Was every hour of this clause measured, in the direction it claims? */
function measured(clause, times, b) {
  const w = way(clause);
  if (!b || w.quiet === w.busy) return false;
  const lists = (what) => hoursOf(b, what, halfOf(clause));
  const want = lists(w.quiet ? 'Quiet' : 'Busy'), not = lists(w.quiet ? 'Busy' : 'Quiet');
  // "10am to 3pm" is the hours 10 to 14: three o'clock is when it ends.
  const from = Math.floor(times[0].mins[0] / 60), last = times.at(-1).mins.at(-1);
  const hours = times.length > 1 && last > from * 60 ? Array.from({ length: Math.ceil(last / 60) - from }, (_, i) => from + i) : [from];
  return hours.every((h) => want.has(h) && !not.has(h));
}

/** The measured hours of one kind, 'Quiet' or 'Busy', for a half of the week or for both. */
const hoursOf = (b, what, half) => new Set([...(half === 'weekend' ? [] : b?.[`weekday${what}`] ?? []), ...(half === 'weekday' ? [] : b?.[`weekend${what}`] ?? [])]);

/**
 * A clock time a sentence about crowds may not name: one outside the stretch the
 * paragraph itself calls quiet, or busy, that no measurement backs. "Open 3pm to
 * 9pm" in the paragraph is no ground for "busiest from 3pm to 9pm", nor is
 * "busiest on weekdays from 3pm to 5pm" for the weekend, or for "before 3pm". A
 * time the sentence already gave beside its crowds (the last train) may stay.
 */
function strayCrowdTime(text, item, busyness, now) {
  const known = [item.sentence, item.paragraph].flatMap(crowdSpans);
  const midday = /\b(?:midday|noon|middle of the day)\b/i.test(item.paragraph);
  const given = new Set(clauses(item.sentence).filter((c) => !crowds(c)).flatMap((c) => clockTimes(c).flatMap((t) => t.mins)));
  const open = [...byDay(now).values()].filter((d) => d.opens.size);
  const day = open.length ? { from: Math.min(...open.flatMap((d) => [...d.opens])), to: Math.max(...open.map((d) => d.end)) } : undefined;
  for (const { c, way: w, half, times } of splitSentences(text).flatMap(crowdClauses)) {
    const free = (crowds(c) ? times : times.filter((t) => !t.mins.some((m) => given.has(m)))).filter((t) => !(midday && /noon/i.test(t.text)));
    if (!free.length) continue;
    const said = known.filter((k) => ((k.quiet && w.quiet) || (k.busy && w.busy)) && (!k.half || k.half === half));
    const yes = hoursOf(busyness, w.quiet ? 'Quiet' : 'Busy', half), no = hoursOf(busyness, w.quiet ? 'Busy' : 'Quiet', half);
    const backed = (m) => said.some((k) => m >= k.from && m <= k.to) || (w.quiet !== w.busy && yes.has(Math.floor(m / 60)) && !no.has(Math.floor(m / 60)));
    const [from, to] = stretch(c, times, day);
    for (let m = from; m < Math.max(to, from + 1); m += 15) if (!backed(m)) return free.length > 1 ? `${free[0].text} to ${free.at(-1).text}` : free[0].text;
  }
  return null;
}

// ── what a replacement may not say ───────────────────────────
/** The days a text calls open round the clock, one list per time it says so. */
const roundTheClock = (text) => [...String(text).matchAll(new RegExp(ANY_HOUR, 'gi'))]
  .map((m) => daysBeside(String(text), m.index, m.index + m[0].length)).map((days) => (days.length ? days : WEEK));
const YEAR_ROUND = /\byear[- ]round\b|\ball year\b|\bevery day of the year\b/i;
// With the office's hours gone, anything about the doors is a guess. "Open
// lawns", "opens onto the sea" and "closed to cars" are about something else.
const OF_THE_DOORS = /\b(?:opening|closing|visiting) (?:hours?|times?|days?)\b|\bopen (?:daily|every|each|all (?:day|year|week)|from|until|till|at|on|only|between|to the public|24|round|around|year-round|seven|(?:mon|tues|wednes|thurs|fri|satur|sun)days?|weekdays?|weekends?|\d)|\b(?:is|are|it['’]s|stays?|stay|remains?|keeps?) (?:\w+ )?open\b(?![ -](?:air|to|lawns?|space|water|ground))|\b(?:opens|reopens|closes|shuts)\b(?! (?:on ?to|out|up|with)\b)|\bclosed\b(?! (?:to|off to) (?:cars?|traffic|vehicles|motor))|\bday off\b|\blast (?:entry|admission)\b/i;

/**
 * What a replacement may not say, beyond the rules every swap has. The crowd
 * rules are here because the prompt alone did not hold: with the gardens open
 * only from 3pm, "busiest from 11am to 4pm" came back as "busiest late in the
 * evening", which nobody ever measured (trial, 2026-12-24), and "busiest from
 * 4pm to 9pm" would have been built from the new table just as easily.
 * @param {string} text
 * @param {{sentence: string, paragraph: string}} [item]
 * @param {{busyness?: object, now?: string[], was?: string[] | string[][], office?: boolean}} [o]
 *   the new table, the ones before it, the measured hours already cut to the new one
 */
export function refuseHoursText(text, item, { busyness, now, was = [], office = false } = {}) {
  const talk = selfTalkMatch(text);
  if (talk) return `it talks about the guide ("${talk}")`;
  const said = item?.sentence ?? '';
  // "The sun sets around 6pm all year" may stay; "open 9am to 5pm all year" may not.
  if (YEAR_ROUND.test(text) && (!YEAR_ROUND.test(said) || (doorTimes(text).length && clauses(text).some((c) => YEAR_ROUND.test(c) && DOORS.test(c))))) return 'it calls this week\'s hours year-round';
  const old = tablesOf(was), allDay = (table) => [...byDay(table).values()].some((d) => d.allDay);
  if (now && (!ANY_HOUR.test(said) || old.some(allDay))) {
    const table = byDay(now), shuts = roundTheClock(text).flat().filter((d) => !table.get(d)?.allDay);
    if (shuts.length) return `it says the place never closes${allDay(now) ? `, and it does on ${list(WEEK.filter((d) => shuts.includes(d)))}` : ''}`;
  }
  if (office && (OF_THE_DOORS.test(text) || BY_THE_DOOR.test(text) || doorTimes(text).length)) return 'it still speaks of opening or closing, and nobody knows when that is: say nothing about it, or give an empty string';
  if (item && now) {
    if (!byDay(now).size) {
      const given = new Set(clockTimes(said).flatMap((t) => t.mins));
      const made = clockTimes(text).find((t) => !t.mins.some((m) => given.has(m)));
      if (made) return `${made.text} is a time nobody gave`;
    }
    const door = doorProblem(text, { now, said, old });
    if (door) return door;
    const had = new Set(clockTimes(said).flatMap((t) => t.mins)), other = othersTimes(text).find((t) => !t.mins.some((m) => had.has(m)));
    if (other) return `it gives ${other.text} as the time of a show, a train or the sun, and nobody said so: leave that time as it was, or out`;
  }
  if (item && crowds(text)) {
    const known = item.paragraph.toLowerCase();
    const moved = (text.match(PART_OF_DAY) ?? []).find((w) => !known.includes(w.toLowerCase().replace(/s$/, '')));
    const stray = moved ?? strayCrowdTime(text, item, busyness, now);
    if (stray) return `it moves the crowds to a time nobody measured ("${stray}"): say which days are busier without any time of day, or give an empty string`;
    if (!crowds(item.paragraph) && !clauses(text).some((c) => crowds(c) && clockTimes(c).length && measured(c, clockTimes(c), busyness))) return 'it brings up crowds, and the paragraph does not speak of them';
  }
  return null;
}

// ── the request ──────────────────────────────────────────────
/**
 * @param {ReturnType<typeof hoursItems>} items
 * @param {{ name: string, where?: string, now?: string[], was?: string[] | string[][] | null, wasRead?: string, today?: string, findings?: string[], hints?: string[], office?: boolean, crowds?: string, style?: string }} o
 *   `findings`: what the auditor says, `hints`: leads from staleHints;
 *   `office`: the old hours were an office's and were taken off; the place has none we know of
 */
export function hoursPrompt(items, { name, where = '', now = [], was = null, wasRead = '', today = '', findings = [], hints = [], office = false, crowds = '', style = '' }) {
  const table = (rows) => rows.map((l) => String(l).replace(/[\u2009\u202f]/g, ' ')).join('\n');
  const olds = tablesOf(was).map(table).join('\n\nand for a while in between:\n');
  const facts = office
    ? `The guide was written from these weekly hours, and they turned out to be an office's, not the place's own:
${olds}
When the place itself opens or closes is not known.`
    : `OPENING HOURS NOW${today ? ` (${today})` : ''}. These are right:
${table(now)}${olds ? `

THE HOURS THE GUIDE WAS WRITTEN FROM${wasRead ? ` (${wasRead})` : ''}. No longer right where they differ:
${olds}` : ''}${crowds ? `

CROWDS MEASURED INSIDE THESE HOURS, the only crowd times you may add: ${crowds}` : ''}`;
  const rules = office
    ? `- A sentence that gives those hours, a day off or a closing time taken from them, or that says to come at opening or before closing, gets a replacement that says nothing about opening or closing, or an empty string when nothing useful is left.
- Advice on the time of day (light, heat, crowds) stays, without the old hours. Never name another time instead.`
    : `- Change the time, the day or the advice that is wrong and leave the rest of the sentence as it is. "9am" means 9:00 sharp: at a place that opens at 9:30 it is wrong.
- Advice on when to come is tied to the door instead of the clock where that reads well: "right at opening", "in the last hour before closing". It then stays true when the hours change.
- A sentence whose job is to give the hours gives the new ones, days included. Do not call them year-round or say that they never change.
- When the two tables show the same days closing earlier now than in the warmer months (or later now than in the colder ones), one sentence may say that closing time moves with the season. Never print the old table's times as another season's hours. A sentence that already names the months or the season of a time stays as it is.
- When it is quiet or busy was measured. Never move such a time to another part of the day: keep what lies inside the new hours, and where nothing is left drop the claim (the first hour after opening may still be called calm if the text says so).
- A closing day that is wrong becomes the right one; if the place now opens every day, the claim goes.
- A last entry that is no longer before closing time becomes "last entry is before closing", without a time. Never work out a new one.
- A clock time that is not about this place's doors (a train, a show, a sunset, the café next door) stays as it is.`;
  const block = (head, lines) => (lines.length ? `\n${head}\n${lines.map((f) => `- ${f}`).join('\n')}\n` : '');
  return `These numbered sentences come from a finished travel guide to ${name}${where ? `, ${where}` : ''}. Some of them no longer agree with the opening hours, and a reader who follows them stands in front of a closed door.

${facts}
${block('FOUND BY A CHECKER, exact to the minute. None of these may be left:', findings)}${block('POSSIBLY TAKEN FROM THE OLD HOURS. Correct each one that is about this place\'s doors; leave it out of your answer when it is about something else:', hints)}
Answer ONLY for the sentences that have to change, one replacement each. Leave every sentence that still holds out of your answer.
${rules}
- Add no other fact, name or number. Keep the length, the voice and any markdown.
- Write about the place only: never mention a listing, Google, data, an update or the guide itself.${style ? `\n- ${style}` : ''}

${sentenceList(items)}`;
}

// Two answers can hold the same sentence, and one refused must not settle the
// other. An index moves when a question goes, so each question carries a mark.
const ID = Symbol('faq');
const keyIn = (guide) => (x) => `${x.field} ${x.field === 'q' || x.field === 'a' ? guide.faq[x.i][ID] : ''} ${x.sentence}`;
const faqWith = (guide, change) => (Array.isArray(guide.faq) ? { ...guide, faq: guide.faq.map(change) } : guide);

/**
 * Ask, put the answers in, and give what is left over one second try. An answer
 * that does not agree with the hours, or brings a contradiction the guide did
 * not have, is refused on its own; the others stand. A sentence the model itself
 * wanted changed and never had a usable text for is cut: the hours box still has
 * the hours, and a wrong time helps nobody.
 * @param {any} guide  {description, quickAnswer, faq, body}
 * @param {{
 *   problems: string[], hints?: string[], now?: string[], was?: string[] | string[][], facts?: string, busyness?: object, office?: boolean,
 *   problemsOf: (guide: any) => string[],
 *   ask: (items: ReturnType<typeof hoursItems>, findings: string[], hints: string[]) => Promise<{n: number, text: string}[] | undefined>,
 * }} o  `problems`: what the auditor says now; `problemsOf`: the same auditor on a changed guide;
 *   `office`: the hours were an office's and came off. Then an answer with nothing
 *   left may take its question along: there is none to "when is it open?"
 * @returns `left`: contradictions still there; `notUsed`: sentences the model wanted
 *   changed and that still say what they said
 */
export async function repairHoursText(guide, { problems, hints = [], now, was = [], facts = '', busyness, office = false, problemsOf, ask }) {
  let cur = faqWith(guide, (x, k) => ({ ...x, [ID]: k })), left = problems, findings = problems, leadsNow = hints, clash = null;
  let rewrote = 0, cut = 0;
  const pending = new Map(); // which sentence → { sentence, why the text for it was refused }
  const opts = { facts, dropFaq: office };
  const added = (g) => problemsOf(g).find((p) => !left.includes(p));
  for (let round = 1; round <= 2; round++) {
    const items = hoursItems(cur, { office }), base = cur, key = keyIn(base);
    if (!items.length) break;
    const refuse = (text, item) => {
      const own = refuseHoursText(text, item, { busyness, now, was, office });
      if (own) return own;
      const worse = problemsOf({ ...base, description: '', quickAnswer: '', faq: [], body: text })[0]
        ?? added(applySentences(base, [item], [{ n: 1, text }], opts).out);
      return worse ? `it does not agree with the hours: ${worse}` : null;
    };
    const r = applySentences(cur, items, await ask(items, findings, leadsNow), { ...opts, refuse });
    const kept = new Map(r.kept.map((k) => [key(k), k.why]));
    for (const item of items) {
      const k = key(item), why = kept.get(k);
      if (!why) pending.delete(k); // changed, cut, or given back as it was: right after all
      // No answer means the model finds the sentence right, unless it wanted it changed before.
      else if (why !== 'no replacement came back') pending.set(k, { sentence: item.sentence, why });
    }
    clash = added(r.out); // two good answers can still clash
    if (clash) break;
    cur = r.out; left = problemsOf(cur); rewrote += r.rewrote; cut += r.cut;
    if (!pending.size && (!left.length || (!r.rewrote && !r.cut))) break;
    findings = [...left, ...[...pending.values()].map((x) => `your answer for "${x.sentence}" could not be used: ${x.why}. Give another, an empty string to cut it, or the same sentence again if it was right after all`)];
    leadsNow = [];
  }
  if (pending.size) {
    const items = hoursItems(cur, { office }), key = keyIn(cur);
    const r = applySentences(cur, items, items.map((x, i) => ({ n: i + 1, text: pending.has(key(x)) ? '' : x.sentence })), opts);
    if (r.cut && !added(r.out)) {
      const still = new Set(r.kept.map(key));
      cur = r.out; left = problemsOf(cur); cut += r.cut;
      for (const k of [...pending.keys()]) if (!still.has(k)) pending.delete(k);
    }
  }
  const notUsed = [...pending.values()];
  if (clash) notUsed.push({ sentence: '', why: `the new text contradicts the hours where the old one did not: ${clash}` });
  return { guide: faqWith(cur, ({ [ID]: _, ...x }) => x), left, rewrote, cut, notUsed };
}
