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

const FORMS = [
  // Saturday, February 13(, 2027) · Sat Feb 13. No full stop between the two:
  // "closes on Saturday. November 19 is the opening" is two statements.
  { re: new RegExp(`\\b${WD},?\\s+(?:the\\s+)?${MO}\\s+${D}${Y}`, 'g'), pick: (m) => [m[1], m[2], m[3], m[4]] },
  // Saturday 13 February (2027) · Saturday the 13th of February
  { re: new RegExp(`\\b${WD},?\\s+(?:the\\s+)?${D}\\s+(?:of\\s+)?${MO}${Y}`, 'g'), pick: (m) => [m[1], m[3], m[2], m[4]] },
  // February 13(, 2027) is/falls on a Saturday
  { re: new RegExp(`\\b${MO}\\s+${D}${Y},?\\s+(?:(?:is|was|falls|fell|lands)\\s+(?:on\\s+)?(?:a\\s+)?|\\()${WD}\\b`, 'g'), pick: (m) => [m[4], m[1], m[2], m[3]] },
];

// "Tuesday to Sunday, October 27 to November 1": the day next to the date is
// the LAST one of the range, and it is the first that belongs to that date.
const RANGE_BEFORE = new RegExp(`\\b${WD}\\s*(?:to|through|until|and|or|&|-|–|—)\\s*$`);
const RANGE_AFTER = /^(?:,?\s*20\d\d)?\s*(?:to|through|until|and|&|-|–|—)\s*(?:[A-Z][a-z]+\.?\s+)?\d/;

/** The sentence around `at`, for a year it states elsewhere ("The 2026 edition ran on Saturday, January 24"). */
const sentenceAt = (s, at, len) => {
  const before = s.slice(0, at).split(/[.!?]\s|\n/).pop();
  const after = s.slice(at + len).split(/[.!?](?:\s|$)|\n/)[0];
  return before + ' ' + after;
};

const dayIndex = (s) => DAYS.findIndex((d) => d.slice(0, 3) === s.slice(0, 3));
const monthIndex = (s) => MONTHS.findIndex((x) => x.slice(0, 3) === s.slice(0, 3));

/**
 * Weekday/date pairs in `text` that do not exist. `eventStart` fixes the year
 * where the text gives none: the one that puts the date nearest the event.
 * Without either, the pair cannot be judged and is left alone.
 * @returns {{ quote: string, date: string, says: string, is: string }[]}
 */
export function weekdayMismatches(text, eventStart) {
  const start = eventStart ? new Date(eventStart) : null;
  const known = start && !Number.isNaN(start.getTime());
  const out = [];
  const seen = new Set();
  for (const { re, pick } of FORMS) {
    const s = String(text ?? '');
    for (const m of s.matchAll(re)) {
      let [wd, mo, d, y] = pick(m);
      const range = s.slice(Math.max(0, m.index - 40), m.index).match(RANGE_BEFORE);
      if (range && m[0].startsWith(wd)) {
        // "open Tuesday to Sunday, December 31 excepted" names no first day
        if (!RANGE_AFTER.test(s.slice(m.index + m[0].length))) continue;
        wd = range[1];
      }
      const mi = monthIndex(mo);
      const di = dayIndex(wd);
      const day = Number(d);
      if (mi < 0 || di < 0 || day < 1 || day > 31) continue;
      let years;
      if (y) years = [Number(y)];
      else if (known) {
        const c = start.getUTCFullYear();
        years = [c - 1, c, c + 1].sort((a, b) => Math.abs(Date.UTC(a, mi, day) - start) - Math.abs(Date.UTC(b, mi, day) - start)).slice(0, 1);
        // a year the sentence states is as good a reading as the nearest one
        years.push(...[...sentenceAt(s, m.index, m[0].length).matchAll(/\b20\d\d\b/g)].map((x) => Number(x[0])));
      } else continue;
      const date = new Date(Date.UTC(years[0], mi, day));
      if (date.getUTCMonth() !== mi) continue; // February 30: another problem
      if (years.some((v) => new Date(Date.UTC(v, mi, day)).getUTCDay() === di)) continue;
      const quote = m[0].replace(/\s+/g, ' ').trim();
      if (seen.has(quote)) continue;
      seen.add(quote);
      out.push({ quote, date: date.toISOString().slice(0, 10), says: DAYS[di], is: DAYS[date.getUTCDay()] });
    }
  }
  return out;
}
