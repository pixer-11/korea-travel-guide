// The drawn day on the home page (components/home/HomeDay.astro): five places take
// turns in one picture, so a reader sees that the quiet hour is another one in each.
// Pure functions over plain data: which places, and their pictures laid over each other.
import { backdropFor, dayScene, firstHour, lightInk } from './day-scene.mjs';

/** One axis for every place: changing places moves the sun and the people, never the hours. */
export const HOURS = Array.from({ length: 16 }, (_, i) => i + 7);
const shown = (hours) => hours.filter((h) => HOURS.includes(h)).length;

/**
 * Open every day and most of it, with an hour to recommend and hours to avoid.
 * The picture calls an empty column closed. Where the opening hours are not known, a column
 * is empty because the forecast ends there, so it has to speak for every hour we draw
 * (2026-12-28: India Gate, which never closes, would have been "closed" from 9pm).
 */
export function showsWell(rows, hoursKnown = true) {
  const least = hoursKnown ? 10 : HOURS.length;
  return rows.length > 0 && rows.length <= 3
    && new Set(rows.flatMap((r) => r.days)).size === 7
    && rows.every((r) => shown(r.come) >= 1 && shown(r.quiet) >= 2 && shown(r.busy) >= 3
      && r.cells.filter((c) => c.level !== 'closed' && HOURS.includes(c.h)).length >= least);
}

/**
 * Five places in five countries, other ones next week.
 * @template {{id: string, country: string, reviews: number}} T
 * @param {T[]} pool
 * @param {{n?: number, week?: number, near?: string[]}} [o]
 *   near: countries this page's readers look for; the best one we have goes first
 * @returns {T[]}
 */
export function pickPlaces(pool, { n = 5, week = 0, near = [] } = {}) {
  const by = new Map();
  for (const p of [...pool].sort((a, b) => b.reviews - a.reviews || a.id.localeCompare(b.id))) {
    by.set(p.country, [...(by.get(p.country) ?? []), p]);
  }
  const first = near.find((c) => by.has(c));
  const rest = [...by.keys()].filter((c) => c !== first);
  const room = first ? n - 1 : n;
  const others = rest.length <= room ? rest : Array.from({ length: room }, (_, i) => rest[(week * room + i) % rest.length]);
  // Four a country at most: the fifth-best-known place of a country is not a poster.
  const turn = (list) => list[week % Math.min(list.length, 4)];
  return [...(first ? [first] : []), ...others].map((c) => turn(by.get(c)));
}

/**
 * The first place's picture with room in it for the others.
 * @param {{rows: any[], lat: number, lng: number, timeZone: string, climate?: any, backdrop?: string}[]} places
 * @param {{today: Date, seed?: string}} o
 * @returns {{scene: any, turns: any[]}} scene for DayScene.astro; turns[k] is what changes when place k takes its turn
 */
export function dayTurns(places, { today, seed = 'home' }) {
  // One seed for all: person 3 at noon stands in the same spot everywhere, in other clothes.
  const scenes = places.map((p) => dayScene({ ...p, hours: HOURS, today, seed }));
  const n = HOURS.length;

  const spots = new Map();
  scenes.forEach((s, k) => {
    for (const f of s.figures) {
      const key = f.i * 100 + f.j;
      if (!spots.has(key)) spots.set(key, { ...f, who: Array(scenes.length).fill('-') });
      spots.get(key).who[k] = f.id;
    }
  });
  const figures = [...spots.values()].sort((a, b) => b.y - a.y || a.i - b.i || a.j - b.j)
    .map((f) => ({ ...f, id: f.who[0] === '-' ? f.who.find((x) => x !== '-') : f.who[0] }));

  let x = 20261226;
  const r = () => ((x = (Math.imul(x, 1103515245) + 12345) >>> 0) / 4294967296);
  const any = (test) => HOURS.flatMap((_, i) => (scenes.some((s) => test(s, i)) ? [i] : []));
  const scatter = (columns, count, make) => columns.flatMap((i) => Array.from({ length: count }, () => ({ i, x: ((i + 0.1 + r() * 0.8) / n) * 100, ...make() })));
  const now = scenes[0];
  const stars = scatter(any((s, i) => s.dark[i]), 3, () => ({ y: 6 + r() * 44, size: r() < 0.3 ? 3 : 2 })).map((s) => ({ ...s, off: !now.dark[s.i] }));
  const windows = scatter(any((s, i) => s.backdrop === 'town' && s.night[i]), 3, () => ({ y: 8 + r() * 22 })).map((w) => ({ ...w, off: !now.night[w.i] }));
  const lamps = any((s, i) => i % 2 === 1 && s.night[i]).map((i) => ({ i, x: ((i + 0.02) / n) * 100, off: !now.night[i] }));

  const bits = (list) => list.map((v) => (v ? '1' : '0')).join('');
  return {
    scene: { ...now, figures, stars, windows, lamps, sun: true },
    turns: scenes.map((s, k) => ({
      set: s.backdrop,
      sky: s.sky,
      land: s.land,
      light: bits(s.land.map((c) => lightInk(c))),
      dark: bits(s.dark),
      night: bits(s.night),
      who: figures.map((f) => f.who[k]).join(''),
      height: s.height.map((v) => Number(v.toFixed(2))),
      rows: s.levels.map((l) => l.map((v) => v[0]).join('')),
      people: [s.people.quiet, s.people.mid, s.people.busy],
      start: places[k].rows.map((row, i) => firstHour(row, HOURS, s.levels[i])),
    })),
  };
}

export { backdropFor };
