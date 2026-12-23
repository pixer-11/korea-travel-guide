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
// Now: dated events before season-long runs and before those known only by
// their month (2026-12-24), then the ones a reader can still get to, then what
// readers of THIS language opened most in the last weeks
// (data/performance-log.json, the weekly top pages), then events still ahead
// (soonest first), then ones already running (most days left first).
//
// 2026-12-24: "soonest first" alone filled the home with tonight's club show in
// Mumbai and a food fair nobody abroad could reach. So: starting in three days
// or more, or running for five more, comes first; and with no reader interest
// to go by, something for any traveller (fireworks, a market, a festival) comes
// before a match or a fair, and those before one act's concert; and a city with
// guides enough to fill a trip comes before one with a handful.

import { monthOnly } from './eventDates.mjs';
import { eventCategory } from './eventCategory.mjs';
import { eventSchemaName } from './eventName.mjs';

/** A start this many days away, or a run with this many days left, can still be planned for. */
export const AHEAD_DAYS = 3;
export const LEFT_DAYS = 5;
/** Guides in a city before it counts as somewhere to build a trip around. */
export const TRIP_CITY_GUIDES = 15;

// Draws no category word covers: the events hubs file these under "other".
const FOR_ANYONE = /\bfireworks?\b|\bcountdown\b|\bnew year'?s?\b|\bchristmas\b|\bmarkets?\b|\blanterns?\b|\blights?\b|\billuminations?\b|\bparade\b|\bblossoms?\b|\bcelebrations?\b/i;

/** 0 for any traveller, 1 for followers of a sport or a trade, 2 for fans of one act. */
export function draw(data) {
  const cat = eventCategory(data);
  if (cat === 'concerts') return 2;
  if (cat === 'festivals') return 0;
  return cat !== 'sports' && FOR_ANYONE.test(eventSchemaName(data?.title ?? '')) ? 0 : 1;
}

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
 * A sorted copy of the pool: dated events first, then the reachable ones, then
 * demand (high first), then what suits any traveller (draw), then cities with
 * guides enough for a trip (only when `guides` is given), then upcoming before
 * running, upcoming by nearest start and running by most days left, then slug
 * for a stable order.
 *
 * @param {any[]} pool
 * @param {{ anchorMs?: number, demand?: Map<string, number>, guides?: Map<string, number> }} [opts]
 * @returns {any[]}
 */
export function orderMonthlyPool(pool, { anchorMs, demand = new Map(), guides } = {}) {
  const anchor = Number.isFinite(anchorMs) ? anchorMs : Date.now();
  const key = (p) => {
    const s = ms(p?.data?.eventStartDate);
    const e = ms(p?.data?.eventEndDate ?? p?.data?.eventStartDate);
    const upcoming = Number.isFinite(s) && s > anchor;
    const reachable = upcoming ? s - anchor >= AHEAD_DAYS * DAY : e - anchor >= LEFT_DAYS * DAY;
    return {
      long: isLongRun(p?.data) || monthOnly(p) ? 1 : 0,
      late: reachable ? 0 : 1,
      demand: demand.get(String(p?.id ?? '')) ?? 0,
      draw: draw(p?.data),
      small: guides && (guides.get(p?.data?.region) ?? 0) < TRIP_CITY_GUIDES ? 1 : 0,
      phase: upcoming ? 0 : 1,
      dist: upcoming ? s - anchor : -((Number.isFinite(e) ? e : anchor) - anchor),
      id: String(p?.id ?? ''),
    };
  };
  return [...(Array.isArray(pool) ? pool : [])]
    .map((p) => [p, key(p)])
    .sort(([, a], [, b]) => a.long - b.long || a.late - b.late || b.demand - a.demand || a.draw - b.draw
      || a.small - b.small || a.phase - b.phase || a.dist - b.dist || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map(([p]) => p);
}
