// One day at a place, drawn as a strip: a column of sky for every hour and, in
// front of it, as many people as the crowd forecast expects (2026-12-26, owner:
// "사람이 만든 것처럼 세련되고, 사용성을 해치지 않도록").
//
// Pure functions over plain data. components/DayScene.astro turns the result into
// markup, lib/day-scene-live.mjs moves it. Everything drawn is something we know:
//   · people: the three levels of lib/crowd-chart.mjs, never a curve between them;
//   · sky: how high the sun stands over the venue at that hour on the 15th of the
//     month — one day a month, so the pages do not all change every morning;
//   · clothes and umbrellas: the city's own monthly average. Without one the
//     clothes are in-between and nobody carries an umbrella;
//   · hills, trees or roofs behind them: only for places known to be out in the
//     green or in town (backdropFor), otherwise a plain horizon.

const RAD = Math.PI / 180;
// A venue's day starts in the morning, not at midnight (lib/crowd-chart.mjs).
const DAY_START = 5;
const order = (h) => (h - DAY_START + 24) % 24;
const NIGHT = -3; // the sun this far under the horizon: lamps on
const DARK = -9; // stars out
const MIN_COLUMNS = 8;

/**
 * Height of the sun above the horizon in degrees.
 * @param {number} lat @param {number} lng @param {string} dateISO local calendar day
 * @param {number} hour local clock hour, may run past 24 @param {number} offset hours ahead of UTC
 */
export function sunElevation(lat, lng, dateISO, hour, offset) {
  const t = Date.parse(`${dateISO}T00:00:00Z`) + (hour - offset) * 3600e3;
  const d = (t - Date.UTC(2000, 0, 1, 12)) / 864e5;
  const g = (357.529 + 0.98560028 * d) * RAD;
  const lon = (280.459 + 0.98564736 * d + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const tilt = 23.439 * RAD;
  const ra = Math.atan2(Math.cos(tilt) * Math.sin(lon), Math.cos(lon));
  const dec = Math.asin(Math.sin(tilt) * Math.sin(lon));
  const turn = ((18.697374558 + 24.06570982441908 * d) * 15 + lng) * RAD - ra;
  return Math.asin(Math.sin(lat * RAD) * Math.sin(dec) + Math.cos(lat * RAD) * Math.cos(dec) * Math.cos(turn)) / RAD;
}

/** Hours ahead of UTC in an IANA zone at `date` (daylight saving included). */
export function zoneOffset(timeZone, date) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(date);
  const p = Object.fromEntries(parts.map((x) => [x.type, Number(x.value)]));
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - date.getTime()) / 9e5) / 4;
}

// ── Colour ───────────────────────────────────────────────────────────────────
// Mixed in OKLab, so orange turns into blue without going muddy on the way.
const channels = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
function toLab(hex) {
  const [r, g, b] = channels(hex).map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function toHex([L, a, b]) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return `#${rgb.map((c) => Math.round(Math.min(1, Math.max(0, toGamma(Math.min(1, Math.max(0, c))))) * 255).toString(16).padStart(2, '0')).join('')}`;
}
const ramp = (stops) => (e) => {
  if (e <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [from, a] = stops[i - 1];
    const [to, b] = stops[i];
    if (e > to) continue;
    const A = toLab(a), B = toLab(b), t = (e - from) / (to - from);
    return toHex(A.map((v, k) => v + (B[k] - v) * t));
  }
  return stops.at(-1)[1];
};
/** Sky and ground by the height of the sun. */
export const skyAt = ramp([[-62, '#0f1c31'], [-40, '#142540'], [-20, '#1a304e'], [-9, '#223d5e'], [-4, '#4f6076'], [0, '#d07a5b'], [4, '#eda36b'], [10, '#f3cd95'], [17, '#d3dfc9'], [27, '#aed4cc'], [48, '#8fc6c5']]);
// The ground jumps at dusk: halfway between, neither ink could be read on it.
export const landAt = ramp([[-62, '#1f2f45'], [-40, '#25364d'], [-20, '#2c4058'], [-9, '#364a60'], [-4, '#5c6170'], [-2.5, '#6d6468'], [-2.5, '#b07b5f'], [0, '#b98264'], [4, '#d6a274'], [10, '#e4c190'], [20, '#e8d2a6'], [48, '#ecd9b0']]);

const luminance = (hex) => { const [r, g, b] = channels(hex).map(toLinear); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
/** The hour under each column, in whichever of the two inks reads better on that ground. */
export const INK = { dark: '#2b1e10', light: '#fff3da' };
export const lightInk = (ground) => contrast(INK.light, ground) > contrast(INK.dark, ground);

// ── Who stands there ─────────────────────────────────────────────────────────
// Ids of the figures in src/assets/folk.svg (drawn by scripts/build-folk.mjs).
export const WEAR = {
  cold: { grown: [...'cdfjklrstu'], kids: [...'py'], umbrella: [...'vwG'] },
  mild: { grown: [...'acehijklmnr'], kids: [...'opqy'], umbrella: [...'vwGFB'] },
  hot: { grown: [...'abeghimnl'], kids: [...'oq'], umbrella: [...'ABDEF'] },
};
const FOR_SUN = new Set('bg'); // sun hat, parasol: not after dark and not in the rain

/** What people wear: from the month's average high and low, and its days with rain. */
export function dressFor(month) {
  if (!month || !Number.isFinite(month.hi) || !Number.isFinite(month.lo)) return { feel: 'mild', wet: false };
  const mean = (month.hi + month.lo) / 2;
  return { feel: mean < 12 ? 'cold' : mean >= 24 ? 'hot' : 'mild', wet: (month.days ?? 0) >= 13 };
}

/** People per level. The more columns, the narrower each one is, so the fewer fit. */
export function peoplePer(columns) {
  if (columns <= 10) return { closed: 0, quiet: 1, mid: 4, busy: 10 };
  if (columns <= 17) return { closed: 0, quiet: 1, mid: 3, busy: 7 };
  return { closed: 0, quiet: 1, mid: 2, busy: 5 };
}

// Places inside a column, front row first: x in the column, height on the ground, size.
const SPOTS = [[0.5, 6, 1], [0.22, 12, 0.96], [0.8, 14, 0.95], [0.06, 27, 0.85], [0.52, 29, 0.84], [0.93, 31, 0.83], [0.32, 44, 0.74], [0.71, 46, 0.74], [0.4, 18, 0.9], [0.13, 47, 0.73]];

const seeded = (n) => { let x = n >>> 0; return () => ((x = (Math.imul(x ^ (x >>> 15), 2246822519) ^ Math.imul(x ^ (x >>> 13), 3266489917)) >>> 0) / 4294967296); };
const seedOf = (text) => [...String(text)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

/**
 * One axis for all rows of a place, so switching from weekdays to the weekend
 * keeps every hour where it was. A place that never closes shows 7am–10pm and
 * whatever other hour the forecast speaks of: nobody is planning for 3am.
 * @param {{cells: {h: number, level: string}[]}[]} rows
 */
export function axisHours(rows) {
  const open = new Set(), told = new Set();
  for (const { cells } of rows) {
    for (const { h, level } of cells) {
      if (level !== 'closed') open.add(h);
      if (level === 'quiet' || level === 'busy') told.add(h);
    }
  }
  const use = open.size >= 20 ? [...Array.from({ length: 16 }, (_, i) => i + 7), ...told] : [...open];
  const at = use.map(order).sort((a, b) => a - b);
  let first = at[0], last = at.at(-1);
  // A museum open for four hours: show the shut hours around it as well.
  while (last - first + 1 < MIN_COLUMNS) {
    if (first > 1) first--;
    if (last < 22 && last - first + 1 < MIN_COLUMNS) last++;
  }
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i + DAY_START) % 24);
}

const IN_TOWN = new Set(['museum', 'art gallery', 'bookshop', 'bakery', 'trendy cafe', 'concept cafe', 'local restaurant', 'local market', 'market', 'old quarter', 'street food', 'seafood', 'breakfast', 'vegetarian', 'grill', 'noodles']);
const IN_GREEN = new Set(['park', 'viewpoint', 'waterfront']);
const GREEN_NAME = /\b(?:parks?|parc|parque|parco|gardens?|jardins?|jardín|jardines|giardin[oi]|beach|playa|lake|lago|falls|waterfalls?|islands?|hills?|mountain|mount|mt|trail|forest|canyon|valley|zoo|lookout|viewpoint|cliffs?|bay|nature reserve|botanic(?:al)?|volcano|glacier|oasis)\b/i;

/**
 * What stands behind the people. "plain" when we do not know: an invented setting is still a claim.
 * @param {{category?: string, tags?: string[], name?: string}} place
 */
export function backdropFor({ category, tags = [], name = '' }) {
  if (category === 'restaurant' || category === 'trendy' || tags.some((t) => IN_TOWN.has(String(t).toLowerCase()))) return 'town';
  if (tags.some((t) => IN_GREEN.has(String(t).toLowerCase())) || GREEN_NAME.test(name)) return 'green';
  return 'plain';
}

/**
 * The whole picture as data.
 * @param {object} o
 * @param {{cells: {h: number, level: string}[]}[]} o.rows  one per group of days
 * @param {number[]} [o.hours]  the axis; defaults to axisHours(rows)
 * @param {number} [o.lat] @param {number} [o.lng] @param {string | null} [o.timeZone]
 * @param {Date} o.today  the build's day; only its month counts
 * @param {{hi: number, lo: number, days?: number} | null} [o.climate]  that month's averages
 * @param {'green' | 'town' | 'plain'} [o.backdrop]
 * @param {string} o.seed  same place, same people every build
 */
export function dayScene({ rows, hours = axisHours(rows), lat, lng, timeZone, today, climate = null, backdrop = 'plain', seed }) {
  const n = hours.length;
  const people = peoplePer(n);
  const placed = Number.isFinite(lat) && Number.isFinite(lng) && !!timeZone;
  const day = `${today.toISOString().slice(0, 7)}-15`;
  const offset = placed ? zoneOffset(timeZone, new Date(`${day}T12:00:00Z`)) : 0;
  const sun = placed ? hours.map((h) => sunElevation(lat, lng, day, h + (h < DAY_START ? 24 : 0) + 0.5, offset)) : null;
  const night = hours.map((_, i) => !!sun && sun[i] < NIGHT);

  // Where the sun (by night the moon) hangs, 0 at the horizon and 1 at the top.
  const top = Math.max(...(sun ?? [0]), 20);
  const height = hours.map((_, i) => (sun ? 0.1 + 0.82 * ((Math.max(sun[i], -2) + 2) / (top + 2)) : 0));
  for (let i = 0; i < n; i++) {
    if (!night[i] || night[i - 1]) continue;
    let end = i;
    while (night[end]) end++;
    const arc = Math.max(5, end - i);
    // The evening's moon climbs from dusk; before dawn it is on its way down.
    for (let k = i; k < end; k++) height[k] = 0.45 + 0.38 * Math.sin((Math.PI * (i ? k - i + 0.6 : k - end + arc + 0.6)) / (arc + 0.8));
  }

  const levels = rows.map((r) => hours.map((h) => r.cells.find((c) => c.h === h)?.level ?? 'closed'));
  const { feel, wet } = dressFor(climate);
  const wear = WEAR[feel];
  const s0 = seedOf(seed);
  const figures = [];
  const lately = [];
  for (let i = 0; i < n; i++) {
    const most = Math.max(...levels.map((l) => people[l[i]]));
    for (let j = 0; j < most; j++) {
      const r = seeded(s0 + i * 7919 + j * 104729);
      r();
      const [sx, sy, size] = SPOTS[j];
      const x = ((i + sx + (r() - 0.5) * 0.14) / n) * 100;
      const y = sy + (r() - 0.5) * 5;
      const scale = size * (0.96 + r() * 0.08);
      const flip = r() < 0.42;
      let id = wear.grown[0];
      for (let t = 0; t < 40; t++) {
        const child = j > 0 && !night[i] && r() < 0.17;
        const pool = child ? wear.kids : wet && r() < 0.42 ? wear.umbrella : wear.grown.filter((k) => (!night[i] && !wet) || !FOR_SUN.has(k));
        id = pool[Math.floor(r() * pool.length)];
        // Nobody stands next to their own double.
        if (!lately.slice(pool === wear.umbrella ? -4 : -7).includes(id)) break;
      }
      lately.push(id);
      figures.push({ i, j, x, y, scale, flip, id });
    }
  }
  figures.sort((a, b) => b.y - a.y); // the back row is painted first

  const r = seeded(s0 + 5);
  const each = n > 17 ? 2 : 3;
  const scatter = (i, count, make) => Array.from({ length: count }, () => make(((i + 0.1 + r() * 0.8) / n) * 100));
  return {
    hours,
    backdrop,
    people,
    levels,
    figures,
    sky: hours.map((_, i) => (sun ? skyAt(sun[i]) : '#c3dcd3')),
    land: hours.map((_, i) => (sun ? landAt(sun[i]) : '#e8d2a6')),
    sun: !!sun,
    night,
    dark: hours.map((_, i) => !!sun && sun[i] < DARK),
    height,
    stars: hours.flatMap((_, i) => (sun && sun[i] < DARK ? scatter(i, each, (x) => ({ x, y: 6 + r() * 40, size: r() < 0.3 ? 3 : 2 })) : [])),
    lamps: hours.map((_, i) => i).filter((i) => night[i] && (n <= 9 || i % 2)).map((i) => ((i + 0.02) / n) * 100),
    windows: backdrop === 'town' ? hours.flatMap((_, i) => (night[i] ? scatter(i, 2, (x) => ({ x, y: 8 + r() * 22 })) : [])) : [],
  };
}

/** The hour to point at first: the best quiet one, else the busiest finding, else the first open one. */
export function firstHour(row, hours, levels) {
  const quiet = (row.come?.length ? row.come : row.quiet)?.[0];
  const at = [quiet, row.busy?.[0]].map((h) => hours.indexOf(h)).find((i) => i >= 0);
  return at ?? Math.max(0, levels.findIndex((l) => l !== 'closed'));
}
