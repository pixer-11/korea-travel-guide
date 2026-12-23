// The map on a city page: which places go on it, which patch of the city it
// shows, and where each pin sits (2026-12-23).
//
// The drawing itself (streets, water, parks) is a small SVG made once by
// scripts/build-city-maps.mjs and kept in public/city-maps/. The pins are NOT in
// that file: they are placed here at build time from the live guides, so a new
// guide, a retired one or a corrected coordinate shows up on the next build with
// nobody touching the map.
//
// Shared by the page, the generator and the tests, so "which cities get a map"
// has one answer.
import { mapPoint } from './china-maps.mjs';

/** Fewer than this inside the frame and the list below already says it all. */
export const MIN_PINS = 5;
/** Share of a city's places the frame must hold; the rest are named by direction. */
export const MIN_SHARE = 0.6;
/**
 * Widest frame, in km. Measured on 2026-12-23 over the 285 cities with five
 * located guides: up to here (Gold Coast, Jeju, Phu Quoc, 35-39 km) a frame
 * still reads as one place with its coast and roads. Those beyond it (Bohol
 * 41 km … Provence 68, Lombok 78) are day trips around a region, and their
 * pins would only say "far apart".
 */
export const MAX_KM = 40;
/** Narrowest frames: 1.8 km, or 1.2 for a quarter whose places sit a street apart. */
export const MIN_KM = [1.8, 1.2];
/** A place this far off is a wrong coordinate or another town, not a direction. */
export const FAR_KM = 80;

/**
 * Separate spots the frame must show. Four places round one square and a fifth
 * 30 km off (Oaxaca, Akhaltsikhe) make a map of two dots and nothing between.
 */
export const MIN_SPOTS = 3;

export const VIEW_W = 1000;
export const VIEW_H = 1100;
const RATIO = VIEW_H / VIEW_W;
const FILL = 0.78; // the pins use the middle 78%, so none sits on the edge

const KM_LAT = 110.574;
const kmLng = (lat) => 111.32 * Math.cos((lat * Math.PI) / 180);
const ORDER = { attraction: 0, trendy: 1, restaurant: 2, 'hidden-gem': 3 };

/** Guides that are a place with a position: no events, no roundups without one. */
export function mapPlaces(posts) {
  return posts
    .filter((p) => p.data.category !== 'event' && !p.data.draft)
    .filter((p) => Number.isFinite(p.data.place?.lat) && Number.isFinite(p.data.place?.lng))
    .map((p) => {
      const g = mapPoint(p.data.country, p.data.place.lat, p.data.place.lng);
      return { id: p.id, category: p.data.category, lat: g.lat, lng: g.lng, post: p };
    });
}

const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];

/**
 * The smallest window that holds enough of the places, widened when a little
 * more room brings in more of them. Null when the city does not earn a map.
 * @returns {{lat:number,lng:number,km:number}|null} centre and width
 */
export function chooseFrame(places) {
  if (places.length < MIN_PINS) return null;
  const lat0 = median(places.map((p) => p.lat));
  const lng0 = median(places.map((p) => p.lng));
  const k = kmLng(lat0);
  const pts = places.map((p) => ({ x: (p.lng - lng0) * k, y: (p.lat - lat0) * KM_LAT }));
  const need = Math.max(MIN_PINS, Math.ceil(pts.length * MIN_SHARE));
  // smallest window for every count from `need` up to all of them
  const best = [];
  for (const a of pts) {
    for (const b of pts) {
      const sizes = pts
        .filter((p) => p.x >= a.x && p.y >= b.y)
        .map((p) => Math.max(p.x - a.x, (p.y - b.y) / RATIO))
        .sort((m, n) => m - n);
      for (let n = need; n <= sizes.length; n++) {
        const w = sizes[n - 1];
        if (!best[n] || w < best[n].w) best[n] = { w, x0: a.x, y0: b.y };
      }
    }
  }
  if (!best[need]) return null;
  let from = need;
  const roomy = Math.max(3 * FILL, best[need].w * 1.5);
  for (let n = need + 1; n <= pts.length; n++) if (best[n] && best[n].w <= roomy) from = n;
  // the first window that shows three separate spots: a compact quarter gets a
  // closer look before a wider one is tried, and then the smaller ones
  const order = [];
  for (let n = from; n <= pts.length; n++) order.push(n);
  for (let n = from - 1; n >= need; n--) order.push(n);
  for (const n of order) {
    const pick = best[n];
    if (!pick) continue;
    // centre on what is inside, not on the window's corner
    const inside = pts.filter((p) => p.x >= pick.x0 - 1e-9 && p.y >= pick.y0 - 1e-9 && p.x <= pick.x0 + pick.w + 1e-9 && p.y <= pick.y0 + pick.w * RATIO + 1e-9);
    const xs = inside.map((p) => p.x);
    const ys = inside.map((p) => p.y);
    const wide = Math.max(Math.max(...xs) - Math.min(...xs), (Math.max(...ys) - Math.min(...ys)) / RATIO) / FILL;
    for (const floor of MIN_KM) {
      const km = Math.max(floor, wide);
      if (km > MAX_KM) continue;
      const spots = [];
      for (const p of inside) if (spots.every((q) => Math.hypot(q.x - p.x, q.y - p.y) >= km / 10)) spots.push(p);
      if (spots.length < MIN_SPOTS) continue;
      return {
        lat: +(lat0 + (Math.max(...ys) + Math.min(...ys)) / 2 / KM_LAT).toFixed(5),
        lng: +(lng0 + (Math.max(...xs) + Math.min(...xs)) / 2 / k).toFixed(5),
        km: +km.toFixed(2),
      };
    }
  }
  return null;
}

/** Position on the 1000 × 1100 drawing (a frame with its own `h` is that tall instead). */
export function project(frame, lat, lng) {
  const u = VIEW_W / frame.km;
  return { x: VIEW_W / 2 + (lng - frame.lng) * kmLng(frame.lat) * u, y: (frame.h ?? VIEW_H) / 2 - (lat - frame.lat) * KM_LAT * u };
}
const inFrame = (q) => q.x >= 0 && q.x <= VIEW_W && q.y >= 0 && q.y <= VIEW_H;

/** Does the drawing we already have still suit today's guides? */
export function frameHolds(frame, places) {
  const n = places.filter((p) => inFrame(project(frame, p.lat, p.lng))).length;
  return n >= MIN_PINS && n >= places.length * MIN_SHARE;
}

const GAP = 80; // pins are 26px on a 340px-wide phone map: 76 units, plus air
const EDGE = 44;
const CREDIT = 125; // the credit line covers the bottom right corner
const FAR_EDGE = 72; // room for the arrow between the pin and the border

/**
 * Numbered pins. `x,y` is where the number is drawn, `tx,ty` the place itself:
 * when neighbours would cover each other they step aside and the page draws a
 * short line back. Places outside the frame wait on its edge with a direction
 * (0 = north, clockwise in eighths) and a distance.
 */
export function placePins(frame, places) {
  const pins = [];
  for (const p of places) {
    const q = project(frame, p.lat, p.lng);
    const dx = (p.lng - frame.lng) * kmLng(frame.lat);
    const dy = (p.lat - frame.lat) * KM_LAT;
    const away = Math.hypot(dx, dy);
    if (inFrame(q)) pins.push({ ...p, tx: q.x, ty: q.y, away });
    else if (away <= FAR_KM) {
      // where the line from the centre leaves the frame
      const s = Math.min((VIEW_W / 2 - FAR_EDGE) / Math.abs(q.x - VIEW_W / 2 || 1e-9), (VIEW_H / 2 - FAR_EDGE) / Math.abs(q.y - VIEW_H / 2 || 1e-9));
      pins.push({ ...p, tx: VIEW_W / 2 + (q.x - VIEW_W / 2) * s, ty: VIEW_H / 2 + (q.y - VIEW_H / 2) * s, away, dir: Math.round(((Math.atan2(dx, dy) * 180) / Math.PI + 360) / 45) % 8 });
    }
  }
  pins.sort((a, b) => Number(a.dir != null) - Number(b.dir != null) || (ORDER[a.category] ?? 9) - (ORDER[b.category] ?? 9) || a.away - b.away || a.id.localeCompare(b.id));
  pins.forEach((p, i) => { p.n = i + 1; p.x = p.tx; p.y = p.ty; });
  for (let step = 0; step < 400; step++) {
    let moved = false;
    for (let i = 0; i < pins.length; i++) {
      for (let j = i + 1; j < pins.length; j++) {
        const a = pins[i];
        const b = pins[j];
        let vx = b.x - a.x;
        let vy = b.y - a.y;
        let d = Math.hypot(vx, vy);
        if (d >= GAP - 0.5) continue;
        if (d < 0.5) { vx = Math.cos(j); vy = Math.sin(j); d = 1; }
        const push = (GAP - d) / 2 + 0.3;
        a.x -= (vx / d) * push; a.y -= (vy / d) * push;
        b.x += (vx / d) * push; b.y += (vy / d) * push;
        moved = true;
      }
    }
    for (const p of pins) {
      const e = p.dir == null ? EDGE : FAR_EDGE;
      const x = Math.min(VIEW_W - e, Math.max(e, p.x));
      const y = Math.min(VIEW_H - (x > 320 ? CREDIT : e), Math.max(e, p.y));
      if (Math.abs(x - p.x) + Math.abs(y - p.y) > 0.5) moved = true; // may now touch a neighbour
      p.x = x; p.y = y;
    }
    if (!moved) break;
  }
  return pins.map((p) => ({ ...p, moved: p.dir == null && Math.hypot(p.x - p.tx, p.y - p.ty) > 22 }));
}

/** Straight-line distance between the two farthest pins inside the frame, km. */
export function spread(pins) {
  const on = pins.filter((p) => p.dir == null);
  let d = 0;
  for (const a of on) for (const b of on) d = Math.max(d, Math.hypot((a.lat - b.lat) * KM_LAT, (a.lng - b.lng) * kmLng(a.lat)));
  return d;
}

/** A round length for the scale bar, about a quarter of the map's width. */
export function scaleBar(frame) {
  const km = [0.2, 0.3, 0.5, 1, 2, 3, 5, 10].filter((k) => k <= frame.km * 0.3).pop() ?? 0.2;
  return { km, pct: (km / frame.km) * 100 };
}
