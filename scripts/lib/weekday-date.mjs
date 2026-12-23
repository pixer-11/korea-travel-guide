// A date and a weekday that disagree ("Sunday, December 31" in a year when that
// is a Thursday). The writer copies the date and guesses the day; a reader
// planning around "the Saturday show" turns up on the wrong one. Three event
// guides had it on 2026-12-22, all of them past every other check, because the
// two halves are each plausible on their own. Pure arithmetic: free, no model.
//
// Read on the English source only; the translations follow it.
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WD = '(Sun|Mon|Tues?|Wed(?:nes)?|Thu(?:rs)?|Fri|Sat(?:ur)?)(?:day)?';
// Month names only capitalized, so "Sunday may 1" is not read as a date.
const MO = '(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\\.?';
const D = '(\\d{1,2})(?:st|nd|rd|th)?(?!\\d|[:.]\\d)';
const Y = '(?:,?\\s+\\(?(20\\d\\d)\\)?)?'; // "February 14 (2026)" too: last year's dates are often given that way
// "Saturday night, January 24" (Cyberjaya, 2026-12-24: the weekday of the 2026
// race on the date of the 2027 one).
const PART = '(?:\\s+(?:night|evening|morning|afternoon)s?)?';
const TO = '\\s*(?:to|through|until|-|–|—)\\s*';

const FORMS = [
  // Saturday, February 13(, 2027) · Sat Feb 13. No full stop between the two:
  // "closes on Saturday. November 19 is the opening" is two statements.
  { re: new RegExp(`\\b${WD}${PART},?\\s+(?:the\\s+|of\\s+)?${MO}\\s+${D}${Y}`, 'g'), pick: (m) => [m[1], m[2], m[3], m[4]] },
  // Saturday 13 February (2027) · Saturday the 13th of February
  { re: new RegExp(`\\b${WD}${PART},?\\s+(?:the\\s+)?${D}\\s+(?:of\\s+)?${MO}${Y}`, 'g'), pick: (m) => [m[1], m[3], m[2], m[4]] },
  // February 13(, 2027) is/falls on a Saturday
  { re: new RegExp(`\\b${MO}\\s+${D}${Y},?\\s+(?:(?:is|was|falls|fell|lands)\\s+(?:on\\s+)?(?:a\\s+)?|\\()${WD}\\b`, 'g'), pick: (m) => [m[4], m[1], m[2], m[3]], dayLast: true },
];

// "January 29 to February 1, 2027, Thursday to Sunday": two dates, then their days.
// With "and" between the days they are the days of the two dates only when those
// follow each other: "January 13 to 20, Monday and Friday" says something else.
const AND = '\\s*(?:and|&)\\s*';
const JOIN = `(${TO}|${AND})`;
const DAYS_AFTER = `,?\\s+\\(?(?:from\\s+|a\\s+)?${WD}${JOIN}(?:a\\s+)?${WD}\\b`;
const SPANS = [
  { re: new RegExp(`\\b${MO}\\s+${D}${Y}${JOIN}(?:${MO}\\s+)?${D}${Y}${DAYS_AFTER}`, 'g'), pick: (m) => ({ mo1: m[1], d1: m[2], y1: m[3], mo2: m[5], d2: m[6], y2: m[7], wd1: m[8], by: m[9], wd2: m[10] }) },
  // 12–13 December 2026, a Saturday and Sunday · 30 January to 2 February 2027 (Saturday to Tuesday)
  // (not "18, 19 and 20 January (Monday to Wednesday)", whose first day is the 18th)
  { re: new RegExp(`(?<!\\d,?\\s)\\b${D}(?:\\s+${MO}${Y})?${JOIN}${D}\\s+${MO}${Y}${DAYS_AFTER}`, 'g'), pick: (m) => ({ d1: m[1], mo1: m[2] ?? m[6], y1: m[3], d2: m[5], mo2: m[6], y2: m[7], wd1: m[8], by: m[9], wd2: m[10] }) },
  // Saturday and Sunday, 10 and 11 March 2027
  { re: new RegExp(`\\b${WD}${JOIN}${WD},?\\s+(?:the\\s+)?${D}${JOIN}${D}\\s+${MO}${Y}`, 'g'), lead: true, pick: (m) => ({ wd1: m[1], by: m[2], wd2: m[3], d1: m[4], d2: m[6], mo1: m[7], mo2: m[7], y2: m[8] }) },
];
// "March 10 to March 11, 2027 (Saturday to Sunday)": the bracket holds the days of both dates, a SPANS case.
const DAYS_GO_ON = new RegExp(`^${JOIN}(?:a\\s+)?${WD}\\b`);

// "Tuesday to Sunday, October 27 to November 1": the day next to the date is
// the LAST one of the range, and it is the first that belongs to that date.
const RANGE_BEFORE = new RegExp(`\\b${WD}\\s*(?:to|through|until|and|or|&|-|–|—)\\s*$`);
const RANGE_AFTER = /^(?:,?\s*20\d\d)?\s*(?:to|through|until|and|&|-|–|—)\s*(?:([A-Z][a-z]+)\.?\s+)?(\d{1,2})(?:st|nd|rd|th)?(?!\d|[:.]\d)(?:\s+([A-Z][a-z]+)\b)?(?:,?\s+\(?(20\d\d)\b)?/;

/** The sentence around `at`, for a year it states elsewhere ("The 2026 edition ran on Saturday, January 24"). */
const sentenceAt = (s, at, len) => {
  const before = s.slice(0, at).split(/[.!?]\s|\n/).pop();
  const after = s.slice(at + len).split(/[.!?](?:\s|$)|\n/)[0];
  return before + ' ' + after;
};

const dayIndex = (s) => DAYS.findIndex((d) => d.slice(0, 3) === s.slice(0, 3));
const monthIndex = (s) => MONTHS.findIndex((x) => x.slice(0, 3) === s.slice(0, 3));
const DAY_WORD = new RegExp(WD, 'g');
const DAY_WORD_HERE = new RegExp(`^${WD}`);

/**
 * Every weekday/date pair in `s` that does not exist; `at` is where its weekday word stands.
 * The two halves of one range name each other (`mate`): one put right without the other
 * reads "Wednesday and Sunday, March 10 and 11".
 */
function* wrongPairs(s, eventStart) {
  const start = eventStart ? new Date(eventStart) : null;
  const known = start && !Number.isNaN(start.getTime());
  const judge = (wd, mo, d, y, m) => {
    const mi = monthIndex(mo);
    const di = dayIndex(wd);
    const day = Number(d);
    if (mi < 0 || di < 0 || day < 1 || day > 31) return null;
    let years;
    if (y) years = [Number(y)];
    else if (known) {
      const c = start.getUTCFullYear();
      years = [c - 1, c, c + 1].sort((a, b) => Math.abs(Date.UTC(a, mi, day) - start) - Math.abs(Date.UTC(b, mi, day) - start)).slice(0, 1);
      // a year the sentence states is as good a reading as the nearest one
      years.push(...[...sentenceAt(s, m.index, m[0].length).matchAll(/\b20\d\d\b/g)].map((x) => Number(x[0])));
    } else return null;
    const date = new Date(Date.UTC(years[0], mi, day));
    if (date.getUTCMonth() !== mi) return null; // February 30: another problem
    if (years.some((v) => new Date(Date.UTC(v, mi, day)).getUTCDay() === di)) return null;
    return { quote: m[0].replace(/\s+/g, ' ').trim(), date: date.toISOString().slice(0, 10), says: DAYS[di], is: DAYS[date.getUTCDay()] };
  };
  /** Both ends of a range: the year stands after either of them. */
  const judgeBoth = ({ wd1, mo1, d1, y1, wd2, mo2 = mo1, d2, y2 }, m) => {
    const crossesYear = monthIndex(mo2) < monthIndex(mo1);
    // "Open March 10 to 20, Monday to Friday" gives opening days. Over a week apart, two weekdays
    // are the days of the two dates only if they stand as far from each other as the dates do.
    const c = Number(y1 ?? y2 ?? start?.getUTCFullYear());
    const gap = (Date.UTC(c + (crossesYear ? 1 : 0), monthIndex(mo2), Number(d2)) - Date.UTC(c, monthIndex(mo1), Number(d1))) / 86_400_000;
    if (gap > 6 && (dayIndex(wd2) - dayIndex(wd1) - gap) % 7 !== 0) return [];
    const year = (own, other, by) => own ?? (other && crossesYear ? String(Number(other) + by) : other);
    return [judge(wd1, mo1, d1, year(y1, y2, -1), m), judge(wd2, mo2, d2, year(y2, y1, 1), m)];
  };
  const pair = (a, atA, b, atB) => {
    const x = a && { ...a, at: atA }, y = b && { ...b, at: atB };
    if (x && y) { x.mate = y; y.mate = x; }
    return [x, y].filter(Boolean);
  };
  for (const { re, pick, dayLast } of FORMS) {
    for (const m of s.matchAll(re)) {
      let [wd, mo, d, y] = pick(m);
      if (dayLast && /\([A-Z][a-z]+$/.test(m[0]) && DAYS_GO_ON.test(s.slice(m.index + m[0].length))) continue;
      let at = m.index + (dayLast ? [...m[0].matchAll(DAY_WORD)].pop().index : 0);
      const back = Math.max(0, m.index - 40);
      const range = s.slice(back, m.index).match(RANGE_BEFORE);
      if (range && m[0].startsWith(wd)) {
        // "open Tuesday to Sunday, December 31 excepted" names no first day
        const last = s.slice(m.index + m[0].length).match(RANGE_AFTER);
        if (!last) continue;
        const mo2 = [last[1], last[3]].find((x) => x && monthIndex(x) >= 0);
        const quote = s.slice(back + range.index, m.index + m[0].length + last[0].length).replace(/\s+/g, ' ');
        const [a, b] = judgeBoth({ wd1: range[1], mo1: mo, d1: d, y1: y, wd2: wd, mo2, d2: last[2], y2: last[4] }, m);
        yield* pair(a && { ...a, quote }, back + range.index, b && { ...b, quote }, at);
        continue;
      }
      const hit = judge(wd, mo, d, y, m);
      if (hit) yield { ...hit, at };
    }
  }
  for (const { re, pick, lead } of SPANS) {
    for (const m of s.matchAll(re)) {
      const p = pick(m);
      p.mo2 ??= p.mo1;
      const next = p.mo2 === p.mo1 ? Number(p.d2) - Number(p.d1) === 1 : Number(p.d2) === 1 && Number(p.d1) >= 28;
      if (/and|&/.test(p.by) && !next) continue;
      const words = [...m[0].matchAll(DAY_WORD)];
      const [first, second] = lead ? words : words.slice(-2);
      const [a, b] = judgeBoth(p, m);
      yield* pair(a, m.index + first.index, b, m.index + second.index);
    }
  }
}

/**
 * Weekday/date pairs in `text` that do not exist. `eventStart` fixes the year
 * where the text gives none: the one that puts the date nearest the event.
 * Without either, the pair cannot be judged and is left alone.
 * @returns {{ quote: string, date: string, says: string, is: string }[]}
 */
export function weekdayMismatches(text, eventStart) {
  const out = [];
  const seen = new Set();
  for (const { quote, date, says, is } of wrongPairs(String(text ?? ''), eventStart)) {
    if (seen.has(quote + date)) continue;
    seen.add(quote + date);
    out.push({ quote, date, says, is });
  }
  return out;
}

/**
 * The same text with those weekdays put right, for the days the event is
 * confirmed for (`start`..`end`, ISO). Any other date stays as written: there
 * the DATE may be the wrong half, and that needs a person. So does a range with one
 * end outside those days: half a repair contradicts itself.
 *
 * Asked at birth (lib/writer): the calendar hands the writer the date and the
 * weekday is the writer's guess. Until 2026-12-24 a wrong one went live in five
 * languages and came back the next morning as an alert for somebody to fix.
 */
export function fixWeekdays(text, { start, end } = {}) {
  let s = String(text ?? '');
  const from = String(start ?? '').slice(0, 10);
  const to = String(end || start || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) return s;
  for (let guard = 0; guard < 20; guard++) {
    const own = (p) => p.date >= from && p.date <= to;
    const hit = [...wrongPairs(s, from)].find((p) => own(p) && (!p.mate || own(p.mate)));
    if (!hit) break;
    // Both ends in one go, the later one first: after half a repair the pair no longer reads as one.
    for (const { at, is } of [hit, hit.mate].filter(Boolean).sort((x, y) => y.at - x.at)) {
      s = s.slice(0, at) + s.slice(at).replace(DAY_WORD_HERE, (w) => (w.endsWith('day') ? is : is.slice(0, 3)));
    }
  }
  return s;
}
