// Which sentences of a guide rest on its opening hours, and how to ask for the
// ones the new hours made false (fix-hours-claims.mjs).
//
// The repair used to rewrite the whole article: about seven cents a guide, and
// every correct sentence at the mercy of the rewrite, then four translations in
// full because nothing said which sentence had changed. From 2026-12-24 the
// daily re-check really brings new hours (lib/hours-recheck.mjs), a dozen guides
// a day in the first weeks, so only the sentences travel.
import { splitSentences } from './invented-outcomes.mjs';
import { applySentences, lostFact, placesOf, sentencesOf, sentenceList } from './sentence-swap.mjs';
import { selfTalkMatch } from './self-talk.mjs';
import { clockTimes } from './clock-times.mjs';
import { WEEK, broken, byDay, daysBeside, daysNamed, doorProblem, doorTimes, list, namedDays, ofTheNight, seasonal } from './door-claims.mjs';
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
const OTHER_TIMES = /\b(?:(?:light|laser|sound|water|fountain|fire|night|evening|puppet) (?:and \w+ )?shows?|sparkl\w+|illuminations?|performances?|concerts?|ceremon(?:y|ies)|parades?|screenings?|feedings?|prayers?|mass(?:es)?|trains?|bus(?:es)?|shuttles?|metro|subway|ferr(?:y|ies)|flights?|sunset|sunrise|sun (?:sets|rises|goes down|comes up)|tides?)\b/i;
// "Arrive by metro at 5pm" gives the visitor's time; the metro is only the way there.
const THE_WAY_THERE = /\b(?:by|via)\s+(?:the\s+)?(?:trains?|bus|shuttle|metro|subway|ferry)\b/gi;
const ofAnother = (c) => OTHER_TIMES.test(c.replace(THE_WAY_THERE, ' '));
/** The clock times of a sentence that belong to a show, a train or the sun. */
function othersTimes(sentence) {
  const doors = new Set(doorTimes(sentence).map((t) => t.index));
  let at = 0;
  return clauses(sentence).flatMap((c) => c.split(/\bor\b/)).flatMap((c) => {
    const start = sentence.indexOf(c, at);
    at = start + c.length;
    return ofAnother(c) ? clockTimes(c).map((t) => ({ ...t, index: start + t.index })).filter((t) => !doors.has(t.index)) : [];
  });
}

// ── what moved, day by day ───────────────────────────────────
const says = (min) => {
  const h = Math.floor(min / 60), m = min % 60;
  return min === 0 ? 'midnight' : min === 720 ? 'noon' : `${h % 12 || 12}${m ? `:${String(m).padStart(2, '0')}` : ''}${h < 12 ? 'am' : 'pm'}`;
};

/** One table or several, as a list of tables; the empty ones left out. */
const tablesOf = (was) => (Array.isArray(was?.[0]) ? was : [was]).filter((t) => t?.length);

const PART_OF_WEEK = /\b(?:late|later|early|earlier)(?: on)? in the week\b|\bmid-?week\b|\b(?:start|end|beginning|middle) of the week\b/i;
// "The hours change halfway through the week", "hours vary by day": no day and no
// time in it. "Hours can change around holidays, so check on the day" is another matter.
const DIFFER = /\b(?:var(?:y|ies)|chang(?:e|es|ing)|shift(?:s|ing)?|differ(?:s|ent)?|depend(?:s|ing)?|uneven|unusual|irregular|split|not the same)\b|n['’]t the same\b/i;
const NOT_BY_DAY = /\b(?:season\w*|holidays?|holy|feasts?|festivals?|mass(?:es)?|services?|weather|storms?|wind|winter|summer|spring|autumn|years?|exhibitions?|events?|ramadan|christmas|notice)\b/i;
const DENIED = /(?:\b(?:no longer|not|never|hardly|rarely)|n['’]t)\b[^.;,]{0,20}$/i;
/** "The hours no longer vary by day" says the opposite, and the train's timetable is the train's. */
const differs = (c) => { const m = DIFFER.exec(c); return Boolean(m) && !DENIED.test(c.slice(0, m.index)) && !ofAnother(c); };
const variesByDay = (s) => !NOT_BY_DAY.test(s) && [s, ...clauses(s)].some((c) => differs(c) && /\b(?:hours?|opening|closing|closes?|opens?|schedule)\b/i.test(c) && /\b(?:days?|week(?:day|end)?s?|mid-?week)\b/i.test(c) && !doorTimes(c).length);
const isOpen = (table, d) => Boolean(table.get(d)) && !table.get(d).closed;
/** A day's doors as text: the whole day, or the one end a claim is about. */
const doorsOn = (table, d, c = { till: true }) => (!isOpen(table, d) ? 'closed' : c.till ? table.get(d).spans.join(';') : [...table.get(d)[c.role]].join());

/** Every open day has the same hours now, and that was not so: the others moved, or shut for good. */
function evened(olds, cur) {
  const kinds = (t) => new Set(WEEK.filter((d) => isOpen(t, d)).map((d) => doorsOn(t, d))).size;
  return kinds(cur) === 1 && olds.some((t) => kinds(t) > 1);
}

/**
 * Days a sentence gives hours of their own although other days have the same ones
 * now, and had not before: "On Monday to Wednesday the castle opens at 10am. On
 * Thursday and Friday it also opens at 10am" (Nuremberg, the first live run: the
 * summer table had two kinds of days, the winter one has one). Every word of it
 * is true, and nobody would write it.
 * @returns {{ days: string[], others: string[] } | null}
 */
export function setApart(sentence, { now, old = [] }) {
  const cur = byDay(now), were = old.map(byDay);
  // "Late in the week, the 4pm close leaves little time": days without their names.
  const part = PART_OF_WEEK.exec(sentence);
  if ((part || variesByDay(sentence)) && evened(were, cur)) {
    if (part && doorTimes(sentence).length) return { days: [part[0].toLowerCase()], others: ['the other open days'] };
    if (variesByDay(sentence)) return { days: ['the days'], others: ['all of them'] };
  }
  for (const c of doorTimes(sentence)) {
    const days = c.days.filter((d) => isOpen(cur, d));
    if (c.role === 'last' || !days.length) continue;
    const others = WEEK.filter((d) => isOpen(cur, d) && !c.days.includes(d) && days.every((x) => doorsOn(cur, x, c) === doorsOn(cur, d, c))
      && were.some((w) => w.has(d) && days.some((x) => w.has(x) && doorsOn(w, x, c) !== doorsOn(w, d, c))));
    if (others.length) return { days, others };
  }
  return null;
}

const theyHave = (days) => `${list(days)} ${days.length > 1 || /days$|^all /.test(days[0]) ? 'have' : 'has'}`;

// What makes a sentence pick its days for their hours: how long or how late they
// are, or a plain choice. "Some Sunday stalls sell live animals" does not.
// "The walk takes an hour longer on weekends", and the ferry runs later: no hours of the place's.
const A_WAY = /\b(?:takes?|walk|hike|climb|drive|ride|journey|trip|wait)\b/i;
const PLACE_HOURS = /\b(?:long\w*|short\w*|late\w*|earl\w*|extended|opening|closing|visiting|week(?:day|end)|same|its|their) hours\b|\b(?:opens?|clos(?:es|ed|ing)|doors?|gates?)\b/i;
const onTheWay = (s) => ofAnother(s) || (A_WAY.test(s) && !PLACE_HOURS.test(s));
/** "9am on weekdays and 10am on weekends": every kind of day has its own time there. */
const eachItsTime = (s) => new Set(clockTimes(s).map((t) => daysBeside(s, t.index, t.index + t.text.length).join()).filter(Boolean)).size > 1;
const FOR_THE_HOURS = /\b(?:long|short|late|earl|extend|exception|session|differ|split|hours?|(?<!next )doors?|gates?)\w*\b|\b(?:choose|pick|opt|prefer|if you (?:can|have (?:a|the) choice))\b/i;

/**
 * "Choose Monday to Wednesday if you can": the days one kind of hours used to
 * belong to, picked without saying which hours. Null while they still are the only
 * ones; otherwise `why` not: others have the same hours now, or they no longer
 * have the same ones themselves.
 * @returns {{ days: string[], why: string } | null}
 */
function picked(sentence, old, cur) {
  const days = namedDays(sentence);
  if (!days.length || !cur.size || crowds(sentence) || doorTimes(sentence).length || !days.every((d) => isOpen(old, d))) return null;
  if (onTheWay(sentence) || eachItsTime(sentence)) return null;
  if (days.join() !== WEEK.filter((d) => doorsOn(old, d) === doorsOn(old, days[0])).join()) return null;
  // "**Monday to Friday:** 9am to 5pm" gives the hours without a word for them.
  const given = clockTimes(sentence).flatMap((t) => t.mins);
  if (!FOR_THE_HOURS.test(sentence) && !given.some((m) => days.some((d) => old.get(d).bounds.has(m) || cur.get(d)?.bounds.has(m)))) return null;
  const shut = days.filter((d) => !isOpen(cur, d));
  if (shut.length) return SAYS_SHUT.test(sentence) ? null : { days, why: `the doors stay shut on ${list(shut)} now` };
  if (new Set(days.map((d) => doorsOn(cur, d))).size > 1) return { days, why: 'their hours are no longer the same' };
  const others = WEEK.filter((d) => isOpen(cur, d) && !days.includes(d) && isOpen(old, d) && doorsOn(cur, d) === doorsOn(cur, days[0]));
  return others.length ? { days, why: `${theyHave(others)} the same hours now` } : null;
}
const SAYS_SHUT = /\b(?:clos\w*|shut\w*|day off)\b/i, OF_THE_HOURS = /\b(?:hours?|open\w*|clos\w*|(?<!next )doors?|gates?|split\w*)\b/i;
/**
 * The same, and clause by clause where a sentence names several days: "closed on
 * Mondays, and Sunday hours are shorter". But "for the calmest visit, choose Monday
 * to Wednesday" picks them for the crowds.
 */
function pickedOne(s, table, cur) {
  const parts = clauses(s);
  return picked(s, table, cur) ?? (parts.length < 2 ? null : parts.filter((c) => OF_THE_HOURS.test(c) || !crowds(s)).map((c) => picked(c, table, cur)).find(Boolean) ?? null);
}
const pickedIn = (s, olds, cur) => olds.map((t) => pickedOne(s, t, cur)).find(Boolean) ?? null;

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

// "Quietest from 4pm to 5pm" ends when the doors shut, and is no time to come.
const ENDS_A_RANGE = /(?:\b(?:to|until|till|through|before)|\bbetween\b[^.;]{1,30}\band|[–—-])\s*(?:about |around |roughly )?$/i;
/**
 * How late a minute is for coming, on one day: 2 when the doors are shut by then,
 * 1 in the hour before they shut, for the night or for lunch, 0 in good time, -1
 * when they are not open yet. The end of a stretch of time is no time to come, and
 * may be the closing minute. `as`: the day the minute was written for: one in the
 * morning stays the end of the night at a bar that used to shut at three.
 */
function lateness(min, day, endsRange = false, as = day) {
  if (day.allDay || !day.spans.length) return 0;
  const at = min === 0 && as.end === 1440 ? 1440 : ofTheNight(min, as);
  if (at < Math.min(...day.opens)) return -1;
  const inside = day.spans.filter(([from, to]) => at >= from && at <= to);
  if (inside.some(([, to]) => endsRange || at <= to - 60)) return 0;
  return inside.some(([, to]) => at < to) ? 1 : 2;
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
    const others = new Set(othersTimes(s).map((t) => t.index)), doors = new Map(doorTimes(s).map((t) => [t.index, t.role]));
    // "It closes at 6pm" of a place that opens at 6 by now: the minute is still in the table.
    const left = (d, min, what) => Boolean(old.get(d)?.[what]?.has(min) && !cur.get(d)?.[what]?.has(min));
    for (const t of clockTimes(s)) {
      // "10am to 4pm between October and March" is right whatever this week's table says.
      if (others.has(t.index) || seasonal(s, t.index)) continue;
      for (const min of t.mins) {
        const moved = days.filter((d) => left(d, min, 'bounds') || left(d, min, doors.get(t.index)));
        if (moved.length) { out.push(`${at} says ${t.text}: ${says(min)} was an opening or closing time of the old table (${list(moved)})${gone ? '' : ' and is not one now'}`); continue; }
        // "Arrive by 4pm and you have two hours" of a place that now shuts at 4.
        const ends = ENDS_A_RANGE.test(s.slice(0, t.index));
        const both = doors.has(t.index) ? [] : days.filter((d) => isOpen(cur, d) && isOpen(old, d)), were = (d) => lateness(min, old.get(d), ends), is = (d) => lateness(min, cur.get(d), ends, old.get(d));
        const late = both.filter((d) => is(d) > Math.max(0, were(d))), early = both.filter((d) => is(d) < 0 && were(d) >= 0);
        if (late.length) out.push(`${at} says ${t.text}: the doors now shut ${is(late[0]) > 1 ? 'at or before that' : 'within the hour'} (${list(late)})`);
        if (early.length) out.push(`${at} says ${t.text}: the doors open later than that now (${list(early)})`);
      }
    }
    const apart = setApart(s, { now, old: [was] }), pick = apart ? null : pickedOne(s, old, cur);
    if (apart) out.push(`${at} tells ${list(apart.days)} from the rest, and ${theyHave(apart.others)} the same hours now`);
    if (pick) out.push(`${at} singles out ${list(pick.days)}, and ${pick.why}`);
    // "9am to 5pm" of a place that now shuts from noon to two: both ends still hold.
    const here = doorTimes(s).filter((x) => !seasonal(s, x.index));
    for (const t of here.filter((x) => x.till)) {
      const split = (t.days.length ? t.days : days).filter((d) => broken(cur.get(d), t) && old.get(d)?.opens.size && !broken(old.get(d), t));
      if (split.length) out.push(`${at} gives ${t.text} and the closing time as one stretch; the doors now shut in between (${list(split)})`);
    }
    // "Last entry 5pm" of a place that shut at 6 and now shuts at 5.
    for (const t of here.filter((x) => x.role === 'last')) {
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
 * new table it stays true whatever the clock says, and does not travel. `was` and
 * `now`: the tables, for a sentence that picks days the old one told apart.
 * `flagged`: does the auditor object to this sentence by itself?
 */
export function hoursItems(guide, { office = false, was = [], now = [], flagged = () => false } = {}) {
  const olds = tablesOf(was).map(byDay), cur = byDay(now), even = evened(olds, cur);
  return sentencesOf(guide, (s) => isHoursSentence(s) || (office && BY_THE_DOOR.test(s)) || (even && variesByDay(s)) || Boolean(pickedIn(s, olds, cur)) || flagged(s), FIELDS);
}
const FIELDS = ['description', 'quickAnswer', 'body'];
/** All the text of a guide, line by line. */
export const linesOf = (g) => [g.description, g.quickAnswer, g.body, ...(g.faq ?? []).flatMap((x) => [x?.q, x?.a])].filter(Boolean).join('\n').split('\n');

/**
 * Every sentence of the paragraphs that are not what they were. Not the search
 * description: it ends in a line of ours ("What visitors say, hours, and tips.")
 * that no reader would write and the daily rating sync looks for.
 */
export function changedItems(before, after) {
  const all = (g) => sentencesOf(g, () => true, ['quickAnswer', 'body']), had = new Set(all(before).map((x) => `${x.field} ${x.paragraph}`));
  return all(after).filter((x) => !had.has(`${x.field} ${x.paragraph}`));
}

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

// "Arrive by 4pm", and not "don't turn up right at 4pm" or "arrive at 4pm and the
// stalls are packing up", which know that it is too late. "If you can, arrive at
// 5pm" is advice all the same: only the words of its own clause count.
const ARRIVE = /\b(?:come|go|arrive|visit|aim|get there|turn up|show up|be there|be here|stop by|swing by|plan(?: a visit)?)\b[^,;.]{0,30}$/i;
const NOT_THEN = /\b(?:not|never|avoid\w*|rather than|instead of|if|when|unless)\b|n['’]t\b/i;
const TOO_LATE = /^[^.;]*\b(?:clos\w*|shut\w*|lock\w*|pack\w*|fold\w*|too late|nothing (?:is|will|left|open)|nobody (?:lets?|is there)|no one (?:lets?|is there)|no time|little (?:time|left)|leaves? you (?:with )?(?:no|little|only|barely|hardly)|miss(?! the (?:[\w-]+ )?(?:crowds?|rush|queues?|lines?|heat)))\b/i;
// "To find a seat before closing", "and stay until they shut": the doors are named, and nobody is warned.
const UP_TO_CLOSING = /\b(?:before|until|till|by|ahead of)\s+(?:\w+\s+){0,2}?(?:clos|shut|lock)\w*/gi;
// "Arrive at 9am on weekends, and at 5pm on weekdays": one verb for both.
const AND_AT = /^(?:[\s,]|\b(?:on|at|by|around|about|before|or|and|but|the|from|to|week(?:day|end)s?|(?:mon|tues|wednes|thurs|fri|satur|sun)days?)\b)*$/i;
/** The times a text tells the reader to come at, each with the days it is said for; `named` when it names them. */
function arrivals(text) {
  const out = [];
  let last = null;
  for (const t of clockTimes(text)) {
    const before = text.slice(0, t.index), end = t.index + t.text.length, verb = ARRIVE.exec(before);
    const told = verb ? !NOT_THEN.test(before.slice(Math.max(0, verb.index - 30)).split(/[,;:.]\s/).at(-1)) : last !== null && AND_AT.test(text.slice(last, t.index));
    const comes = told && !TOO_LATE.test(text.slice(end).replace(UP_TO_CLOSING, ' '));
    last = comes ? end : null;
    const own = daysBeside(text, t.index, end), days = own.length ? own : daysNamed(text);
    if (comes) out.push({ ...t, days, named: own.length > 0 || days.length < 7 });
  }
  return out;
}
// "Be there at 8:45am, before the doors open": early on purpose. "To avoid a long wait" is not.
const ON_PURPOSE = /\b(?:before|ahead of|until|till)\b[^.;,]{0,25}\b(?:open\w*|doors?|gates?)\b|\b(?:in|join|form|start|front of) (?:the |a )?(?:queue|line)\b|\bqueue (?:up|from|at|by|for|outside)\b|\bline up\b|\bfirst (?:in|through)\b|\bwait (?:for|at|outside|until|by)\b/i;

/**
 * "Arrive by 5pm" must not become "arrive by 4pm" where the doors shut at 4, nor
 * "on weekdays, arrive at 9am" where they open at 10 on those days. Each time is
 * held against its own days: against every one of them when it names them, or says
 * "every day". What the old sentence advised for the same days, at a minute that was
 * no better by the old table, is about something else.
 */
function comesInVain(text, said, cur, olds) {
  const doors = new Set(doorTimes(text).map((t) => t.index)), before = arrivals(said);
  for (const t of arrivals(text)) {
    if (doors.has(t.index)) continue;
    const on = t.days.filter((d) => isOpen(cur, d)), ends = ENDS_A_RANGE.test(text.slice(0, t.index));
    const vain = (is) => {
      const wrong = (table, d) => t.mins.every((m) => is(lateness(m, table.get(d), ends)));
      const bad = on.filter((d) => wrong(cur, d));
      const news = bad.filter((d) => !(before.some((b) => b.days.includes(d) && b.mins.some((m) => t.mins.includes(m))) && olds.some((o) => !isOpen(o, d) || wrong(o, d))));
      return news.length && (t.named || bad.length === on.length) ? `${t.text}${bad.length < on.length ? ` on ${list(bad)}` : ''}` : null;
    };
    const shut = vain((x) => x > 1), early = ON_PURPOSE.test(text) ? null : vain((x) => x < 0);
    if (shut) return `the doors are shut at ${shut}`;
    if (early) return `the doors are not open yet at ${early}`;
  }
  return null;
}

// ── what a replacement may not say ───────────────────────────
/** The days a text calls open round the clock, one list per time it says so. */
const roundTheClock = (text) => [...String(text).matchAll(new RegExp(ANY_HOUR, 'gi'))]
  .map((m) => daysBeside(String(text), m.index, m.index + m[0].length)).map((days) => (days.length ? days : WEEK));
// "Right at opening" goes with a verb: come, arrive, start.
const CLUMSY = /\b(?:just|only|between|from|before|after|until|till|by|around|about) right (?:at|after|before) (?:opening|closing)\b/i;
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
    const apart = setApart(text, { now, old });
    if (apart) return `it gives ${list(apart.days)} hours of their own, and ${theyHave(apart.others)} the same ones now: say it once for all those days, or give an empty string`;
    const cur = byDay(now), pick = pickedIn(text, old.map(byDay), cur);
    if (pick) return `it singles out ${list(pick.days)}, and ${pick.why}: say it for all the days it is true of, or give an empty string`;
    const clumsy = CLUMSY.exec(text);
    if (clumsy) return `nobody says "${clumsy[0]}"`;
    const had = new Set(clockTimes(said).flatMap((t) => t.mins)), other = othersTimes(text).find((t) => !t.mins.some((m) => had.has(m)));
    if (other) return `it gives ${other.text} as the time of a show, a train or the sun, and nobody said so: leave that time as it was, or out`;
    const vain = comesInVain(text, said, cur, old.map(byDay));
    if (vain) return vain;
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

// ── the requests ─────────────────────────────────────────────
const table = (rows) => rows.map((l) => String(l).replace(/[\u2009\u202f]/g, ' ')).join('\n');

/**
 * @param {ReturnType<typeof hoursItems>} items
 * @param {{ name: string, where?: string, now?: string[], was?: string[] | string[][] | null, wasRead?: string, today?: string, findings?: string[], hints?: string[], office?: boolean, crowds?: string, style?: string }} o
 *   `findings`: what the auditor says, `hints`: leads from staleHints;
 *   `office`: the old hours were an office's and were taken off; the place has none we know of
 */
export function hoursPrompt(items, { name, where = '', now = [], was = null, wasRead = '', today = '', findings = [], hints = [], office = false, crowds = '', style = '' }) {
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
- Where days that used to differ now have the same hours, a sentence that compares them, or picks some of them for their hours, has lost its point: say it once for all those days, or give an empty string.
- A last entry that is no longer before closing time becomes "last entry is before closing", without a time. Never work out a new one.
- A clock time that is not about this place's doors (a train, a show, a sunset, the café next door) stays as it is.`;
  const block = (head, lines) => (lines.length ? `\n${head}\n${lines.map((f) => `- ${f}`).join('\n')}\n` : '');
  const read = `- Read each paragraph again with your sentences in it. Two neighbours may not say the same thing, and a reason whose ground is gone goes with it: an empty string is a good answer.
- "Right at opening" goes with a verb ("come right at opening").`;
  return `These numbered sentences come from a finished travel guide to ${name}${where ? `, ${where}` : ''}. Some of them no longer agree with the opening hours, and a reader who follows them stands in front of a closed door.

${facts}
${block(`FOUND BY A CHECKER, exact to the minute, that cannot tell whose doors are meant. Correct every one about ${name}; leave a sentence out of your answer when it is about something else (a road, a bus, a show, the museum next door):`, findings)}${block('POSSIBLY TAKEN FROM THE OLD HOURS. Correct each one that is about this place\'s doors; leave it out of your answer when it is about something else:', hints)}
Answer ONLY for the sentences that have to change, one replacement each. Leave every sentence that still holds out of your answer.
${rules}
${read}
- Add no other fact, name or number. Keep the length, the voice and any markdown.
- Write about the place only: never mention a listing, Google, data, an update or the guide itself.${style ? `\n- ${style}` : ''}

${sentenceList(items)}`;
}

/**
 * The second pair of eyes. Corrected one by one, sentences lose their neighbours:
 * "On any weekday you get that full hour" came after the sentence that had named
 * the hour, and that one was gone; "You get a 4pm close, so nothing is rushed"
 * kept a reason that no longer carried it (Nuremberg, trial of 2026-12-24).
 * @param {ReturnType<typeof changedItems>} items
 * @param {{ name: string, where?: string, now?: string[], today?: string, office?: boolean, crowds?: string, style?: string }} o
 */
export function readingPrompt(items, { name, where = '', now = [], today = '', office = false, crowds = '', style = '' }) {
  return `These paragraphs stand in a finished travel guide to ${name}${where ? `, ${where}` : ''}. Its opening hours changed, and single sentences were corrected one by one. Read the paragraphs as they stand now, as a visitor would who never saw the old text.

${office ? 'When the place opens or closes is not known: say nothing about it.' : `OPENING HOURS NOW${today ? ` (${today})` : ''}. These are right:
${table(now)}${crowds ? `

CROWDS MEASURED INSIDE THESE HOURS: ${crowds}` : ''}`}

Answer ONLY for a sentence that does not work as it stands, with one replacement each:
- it points to something that is no longer there ("that window", "also", "on the other days");
- it says what a neighbour already says: cut the weaker one with an empty string;
- its reason does not carry its advice ("it closes at 4pm, so nothing is rushed");
- nobody would say it like that.
Most sentences are fine. Leave them out of your answer, and send an empty list when all of them are.
- Add no fact, name, time or number that is not in the paragraph or above. Keep the length, the voice and any markdown.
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
 * the hours, and a wrong time helps nobody. An answer for a sentence nothing was
 * said against is not used at all: the bus still leaves at 6:25am. With `read` the
 * paragraphs that changed are read once more as a whole, by the same rules; a
 * sentence that was not wrong may be joined up with its new neighbours there, but
 * neither cut nor emptied of what it says.
 * @param {any} guide  {description, quickAnswer, faq, body}
 * @param {{
 *   problems: string[], hints?: string[], now?: string[], was?: string[] | string[][], facts?: string, busyness?: object, office?: boolean,
 *   problemsOf: (guide: any) => string[], flagsOf?: (guide: any) => string[],
 *   ask: (items: ReturnType<typeof hoursItems>, findings: string[], hints: string[]) => Promise<{n: number, text: string}[] | undefined>,
 *   read?: (items: ReturnType<typeof changedItems>) => Promise<{n: number, text: string}[] | undefined>,
 * }} o  `problems`: what the auditor says now; `problemsOf`: the same auditor on a changed guide;
 *   `flagsOf`: the auditor without what the caller lets pass. The last bus at 8pm is
 *   no fault of the guide, and still no ground for a new "arrive by 8pm";
 *   `office`: the hours were an office's and came off. Then an answer with nothing
 *   left may take its question along: there is none to "when is it open?"
 * @returns `left`: contradictions still there; `notUsed`: sentences the model wanted
 *   changed and that still say what they said; `apart`: sentences that still tell
 *   days apart, asked about twice and true for all that
 */
export async function repairHoursText(guide, { problems, hints = [], now, was = [], facts = '', busyness, office = false, problemsOf, flagsOf = problemsOf, ask, read }) {
  let cur = faqWith(guide, (x, k) => ({ ...x, [ID]: k })), left = problems, findings = problems, leadsNow = hints, clash = null;
  let rewrote = 0, cut = 0;
  const pending = new Map(); // which sentence → { sentence, why the text for it was refused }
  const opts = { facts, dropFaq: office };
  const added = (g) => problemsOf(g).find((p) => !left.includes(p));
  const only = (text) => ({ ...guide, description: '', quickAnswer: '', faq: [], body: text });
  const alone = (text) => problemsOf(only(text));
  const old = tablesOf(was), itemsOf = (g) => hoursItems(g, { office, was: old, now, flagged: (s) => alone(s).length > 0 });
  // The sentences with something against them: a finding, a lead, days that no
  // longer differ. A finding no sentence earns by itself sits between two of them:
  // then those that share its time or its day, and never one that shares neither.
  const against = (items, key) => {
    const some = items.filter((x) => pending.has(key(x)) || alone(x.sentence).length || staleHints([x.sentence], old, now ?? []).length);
    return new Set((some.length ? some : items.filter((x) => left.some((p) => sharesIt(x.sentence, p)))).map(key));
  };
  // "It closes at 5pm" of a place that shut at 5 and shuts at 8 now: no matter of
  // taste, so silence does not settle it. The café next door gets the same question.
  const obsolete = (s) => (office || !now ? null : doorProblem(s, { now, said: s, old }));
  const contrasts = (g) => (office || !now ? [] : itemsOf(g).filter((x) => setApart(x.sentence, { now, old }) ?? pickedIn(x.sentence, old.map(byDay), byDay(now))).map((x) => x.sentence));
  const refuseIn = (base) => (text, item) => {
    const own = refuseHoursText(text, item, { busyness, now, was, office });
    if (own) return own;
    const said = flagsOf(only(item.sentence));
    const worse = alone(text)[0] ?? flagsOf(only(text)).find((p) => !said.includes(p)) ?? added(applySentences(base, [item], [{ n: 1, text }], opts).out);
    return worse ? `it does not agree with the hours: ${worse}` : null;
  };
  for (let round = 1; round <= 2; round++) {
    const items = itemsOf(cur), key = keyIn(cur);
    if (!items.length) break;
    const open = against(items, key);
    const answers = (await ask(items, findings, leadsNow))?.filter((a) => items[a.n - 1] && open.has(key(items[a.n - 1])));
    const r = applySentences(cur, items, answers, { ...opts, refuse: refuseIn(cur) });
    const kept = new Map(r.kept.map((k) => [key(k), k.why]));
    for (const item of items) {
      const k = key(item), why = kept.get(k);
      if (!why) pending.delete(k); // changed, cut, or given back as it was: right after all
      // No answer means the model finds the sentence right, unless it wanted it changed before.
      else if (why !== 'no replacement came back') pending.set(k, { sentence: item.sentence, why });
      else if (open.has(k) && !pending.has(k) && obsolete(item.sentence)) pending.set(k, { sentence: item.sentence, why: obsolete(item.sentence), silent: true });
    }
    clash = added(r.out); // two good answers can still clash
    if (clash) break;
    cur = r.out; left = problemsOf(cur); rewrote += r.rewrote; cut += r.cut;
    const same = contrasts(cur);
    if (!pending.size && !same.length && (!left.length || (!r.rewrote && !r.cut))) break;
    findings = [...left, ...same.map((x) => `"${x}" still tells days apart that have the same hours now: say it once for all of them, or cut it`), ...[...pending.values()].map((x) => (x.silent ? `you left out "${x.sentence}": ${x.why}. Correct it, or give the same sentence again if it speaks of something else`
      : `your answer for "${x.sentence}" could not be used: ${x.why}. Give another, an empty string to cut it, or the same sentence again if it was right after all`))];
    leadsNow = [];
  }
  // One it said nothing about twice stays, and keeps the guide on the list.
  const wished = new Set([...pending.keys()].filter((k) => !pending.get(k).silent));
  if (wished.size) {
    const items = itemsOf(cur), key = keyIn(cur);
    const r = applySentences(cur, items, items.map((x, i) => ({ n: i + 1, text: wished.has(key(x)) ? '' : x.sentence })), opts);
    if (r.cut && !added(r.out)) {
      const still = new Set(r.kept.map(key));
      cur = r.out; left = problemsOf(cur); cut += r.cut;
      for (const k of wished) if (!still.has(k)) pending.delete(k);
    }
  }
  if (read && (rewrote || cut)) {
    const items = changedItems(guide, cur), had = new Set(sentencesOf(guide, () => true, FIELDS).map((x) => x.sentence));
    const whole = linesOf(guide).join('\n');
    // Read in one paragraph, a sentence that stands in two would change in both.
    const twice = (x) => (x.field === 'body' || x.field === 'quickAnswer') && placesOf(cur[x.field], x.sentence).length > 1;
    const usable = ({ n, text }) => { const x = items[n - 1]; return x && !twice(x) && (!had.has(x.sentence) || (text.trim() && !lostFact(x.sentence, text, whole))); };
    const answers = items.length ? (await read(items))?.filter(usable) : [];
    const r = answers?.length ? applySentences(cur, items, answers, { ...opts, dropFaq: false, refuse: refuseIn(cur) }) : null;
    if (r && !added(r.out)) { cur = r.out; left = problemsOf(cur); rewrote += r.rewrote; cut += r.cut; }
  }
  const notUsed = [...pending.values()];
  if (clash) notUsed.push({ sentence: '', why: `the new text contradicts the hours where the old one did not: ${clash}` });
  return { guide: faqWith(cur, ({ [ID]: _, ...x }) => x), left, rewrote, cut, notUsed, apart: contrasts(cur) };
}

/** Does a sentence name the time or the day an audit finding is about ("prose says closed Monday, …")? */
function sharesIt(sentence, finding) {
  const about = finding.split(',')[0], mins = clockTimes(about).flatMap((t) => t.mins), days = namedDays(about);
  return clockTimes(sentence).some((t) => t.mins.some((m) => mins.includes(m))) || namedDays(sentence).some((d) => days.includes(d));
}
