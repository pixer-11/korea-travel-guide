// What the daily re-check does with the opening hours Google hands back.
//
// 2026-12-24: every weekday table on the site was the one read on publication
// day. refresh.mjs compared `fresh.openingHours` on every run and its comment
// said places.mjs had always returned it, but the Details mask never asked for
// the field: 1,380 re-checks moved 1,379 ratings and not one opening hour. So
// guides written in August still printed summer closing times in December
// (Neuschwanstein, the Eiffel Tower, Gyeongbokgung, Shinjuku Gyoen: 38 of the 64
// sights checked against their official pages).
//
// Pure: the place passed in is not touched.
import { parseHoursLine } from '../audit-hours-claims.mjs';
import { hoursAreOurs } from './hours-owner.mjs';
import { officeHoursReason } from './public-place-hours.mjs';
import { clampBusynessHours } from '../../src/lib/hours.mjs';

const HOUR_KEYS = ['weekdayQuiet', 'weekdayBusy', 'weekendQuiet', 'weekendBusy'];

// Google separates "9:00 AM – 5:00 PM" with narrow and thin spaces, older posts
// carry plain ones: the same table, spelled differently.
const plain = (list) => (Array.isArray(list) ? list : [])
  .map((l) => String(l).replace(/[\u00a0\u2009\u202f]/g, ' ').replace(/\s*[\u2013\u2014-]\s*/g, '-').replace(/\s+/g, ' ').trim());

/** The same weekly table, whatever its spaces and dashes. */
export const sameHours = (a, b) => JSON.stringify(plain(a)) === JSON.stringify(plain(b));

/** Weekday → its line in the table, in one spelling. */
const byDay = (hours) => new Map(plain(hours).map((l) => [l.split(':')[0], l]));

/**
 * Is the new table the old one bent by a holiday? Either a holiday's weekday that used
 * to be open is Closed, or nothing moved but one or two holiday weekdays (short hours on
 * Christmas Eve). A sight that really adds a closing day is believed at the next reading.
 */
export function bentByHoliday(before, after, holidays) {
  if (!holidays?.size) return false;
  const was = byDay(before), is = byDay(after);
  const moved = [...is.keys()].filter((d) => was.get(d) !== is.get(d));
  const shut = (l) => /closed/i.test(l ?? '');
  return moved.some((d) => holidays.has(d) && shut(is.get(d)) && !shut(was.get(d)))
    || (moved.length > 0 && moved.length <= 2 && moved.every((d) => holidays.has(d)));
}

/**
 * Seven lines, one for each day, each of which says something: closed, all day,
 * or from when to when. "Monday: Hours unavailable" is a line and no answer.
 */
export function readableWeek(hours) {
  if (!Array.isArray(hours) || hours.length !== 7) return false;
  const days = hours.map((l) => parseHoursLine(String(l)));
  return days.every((d) => d && (d.closed || d.ranges.length)) && new Set(days.map((d) => d.day)).size === 7;
}

/**
 * Remember the table a guide was written from until its text has been read
 * against the new one (fix-hours-claims.mjs). The first one stays `was`. One
 * that came and went before that happened is kept as well (`also`): a repair
 * half done quotes it. `moved` is the map in data/refresh-cursor.json.
 */
export function noteMoved(moved, file, table, read) {
  const m = moved[file];
  if (!m) { moved[file] = { was: [...table], read }; return; }
  if (oldTables(m).some((t) => sameHours(t, table))) return;
  m.also = [...(m.also ?? []), [...table]].slice(-3);
}

/** Every table the text may still quote, the one it was written from first. */
export const oldTables = (m) => [...(m?.was?.length ? [m.was] : []), ...(m?.also ?? [])];
/** Did the hours move away from the ones the text was written from? */
export const hoursMoved = (m) => Boolean(m?.was?.length);

/**
 * The same list for a guide that had no hours until now. Its text was written
 * without any, so there is no table to compare with, and whatever the audit finds
 * beside the new one came with it (Chola Cafe: "arrive at 11:30am", and then the
 * hours turned out to begin at ten past twelve).
 */
export function noteArrived(moved, file, read) { moved[file] ??= { was: [], read }; }
export const hoursArrived = (m) => Boolean(m) && !hoursMoved(m);

// js-yaml reads a date as a Date, and two readings of one day are two objects.
const stamp = (d) => (d === undefined || d === null ? '' : new Date(d).getTime());

/**
 * The quiet and busy hours that fit the new table. Winter hours cut the evening
 * off, and clamping what is stored would lose it for good, so the full lists stay
 * beside the clamped ones (busynessAll) and come back when the days get longer.
 */
function fitBusyness(place) {
  // A newer measurement has its own full lists.
  const full = place.busynessAll && stamp(place.busynessAll.updated) === stamp(place.busyness?.updated) ? place.busynessAll : place.busyness;
  if (!full) return place;
  const fit = clampBusynessHours(full, place.openingHours);
  const { busynessAll, ...rest } = place;
  if (!fit || !fit.changed) return { ...rest, busyness: full };
  const busyness = { ...full };
  for (const k of HOUR_KEYS) { if (fit[k].length) busyness[k] = fit[k]; else delete busyness[k]; }
  // A copy: lists shared by both blocks would be written as YAML anchors (&ref_0).
  return { ...rest, busyness, busynessAll: structuredClone(full) };
}

/**
 * @param {Record<string, any>} place  the post's place block
 * @param {{openingHours?: string[], primaryType?: string, types?: string[]} | null | undefined} fresh  a Details answer (getPlaceById, fields 'recheck')
 * @param {Set<string>} [holidays]  weekdays of the holidays around today (lib/holiday-week)
 * @returns {{ place: Record<string, any>, change: null | 'added' | 'changed' | 'office' | 'shut all week' | 'holiday' }}
 *   'shut all week' changes nothing: a sight closed for the season is not closed
 *   to a reader planning June, and hiding the hours would hide them for good. It
 *   is asked before the office question, which would take the table off, and the
 *   office question before "nothing new": an office's week that never changes is
 *   still an office's. 'holiday' changes nothing either: the table waits for a
 *   reading outside the holiday week.
 */
export function recheckHours(place, fresh, holidays) {
  const hours = fresh?.openingHours;
  const same = { place, change: null };
  if (!readableWeek(hours) || hoursAreOurs(place)) return same;
  if (hours.every((l) => /closed/i.test(l))) return { place, change: sameHours(hours, place.openingHours) ? null : 'shut all week' };
  const office = officeHoursReason(fresh, hours);
  if (office) {
    const { openingHours, ...rest } = place;
    return { place: { ...rest, hoursOmitted: office }, change: 'office' };
  }
  if (sameHours(hours, place.openingHours)) return same;
  if (place.openingHours?.length && bentByHoliday(place.openingHours, hours, holidays)) return { place, change: 'holiday' };
  return {
    place: fitBusyness({ ...place, openingHours: hours }),
    change: place.openingHours?.length ? 'changed' : 'added',
  };
}
