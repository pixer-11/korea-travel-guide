// Which weather station speaks for a city (2026-12-24).
//
// Until now every guide showed its COUNTRY's figures, one grid cell of a global
// model per country: a New York guide carried New Orleans, and Almaty (850 m) got
// a cell whose average height is 2,478 m, so its July high read 20C instead of 30C.
// data/climate-stations.json holds the averages national weather services publish
// for their own stations; scripts/refresh-climate-stations.mjs writes it and says
// where each one comes from.
//
// Pure functions over data the caller loads, like lib/when-to-go.mjs.

export const NEAR_KM = 30;
export const RISE_M = 300; // 300 m is two degrees
const UNMEASURED_KM = 15; // a city whose height we have not looked up yet

export const placeKey = (country, region) => `${country}|${region}`;

export function km(a, b) {
  const r = Math.PI / 180;
  const x = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(x));
}

/** The middle of a city: the median of its guides' own coordinates. */
export function cityPoint(places) {
  const pts = places.filter((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng));
  if (!pts.length) return null;
  const mid = (k) => pts.map((p) => p[k]).sort((a, b) => a - b)[pts.length >> 1];
  return { lat: mid('lat'), lng: mid('lng') };
}

/**
 * The station to quote for a city, or null when none stands for it. Height counts
 * as well as distance: Sapa is 21 km from Lao Cai and 1,400 m above it.
 * @param {{stations: Record<string, any[]>, cities?: Record<string, number>}} data
 * @param {{country: string, region: string, point: {lat:number,lng:number}|null}} where
 * @returns {{station: any, km: number}|null}
 */
export function stationFor(data, { country, region, point }) {
  if (!Number.isFinite(point?.lat) || !Number.isFinite(point?.lng)) return null;
  const height = data.cities?.[placeKey(country, region)];
  const known = Number.isFinite(height);
  const near = (data.stations?.[country] ?? [])
    .map((s) => ({ station: s, km: km(point, s), rise: known ? Math.abs(height - s.el) : 0 }))
    .filter((x) => x.km <= (known ? NEAR_KM : UNMEASURED_KM) && x.rise <= RISE_M)
    // 100 m of height is worth five kilometres.
    .sort((a, b) => a.km + a.rise / 20 - (b.km + b.rise / 20))[0];
  return near ? { station: near.station, km: near.km } : null;
}

// Suburbs we know only from events, so no guide gives them a place on the map, and
// the city whose weather they share. Every arena here is inside that city's area.
const SUBURBS = {
  Philippines: { Manila: ['Pasay', 'Makati', 'Bocaue', 'Bulacan', 'Muntinlupa', 'Mandaluyong', 'Parañaque', 'Pasig', 'Taguig'] },
  Thailand: { Bangkok: ['Pak Kret', 'Nonthaburi', 'Pathum Thani'] },
  Indonesia: { Jakarta: ['Tangerang'], Bali: ['Badung', 'Canggu', 'Mengwi'] },
  Malaysia: { 'Kuala Lumpur': ['Cyberjaya', 'Klang', 'Sepang'] },
  Japan: { Tokyo: ['Saitama', 'Tokorozawa'], Chiba: ['Funabashi'] },
  'South Korea': { Busan: ['Gimhae'] },
  India: { 'New Delhi': ['Delhi', 'Gurugram', 'Greater Noida'] },
  Italy: { Milan: ['Assago'] },
  France: { Paris: ['Nanterre', 'Boulogne-Billancourt', 'Saint-Cloud', 'Saint-Denis'] },
  Spain: { Madrid: ['Getafe'], Barcelona: ['Sant Boi de Llobregat'] },
  'United States': { 'New York': ['East Rutherford', 'Elmont', 'Newark'], 'Los Angeles': ['Inglewood'] },
  Canada: { Toronto: ['Mississauga'] },
  Mexico: { Guadalajara: ['Zapopan'] },
  Peru: { Lima: ['Ate', 'Callao'] },
  Argentina: { 'Buenos Aires': ['Avellaneda'] },
};
/** The city whose weather this one shares: itself, unless it is one of the suburbs above. */
export const weatherCity = (country, region) => Object.entries(SUBURBS[country] ?? {}).find(([, l]) => l.includes(region))?.[0] ?? region;

const plain = (s) => s.normalize('NFD').replace(/[^a-z]/gi, '').toLowerCase();
/** For a city without coordinates: the station that carries its own name, if the country has only one such place. */
export function namesake(data, { country, region }) {
  const hits = (data.stations?.[country] ?? []).filter((s) => plain(s.n) === plain(region));
  return hits.length && hits.every((s) => km(s, hits[0]) <= NEAR_KM) ? { station: hits[0], km: 0 } : null;
}

/** Services count days with a millimetre of anything: around freezing, part of that is snow. */
export const snowy = (c) => (c.hi + c.lo) / 2 <= 4;

/** The twelve months as the pages use them; `days` (days with rain or snow) where the service counts them. */
export const stationMonths = (s) => s.m.map(([hi, lo, rain, days], i) => ({
  m: i + 1, hi: Math.round(hi), lo: Math.round(lo), rain: Math.round(rain), ...(days == null ? {} : { days: Math.round(days) }),
}));
