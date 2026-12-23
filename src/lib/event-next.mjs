// "What's next" for a finished event guide.
//
// Finished event guides keep their search traffic — in the week of 2026-10-19
// three of the top twelve pages were tennis events whose finals had already
// been played (Shanghai Masters, China Open), and the only way on from them
// was the events index. A reader who searched for one tournament is most
// likely to want the next one on the same calendar, wherever it is: Shanghai
// → the ATP Finals in Turin. Related guides are chosen within one country, so
// that link never existed.
//
// Same performer first (a tour's next stop), then the same kind of event.
// Kinds are read from the title, venue and description, ordered so that the
// narrow ones win: "Table Tennis" is not tennis, a snooker "Grand Prix" is not
// Formula 1, and a bare "Grand Prix" decides nothing (the Macau Grand Prix is
// F3 and motorcycles).

import { isMonthOnlyEvent } from './eventDates.mjs';

const KINDS = [
  ['table-tennis', /table tennis|\bITTF\b|\bWTT\b|ping ?pong/i],
  ['snooker', /snooker/i],
  ['motogp', /moto ?gp/i],
  ['f1', /formula ?(1|one)\b|\bF1\b/i],
  ['tennis', /\btennis\b|\bATP\b|\bWTA\b/i],
  ['golf', /\bgolf\b|\bPGA\b|\bLPGA\b/i],
  ['marathon', /marathon/i],
  ['cycling', /tour de france|giro d'italia|vuelta a espa|cycling/i],
  ['badminton', /badminton|\bBWF\b/i],
];

export function eventKind(data) {
  if (!data || data.category !== 'event') return null;
  const text = [data.title, data.eventVenue, data.description].filter(Boolean).join(' · ');
  for (const [k, re] of KINDS) if (re.test(text)) return k;
  return null;
}

// A tour is followed around the world; people run the next race near home. The
// finished Auckland Marathon offered the Gold Coast one's ballot with an Auckland
// marathon three weeks away (2026-12-24).
const NEAR_HOME = new Set(['marathon']);

// The content schema coerces event dates to Date; tests and scripts pass strings.
const day = (x) => (x instanceof Date ? (Number.isNaN(x.getTime()) ? '' : x.toISOString()) : String(x ?? '')).slice(0, 10);

// A whole calendar month (the 1st to the month's last day) is how a guide
// marks dates the organiser hasn't announced yet ("scheduled for December").
// As the "next" link it reads as "Dec 1 – Dec 31" and promises nothing, so a
// guide with real dates comes first and a month-only one is the fallback
// (2026-12-18: the Hangzhou BWF Finals, the top zh page that week, pointed at
// a month-only Istanbul challenge instead of the Qingdao championships).
export function isMonthOnly(data) {
  const s = day(data?.eventStartDate);
  const e = day(data?.eventEndDate);
  if (!s || !e || s === e || s.slice(0, 7) !== e.slice(0, 7) || s.slice(8) !== '01') return false;
  const [y, m] = s.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Number(e.slice(8)) === last;
}

const firstPreferExact = (list) => list.find((p) => !isMonthOnly(p.data)) ?? list[0];

/**
 * For a guide to an event still ahead: the same tour's or the same sport's next
 * event after it, with real dates. In the month to 2026-12-21 only 38 of 1,437
 * readers of event guides came from another page of ours, and "read next"
 * offered a folk singer under a table-tennis tournament because both were in
 * Shanghai. Null (keep the same-city pick) when nothing dated follows.
 */
export function followingEvent(post, posts, today) {
  const d = post?.data;
  const end = day(d?.eventEndDate || d?.eventStartDate);
  if (!end) return null;
  // Month-only guides leave the list before the match, not after it: a tour stop
  // "in February" would otherwise win over a dated one and then be thrown away.
  const dated = posts.filter((p) => !isMonthOnly(p.data) && !isMonthOnlyEvent(p.data?.eventStartDate, p.data?.eventEndDate, p.body));
  return nextEventFor(post, dated, today, { after: end });
}

/**
 * The next event to point a finished event's reader at, or null.
 * @param {{id:string,data:any}} post   the finished event
 * @param {{id:string,data:any}[]} posts live posts
 * @param {string} today                 YYYY-MM-DD (the build day)
 * @param {{after?: string, near?: boolean}} [opts]
 *   after: only events that START after this day
 *   near:  when neither a performer nor a kind leads on, what is next in the city
 *          (then the country). A concert has no kind, so the page of a finished one
 *          had nothing to offer but the events index (2026-12-24, 'city'/'country').
 */
export function nextEventFor(post, posts, today, { after = '', near = false } = {}) {
  const d = post?.data;
  if (!d || d.category !== 'event') return null;
  const performer = String(d.eventPerformer?.name ?? '').trim().toLowerCase();
  const kind = eventKind(d);
  if (!performer && !kind && !near) return null;
  const ahead = posts
    .filter((p) => p.id !== post.id && p.data?.category === 'event' && !p.data.draft
      && p.data.eventStartDate && day(p.data.eventEndDate || p.data.eventStartDate) >= today
      && day(p.data.eventStartDate) > after)
    .sort((a, b) => day(a.data.eventStartDate).localeCompare(day(b.data.eventStartDate)) || a.id.localeCompare(b.id));
  if (performer) {
    const same = firstPreferExact(ahead.filter((p) => String(p.data.eventPerformer?.name ?? '').trim().toLowerCase() === performer));
    if (same) return { post: same, why: 'performer' };
  }
  const country = (x) => x.country ?? 'South Korea'; // the oldest Korean guides carry none
  const AROUND = [['city', (x) => x.region === d.region && country(x) === country(d)], ['country', (x) => country(x) === country(d)]];
  if (kind) {
    const alike = ahead.filter((p) => eventKind(p.data) === kind);
    const home = NEAR_HOME.has(kind) ? AROUND.map(([, here]) => firstPreferExact(alike.filter((p) => here(p.data)))).find(Boolean) : null;
    const same = home ?? firstPreferExact(alike);
    if (same) return { post: same, why: 'kind' };
  }
  if (near) {
    for (const [why, here] of AROUND) {
      const list = ahead.filter((p) => here(p.data));
      // Someone who came for a concert is offered a concert first.
      const alike = performer ? list.filter((p) => p.data.eventPerformer?.name) : [];
      const next = firstPreferExact(alike) ?? firstPreferExact(list);
      if (next) return { post: next, why };
    }
  }
  return null;
}
