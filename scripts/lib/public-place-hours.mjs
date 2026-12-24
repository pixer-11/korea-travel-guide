// Google files a management office's desk hours under the place it manages.
//
// 2026-12-24: 22 live guides printed them as the sight's own. Seoraksan "closed
// at weekends" (the park office), Old Town Toronto "9 to 5" (a tour desk), Cape
// Byron shut on Sundays, the great square of a town with a lunch break. The
// guide then told readers that a mountain, a street or a square was closed.
// Bromo was the first one, on 2026-08-14 (hoursOmitted in src/content.config.ts);
// it was mended by hand and nothing stopped the next.
//
// Two shapes are certain enough to act on without a reader. Anything less
// (a park open 8am to 6pm, a garden shut on Mondays) can be a real gate, and
// wrong hours are not worth trading for missing ones.

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'];

// Google place types with no door of their own. A botanical garden, a zoo or a
// castle has a gate and is left out on purpose.
const NO_DOOR = new Set([
  'park', 'city_park', 'national_park', 'state_park', 'beach', 'hiking_area', 'plaza', 'town_square',
  'natural_feature', 'lake', 'island', 'mountain_peak', 'river', 'scenic_spot', 'woods', 'nature_preserve',
  'wildlife_refuge', 'bridge', 'fountain',
]);
// An area of a town is not opened in the morning.
const AREA = new Set([
  'locality', 'sublocality', 'sublocality_level_1', 'sublocality_level_2', 'sublocality_level_3', 'neighborhood',
  'route', 'colloquial_area', 'administrative_area_level_1', 'administrative_area_level_2', 'administrative_area_level_3',
  'postal_town', 'archipelago',
]);
// One of these on the same listing means there is a building to close.
const DOOR = /museum|gallery|store|shop|restaurant|cafe|bar$|market|zoo|aquarium|amusement|water_park|castle|palace|church|temple|shrine|mosque|synagogue|worship|theater|stadium|arena|library|botanical|garden|observation_deck|tour_agency|visitor_center|planetarium|spa$|gym$|pool/;

const dayHours = (list) => {
  const out = new Map();
  for (const line of Array.isArray(list) ? list : []) {
    const m = /^\s*([A-Za-z]+)\s*:\s*(.+?)\s*$/.exec(String(line));
    if (m) out.set(m[1].toLowerCase(), m[2]);
  }
  return out;
};
const shut = (s) => /^closed$/i.test(s ?? '');
const allDay = (s) => /open 24 hours/i.test(s ?? '');

/**
 * Why these hours belong to an office and not to the place, or null.
 * @param {{types?: string[] | null, primaryType?: string | null} | null | undefined} raw a Places Details answer
 * @param {string[] | null | undefined} openingHours its weekday descriptions
 * @returns {string | null} the text for place.hoursOmitted
 */
export function officeHoursReason(raw, openingHours) {
  const days = dayHours(openingHours);
  if (days.size < 7) return null;
  const types = [raw?.primaryType, ...(raw?.types ?? [])].filter(Boolean).map(String);
  if (!types.length || types.some((t) => DOOR.test(t))) return null;
  const area = types.find((t) => AREA.has(t));
  if (area && ![...days.values()].every(allDay)) {
    return `Google lists hours for a ${area.replace(/_/g, ' ')}; an area of a town has none, so they are an office's`;
  }
  const open = types.find((t) => NO_DOOR.has(t));
  if (!open) return null;
  const weekdaysOpen = WEEKDAYS.filter((d) => !shut(days.get(d))).length;
  if (shut(days.get('saturday')) && shut(days.get('sunday')) && weekdaysOpen >= 3) {
    return `Google lists weekday-only hours for a ${open.replace(/_/g, ' ')}; those are its office's, the place itself has no gate`;
  }
  return null;
}
