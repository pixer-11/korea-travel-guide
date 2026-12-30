// ─────────────────────────────────────────────────────────────
//  A PLACE WHOSE GOOGLE ID IS GONE
//
//  Google drops a place id when it merges two listings or takes one down, and the
//  Details call then answers 404 for ever. The daily re-check filed that as "could not
//  fetch, will retry": the post stayed first in line, spent one of the day's calls every
//  night, and would have raised the 120-day STALE-RECHECK alarm for a rotation that was
//  working (Khiva's old town, unread since 2026-09-07; found 2026-12-30).
//
//  So the re-check looks the place up again by name and takes the listing that stands on
//  the same spot under the same name. No model, no guess: two candidates or none is "not
//  found". Either way the post has had its look and goes to the back of the line; one
//  that was not found is on the cursor's `gone` list, which the weekly report counts.
// ─────────────────────────────────────────────────────────────

/** Same spot: a square, a temple yard, a mall. A district's pin moves further than this. */
export const SAME_SPOT_M = 300;

const words = (s) => [...new Set(String(s ?? '').normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])];

/** One letter more, less or other: Ichan and Itchan. Short words have to be the same word. */
function alike(a, b) {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1);
}

const metres = (a, b) => ([a?.lat, a?.lng, b?.lat, b?.lng].every((n) => typeof n === 'number')
  ? Math.hypot((b.lat - a.lat) * 111_320, (b.lng - a.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180))
  : Infinity);

/**
 * The listing Google keeps today for `place`, or null.
 * @param {{id?: string, name?: string, lat?: number, lng?: number}} place ours, with the dead id
 * @param {{id?: string, name?: string, lat?: number, lng?: number, businessStatus?: string}[]} found what a search by name returned
 * @param {string} [region] the city, whose name says nothing about which place in it is meant
 */
export function relisted(place, found, region = '') {
  const city = words(region);
  const own = (name) => { const w = words(name); const rest = w.filter((x) => !city.includes(x)); return rest.length ? rest : w; };
  const ours = own(place?.name);
  const hits = (found ?? []).filter((c) => {
    if (!c?.id || c.id === place?.id || metres(place, c) > SAME_SPOT_M) return false;
    const theirs = own(c.name);
    // Every word of the shorter name is in the longer one: "Ichan Kala" and "Itchan Kala",
    // but not "Itchan Kala" and "Kala Restaurant".
    const [short, long] = ours.length <= theirs.length ? [ours, theirs] : [theirs, ours];
    return short.length > 0 && short.every((w) => long.some((x) => alike(w, x))) && long.length - short.length <= 1;
  });
  return hits.length === 1 ? hits[0] : null;
}
