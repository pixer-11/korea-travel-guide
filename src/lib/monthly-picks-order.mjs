// Order of the home page's "this month" event picks (HomePage.astro picksFor).
//
// The picks used to be sorted by start date, earliest first, then one per
// region. "Earliest start" meant the events that had been running longest won:
// on 2026-12-13 every home showed K-Pop Forever Madrid (Jan 1 - Dec 31),
// a Yoko Ono exhibition (Jun 25 - Dec 15) and the Paris Autumn Festival
// (Sep 1 - Dec 31), while the events readers were actually landing on that
// week (iQIYI Scream Night Macau, BTS in Bangkok and Kaohsiung, the BWF finals
// in Hangzhou, all from Chinese and Japanese search) never reached the home.
//
// Now: dated events before season-long runs, then what readers of THIS
// language opened most in the last weeks (data/performance-log.json, the
// weekly top pages), then events still ahead (soonest first: something a
// reader can still plan a trip around), then ones already running (most days
// left first; one ending today is the least useful pick).

/** Days an event may run and still count as dated, not a season-long run. */
export const LONG_RUN_DAYS = 45;

const DAY = 86400000;
const ms = (v) => {
  const t = new Date(v).getTime();
  return Number.isFinite(t) ? t : NaN;
};

/**
 * Views per post slug for one language, summed over the last `weeks` entries
 * of the performance log. Only that language's post paths count: a page
 * Chinese readers open says nothing about what Spanish readers want.
 */
export function demandBySlug(perfLog, lang, weeks = 4) {
  const out = new Map();
  const prefix = lang === 'en' ? '/posts/' : `/${lang}/posts/`;
  const rows = Array.isArray(perfLog) ? perfLog.slice(-weeks) : [];
  for (const w of rows) {
    for (const r of Array.isArray(w?.top) ? w.top : []) {
      const path = String(r?.path ?? '');
      if (!path.startsWith(prefix)) continue;
      const slug = path.slice(prefix.length).replace(/\/$/, '');
      if (!slug || slug.includes('/')) continue;
      out.set(slug, (out.get(slug) ?? 0) + (Number(r?.views) || 0));
    }
  }
  return out;
}

/** True when an event runs longer than LONG_RUN_DAYS. Undated ends count as one day. */
export function isLongRun(data) {
  const s = ms(data?.eventStartDate);
  const e = ms(data?.eventEndDate ?? data?.eventStartDate);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return false;
  return (e - s) / DAY > LONG_RUN_DAYS;
}

/**
 * A sorted copy of the pool: dated events first, then demand (high first),
 * then upcoming before running, upcoming by nearest start and running by most
 * days left, then slug for a stable order.
 *
 * @param {any[]} pool
 * @param {{ anchorMs?: number, demand?: Map<string, number> }} [opts]
 * @returns {any[]}
 */
export function orderMonthlyPool(pool, { anchorMs, demand = new Map() } = {}) {
  const anchor = Number.isFinite(anchorMs) ? anchorMs : Date.now();
  const key = (p) => {
    const s = ms(p?.data?.eventStartDate);
    const e = ms(p?.data?.eventEndDate ?? p?.data?.eventStartDate);
    const upcoming = Number.isFinite(s) && s > anchor;
    return {
      long: isLongRun(p?.data) ? 1 : 0,
      demand: demand.get(String(p?.id ?? '')) ?? 0,
      phase: upcoming ? 0 : 1,
      dist: upcoming ? s - anchor : -((Number.isFinite(e) ? e : anchor) - anchor),
      id: String(p?.id ?? ''),
    };
  };
  return [...(Array.isArray(pool) ? pool : [])]
    .map((p) => [p, key(p)])
    .sort(([, a], [, b]) => a.long - b.long || b.demand - a.demand || a.phase - b.phase || a.dist - b.dist
      || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(([p]) => p);
}
