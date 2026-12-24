// What to do with a live, upcoming event guide after one targeted search
// (lib/event-verify) has looked at it again (2026-12-01).
//
// The first full pass (12-01, 445 guides starting within four months) found 63
// on the wrong start date — 43 by two days or more — two cancelled shows, one
// race on the wrong continent and a dozen concerts that had already happened,
// most of them a year earlier and written up with the year moved on. Guides are
// checked once before they are written now, but a date can still move after
// that (cancellations, a calendar reshuffle like the BWF's for 2027), so the
// check is repeated while the event is ahead.
//
// The rules are the ones applied by hand that night, and only where the
// verdict was reliable:
//   hold  'cancelled'     — the search says it was cancelled or postponed
//   hold  'wrong-country' — held in another country (not just a nearby town)
//   hold  'past-event'    — the source's edition already took place
//   rewrite               — it takes place on other days
//   stamp                 — confirmed on the guide's own days
//   report                — everything else, untouched
// The checker's own error mode stays out of every action: for a yearly event
// whose next edition is not announced yet it sometimes answers with LAST
// year's edition as a "correction" (12-01: a book fair, a figure-skating
// championship and a chess championship, each exactly ~365 days earlier). For a
// recurring guide, a source date 300-430 days away is a report, never an action.
// Nothing of this is done on one reply: the event is asked about a second time
// without the guide's dates, and both replies go through these rules (recheck, below).
import { isMonthPlaceholder } from '../../src/lib/eventDates.mjs';
import { applyVerdict, sameVenue } from './event-verify.mjs';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
/** A day that exists: "2027-02-31" reads back as another one. */
const isDay = (x) => ISO.test(String(x ?? '')) && !Number.isNaN(Date.parse(`${x}T00:00:00Z`)) && new Date(`${x}T00:00:00Z`).toISOString().slice(0, 10) === x;
const days = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
const monthEnd = (iso) => new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), 0)).toISOString().slice(0, 10);
/** The last day a claim covers. "Sometime in December" is stored as the 1st, with or without the 31st. */
const lastDay = (claim, placeholder) => (placeholder ? monthEnd(claim.endDate || claim.startDate) : claim.endDate || claim.startDate);
/**
 * This very edition told with other days: the two ranges overlap, or lie within a
 * week of each other. A yearly event gets three days, because a run a week earlier
 * may be the one before (weekly fixtures, a weekend market).
 */
export const sameEdition = (claim, start, end, { recurring = false, placeholder = false } = {}) =>
  Math.max(days(lastDay(claim, placeholder), start), days(end, claim.startDate)) <= (recurring ? 3 : 7);
/** The guide or the source says it comes round every week or month: another date is another occurrence. */
const REPEATS = /\b(?:every|each) (?:week(?:end)?|month|(?:(?:first|second|third|fourth|last|other) )?(?:mon|tues|wednes|thurs|fri|satur|sun)day)s?\b|\b(?:weekly|fortnightly|monthly)\b|\b(?:first|second|third|fourth|fifth|last|[1-5](?:st|nd|rd|th)) (?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|weekend)s? (?:of|in) (?:the|each|every) month\b/i;
const CANCEL = /\b(cancel{1,2}(?:ed|ation|s)?|postpon(?:ed|ement)|called off|scrapped)\b/i;
// "no sign it was cancelled", "not cancelled", "rather than postponed": the
// word is there and the fact is not (review, 12-01). A negation within the
// few words before it makes the note a report, not a hold.
const NEGATED_CANCEL = /\b(?:no|not|never|nor|without|rather than|neither)\b(?:\W+\w+){0,4}?\W+(?:cancel|postpon|called off|scrapped)/i;
/**
 * Called off, and is it this edition? true, false, or 'unsure', which only a second
 * reply settles: "the 2025 edition was cancelled and no 2026 dates are out" speaks of
 * two (review, 12-24), and "the January 3 show was cancelled" may be another night.
 * The day it was announced ("cancelled by the promoter on 23 November 2026", "On 23
 * November 2026 the show was called off") is no edition's date.
 */
const DATES = /\b(20\d{2}-\d{2}-\d{2})\b|\b(?:(\d{1,2})(?:st|nd|rd|th)?\s+)?(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?(?:\s+(\d{1,2})(?:st|nd|rd|th)?)?,?\s+(20\d{2})\b|\b(20\d{2})(?:[-–/](\d{2}))?\b/gi;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function saysCancelled(text, claim, today) {
  const start = claim?.startDate, end = claim?.endDate || start;
  const years = [start, end].map((d) => String(d ?? '').slice(0, 4));
  /** Is the date named in the note the guide's own? null: the day it was announced. */
  const own = (m, sentence) => {
    const [, iso, before, month, after, monthYear, year, second] = m;
    if (year) return years.includes(year) || (!!second && years.includes(`20${second}`));
    const day = iso ? iso.slice(8) : (before ?? after)?.padStart(2, '0');
    const named = iso ?? `${monthYear}-${String(MONTHS.indexOf(month.slice(0, 3).toLowerCase()) + 1).padStart(2, '0')}-${day ?? '01'}`;
    if (day ? isDay(named) && isDay(start) && days(start, named) >= -7 && days(end, named) <= 7 : years.includes(monthYear)) return true;
    const since = days(named, today), recent = since >= 0 && since < 240, lead = sentence.slice(0, m.index);
    if (recent && /(?:\b(?:on|in|of|since|dated)\s+|\()$/i.test(lead) && (CANCEL.test(lead) || /^\W*(?:on|in)\s+$/i.test(lead))) return null;
    return years.includes(named.slice(0, 4)) || recent ? 'unsure' : false;
  };
  const said = text.split(/(?<=[.!?;])\s+/).filter((s) => CANCEL.test(s) && !NEGATED_CANCEL.test(s)).map((s) => {
    const named = [...s.matchAll(DATES)].map((m) => own(m, s)).filter((x) => x !== null);
    if (named.every((x) => x === true)) return true; // or no date at all
    return named.every((x) => x === false) ? false : 'unsure';
  });
  return said.includes(true) || (said.includes('unsure') && 'unsure');
}

/**
 * What one reply asks for.
 * @param {{ claim: {startDate:string,endDate?:string,name?:string,summary?:string|null}, country?: string, recurring?: boolean, placeholder?: boolean, verdict: object|null, applied: {ok:boolean, why?:string, item?:object, changed?:string[]}, today: string }} x
 *   placeholder: the guide only knows the month (lib/eventDates isMonthPlaceholder).
 * @returns {{ action: 'hold', reason: string, unsure?: true } | { action: 'rewrite', startDate: string, endDate: string, same: boolean } | { action: 'stamp' } | { action: 'report', why: string, again?: true }}
 *   again: not an answer, so it is not noted and the next run asks.
 */
export function recheckAction({ claim, country = '', recurring = false, placeholder = false, verdict, applied, today }) {
  if (!verdict) return { action: 'report', why: 'no readable verdict', again: true };
  const text = `${verdict.note ?? ''} ${verdict.summary ?? ''}`;
  if (verdict.status === 'not_found') {
    const off = saysCancelled(text, claim, today);
    if (off) return { action: 'hold', reason: 'cancelled', ...(off === 'unsure' && { unsure: true }) };
    return { action: 'report', why: `not found: ${String(verdict.note ?? '').slice(0, 140)}` };
  }
  if (!applied?.ok) {
    // Only a sourced verdict naming a country that is not the guide's own,
    // under any spelling ("Hong Kong SAR" is Hong Kong, "UAE" is the UAE).
    const fold = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
    const ALIAS = { uae: 'united arab emirates', usa: 'united states', us: 'united states', uk: 'united kingdom', prc: 'china' };
    const named = ALIAS[fold(verdict.country)] || fold(verdict.country);
    const own = fold(country);
    const sameCountry = !!named && !!own && (named.includes(own) || own.includes(named));
    if (verdict.inClaimedCountry === false && named && !sameCountry && /^(confirmed|corrected)$/.test(String(verdict.status))
      && /^https?:\/\//.test(String(verdict.sourceUrl ?? ''))) return { action: 'hold', reason: 'wrong-country' };
    return { action: 'report', why: applied?.why || 'refused' };
  }
  // A day that does not exist, or a last day before the first: applyVerdict reads
  // that as "one day", which may even be the guide's own (review, 12-24).
  if (!isDay(verdict.startDate) || (verdict.endDate && !(isDay(verdict.endDate) && verdict.endDate >= verdict.startDate))) {
    return { action: 'report', why: `the source's days cannot be right (${verdict.startDate}..${verdict.endDate})`, again: true };
  }
  if (!applied.changed?.length) return { action: 'stamp' };
  const start = applied.item?.startDate;
  if (!isDay(start) || !isDay(claim?.startDate)) return { action: 'report', why: 'no comparable dates' };
  const end = isDay(applied.item.endDate) ? applied.item.endDate : start;
  const ownEnd = claim.endDate || claim.startDate;
  if (start === claim.startDate && end === ownEnd) return { action: 'stamp' }; // only the hall is told differently
  const other = `the source has ${start}..${end}, the guide ${claim.startDate}..${ownEnd}`;
  const shift = days(claim.startDate, start);
  // 300, not 330: Reggio Emilia's December marathon came back as the
  // December 2027 edition (+322 days) while the guide's real target is the
  // December 2026 one.
  if (recurring && Math.abs(shift) >= 300 && Math.abs(shift) <= 430) {
    return { action: 'report', why: `source gives an edition ${shift} days away — likely last/next year's, not this one` };
  }
  // The same opening with a last day in the year after: the year was misread, on
  // the page or by the reader (review, 12-24).
  const late = days(ownEnd, end);
  if (Math.abs(shift) <= 7 && late >= 330 && late <= 400) return { action: 'report', why: `the last day is a year off: ${other}` };
  const apart = days(lastDay(claim, placeholder), start) > 0 || days(end, claim.startDate) > 0;
  if (apart && REPEATS.test(`${claim.name ?? ''} ${claim.summary ?? ''} ${text}`)) return { action: 'report', why: `it repeats, so another date is another occurrence: ${other}` };
  // Fewer days than the guide's own, inside them, are mostly a report on the
  // opening night, and dropping a real night is the worse mistake: left alone.
  // Not when the guide only knows the month, nor when the source gives a run of
  // its own (three days or more, last day stated) for an event the guide has at
  // five days or more: Strasbourg's market closes on the 24th, not the 27th. A
  // guide with four days is mostly a run of concerts, where three days are what
  // the first announcement said, before a night was added.
  const inside = start >= claim.startDate && end <= ownEnd && !placeholder;
  if (inside && !(verdict.endDate && days(start, end) >= 2 && days(claim.startDate, ownEnd) > 3)) return { action: 'report', why: `fewer days than the guide's, left alone: ${other}` };
  // Dates on or beside the guide's own are this edition's: the guide is wrong
  // about its days, not about the event, so it is corrected, never taken down.
  // The 12-23 run held Paris's Festival d'Automne (it closed on 19 December,
  // the guide said the 31st), the Lyon Biennale and Morrissey in Leeds for
  // that, and only noted "under way" where Pasay's guide had all of December
  // for a run of 18 December to 3 January.
  const same = sameEdition(claim, start, end, { recurring, placeholder });
  if (!same && start < today) {
    // Under way (a residency, a fair, a festival that opened early) is not over.
    return end >= today ? { action: 'report', why: `under way per the source: ${other}` } : { action: 'hold', reason: 'past-event' };
  }
  return { action: 'rewrite', startDate: start, endDate: end, same };
}

/**
 * What is done with a guide. One reply is not enough to change a date on, by
 * however little, or to take a guide down: the event is asked about once more
 * WITHOUT its dates, and that reply goes through the same rules. A day off used
 * to be stamped as "minor"; six of those were looked up by hand on 2026-12-24 and
 * all six guides were wrong (Sinulog, Bengaluru Open, Brisbane International,
 * Antalya Ultra, Vadodara and Abu Dhabi's MOTN Festival, which closed two days
 * before the guide's last day). And three of the seven guides the 12-23 run held
 * for one reply were right.
 *
 * @param {{ claim: any, country?: string, recurring?: boolean, placeholder?: boolean, today: string, verdict: any, ask: (blind: any) => Promise<any>, budget: { left: number } }} x
 *   verdict: the first reply, or null; ask: puts the claim it is given to the
 *   search again, gives the verdict or null; budget: shared by the whole run.
 * @returns {Promise<{ verdict: any, applied: any, act: any }>} the first reply and
 *   what to do; a rewrite carries `venue` and `summary` for the writer.
 */
export async function recheck({ claim, country = '', recurring = false, placeholder = false, today, verdict, ask, budget }) {
  const judge = (v) => {
    const applied = v ? applyVerdict({ ...claim }, v, country) : { ok: false, why: 'no readable verdict' };
    return { verdict: v, applied, act: recheckAction({ claim, country, recurring, placeholder, verdict: v, applied, today }) };
  };
  const span = ({ applied: { item } }) => (item?.startDate ? `${item.startDate}..${item.endDate || item.startDate}` : 'no dates');
  const first = judge(verdict), { act } = first;
  if (act.action !== 'rewrite' && act.action !== 'hold') return first;
  const report = (why, more) => ({ ...first, act: { action: 'report', why, ...more } });
  const again = async () => { budget.left -= 1; return judge(await ask({ ...claim, startDate: null, endDate: null, summary: null })); };

  // Called off, or held in another country: that stands unless the second reply
  // comes up with the guide's own days by itself. A note that may speak of another
  // edition needs a second reply that says "called off" too.
  if (act.action === 'hold' && act.reason !== 'past-event') {
    const second = budget.left > 0 ? await again() : null;
    if (act.unsure && second?.act.reason !== act.reason) {
      return report(`cancelled, but which edition: ${String(verdict.note ?? '').slice(0, 140)}`, (!second?.verdict || second.act.again) && { again: true });
    }
    return second?.act.action === 'stamp' ? report(`${act.reason} per one reply, on as planned per the other: ${span(second)}`) : first;
  }

  const told = `${span(first)} (the guide has ${claim.startDate}..${claim.endDate || claim.startDate})`;
  if (budget.left <= 0) return report(`other dates per the source, left for the next run: ${told}`, { again: true });
  const second = await again();
  if (!second.verdict) return report(`other dates per the source, no second reply: ${told}`, { again: true });
  if (second.act.action !== act.action || second.act.reason !== act.reason || span(second) !== span(first)) {
    return report(`asked again, not agreed on ${told}: ${second.act.why || `${second.act.action} ${span(second)}`}`, second.act.again && { again: true });
  }
  if (act.action === 'hold') return { ...first, act: { ...act, told } };
  // Agreeing on the days is not agreeing on the hall. The guide's own is replaced
  // only when both name the same other one; a guide without one takes the one
  // named, unless the two name different ones. The first reply's summary goes to
  // the writer only with the hall it speaks of.
  const [a, b] = [first, second].map((r) => String(r.verdict.venue ?? '').trim());
  const both = !!a && !!b && sameVenue(a, b);
  const venue = both ? first.applied.item.venue : claim.venue || (a && b ? null : a || b || null);
  return { ...first, act: { ...act, venue, summary: !a || sameVenue(a, venue) ? verdict.summary || null : null, told } };
}

/**
 * The ticket page a check saw, when it may be stored: it was given for the very
 * dates the guide ends up with (another night's sale is not this guide's), and
 * the guide has none of its own — or its own belonged to last year's edition.
 */
export function ticketToStore({ applied, startDate, endDate, has = false, newEdition = false }) {
  const seen = applied?.ok ? applied.item : null;
  if (!seen?.ticketUrl || (has && !newEdition)) return null;
  return seen.startDate === startDate && seen.endDate === endDate ? seen.ticketUrl : null;
}

/** The hall a check gave for the guide's very dates, when the guide has none:
 *  eleven guides showed no place although the checker had read it (2026-12-24). */
export function venueToStore({ applied, claim }) {
  const seen = applied?.ok ? applied.item : null;
  if (!seen || claim?.venue || seen.startDate !== claim.startDate || (seen.endDate || seen.startDate) !== (claim.endDate || claim.startDate)) return null;
  return String(seen.venue ?? '').trim().slice(0, 120) || null;
}

/**
 * Is this guide asked about today? null, or what it knows of its own dates.
 * It starts soon (from..to); or it only knows the month: "sometime in December" is
 * stored as Dec 1..31 and so was behind `from` before the month began — nobody
 * asked again, Osaka's marathon was published as run in November (it is in
 * February) and Istanbul sent readers to a stage held in Bangkok (2026-12-22, 18
 * such guides), so it stays in the queue until its month is over; or it is running
 * and was never asked about: 25 such guides on 2026-12-24, about nine of them with
 * wrong dates.
 */
export function recheckCandidate({ data, body = '', today, from, to, all = false }) {
  if (!data || data.category !== 'event' || data.draft === true) return null;
  const day = (x) => (x instanceof Date && !Number.isNaN(x.getTime()) ? x.toISOString().slice(0, 10) : String(x ?? '').slice(0, 10));
  const start = day(data.eventStartDate), last = day(data.eventEndDate);
  if (!ISO.test(start) || Number.isNaN(Date.parse(start)) || start > to) return null;
  const end = ISO.test(last) && !Number.isNaN(Date.parse(last)) && last >= start ? last : start;
  const placeholder = isMonthPlaceholder(start, end, `${data.description ?? ''}\n${data.quickAnswer ?? ''}\n${body}`);
  if (start < from && !(placeholder && monthEnd(end) >= today) && !(end >= today && !data.eventVerifiedOn && !data.eventCheckedOn)) return null;
  if (!all && !isDue(data.eventVerifiedOn, today, data.eventCheckedOn)) return null;
  return { start, end, placeholder };
}

/** Due for a re-check: never checked, or last checked RECHECK_EVERY_DAYS or more ago. */
export const RECHECK_EVERY_DAYS = 21;
export function isDue(verifiedOn, today, checkedOn) {
  // An unquoted YAML date reads back as a Date: String(Date) is "Mon Nov 30 …".
  const day = (x) => (x instanceof Date ? x.toISOString().slice(0, 10) : String(x ?? '').slice(0, 10));
  // The later of "confirmed on" and "asked on": a guide whose answer was only
  // reported (unconfirmed, last year's edition) was asked again on every run —
  // the same question, the same answer, billed twice a week (12-03).
  const last = [day(verifiedOn), day(checkedOn)].filter((d) => ISO.test(d)).sort().pop();
  return !last || days(last, today) >= RECHECK_EVERY_DAYS;
}
