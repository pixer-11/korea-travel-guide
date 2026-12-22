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
//   rewrite               — it takes place on a different future date (2+ days)
//   stamp                 — confirmed, or a difference too small to rewrite for
//   report                — everything else, untouched
// The checker's own error mode stays out of every action: for a yearly event
// whose next edition is not announced yet it sometimes answers with LAST
// year's edition as a "correction" (12-01: a book fair, a figure-skating
// championship and a chess championship, each exactly ~365 days earlier). For a
// recurring guide, a source date 300-430 days away is a report, never an action.
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const days = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);
export const REWRITE_MIN_SHIFT_DAYS = 2;
const CANCEL = /\b(cancel{1,2}(?:ed|ation|s)?|postpon(?:ed|ement)|called off|scrapped)\b/i;
// "no sign it was cancelled", "not cancelled", "rather than postponed": the
// word is there and the fact is not (review, 12-01). A negation within the
// few words before it makes the note a report, not a hold.
const NEGATED_CANCEL = /\b(?:no|not|never|nor|without|rather than|neither)\b(?:\W+\w+){0,4}?\W+(?:cancel|postpon|called off|scrapped)/i;
const saysCancelled = (text) => CANCEL.test(text) && !NEGATED_CANCEL.test(text);

/**
 * @param {{ claim: {startDate:string,endDate?:string}, country?: string, recurring?: boolean, verdict: object|null, applied: {ok:boolean, why?:string, item?:object, changed?:string[]}, today: string }} x
 * @returns {{ action: 'hold', reason: string } | { action: 'rewrite', startDate: string, endDate: string, venue: string|null } | { action: 'stamp' } | { action: 'report', why: string }}
 */
export function recheckAction({ claim, country = '', recurring = false, verdict, applied, today }) {
  if (!verdict) return { action: 'report', why: 'no readable verdict' };
  const text = `${verdict.note ?? ''} ${verdict.summary ?? ''}`;
  if (verdict.status === 'not_found') {
    return saysCancelled(text) ? { action: 'hold', reason: 'cancelled' } : { action: 'report', why: `not found: ${String(verdict.note ?? '').slice(0, 140)}` };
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
  if (!applied.changed?.length) return { action: 'stamp' };
  const start = applied.item?.startDate;
  if (!ISO.test(String(start ?? '')) || !ISO.test(String(claim?.startDate ?? ''))) return { action: 'report', why: 'no comparable dates' };
  const shift = days(claim.startDate, start);
  // 300, not 330: Reggio Emilia's December marathon came back as the
  // December 2027 edition (+322 days) while the guide's real target is the
  // December 2026 one.
  if (recurring && Math.abs(shift) >= 300 && Math.abs(shift) <= 430) {
    return { action: 'report', why: `source gives an edition ${shift} days away — likely last/next year's, not this one` };
  }
  if (start < today) {
    // Under way (a residency, a fair, a festival that opened early) is not over.
    const end = ISO.test(String(applied.item.endDate ?? '')) ? applied.item.endDate : start;
    if (end >= today) return { action: 'report', why: `under way per the source (${start}..${end})` };
    return { action: 'hold', reason: 'past-event' };
  }
  if (Math.abs(shift) >= REWRITE_MIN_SHIFT_DAYS) {
    const end = ISO.test(String(applied.item.endDate ?? '')) && applied.item.endDate >= start ? applied.item.endDate : start;
    return { action: 'rewrite', startDate: start, endDate: end, venue: applied.item.venue ?? null };
  }
  return { action: 'stamp' };
}

/** An end date the reply gave but that cannot be one (before the start): applyVerdict
 *  would quietly read it as a one-day event, so it corroborates nothing. */
const saneEnd = (v) => !v?.endDate || (ISO.test(String(v.endDate)) && String(v.endDate) >= String(v.startDate));

/**
 * A one-off event of a few days whose dates differ from the source's. "Too small
 * to rewrite for" holds for a festival; for a concert it sends the reader on the
 * wrong night, or hides an added one: 9 of 134 stamped guides carried such a
 * difference in December, and a guide to one night of an eleven-night run was
 * stamped too (2026-12-22). One reply is not enough to change a date on, so the
 * event is asked about once more WITHOUT its dates (secondLook decides).
 * A source range INSIDE the guide's own is left alone: a report on the opening
 * night is the usual reason, and dropping a real night is the worse mistake.
 */
export function needsSecondLook({ claim, recurring = false, verdict, applied, act }) {
  if (act?.action !== 'stamp' || recurring || !applied?.ok || !saneEnd(verdict)) return false;
  const { startDate, endDate } = applied.item ?? {};
  const end = claim?.endDate || claim?.startDate;
  if (!ISO.test(String(startDate ?? '')) || (startDate >= claim.startDate && endDate <= end)) return false;
  return days(claim.startDate, end) <= 3;
}

/** The second reply agrees on both dates → rewrite; anything else leaves the guide as it is. */
export function secondLook({ claim, applied, second, secondVerdict }) {
  const a = applied?.item ?? {}, b = second?.item ?? {};
  if (!second?.ok || !saneEnd(secondVerdict) || a.startDate !== b.startDate || a.endDate !== b.endDate) return { action: 'stamp' };
  // Agreeing on the dates is not agreeing on the hall.
  const plain = (x) => String(x ?? '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const venue = a.venue && plain(a.venue) === plain(b.venue) ? a.venue : claim?.venue ?? null;
  return { action: 'rewrite', startDate: a.startDate, endDate: a.endDate, venue };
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
