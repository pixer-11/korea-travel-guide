// The places BestTime had nothing for, asked again.
//
// A guide asks for its place's crowd forecast once, the minute it is written. On 2026-12-28
// three hundred guides that had come back empty were asked again and 222 had a forecast after
// all. Some had first been asked while the key was missing (24-28 July) or while hardly any
// question was answered (16-20 October), but of 29 taken from all the other days 18 had one
// too. So every place gets a second question two weeks on, a few a day, the most visited
// first.
//
// data/busyness-asked.json holds what came of it: the day, where there was nothing again, or
// the forecast itself, where the guide's own words say the opposite. That one goes into the
// guide by itself once somebody has corrected the words. An empty place has its next turn
// three months later: most of the forecasts found that day were for places asked about
// weeks or months before.
//
// Pure functions: scripts/backfill-busyness.mjs reads the files, asks and writes.
import { readFrontmatter, splitFrontmatter } from './frontmatter-edit.mjs';
import { crowdConflicts } from './crowd-claim.mjs';
import { clampBusynessHours } from '../../src/lib/hours.mjs';

/** @typedef {{weekdayQuiet?: number[], weekdayBusy?: number[], weekendQuiet?: number[], weekendBusy?: number[], venueId?: string | null}} Forecast */
/** @typedef {Record<string, string | {day: string, forecast: Forecast, says: string[]}>} Asked */

const DAY = 86_400_000;
export const WAIT_DAYS = 14;
export const AGAIN_DAYS = 90;

// The plan's monthly minimum pays for 725 credits, used or not (besttime.app/subscription/pricing,
// 2026-12-28). A forecast costs 2 and "we have nothing for this place" costs 1. The second
// questions stay inside what that minimum buys, so they add nothing to the bill.
export const MONTH_CREDITS = 700;

/**
 * Credits this month's questions have cost, as far as the guides and the ledger can tell.
 * @param {{pubDate: string, updated?: string | null}[]} guides  place guides; `updated` is the day the forecast was fetched
 * @param {Asked} asked  slug → the day the last question came back empty, or the forecast kept back
 * @param {string} today  YYYY-MM-DD
 */
export function creditsThisMonth(guides, asked, today) {
  const month = today.slice(0, 7);
  let n = 0;
  for (const a of Object.values(asked)) {
    if (typeof a === 'string') n += a.startsWith(month) ? 1 : 0;
    else n += a.day.startsWith(month) ? 2 : 0;
  }
  for (const g of guides) {
    if (g.updated?.startsWith(month)) n += 2;
    else if (g.pubDate.startsWith(month)) n += 1;
  }
  return n;
}

/**
 * Shut at present, as the listing or the guide itself has it: where the hours are left out,
 * the reason says so ("closed to walkers since 2 December 2026"). BestTime still answers for
 * such a place, with how busy it used to be. A seasonal "closes on Mondays in winter" is not this.
 */
export function shutNow(place) {
  return /^CLOSED/.test(place?.businessStatus ?? '')
    || /\bclosed (?:to (?:visitors|walkers|everyone|the public)|for (?:restoration|renovation|repairs?))\b/i.test(place?.hoursOmitted ?? '');
}

/** Two weeks after the guide was written, then three months after each empty answer. */
function isDue(g, last, today) {
  if (last && typeof last !== 'string') return false; // its forecast is waiting for the words
  const [since, days] = last ? [last, AGAIN_DAYS] : [g.pubDate, WAIT_DAYS];
  return Date.parse(today) - Date.parse(since) >= days * DAY;
}

/**
 * The guides to ask about today.
 * @param {{slug: string, pubDate: string, updated?: string | null, reviews: number, askable: boolean}[]} guides
 */
export function pickBacklog(guides, asked, { today, perDay = 8 }) {
  const room = Math.floor((MONTH_CREDITS - creditsThisMonth(guides, asked, today)) / 2);
  return guides
    .filter((g) => g.askable && !g.updated && isDue(g, asked[g.slug], today))
    .sort((a, b) => b.reviews - a.reviews || (a.slug < b.slug ? -1 : 1))
    .slice(0, Math.max(0, Math.min(perDay, room)));
}

/** The guide's own sentences that say the opposite of the forecast (crowd-claim.mjs). */
export function contradicted(raw, forecast) {
  const d = readFrontmatter(raw);
  const use = clampBusynessHours(forecast, d?.place?.openingHours) ?? forecast;
  const words = [d?.description, d?.quickAnswer, ...(d?.faq ?? []).map((x) => x.a), splitFrontmatter(raw).body];
  return crowdConflicts(words.filter(Boolean).join('\n'), use);
}

/** The ledger as text, one place a line. */
export const ledgerText = (asked) => (Object.keys(asked).length === 0 ? '{}\n' :
  `{\n${Object.entries(asked).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => ` ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n}\n`);

const KEYS = ['weekdayQuiet', 'weekdayBusy', 'weekendQuiet', 'weekendBusy'];

/**
 * The guide with the forecast written at the end of its place block, or an Error.
 * Hours outside the opening hours go first: BestTime measures the pavement, not the
 * business, and "weekend quiet: 6–7 PM" once stood on a page whose doors shut at 6. The
 * block is written even when nothing is left, so that nobody buys the same forecast again.
 */
export function withBusyness(raw, forecast, today) {
  const before = readFrontmatter(raw);
  if (!before?.place) throw new Error('no place block');
  if (before.place.busyness) throw new Error('has a forecast already');
  const use = clampBusynessHours(forecast, before.place.openingHours) ?? forecast;
  const added = [
    '  busyness:',
    `    updated: '${today}'`,
    ...KEYS.filter((k) => use[k]?.length).map((k) => `    ${k}: [${use[k].join(', ')}]`),
    ...(forecast.venueId ? [`    venueId: '${String(forecast.venueId).replace(/'/g, "''")}'`] : []),
  ];

  const { fm, body } = splitFrontmatter(raw);
  const lines = fm.split(/\r?\n/);
  const at = lines.findIndex((l) => /^place:\s*$/.test(l));
  if (at < 0) throw new Error('the place block is not written as lines');
  let end = at + 1;
  while (end < lines.length && /^[ \t]/.test(lines[end])) end++;
  lines.splice(end, 0, ...added);
  const from = raw.indexOf(fm);
  const out = raw.slice(0, from) + lines.join(raw.includes('\r\n') ? '\r\n' : '\n') + raw.slice(from + fm.length);

  // Nothing but the forecast may have changed.
  const after = readFrontmatter(out);
  const { busyness, ...place } = after?.place ?? {};
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (!busyness || splitFrontmatter(out).body !== body || !same({ ...after, place }, before)) throw new Error('the edit changed more than the forecast');
  return out;
}
