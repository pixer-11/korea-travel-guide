// Discovery asks the search model for "upcoming" events, and on 2026-10-08 it
// still returned four that were over (TWICE Turin 05-20, ATEEZ Rome 07-08,
// NCT 127 Frankfurt 09-14, MAMAMOO Hong Kong 10-01). Nothing checked the date
// in code, so each became a NEW guide — two of them telling readers the act
// "comes to" the city months after it left. A prompt is a request, not a gate.
//
// One day of slack: the event's own local date can be a day behind UTC.
import { venueTimeZone } from '../../src/lib/venue-tz.mjs';

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** The one line that tells the search what day it is. The gates below still decide. */
export const todaySentence = (now = new Date()) =>
  `Today is ${now.toISOString().slice(0, 10)}; an event whose last day is before today is over, so do not return it. `;

const lastDay = (item) => (ISO.test(String(item?.endDate ?? '')) ? item.endDate
  : ISO.test(String(item?.startDate ?? '')) ? item.startDate : '');

const shiftDay = (iso, days) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/** True when the event's last day (end, else start) is before yesterday (UTC). Undated → false. */
export function isPastEvent(item, todayIso = new Date().toISOString().slice(0, 10)) {
  const last = lastDay(item);
  if (!last) return false;
  return last < shiftDay(todayIso, -1);
}

// The slack is only needed for a venue whose clock we cannot read. Five guides
// were born the day after their event had ended where it happened (La Plata,
// Tbilisi, Hong Kong, Singapore, Paris, 10-18 to 11-02): UTC-yesterday still
// read "not over". The search runs anywhere from 22:30 to 01:00 UTC, so no
// hour-of-day rule separates those from a Los Angeles show that is still on
// tonight. The venue's own date does (lib/evDay does the same on the page).
function todayAtVenue(country, city, now) {
  const tz = venueTimeZone(country, city);
  if (!tz) return null;
  try { return now.toLocaleDateString('en-CA', { timeZone: tz }); } catch { return null; }
}

/** Has the event's last day passed where it happens? Zone unknown → isPastEvent's slack. */
export function isOverAtVenue(item, country, now = new Date()) {
  const today = todayAtVenue(country, item?.city, now);
  if (!today) return isPastEvent(item, now.toISOString().slice(0, 10));
  const last = lastDay(item);
  return !!last && last < today;
}

// A one-off's page goes noindex the day after it ends (PostArticle's two
// tracks, on purpose), so a guide written on its last day or the day before is
// a writer and four translations for a page search never shows. The END
// decides, not the start: Mesa's Halloween Cup opened two days out and still
// earned Bing clicks, and a long exhibition can open tomorrow and run for
// weeks. Recurring events stay indexed after the date, so they are exempt.
/** One-off event whose last day is today or tomorrow at the venue (or already gone). */
export function endsTooSoon(item, country, now = new Date()) {
  if (item?.recurring === true) return false;
  const last = lastDay(item);
  if (!last) return false;
  const today = todayAtVenue(country, item?.city, now) ?? shiftDay(now.toISOString().slice(0, 10), -1);
  return last <= shiftDay(today, 1);
}

// Lead time (2026-12-01). Bing takes about 16 days (median) to show a new
// guide, so a guide written days before its event is seen, if at all, once the
// event has started. Over the guides published by 10-31 whose events ended by
// 11-20, one starting within 14 days of publication earned a fraction of one
// written 2-8 weeks ahead — the same in every publication month, and with the
// three biggest posts of each group set aside: recurring 0.18 vs 2.28 Bing
// clicks a post, one-offs 0.14 vs 0.30. 27% of November's event guides (138 of
// 508) were that late: a writer and four translations each for the weakest
// guides. An event already under way is left to the rules above, and one that
// runs on for six weeks or more (a long exhibition) still has time to be found.
// Raised to 21 on 2026-12-13 (owner's choice): over the events published since
// 08-01 that had ended, a guide published 14-20 days out drew 0.79 views a post
// in the weekly top pages, against 4.09 for 21-29 days and 2.69 for 30-44 days.
export const MIN_LEAD_DAYS = 21;
const LONG_RUN_DAYS = 42;

/** Starts fewer than MIN_LEAD_DAYS days from today at the venue, and its last day is under six weeks away. */
export function startsTooSoon(item, country, now = new Date()) {
  const start = ISO.test(String(item?.startDate ?? '')) ? item.startDate : '';
  if (!start) return false;
  const today = todayAtVenue(country, item?.city, now) ?? now.toISOString().slice(0, 10);
  if (start < today) return false;
  if (start >= shiftDay(today, MIN_LEAD_DAYS)) return false;
  return lastDay(item) < shiftDay(today, LONG_RUN_DAYS);
}

/** Tells the search the lead time the gate above wants, so the slots fill with usable events. */
export const leadSentence = () =>
  `Only events whose first day is at least ${MIN_LEAD_DAYS} days from today: anything sooner is discarded. Prefer events 3 to 8 weeks away. `;
