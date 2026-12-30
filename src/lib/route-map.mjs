// The route map of one itinerary day: which patch it shows, where the numbered
// stops sit, and the line that joins them in visiting order (2026-12-24).
// The street drawing comes from scripts/build-route-maps.mjs; stops and line are
// placed at build time from the live guides, and again in the browser when the
// pace filter hides a stop, so one file answers for both.
import { project, VIEW_W } from './city-map.mjs';

export const ROUTE_H = 700;
const KM_LAT = 110.574;
const kmLng = (lat) => 111.32 * Math.cos((lat * Math.PI) / 180);
const MIN_KM = 1.2;
const EDGE = 62;
const FLOOR = ROUTE_H - 155; // clear of the map credit and the scale bar on a 312px-wide map
const GAP = 92; // a 28px pin on a 340px-wide phone map is 82 units

/** The smallest frame with room round every stop. Null for a day that has no line. */
export function routeFrame(pts) {
  if (pts.length < 2) return null;
  const lats = pts.map((p) => p.lat);
  const lngs = pts.map((p) => p.lng);
  const lat = (Math.max(...lats) + Math.min(...lats)) / 2;
  const lng = (Math.max(...lngs) + Math.min(...lngs)) / 2;
  const w = (Math.max(...lngs) - Math.min(...lngs)) * kmLng(lat) / 0.74;
  const h = ((Math.max(...lats) - Math.min(...lats)) * KM_LAT / 0.68) * (VIEW_W / ROUTE_H);
  return { lat: +lat.toFixed(5), lng: +lng.toFixed(5), km: +Math.max(MIN_KM, w, h).toFixed(2), h: ROUTE_H };
}

/** Is every stop of the day still on the drawing we have? */
export const routeHolds = (frame, pts) => pts.length > 1 && pts.every((p) => {
  const q = project(frame, p.lat, p.lng);
  return q.x >= 20 && q.x <= VIEW_W - 20 && q.y >= 20 && q.y <= ROUTE_H - 20;
});

/**
 * Stops in visiting order; neighbours that would cover each other step aside.
 * `gap` and `edge` are for bigger pins than a number (home/HomeItineraries.astro).
 */
export function placeStops(frame, pts, { gap = GAP, edge = EDGE } = {}) {
  const at = pts.map((p) => { const q = project(frame, p.lat, p.lng); return { x: q.x, y: q.y, tx: q.x, ty: q.y }; });
  for (let step = 0; step < 300; step++) {
    let moved = false;
    for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) {
      const a = at[i], b = at[j];
      let vx = b.x - a.x, vy = b.y - a.y, d = Math.hypot(vx, vy);
      if (d >= gap - 0.5) continue;
      if (d < 0.5) { vx = Math.cos(j); vy = Math.sin(j); d = 1; }
      const push = (gap - d) / 2 + 0.3;
      a.x -= (vx / d) * push; a.y -= (vy / d) * push; b.x += (vx / d) * push; b.y += (vy / d) * push;
      moved = true;
    }
    for (const p of at) {
      const x = Math.min(VIEW_W - edge, Math.max(edge, p.x)), y = Math.min(FLOOR, Math.max(edge, p.y));
      if (x !== p.x || y !== p.y) moved = true; // brought back onto the sheet: look at the neighbours again
      p.x = x; p.y = y;
    }
    if (!moved) break;
  }
  return at;
}

/**
 * The line from one stop to the next: a shallow bow, so it cannot be taken for
 * a street, always to the traveller's left.
 */
export function legCurve(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const cx = (a.x + b.x) / 2 + dy * 0.16, cy = (a.y + b.y) / 2 - dx * 0.16;
  const n = (v) => +v.toFixed(1);
  return { d: `M${n(a.x)} ${n(a.y)}Q${n(cx)} ${n(cy)} ${n(b.x)} ${n(b.y)}`, at: (t) => ({ x: n((1 - t) ** 2 * a.x + 2 * t * (1 - t) * cx + t * t * b.x), y: n((1 - t) ** 2 * a.y + 2 * t * (1 - t) * cy + t * t * b.y) }) };
}

const PX = VIEW_W / 310; // a pixel on the smallest map, a 360px phone's

/**
 * How wide "22 min" is drawn there, in map units: the digits as broad as any machine of
 * ours has drawn them. One width for all, a Korean "22분", let "20 min" and "20分钟" lie on
 * the number beside them (Buenos Aires, Brighton and Macau, 2026-12-30).
 */
export const labelWide = (text) => PX * (14 + 13 * [...text].reduce((w, c) => w + (c.charCodeAt(0) > 0x2fff ? 1 : { m: 0.9, i: 0.3, ' ': 0.3 }[c] ?? 0.7), 0));

/**
 * Where each leg's "22 min" goes: on its line, nearest the middle, clear of the
 * numbers and of the labels already placed. Null when there is no such spot —
 * the card under the map says it anyway.
 */
export function labelSpots(curves, pins, texts) {
  const put = [];
  return curves.map((c, i) => {
    if (!c) return null;
    const half = labelWide(texts[i]) / 2 + PX;
    for (const t of [0.5, 0.42, 0.58, 0.34, 0.66]) {
      const p = c.at(t);
      if (pins.every((q) => Math.abs(q.x - p.x) > half + 14 * PX || Math.abs(q.y - p.y) > 80) && put.every((q) => Math.abs(q.x - p.x) > half + q.half || Math.abs(q.y - p.y) > 78)) { put.push({ ...p, half }); return p; }
    }
    return null;
  });
}
