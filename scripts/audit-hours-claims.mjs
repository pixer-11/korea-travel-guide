// Find articles whose PROSE sends readers to a venue at a time the venue's own
// fact box says it is shut.
//
// This is the worst class of error the site can make. Not a typo, not a stale
// figure — a reader who follows the advice arrives at a locked door. Six posts
// were doing it in five languages each: Chatuchak market said "Saturday and
// Sunday, roughly 9am to 6pm" over hours that open at 5am and close Monday;
// the Museo Egizio article said "closed on Mondays" beside hours listing
// Monday 9:00 AM – 2:00 PM.
//
// The check is deliberately narrow. It only reports a clock time in the prose
// that falls OUTSIDE every range the frontmatter lists for that day, and a
// stated closing day that contradicts the frontmatter. Vague copy ("early
// morning", "at opening") is left alone — this must not cry wolf, or it joins
// the audits nobody reads.
//
//   node scripts/audit-hours-claims.mjs [--verbose]
//
// Also exported as hoursProblems(raw) so other patrols can re-check a single
// post before republishing it — the alt-photo patrol once un-drafted two posts
// the HOURS gate had quarantined, because draft:true carries no reason and the
// patrol assumed every draft it could fix was a photo quarantine. They ask
// hoursFindings(slug, raw), which leaves out what a person has settled.
import { existsSync, readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import yaml from 'js-yaml';
import { clampBusynessHours } from '../src/lib/hours.mjs';
import { requireExamined } from './lib/examined.mjs';
import { factsChecked, loadFactsChecked } from './lib/facts-checked.mjs';

const DIR = 'src/content/posts';
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// "from March to September", "March 20 to September 30", "December–February".
// Two month names joined by a range word — a bare "in March" is not a season.
const MONTH = String.raw`(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)`;
const SEASON_RANGE = new RegExp(String.raw`\b${MONTH}\b(?:\s+\d{1,2})?\s*(?:to|through|until|till|–|-)\s*(?:\d{1,2}\s+)?${MONTH}\b`, 'i');

/** "8:00 AM" / "5 PM" / "10:30pm" → minutes since midnight, or null. */
export const toMin = (h, m, mer) => {
  let hh = Number(h);
  if (mer) {
    const pm = /p/i.test(mer);
    if (hh === 12) hh = pm ? 12 : 0;
    else if (pm) hh += 12;
  }
  return hh * 60 + Number(m || 0);
};

/** Parse one frontmatter line: "Monday: 8:00 AM – 12:00 AM" → {day, ranges}. */
export function parseHoursLine(line) {
  const s = String(line);
  const day = DAYS.find((d) => s.startsWith(d));
  if (!day) return null;
  const rest = s.slice(day.length + 1);
  if (/closed/i.test(rest)) return { day, closed: true, ranges: [] };
  if (/open 24 hours/i.test(rest)) return { day, closed: false, ranges: [[0, 1440]] };

  const ranges = [];
  // "8:00 AM – 12:00 AM", "11:45 AM – 2:00 PM, 6:15 – 10:15 PM"
  const re = /(\d{1,2})(?::(\d{2}))?\s*([AP]\.?M\.?)?\s*[–—-]\s*(\d{1,2})(?::(\d{2}))?\s*([AP]\.?M\.?)/gi;
  for (const m of rest.matchAll(re)) {
    // A missing meridiem on the opening time takes the closing time's.
    const a = toMin(m[1], m[2], m[3] || m[6]);
    let b = toMin(m[4], m[5], m[6]);
    if (b <= a) b += 1440;                    // closes after midnight
    ranges.push([a, b]);
  }
  return { day, closed: false, ranges };
}

const inAnyRange = (min, ranges) =>
  ranges.some(([a, b]) => (min >= a && min <= b) || (min + 1440 >= a && min + 1440 <= b));

/**
 * All hours contradictions in one post file's full text (frontmatter + body).
 * Returns an array of human-readable problem strings; empty means clean.
 * Draft status is NOT considered here — callers decide what to scan.
 */
export function hoursProblems(raw) {
  const cut = raw.indexOf('\n---', 3);
  if (cut < 0) return [];
  let fm;
  try { fm = yaml.load(raw.slice(4, cut)); } catch { return []; }
  if (!fm) return [];

  const lines = fm.place?.openingHours ?? [];
  if (!lines.length) return [];
  const parsed = lines.map(parseHoursLine).filter(Boolean);
  if (!parsed.length) return [];

  // Everything the reader sees: body plus the frontmatter prose fields.
  const prose = [raw.slice(cut + 4), fm.description, fm.quickAnswer,
    ...(fm.faq ?? []).flatMap((q) => [q?.q, q?.a])].filter(Boolean).join('\n');

  const open = parsed.filter((p) => !p.closed);
  const closedDays = parsed.filter((p) => p.closed).map((p) => p.day);
  const widest = open.length
    ? [Math.min(...open.flatMap((p) => p.ranges.map((r) => r[0]))),
       Math.max(...open.flatMap((p) => p.ranges.map((r) => r[1])))]
    : null;

  const found = [];

  // (a) A clock time in the prose that is outside EVERY day's opening range.
  //     Compared against the widest window across the week, so a Saturday-only
  //     late night cannot be reported on a weekday sentence.
  if (widest && open.some((p) => p.ranges.length)) {
    const seen = new Set();
    for (const m of prose.matchAll(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)\b/gi)) {
      const min = toMin(m[1], m[2], m[3]);
      if (seen.has(min)) continue;
      // A warning about an out-of-hours time is CORRECT prose, not a
      // recommendation: "the most common visitor mistake is showing up at
      // 4:01pm expecting it's still open" got chicago-sawada-coffee
      // quarantined twice (2026-08-02) with nothing for the fixer to fix —
      // same negation lesson the closed-day rule already learned.
      const before = prose.slice(Math.max(0, m.index - 80), m.index);
      if (/(mistake|don'?t|do not|avoid|too late|miss(es|ed)?|closed|shut|no longer|instead of|rather than|expecting)\b[^.]*$/i.test(before)) continue;
      // The negation can follow the time too: "arriving at 1pm means a
      // locked gate" (Dakshineswar, held on publish day 2026-08-17 — the
      // fixer had nothing to fix, the sentence was the correct warning).
      // Same sentence, no full stop between: the time and its consequence.
      const after = prose.slice(m.index + m[0].length, m.index + m[0].length + 90);
      if (/^[^.]*\b(means|leaves you|finds?|meets?|greets?|and you'?ll (find|hit|face)|only to find|will (find|be met|face))\b[^.]*\b(locked|closed|shut|gate|nothing open|no one|nobody|empty|dark|turned away|waiting)\b/i.test(after)) continue;
      // The frustrated-expectation shape: "If you arrive at 1:15pm expecting to
      // walk straight in, you'll be standing on the Croisette instead." A
      // correct warning about La Malmaison's lunch closure, held on publish day
      // 2026-09-14 and then retried by the prose fixer, which had nothing to fix.
      // Needs BOTH the expectation and its reversal in the same sentence; a bare
      // "arrive at 7pm expecting a short queue" is still advice and still checked.
      if (/^[^.]*\bexpecting\b[^.]*\b(instead|outside|turned away|locked|closed|shut)\b/i.test(after)) continue;
      // A time in a sentence pinned to a MONTH RANGE is another season's hour.
      // The fact box is Google's current-season snapshot: in October Okayama
      // Korakuen shows 8am–5pm, and "7:30am–6pm from March 20 to September 30"
      // is the official summer schedule. On 2026-10-12 both pilot guides
      // (Korakuen, Teshima Art Museum) were flagged for exactly that, and the
      // nightly refresh's fixer would have rewritten the correct seasonal
      // hours into "8am–5pm every day of the year" — a false fact.
      const sStart = Math.max(prose.lastIndexOf('.', m.index), prose.lastIndexOf('\n', m.index)) + 1;
      const sEndRaw = prose.slice(m.index).search(/[.\n]/);
      const sentence = prose.slice(sStart, sEndRaw < 0 ? prose.length : m.index + sEndRaw);
      // Only the clause the time sits in: "From March to September, gates open
      // at 7am; arrive at 6am for photos" pins 7am, not the 6am advice after
      // the semicolon (Codex review, 10-15).
      const at = m.index - sStart;
      const cStart = sentence.lastIndexOf(';', at) + 1;
      const cEndRaw = sentence.indexOf(';', at);
      const clause = sentence.slice(cStart, cEndRaw < 0 ? sentence.length : cEndRaw);
      if (SEASON_RANGE.test(clause)) continue;
      seen.add(min);
      const ok = open.some((p) => inAnyRange(min, p.ranges));
      if (!ok) found.push(`prose says ${m[0]}, outside every day's hours (${lines[0]} … )`);
    }
  }

  // (b) The prose names a closing day the fact box says is open, or vice versa.
  // The gap between the day and the word "closed" must not contain ANOTHER day.
  // Without that, "3–10pm on Saturday, and closed all day Sunday" — a perfectly
  // correct sentence — reads as a claim that Saturday is closed.
  const DAY_ALT = DAYS.join('|');
  // Adverbs the generator likes to slip between "closed" and the day. "closed
  // entirely on Tuesday" and "closed both Tuesday and Wednesday" escaped the
  // narrower "on|all day" list, so the strip below left "closed" standing in
  // the sentence and the day BEFORE it ("…Saturday, and Sunday, and closed
  // entirely on Tuesday…") was reported as a closed-claim — a false positive
  // that quarantined two correct posts on 2026-07-31.
  // 'every' joined 2026-08-04: the Forbidden City's FAQ says "it's closed every
  // Monday; it's open Tuesday through Sunday" — correct prose. Without 'every'
  // the strip below left a bare "closed" in the sentence and paired it with the
  // Sunday that follows, quarantining the post twice with nothing to repair.
  // Same failure the 08-01 fix addressed for 'entirely'/'both'; the lesson is
  // that this list must cover every adverb the writer can slip in, so it is
  // deliberately generous.
  // 맨 'all' 은 2026-09-10 에 합류했다. all+day+ 는 있는데 all+ 이 없어서
  // 'closed all weekend' 의 weekend 가 두 요일로 풀리지 않았고, strip 이 남긴
  // closed 가 바로 앞의 Friday 와 짝지어져 량이미술관(sheung-wan-liang-yi-museum)이
  // 발행 게이트에 격리됐다 — 본문과 사실상자가 완전히 일치하는 글이었고, 수리기는
  // 고칠 것을 못 찾아 매일 밤 '수리 후에도 모순 남음' 한 줄을 다시 찍었다.
  // 'the whole/entire weekend' 도 같은 구멍이라 함께 막았다.
  // Horizontal space only. `\s` crosses a line break, and on 2026-09-20 that
  // let "- Tuesday and Wednesday: closed entirely" reach into the NEXT
  // paragraph — "Weekends draw the heaviest crowds…" — so the weekend rewrite
  // below turned a sentence about crowds into a closure claim and quarantined
  // the Pérez Art Museum for prose that matched its fact box exactly. The
  // pairing rule further down has forbidden newlines since the Lyon case for
  // the same reason; the adverb run had not caught up.
  const H = `[^\\S\\n]`;
  const ADV = `(?:entirely${H}+|completely${H}+|both${H}+|every${H}+|all${H}+day${H}+|all${H}+|the${H}+(?:whole|entire)${H}+|on${H}+|to${H}+the${H}+public${H}+)*`;
  // A day name directly followed by one of these nouns is not the subject of a
  // closure — it modifies a new noun phrase, which starts a new claim.
  // "closed on Mondays, and Sunday hours tend to be shorter" (MNAC, 2026-08-08)
  // read as the list "closed Monday and Sunday" and flagged a post whose prose
  // matched its fact box exactly, so the fixer had nothing to repair. Partial
  // closures ("closed Sunday mornings") land here too, deliberately: the fact
  // box only knows whole days, so a half-day claim cannot contradict it.
  const SCOPE_SHIFT = `(?!\\s+(?:hours?|times?|schedules?|openings?|closings?|mornings?|afternoons?|evenings?|nights?|crowds?|visitors?|queues?|lines?|tickets?|entry|admission|prices?|rates?|brunch|lunch|dinner|traffic|services?)\\b)`;
  // In a day LIST after "closed", a day followed at once by a time span starts
  // a new clause: "closed Sundays and Mondays, and Saturdays from 8am to 7pm
  // are the busiest" (Brisbane), "closed on Sunday, and Saturday between 10am
  // and 2pm is the busiest" (San Miguel) — both correct, both held (10-12).
  // A CLOCK time only: "closed Sundays until further notice" and "closed Mondays
  // and Tuesdays from 1 November" are whole-day closures and stay claims (review, 10-12).
  const TIME_SPAN_NEXT = `(?![^\\S\\n]+(?:from|between|after|before|until|till)[^\\S\\n]+(?:\\d{1,2}(?::\\d{2})?[^\\S\\n]*(?:am|pm|a\\.m\\.|p\\.m\\.)|noon|midday)\\b)`;
  // directOnly: accept only the explicit "closed (on) <day>" form, not a "closed"
  // that merely sits near the day. Used for a day that is OPEN but short (see
  // partialDays below), where the nearby form is how a half-day closure reads.
  const TIME_OF_DAY = /\b(?:mornings?|afternoons?|evenings?|nights?|noon|midday|lunch(?:time)?|already|by\s+then|by\s+the\s+time|after\s+\d|by\s+\d|\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.m\.|p\.m\.)|\d{1,2}:\d{2})\b/i;
  const claimsClosedOn = (d, text, shortDay = false, breaks = null) => {
    // "closed TO something" is an access restriction, not an opening hour. The
    // Phnom Penh riverside promenade is a car-free walking street: "on a
    // Saturday or Sunday you'll find the section that's closed to cars" says
    // the place is OPEN and pleasant on exactly the two days its fact box
    // agrees it is open, and it was quarantined for saying so (2026-09-20).
    // "closed to the public" is left alone — that one really is a closure, and
    // ADV above already reads it.
    text = text.replace(/closed[\s-]+(?:off[\s-]+)?to[\s-]+(?!the[\s-]+public\b)[a-z-]+/gi, ' ');
    // "closed weekends" is a closure claim about Saturday and Sunday, but the
    // word is invisible to every day-aware rule here — so in "…4:30pm on
    // Fridays) and is closed weekends…" the strip left "closed" standing and
    // the Friday BEFORE it was reported as the closed day (Bromo, 2026-08-14:
    // a correct sentence, quarantined, and the fixer had nothing to repair —
    // the same nothing-to-fix loop every other lesson in this function
    // describes). Spelling the word out as its two days lets the existing
    // list/strip/pairing rules handle it with no second code path.
    //
    // Anchored to "closed" — and that anchor is the whole lesson of the same
    // evening. Spelled out everywhere, the word became two day names in places
    // that were never closure claims at all: "closed Mondays, and weekends fill
    // up between 11am and 5pm" (Goa Naval Aviation Museum, correct prose, its
    // fact box open Tue–Sun) turned into "closed Mondays, and Saturday and
    // Sunday fill up…", which the day-LIST rule below reads as three closed
    // days. SCOPE_SHIFT cannot save it: that guard lists the NOUNS a day can
    // modify, and here the days are the subject of a verb (fill up, get busy).
    // A weekend that carries its own predicate is not the object of "closed",
    // so only the adjacent form is rewritten. "closed Mondays and weekends" is
    // knowingly left undetected — a missed flag costs a warning, a false one
    // costs an LLM rewrite of a healthy article and a quarantined post.
    // "closed at weekends" / "over the weekend" too (Khustai, 10-12: with "at"
    // between them the weekend stayed a word, and the Friday before it was
    // paired with "closed" — a correct guide held from its first publish).
    text = text.replace(new RegExp(`(closed${H}+${ADV})weekends?\\b`, 'gi'), '$1Saturday and Sunday');
    // With a preposition the weekend is often an adjective ("closed for weekend
    // markets", "during the weekend festival") — rewrite only when the weekend
    // ends the clause (review, 10-12).
    text = text.replace(new RegExp(`(closed${H}+${ADV})(?:at|over|during|for)${H}+(?:the${H}+)?weekends?\\b(?=${H}*(?:[.,;:!?)—–]|\\n|$)|${H}+(?:and|or|so|but|too|when|except|unless)\\b)`, 'gi'), '$1Saturday and Sunday');
    // "closed Sundays" — the day AFTER the word owns the claim. Checked first,
    // because "3–10pm on Saturdays, and closed Sundays" otherwise reads as a
    // claim about Saturday: the gap between "Saturdays" and "closed" is just
    // ", and ", with no day in it to disqualify the match.
    // Day LISTS count: "closed both Sunday and Monday" is a closed-claim about
    // Monday too, but the general pattern below disqualifies any gap containing
    // another day name — correctly for most sentences, wrongly for a list. So
    // a run of day names joined by commas/and, directly after "closed", claims
    // every day in it.
    // On one line only (H, not \s): "- **Sunday:** closed" ending a list and the
    // next paragraph opening "Saturday is the day to be careful" read as
    // "closed Saturday" (San Miguel, 10-12).
    if (new RegExp(`closed${H}+${ADV}(?:(?:${DAY_ALT})s?\\b${SCOPE_SHIFT}(?:,${H}*(?:and${H}+)?|${H}+and${H}+))*${d}s?\\b${SCOPE_SHIFT}${TIME_SPAN_NEXT}`, 'i').test(text)) return true;
    // On a SHORT day (see (ii) below) a sentence that pins the closure to a
    // time of day is about the hours, not the day: "arrive on the afternoon
    // bus on a Monday and the market will already be closed". Only those
    // sentences go — "On Monday the market is closed all day" still claims
    // the whole day and must still be caught (Codex, 2026-09-24).
    // The time word must sit in the closure's own clause: in "closed; come
    // back tomorrow morning" the morning belongs to the advice, not the
    // closure, and the sentence is still a whole-day claim.
    if (shortDay) {
      const dayRe = new RegExp(`\\b${d}s?\\b`, 'i');
      const T = TIME_OF_DAY.source;
      const timedClosure = new RegExp(`${T}[^;.!?\\n]{0,60}\\bclosed\\b|\\bclosed\\b[^;,.!?\\n]{0,40}${T}`, 'i');
      text = text.split(/(?<=[.!?\n])/).filter((s) => !(dayRe.test(s) && timedClosure.test(s)
        && !/\b(?:all|whole|entire)[\s-]+day\b/i.test(s))).join('');
    }
    if (breaks) {
      const dayRe = new RegExp(`\\b${d}s?\\b`, 'i');
      const lo = Math.min(...breaks.map((r) => r[0])), hi = Math.max(...breaks.map((r) => r[1]));
      const inBreak = (s) => [...s.matchAll(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)/gi)].some(([, h, m, ap]) => {
        const t = ((Number(h) % 12) + (/p/i.test(ap) ? 12 : 0)) * 60 + Number(m || 0);
        return t > lo && t < hi && !breaks.some(([a, b]) => t >= a && t < b);
      });
      text = text.split(/(?<=[.!?\n])/).filter((s) => !(dayRe.test(s) && /\bclosed\b/i.test(s) && inBreak(s)
        && !/\b(?:all|whole|entire)[\s-]+day\b/i.test(s))).join('');
    }
    // Strip every fully-stated "closed <days…>" claim about OTHER days, list
    // and all, so the leftover text cannot pair its "closed" with a day that
    // merely sits nearby in the same sentence.
    const closedThenOtherDay = new RegExp(
      `closed\\s+${ADV}\\b(?:${DAY_ALT})s?\\b(?:(?:,\\s*(?:and\\s+)?|\\s+and\\s+)(?:${DAY_ALT})s?\\b${SCOPE_SHIFT})*`, 'gi');
    let stripped = text.replace(closedThenOtherDay, ' ');
    // "open only Saturday and Sunday … Closed the rest of the week" — the
    // closure names its OWN subject (the remaining days), so it must never
    // pair with a day that merely precedes it. lyon-temple-du-change was
    // quarantined on publish day for exactly this correct sentence
    // (2026-08-10), and the fixer then found nothing to repair — the same
    // nothing-to-fix loop every lesson in this function describes.
    // 2026-09-25, the same shape counted out loud: "opens only on Sundays,
    // from 10am to 2pm, and it's closed the other six days" (Austin's Mueller
    // farmers' market, Sunday-only) held a correct guide because "the other
    // six days" was not a spelling this list knew.
    stripped = stripped.replace(
      /closed\s+(?:for\s+|on\s+|to\s+the\s+public\s+)*(?:the\s+rest\s+of\s+the\s+week|(?:all\s+|every\s+|the\s+)?(?:remaining|other)\s+(?:(?:two|three|four|five|six|[2-6])\s+)?days?(?:\s+of\s+the\s+week)?|weekdays)\b(?![,\s—–-]+(?:including|especially|notably|such\s+as|like|namely)\b)/gi, ' ');
    // …but "closed the other six days, including Monday" names a day again —
    // left standing so the pairing below still reads it (Codex, 2026-09-25).
    // A NEGATED closure is reassurance, not a claim: "open every day, so
    // there's no awkward closed-Monday surprise" says the tower is OPEN on
    // Monday, yet 'closed…Monday' matched and bukhara-bukhara-tower was held
    // at the gate — and the fixer then found nothing to repair, the exact
    // nothing-to-fix loop every lesson in this function describes (08-20).
    stripped = stripped.replace(
      new RegExp(String.raw`\b(?:no|not|never|without|isn'?t|aren'?t|won'?t\s+be)\b[^.\n]{0,40}closed[\s-]+(?:${DAY_ALT})s?\b[\s-]*\w*`, 'gi'), ' ');
    // The pairing gap must not cross a line break: in this corpus a newline is
    // a list-item or paragraph boundary, never the middle of a sentence — the
    // Lyon case paired a bullet's "Sunday" with the next paragraph's "Closed".
    const nearGap = `(?:(?!\\b(?:${DAY_ALT})\\b)[^.\\n]){0,40}`;
    return new RegExp(`closed${nearGap}\\b${d}s?\\b${SCOPE_SHIFT}|\\b${d}s?\\b${SCOPE_SHIFT}${nearGap}closed`, 'i').test(stripped);
  };

  // 2026-09-24: three correct market guides were held on one publish, and the
  // fixer then found nothing to repair in any of them — the nothing-to-fix loop
  // every lesson above describes, in three new shapes.
  //
  // (i) A closure whose subject is ANOTHER named place. Agra Bazaar: "the Taj
  //     Mahal itself is closed on Fridays … a natural day for errands like
  //     this" — the bazaar's own week was stated exactly (Sunday–Friday, closed
  //     Saturday), and the Taj's Friday read as the bazaar's. A proper-noun
  //     subject that shares no word with the venue's name or title is someone
  //     else's closure; pronouns and generic subjects still count as the venue.
  //     Knowingly missed: a nickname the name does not contain ("The Met" for
  //     the Metropolitan Museum of Art) reads as another place — the same
  //     trade the weekend note above makes, a missed warning over a false hold.
  const venueWords = new Set(`${fm.place?.name ?? ''} ${String(fm.title ?? '').split(/[:—]/)[0]}`
    .toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2));
  const GENERIC_SUBJECT = new Set(['this', 'that', 'the', 'its', 'they', 'these', 'those', 'everything', 'everywhere', 'most', 'some', 'many', 'which', 'what', 'both', 'all']);
  // The removal stops where the clause does: in "the Taj Mahal is closed on
  // Fridays, and the bazaar is closed on Sundays" the second closure is the
  // venue's own and must survive. A day list ("Fridays, Saturdays and
  // Sundays") is still one clause and goes whole.
  const nextDay = String.raw`(?:on\s+)?(?:${DAY_ALT})`;
  const OTHER_SUBJECT = new RegExp(
    String.raw`\b(?:[Tt]he\s+)?((?:[A-Z][\p{L}'’-]*\s+){0,3}[A-Z][\p{L}'’-]*)(?:\s+itself)?\s+(?:is|are|stays|remains|will\s+be)\s+(?:also\s+|still\s+|always\s+)?closed\b`
    + String.raw`(?:(?![;—–]|,\s*(?!(?:and\s+|or\s+)?${nextDay})|\s(?:but|while|whereas|so)\s|\s(?:and|or)\s+(?!${nextDay}))[^.!?\n])*`, 'gu');
  const closureProse = prose.replace(OTHER_SUBJECT, (all, subj, offset) => {
    const words = subj.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !GENERIC_SUBJECT.has(w));
    if (!words.length || words.some((w) => venueWords.has(w) || DAYS.some((d) => d.toLowerCase() === w))) return all;
    // One capitalised word opening a sentence is capitalised by position, not
    // because it is a name: "Stalls are closed on Mondays" is the venue's own.
    const atSentenceStart = /(?:^|[.!?\n*_#>|-])\s*$/.test(prose.slice(0, offset));
    if (atSentenceStart && !/^[Tt]he\s/.test(all) && !/\s/.test(subj.trim())) return all;
    return ' ';
  });
  // (ii) A day that is OPEN but short. Hà Giang Market runs 5am–11:30am on
  //      Monday and 5am–7pm otherwise; "arrive on the afternoon bus on a
  //      Monday and the market will already be closed" is exactly right, and
  //      the nearby-"closed" pairing read it as closed all day. The fact box
  //      only knows whole days (see SCOPE_SHIFT's partial-closure note), so on
  //      a short day a sentence tied to a time of day is not a day claim.
  const partialDays = new Set();
  const breakRanges = new Map();
  if (widest) {
    for (const p of open) {
      if (!p.ranges.length) continue;
      const s = Math.min(...p.ranges.map((r) => r[0]));
      const e = Math.max(...p.ranges.map((r) => r[1]));
      if (e <= widest[1] - 180 || s >= widest[0] + 180) partialDays.add(p.day);
      // A day with a midday break: "turn up at 1pm on a Friday and the gates
      // will be closed" is right for 7:30am–12pm, 3–9pm (Yas Island's Heritage
      // Village, held from its first publish, 10-12). Only a clock time that
      // falls IN the break excuses the sentence — "Mondays the place is closed —
      // evenings the rest of the week are busy" is still a whole-day claim.
      if (p.ranges.length > 1) breakRanges.set(p.day, p.ranges);
    }
  }

  for (const d of DAYS) {
    const claimsClosed = claimsClosedOn(d, closureProse, partialDays.has(d), breakRanges.get(d));
    const isClosed = closedDays.includes(d);
    if (claimsClosed && !isClosed) found.push(`prose says closed ${d}, fact box lists it as open`);
    if (!claimsClosed && isClosed && new RegExp(`\\b${d}\\b`, 'i').test(prose)) {
      // Negations must not read as recommendations: "closed Sunday and Monday,
      // so don't plan a visit around those days" is the CORRECT sentence, and
      // this rule quarantined the post for it — twice, because the fixer then
      // couldn't find anything to fix.
      const windowRe = new RegExp(`\\b${d}\\b([^.]{0,60})(visit|go|arrive|morning|afternoon|evening)`, 'i');
      const m2 = prose.match(windowRe);
      const negated = m2 && /(don'?t|do not|avoid|rather than|instead of|skip|except|closed)/i.test(m2[1]);
      // The negation can sit BEFORE the day too: "closed Sunday through
      // Wednesday, so plan your itinerary around that window" is the CORRECT
      // sentence, and checking only the after-text quarantined Hollyhock House
      // on publish day with nothing for the fixer to fix (2026-08-09) — the
      // exact loop shape this comment's first lesson already describes.
      const before = m2 ? prose.slice(Math.max(0, m2.index - 80), m2.index) : '';
      // (iii) A verification step before the day is caution, not a plan:
      // Portland Saturday Market ran Sundays for years and listings still say
      // so — "check the official site before planning a Sunday visit" is the
      // careful sentence, and it was held on 2026-09-24 as a recommendation.
      const negatedBefore = /(closed|shut|not open)[^.]{0,70}$|\bthrough\s*$/i.test(before)
        || /\b(check|confirm|verify|double-check)\b[^.]{0,90}\bbefore\s+(?:you\s+)?(?:plan(?:ning)?|commit(?:ting)?|book(?:ing)?|mak(?:e|ing)|head(?:ing)?\s+out\s+on)?\s*(?:a|an|your|the|any)?\s*$/i.test(before);
      if (m2 && !negated && !negatedBefore) found.push(`prose suggests visiting on ${d}, fact box says closed`);
    }
  }

  return [...new Set(found)];
}

// Which guides a person read against official pages, and which tables have moved
// since the text was last read against them (data/refresh-cursor.json).
let settled = null;
const CURSOR = 'data/refresh-cursor.json';

/**
 * hoursProblems, less what a person has settled. This audit cannot tell whose
 * doors a sentence is about: the timetable of the road to a temple, the start of
 * a light show and the closing day of the museum next door all read as the
 * place's own. On 2026-12-24 the nightly repair "corrected" exactly those three in
 * guides that had been read against official pages the day before. Such a guide
 * (lib/facts-checked.mjs) is right about its hours until the table moves.
 */
export function hoursFindings(slug, raw, known = null) {
  const found = hoursProblems(raw);
  if (!found.length) return found;
  if (!known) settled ??= { checked: loadFactsChecked(), moved: (existsSync(CURSOR) ? JSON.parse(readFileSync(CURSOR, 'utf8')) : {}).moved ?? {} };
  const { checked, moved } = known ?? settled;
  return factsChecked(checked, slug) && !moved[`${slug}.md`] ? [] : found;
}

/**
 * Stored busyness hours that fall at-or-after closing (or before opening) for
 * their weekday/weekend group. Kept SEPARATE from hoursProblems on purpose:
 * hoursProblems feeds the prose-rewriting fixer and the photo patrol's re-hold
 * check, and this is a DATA defect — the remedy is repair-busyness-hours.mjs
 * (clamp the stored arrays), never an LLM rewrite of the article.
 */
export function busynessProblems(raw) {
  const cut = raw.indexOf('\n---', 3);
  if (cut < 0) return [];
  let fm;
  try { fm = yaml.load(raw.slice(4, cut)); } catch { return []; }
  const bz = fm?.place?.busyness;
  if (!bz) return [];
  const res = clampBusynessHours(bz, fm?.place?.openingHours);
  if (!res || !res.changed) return [];
  const found = [];
  for (const key of ['weekdayQuiet', 'weekdayBusy', 'weekendQuiet', 'weekendBusy']) {
    const before = (bz[key] ?? []).filter((h) => Number.isInteger(h));
    const dropped = before.filter((h) => !res[key].includes(h));
    if (dropped.length) found.push(`busyness ${key} lists ${dropped.join(',')}h — outside the venue's opening hours`);
  }
  return found;
}

// ── CLI (only when executed directly, not when imported) ─────
if (process.argv[1]?.endsWith('audit-hours-claims.mjs')) {
  const verbose = process.argv.includes('--verbose');
  // --drafts: include quarantined posts. The gate flips an offending post to
  // draft, and this audit normally skips drafts — so a held post could never be
  // found by the fixer again, and "자동 수리 순찰이 고친 뒤 재발행" was a promise
  // with no machinery behind it.
  const includeDrafts = process.argv.includes('--drafts');

  const files = readdirSync(DIR).filter((f) => f.endsWith('.md'));
  const issues = [];
  const bzIssues = [];
  const overruled = [];
  for (const f of files) {
    const raw = readFileSync(join(DIR, f), 'utf8');
    if (!includeDrafts && /^draft:\s*true\s*$/m.test(raw)) continue;
    const found = hoursFindings(f.slice(0, -3), raw);
    if (found.length) issues.push({ f, found });
    else if (hoursProblems(raw).length) overruled.push(f.slice(0, -3));
    const bz = busynessProblems(raw);
    if (bz.length) bzIssues.push({ f, found: bz });
  }

  for (const i of issues) {
    console.log(`HOURS-CONTRADICTION: ${i.f}`);
    if (verbose) i.found.forEach((x) => console.log(`    ${x}`));
  }
  // Distinct tag: the prose fixer and the publish gate pick HOURS-CONTRADICTION
  // lines by regex and must NOT send a data defect to the article rewriter.
  // These are fixed by `node scripts/repair-busyness-hours.mjs --apply`.
  for (const i of bzIssues) {
    console.log(`BUSYNESS-OUTSIDE-HOURS: ${i.f}`);
    if (verbose) i.found.forEach((x) => console.log(`    ${x}`));
  }
  if (overruled.length) console.log(`(${overruled.length} flagged guide(s) were read by a person against official pages, and that stands: ${overruled.join(', ')})`);
  requireExamined(files.length, '글', 'src/content/posts 가 비어 있나?');
  const total = issues.length + bzIssues.length;
  console.log(total
    ? `\n❌ ${issues.length} post(s) whose prose contradicts their own opening hours, ` +
      `${bzIssues.length} whose stored quiet/busy hours fall outside them.`
    : `✓ ${files.length} post(s) — no prose or busyness data contradicts its own opening hours.`);
  process.exit(total ? 1 : 0);
}
