// Cities that get no NEW place guides: `pausedRegions` on the country's entry
// in data/countries.json.
//
// Why a list and not a deletion. The offbeat-city pilot (seven cities in Japan
// and Vietnam) ended on 2026-12-22 with too few clicks to widen it. Taking the
// cities out of `regions` would also pull their names out of the hubs, the
// place-name dictionary and the photo identity checks, and their published
// guides stay. So the city stays listed and only the lanes that WRITE place
// guides ask here: the curated targets and templates (generate.mjs) and the
// web-search hotspots (discover-events.mjs). An event in a paused city is
// still written: it is found by date, not by city.

// "Sa Pa" is Sapa: spelling, accents and spaces do not make another city.
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

/** (country, region) → true when that city takes no new place guides. */
export function pausedRegionCheck(countries) {
  const paused = new Map((countries ?? [])
    .filter((c) => c?.pausedRegions?.length)
    .map((c) => [c.name, new Set(c.pausedRegions.map(norm))]));
  return (country, region) => Boolean(paused.get(country)?.has(norm(region)));
}
