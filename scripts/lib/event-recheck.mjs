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
//   hold  'cancelled'     — two replies name this very edition as called off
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
// Where the two differ a third one decides, two against one.
import { isMonthPlaceholder } from '../../src/lib/eventDates.mjs';
import { applyVerdict, calledOff, isDay, sameVenue } from './event-verify.mjs';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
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

/**
 * What one reply asks for.
 * @param {{ claim: {startDate:string,endDate?:string,name?:string,summary?:string|null}, country?: string, recurring?: boolean, placeholder?: boolean, verdict: object|null, applied: {ok:boolean, why?:string, item?:object, changed?:string[]}, today: string }} x
 *   placeholder: the guide only knows the month (lib/eventDates isMonthPlaceholder).
 *   notOn: opening days the organiser has since given up, read by a person (frontmatter
 *   `eventNotOn`). A search finds the old notice as easily as the new one: Kuala Lumpur's
 *   Muslim festival was stamped as confirmed on 2026-12-30 with the days and the hall its
 *   organiser had changed in October. Those days are reported, never written back.
 * @returns {{ action: 'hold', reason: string } | { action: 'rewrite', startDate: string, endDate: string, same: boolean } | { action: 'stamp' } | { action: 'report', why: string, again?: true }}
 *   again: not an answer, so it is not noted and the next run asks.
 */
export function recheckAction({ claim, country = '', recurring = false, placeholder = false, verdict, applied, today, notOn = [] }) {
  const status = typeof verdict?.status === 'string' ? verdict.status.toLowerCase() : '';
  if (!/^(confirmed|corrected|unconfirmed|not_found)$/.test(status)) return { action: 'report', why: 'no readable verdict', again: true };
  const comesRound = verdict.repeats === true || REPEATS.test(`${claim.name ?? ''} ${claim.summary ?? ''} ${verdict.note ?? ''} ${verdict.summary ?? ''}`);
  // An event whose days are confirmed can still be off. One the reply has other days
  // for was moved, which is a rewrite.
  const sourced = status === 'confirmed' || status === 'corrected';
  const moved = sourced && isDay(verdict.startDate) && verdict.startDate !== claim.startDate && !calledOff(verdict, verdict);
  // Of a market that comes round, only the guide's very day, and it must know one.
  if (!moved && calledOff(verdict, claim, placeholder) && (!comesRound || (!placeholder && verdict.calledOff === claim.startDate))) return { action: 'hold', reason: 'cancelled' };
  if (status === 'not_found') return { action: 'report', why: `not found: ${String(verdict.note ?? '').slice(0, 140)}` };
  if (!applied?.ok) {
    // Only a sourced verdict naming a country that is not the guide's own,
    // under any spelling ("Hong Kong SAR" is Hong Kong, "UAE" is the UAE).
    const fold = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]+/g, ' ').trim();
    const ALIAS = { uae: 'united arab emirates', usa: 'united states', us: 'united states', uk: 'united kingdom', prc: 'china' };
    const named = ALIAS[fold(verdict.country)] || fold(verdict.country);
    const own = fold(country);
    const sameCountry = !!named && !!own && (named.includes(own) || own.includes(named));
    if (verdict.inClaimedCountry === false && named && !sameCountry && sourced
      && /^https?:\/\//.test(String(verdict.sourceUrl ?? ''))) return { action: 'hold', reason: 'wrong-country' };
    // "2027-13-20" is a slip, not an answer.
    return { action: 'report', why: applied?.why || 'refused', ...(ISO.test(String(verdict.startDate ?? '')) && !isDay(verdict.startDate) && { again: true }) };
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
  if (notOn.some((d) => (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10) === start)) return { action: 'report', why: `the organiser has changed these days since: ${other}` };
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
  // Days that do not meet the guide's, or a guide to one day told the whole series.
  const apart = days(lastDay(claim, placeholder), start) > 0 || days(end, claim.startDate) > 0;
  const oneDay = !placeholder && claim.startDate === ownEnd;
  if ((apart || oneDay) && comesRound) return { action: 'report', why: `it repeats, so another date is another occurrence: ${other}` };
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
 * Where the two replies differ, a third is asked for in the same blind way and two
 * alike are enough. Before 2026-12-28 a difference was filed as answered, and the
 * guide not asked about again for 21 days: longer than the event had left. Of the
 * five filed that way by that morning's run two were plainly wrong and still up: an
 * awards show in Nanterre cancelled three weeks earlier, and a trout festival that
 * opened a week later than its guide said.
 *
 * @param {{ claim: any, country?: string, recurring?: boolean, placeholder?: boolean, today: string, verdict: any, ask: (blind: any) => Promise<any>, budget: { left: number } }} x
 *   verdict: the first reply, or null; ask: puts the claim it is given to the
 *   search again, gives the verdict or null; budget: shared by the whole run.
 * @returns {Promise<{ verdict: any, applied: any, act: any }>} the first reply and
 *   what to do; a rewrite carries `venue` and `summary` for the writer.
 */
export async function recheck({ claim, country = '', recurring = false, placeholder = false, notOn = [], today, verdict, ask, budget }) {
  const judge = (v) => {
    const applied = v ? applyVerdict({ ...claim }, v, country) : { ok: false, why: 'no readable verdict' };
    return { verdict: v, applied, act: recheckAction({ claim, country, recurring, placeholder, notOn, verdict: v, applied, today }) };
  };
  const span = ({ applied: { item } }) => (item?.startDate ? `${item.startDate}..${item.endDate || item.startDate}` : 'no dates');
  const first = judge(verdict), { act } = first;
  if (act.action !== 'rewrite' && act.action !== 'hold') return first;
  const report = (why, more) => ({ ...first, act: { action: 'report', why, ...more } });
  const again = async () => { budget.left -= 1; return judge(await ask({ ...claim, startDate: null, endDate: null, summary: null })); };

  // A held guide is never asked about again, so none is held on one reply. Called
  // off: two replies name this very edition. Another country: that stands unless
  // the second comes up with the guide's own days by itself.
  if (act.action === 'hold' && act.reason !== 'past-event') {
    const said = String(verdict.note ?? '').slice(0, 140);
    const second = budget.left > 0 ? await again() : null;
    if (!second?.verdict || second.act.again) return report(`${act.reason} per one reply, no second one: ${said}`, { again: true });
    // The same day, or one of them the month of the other.
    const sameDay = (r) => { const [a, b] = [verdict, r.verdict].map((x) => String(x?.calledOff ?? '')); return a.startsWith(b) || b.startsWith(a); };
    const says = (r) => r.act.reason === act.reason && (act.reason !== 'cancelled' || sameDay(r));
    const abroad = act.reason === 'wrong-country';
    if (says(second) || (abroad && second.act.action !== 'stamp')) return first;
    const third = budget.left > 0 ? await again() : null;
    const read = !!third?.verdict && !third.act.again;
    if (read && says(third)) return first;
    if (read && abroad && third.act.action === 'stamp') return second;
    // Word that an event is off is never filed as answered: the next run asks again.
    return report(`${act.reason} per one reply, not per the other${read ? ' two' : ''} (${second.act.why || `${second.act.action} ${span(second)}`}): ${said}`, (!abroad || !read) && { again: true });
  }

  const told = (one) => `${span(one)} (the guide has ${claim.startDate}..${claim.endDate || claim.startDate})`;
  if (budget.left <= 0) return report(`other dates per the source, left for the next run: ${told(first)}`, { again: true });
  const second = await again();
  if (!second.verdict) return report(`other dates per the source, no second reply: ${told(first)}`, { again: true });
  const alike = (one, two) => two.act.action === one.act.action && two.act.reason === one.act.reason && span(two) === span(one);
  if (alike(first, second)) return settled(first, second);
  const split = `asked again, not agreed on ${told(first)}: ${second.act.why || `${second.act.action} ${span(second)}`}`;
  if (second.act.again || budget.left <= 0) return report(split, { again: true });
  const third = await again();
  if (!third.verdict || third.act.again) return report(`${split}; no third reply`, { again: true });
  if (alike(first, third)) return settled(first, third);
  // The other two have the guide's own days, or the same third ones.
  if (second.act.action !== 'report' && alike(second, third)) return second.act.action === 'stamp' ? second : settled(second, third);
  return report(`${split}; and ${third.act.why || `${third.act.action} ${span(third)}`}`);

  /** Two replies that say the same: what is done, and which hall the writer is told. */
  function settled(one, two) {
    if (one.act.action === 'hold') return { ...one, act: { ...one.act, told: told(one) } };
    // Agreeing on the days is not agreeing on the hall. The guide's own is replaced
    // only when both name the same other one; a guide without one takes the one
    // named, unless the two name different ones. The first reply's summary goes to
    // the writer only with the hall it speaks of.
    const [a, b] = [one, two].map((r) => String(r.verdict.venue ?? '').trim());
    const both = !!a && !!b && sameVenue(a, b);
    const venue = both ? one.applied.item.venue : claim.venue || (a && b ? null : a || b || null);
    return { ...one, act: { ...one.act, venue, summary: !a || sameVenue(a, venue) ? one.verdict.summary || null : null, told: told(one) } };
  }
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
