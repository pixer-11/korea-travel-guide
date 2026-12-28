// Which guides get a new pin, and when a type of guide stops getting them.
//
// 2026-12-28, revenue meeting, approved by the owner: no more pins than today,
// new ones only on pages with a clear travel purpose, and a type nobody
// responds to is no longer made.
//
// The ledger (19 weekly snapshots of data/pinterest-analytics.json, 08-25 to
// 12-28) says which types those are. Impressions are per pin in 30 days:
//   attraction           183 pins  up to 4.8   all 3 pins that ever sent a visitor
//   hidden-gem            75 pins  up to 5.4   no visitor
//   event                714 pins  up to 2.3, 0.6 or less since October, no visitor
//   restaurant / trendy   31 pins  up to 2.8   no visitor
// Around 10-10 the whole account all but stopped being shown: attraction pins
// had 3.6 each in the 30 days to 10-19 and none at all in the 30 days to 11-09.
// Choosing better pages may not undo that, which is why the types carry an end
// date below.
//
// This replaces the season-ahead boost of 2026-08-13, which moved events 30 to
// 150 days out to the front of the queue. That was right when a handful of
// events qualified. By October hundreds did, they took nine new pins in ten,
// and the place guides that had earned every visit all but stopped being
// pinned. To bring events back, add 'event' to the trial's types.
import { openingHook } from './pin-description.mjs';
import { dateKey } from './date-key.mjs';

export const PLACE_TYPES = ['attraction', 'hidden-gem'];

const day = (d) => String(d ?? '').slice(0, 10);

/** Can this guide carry a pin at all? A pin is permanent, so the page must be too. */
export function pinnable(post, today) {
  if (!post?.title || !post.heroImage?.url || post.draft) return false;
  if (post.eventEndDate && dateKey(post.eventEndDate).slice(0, 10) < today) return false;
  const status = post.place?.businessStatus;
  return !status || status === 'OPERATIONAL';
}

// A visitor's question the pin can answer in its first words, best first: when
// is it quiet, which days is it shut, when is it open (lib/pin-description).
const RUNG = { quiet: 3, closed: 2, hours: 1 };
const rung = (post) => RUNG[openingHook(post)?.kind] ?? 0;

/**
 * The guides to pin next, best first. The places people already know come
 * before the ones they do not: in the pins of August to October the better
 * known half was shown slightly more (rank correlation 0.16, so a tie-breaker).
 * @param {any[]} posts  frontmatter + slug
 * @param {{ types?: string[], stopped?: string[], today: string }} opts
 */
export function choosePins(posts, { types = PLACE_TYPES, stopped = [], today }) {
  const allowed = new Set(types.filter((t) => !stopped.includes(t)));
  return posts
    .filter((p) => allowed.has(p.category) && pinnable(p, today))
    .map((p) => ({ p, rung: rung(p), known: Number(p.place?.userRatingsTotal) || 0, born: dateKey(p.pubDate) }))
    .sort((a, b) => b.rung - a.rung || b.known - a.known || b.born.localeCompare(a.born))
    .map((x) => x.p);
}

/**
 * Types the trial is finished with. Read again on every run, from the latest
 * weekly row measured on or after judgeOn; without one nothing is stopped.
 *   a visit from any of its new pins, ever     → goes on
 *   no visit, under one impression a pin       → stopped
 *   no visit, one impression a pin or more     → goes on, but not past lastCall
 * So a visitor who arrives later brings a type back, and so does being shown
 * again before lastCall. A week in which the type could not be measured changes
 * nothing. Itinerary pins are outside this: one per itinerary, 37 so far.
 * @param {{ types: string[], judgeOn: string, lastCall?: string } | undefined} trial
 * @param {any[]} weeks  data/pinterest-analytics.json weeks, oldest first
 * @param {string} today
 * @returns {string[]}
 */
export function stoppedTypes(trial, weeks, today) {
  if (!trial?.judgeOn || today < trial.judgeOn) return [];
  return trial.types.filter((t) => {
    const measured = (weeks || []).filter((w) => w.trial?.[t]?.pins);
    if (measured.some((w) => w.trial[t].outboundClicks > 0)) return false;
    const last = measured.at(-1);
    if (!last || day(last.at) < trial.judgeOn) return false;
    return Boolean(trial.lastCall && today >= trial.lastCall) || last.trial[t].impressions / last.trial[t].pins < 1;
  });
}
