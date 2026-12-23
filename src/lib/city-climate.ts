// The averages a city's own guides quote: its weather station's, never the country's
// (lib/climate-stations.mjs says which station speaks for which city).
import { getCollection } from 'astro:content';
import stations from '../../data/climate-stations.json';
import { NEAR_KM, cityPoint, km, namesake, placeKey, stationFor, stationMonths, weatherCity } from './climate-stations.mjs';

export interface CityClimate {
  country: string;
  /** The city the figures are for: Manila, on a guide to an arena in Pasay. */
  region: string;
  /** Live guides about the city, events included. */
  guides: number;
  months: { m: number; hi: number; lo: number; rain: number; days?: number }[];
  /** From the middle of the city; null where we do not know where that is. */
  km: number | null;
  source: string;
  period: number[] | null;
  station: { n: string; lat: number; lng: number };
}

let cities: Promise<Map<string, CityClimate | null>> | null = null;
async function measure() {
  const by = new Map<string, any[]>();
  for (const { data } of await getCollection('posts', ({ data }) => !data.draft)) {
    if (!data.region) continue;
    const k = placeKey(data.country ?? 'South Korea', data.region);
    (by.get(k) ?? by.set(k, []).get(k)!).push(data.place);
  }
  const out = new Map<string, CityClimate | null>();
  for (const [k, places] of by) {
    const [country, region] = k.split('|');
    const point = cityPoint(places);
    const hit = point ? stationFor(stations as any, { country, region, point }) : namesake(stations as any, { country, region });
    // On the map and no station near it: an answer, and not one a suburb's rule may change.
    if (!hit) { if (point) out.set(k, null); continue; }
    const s = hit.station;
    out.set(k, { country, region, guides: places.length, months: stationMonths(s), km: point ? hit.km : null, source: s.src, period: s.p ?? null, station: s });
  }
  return out;
}

/** Null when no station stands for the city: the page then prints no figures. */
export async function cityClimate(country: string, region: string) {
  const all = await (cities ??= measure());
  const own = all.get(placeKey(country, region));
  if (own !== undefined) return own;
  const shared = all.get(placeKey(country, weatherCity(country, region)));
  return shared ? { ...shared, km: null } : null;
}

/** The same for one guide, silent where its place is not in the city's weather: Rainbow Mountain is 81 km from Cusco. */
export async function guideClimate(country: string, region: string, id: string, place?: { lat?: number; lng?: number } | null) {
  const c = await cityClimate(country, region);
  if (!c || (stations as any).apart?.includes(id)) return null;
  return Number.isFinite(place?.lat) && Number.isFinite(place?.lng) && km(c.station, place as any) > NEAR_KM ? null : c;
}

/** A country's most-covered cities, one per station: Hong Kong's districts all read the same one. */
export async function countryCities(country: string, max = 10) {
  const seen = new Set<string>();
  return [...(await (cities ??= measure())).values()]
    .filter((c): c is CityClimate => c?.country === country)
    .sort((a, b) => b.guides - a.guides || a.region.localeCompare(b.region))
    .filter(({ station: s }) => !seen.has(`${s.n}|${s.lat}`) && seen.add(`${s.n}|${s.lat}`))
    .slice(0, max);
}
