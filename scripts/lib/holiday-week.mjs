// The weekdays a holiday falls on, around a given day.
//
// 2026-12-26: refresh.mjs read Versailles on Christmas Day, a Friday. The table Google
// calls regular said "Friday: Closed", so the guide told its readers in the fact box, the
// answer and the FAQ that the palace shuts on Mondays AND Fridays. It shuts on Mondays,
// and on 25 December, 1 January and 1 May. lib/hours-recheck asks here before it takes a
// weekday's new hours for the hours of that weekday.
import { readFileSync } from 'node:fs';

const FACTS = JSON.parse(readFileSync(new URL('../../data/country-facts.json', import.meta.url), 'utf8')).countries;
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY = 864e5;
const at = (iso) => Date.parse(`${iso}T00:00:00Z`);

// Days on which sights shut in many countries whether or not they are public holidays
// there: Christmas, and the New Year closure of museums in Japan, Korea and Taiwan.
const EVERYWHERE = ['12-24', '12-25', '12-26', '12-29', '12-30', '12-31', '01-01', '01-02', '01-03'];
const isHoliday = (country, iso) => EVERYWHERE.includes(iso.slice(5)) || (FACTS[country]?.holidays ?? []).some((h) => h.date === iso);

/**
 * @param {string} country  as in a guide's front matter ("France")
 * @param {string} today    YYYY-MM-DD
 * @returns {Set<string>} English weekday names of the holidays from yesterday to a week ahead
 */
export function holidayWeekdays(country, today) {
  const days = Array.from({ length: 9 }, (_, i) => new Date(at(today) + (i - 1) * DAY));
  return new Set(days.filter((d) => isHoliday(country, d.toISOString().slice(0, 10))).map((d) => WEEKDAYS[d.getUTCDay()]));
}
