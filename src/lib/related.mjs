// Which guides stand at the end of an article (out of PostArticle.astro since
// 2026-12-24, so that the order can be tested).
//
// The old scoring gave a point for a matching CATEGORY alone, so once a city ran
// out of its own guides the list filled with whatever shared the category —
// anywhere on earth. A Mumbai museum was recommending a lake park in Goyang and a
// pier in Qingdao. Worse, the tie-break was pubDate, so the handful of posts
// published that morning won every one of those ties and got injected across the
// whole site: three or four slugs were collecting a hundred-plus inbound links
// each while real hubs sat lower.
//
// Proximity now decides, and it never crosses a border (the caller passes the
// country's guides). Same city first, then genuinely nearby (within ~120km — a
// realistic day trip, computed from the coordinates we already store), then same
// country. A post with no honest neighbour shows fewer cards, which is a better
// outcome than a wrong one.
//
// What is over comes last. A recurring event keeps its guide for next year, but
// the page of a Beijing concert offered three finished events beside it, a
// marathon run a month earlier among them (2026-12-24). It fills a place only
// when nothing live is left in the country.
//
// Between two events of one city, the nearer in time: a reader who comes in
// January can make another January event, not the one in June. On the page of a
// finished event the time that counts is today.
import { isEventPast } from './eventStatus.ts';
import { buildToday } from './buildDay.mjs';

const NEAR_KM = 120;
const DAY = 86_400_000;

export const distKm = (a, b) => {
  if (!a?.lat || !a?.lng || !b?.lat || !b?.lng) return Infinity;
  const R = 6371, toRad = (x) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat), dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
};

// Infinity - Infinity is NaN, and a comparator that answers NaN sorts by luck.
const cmp = (a, b) => (a === b ? 0 : a < b ? -1 : 1);

/**
 * @param {{id:string,data:any}} post
 * @param {{id:string,data:any}[]} candidates live guides of the same country
 * @param {{today?: Date, n?: number}} [opts]
 * @returns {{r:any, km:number, score:number, over:boolean}[]}
 */
export function pickRelated(post, candidates, { today = buildToday(), n = 4 } = {}) {
  const d = post.data;
  const isEvent = d.category === 'event';
  const at = isEvent && !isEventPast(d, today) && d.eventStartDate ? new Date(d.eventStartDate).getTime() : today.getTime();
  return candidates
    .filter((r) => r.id !== post.id)
    .map((r) => {
      const km = distKm(d.place, r.data.place);
      // 100 same city · 60 within a day trip · 20 same country. Category only ever
      // breaks a tie between equally close places — it can no longer summon a
      // continent-away venue on its own.
      const proximity = r.data.region === d.region ? 100 : km <= NEAR_KM ? 60 : 20;
      const bothEvents = isEvent && r.data.category === 'event';
      const start = bothEvents && r.data.eventStartDate ? new Date(r.data.eventStartDate).getTime() : NaN;
      return {
        r, km,
        score: proximity + (r.data.category === d.category ? 5 : 0),
        over: isEventPast(r.data, today),
        days: bothEvents ? (Number.isFinite(start) ? Math.round(Math.abs(start - at) / DAY) : Infinity) : 0,
      };
    })
    .sort((a, b) => cmp(a.over, b.over) || b.score - a.score || cmp(a.days, b.days) || cmp(a.km, b.km) || a.r.id.localeCompare(b.r.id))
    .slice(0, n);
}
