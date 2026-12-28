// BestTime.app foot-traffic client — the legal alternative to Google Popular
// Times (Places API New does NOT expose busy/popular times). We fetch a venue's
// weekly foot-traffic forecast ONCE at build time and cache the honest, real
// quiet/busy hours into post frontmatter. We NEVER invent this data: if BestTime
// has no forecast for a venue, we store nothing and the post shows nothing.
//
// Docs: https://documentation.besttime.app/  ·  ToS allows displaying the data
// in a functional UI (our visit-tips box); only reselling raw data is barred.
const PRIVATE_KEY = process.env.BESTTIME_API_KEY; // pri_… (create+read). Keep server-side.
const NEW_FORECAST = 'https://besttime.app/api/v1/forecasts';

// Compress a sorted hour list into human ranges: [8,9,10] → "8–11 AM",
// [22,23] → "10 PM–12 AM". Hours are 24h clock (0–23); a run [a..b] means the
// venue is quiet/busy from a:00 up to (b+1):00.
function fmtHour(h) {
  const hh = ((h % 24) + 24) % 24;
  const ampm = hh < 12 ? 'AM' : 'PM';
  const twelve = hh % 12 === 0 ? 12 : hh % 12;
  return { twelve, ampm };
}
export function formatHourRanges(hours) {
  const xs = [...new Set(hours)].filter((h) => Number.isInteger(h)).sort((a, b) => a - b);
  if (!xs.length) return null;
  const runs = [];
  let start = xs[0], prev = xs[0];
  for (let i = 1; i < xs.length; i++) {
    if (xs[i] === prev + 1) { prev = xs[i]; continue; }
    runs.push([start, prev]); start = xs[i]; prev = xs[i];
  }
  runs.push([start, prev]);
  return runs
    .map(([a, b]) => {
      const s = fmtHour(a), e = fmtHour(b + 1); // end is exclusive → +1 hour
      // Same meridiem → print it once: "8–11 AM"; else "10 PM–1 AM".
      if (s.ampm === e.ampm) return `${s.twelve}–${e.twelve} ${e.ampm}`;
      return `${s.twelve} ${s.ampm}–${e.twelve} ${e.ampm}`;
    })
    .join(', ');
}

// Only advise hours a traveller would actually visit (7 AM–10 PM). Some 24h-open
// outdoor venues (folk villages, parks) report the dead-of-night as "quiet",
// which is useless/misleading as visit advice — filter those out.
const VISIT_HOURS = new Set([7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22]);
const inVisitWindow = (hrs) => (hrs || []).filter((h) => VISIT_HOURS.has(h));

// Merge the per-day quiet/busy hours BestTime returns into a weekday (Mon–Fri)
// and weekend (Sat–Sun) view — what a traveller actually plans around. We take
// the hours that are quiet/busy on a MAJORITY of days in each group, so a single
// odd day doesn't distort the advice. day_int: 0=Mon … 6=Sun.
function majorityHours(days, pick) {
  const count = new Map();
  for (const d of days) for (const h of inVisitWindow(pick(d))) count.set(h, (count.get(h) || 0) + 1);
  const need = Math.ceil(days.length / 2);
  return [...count.entries()].filter(([, c]) => c >= need).map(([h]) => h).sort((a, b) => a - b);
}

/**
 * Fetch + normalize a venue's weekly foot-traffic forecast.
 * Returns { weekdayQuiet, weekdayBusy, weekendQuiet, weekendBusy, venueId } as
 * hour arrays (24h clock), or null if there's no usable forecast (no key, no
 * data, API error, or venue-not-found — all non-fatal, publishing never blocks).
 */
// Every failure used to return the same bare null: no key, exhausted credits, a
// dead key, a network blip and "this venue genuinely has no forecast" were
// indistinguishable. That is exactly how the missing API key went unnoticed for
// days while every published post quietly lost its busy-times data. The reasons
// are now counted apart so the publish run can say which one happened — the
// difference between "these venues have no data" and "we are locked out" is the
// difference between doing nothing and topping up an account.
const diag = { noKey: 0, noAddress: 0, noData: 0, otherPlace: 0, quota: 0, authFailed: 0, apiError: 0, network: 0, ok: 0 };

/** Counts since process start, for the publish summary. */
export function busynessDiagnostics() {
  return { ...diag };
}

/**
 * The counts in one line, whether we were locked out, and whether nobody answered at all.
 * publish.yml reads the line in the log and tells the owner why, so the words for each
 * cause are fixed here once.
 */
export function busynessReport(bd = diag) {
  const asked = Object.values(bd).reduce((a, b) => a + b, 0);
  const silent = bd.apiError + bd.network;
  const line = `${bd.ok} with data, ${bd.noData + bd.noAddress} none listed` +
    (bd.otherPlace ? `, ${bd.otherPlace} answered for another place` : '') +
    (bd.noKey ? `, ${bd.noKey} SKIPPED — BESTTIME_API_KEY not set` : '') +
    (bd.quota ? `, ${bd.quota} BLOCKED — BestTime credits exhausted or rate-limited` : '') +
    (bd.authFailed ? `, ${bd.authFailed} BLOCKED — BestTime key rejected` : '') +
    (silent ? `, ${silent} API/network errors` : '');
  // One failed call is a hiccup; nothing but failures is the service being away.
  return { asked, line, lockedOut: bd.noKey + bd.quota + bd.authFailed > 0, away: silent >= 3 && silent === asked };
}

// Why the last question brought nothing: one of the names in `diag`, or null after a forecast.
let missed = null;
export const lastMiss = () => missed;
const miss = (kind) => { diag[kind]++; missed = kind; return null; };

/** The answer is about the place, and asking again tomorrow would bring the same one. */
export const isAnswer = (kind) => kind === 'noData' || kind === 'otherPlace';

/**
 * What a reply without a forecast says. "Venue found, but could not forecast this venue" and
 * "Could not find venue" come as HTTP 404, so by the status alone every such answer was filed
 * as a failure of the service: 406 against 1 in three months of publish logs. Five days in
 * October when it really did not answer looked like any other day (found 2026-12-28).
 */
export function missKind(status, body) {
  const said = typeof body?.message === 'string' ? body.message : '';
  // First, so that "not enough credits" never closes the question for a place.
  if (status === 402 || status === 429 || /credit|quota|subscription|payment|(?:rate|request|plan)[ -]?limit|limit (?:reached|exceeded)/i.test(said)) return 'quota';
  if (/could not (?:forecast|find)/i.test(said)) return 'noData';
  if (status === 401 || status === 403 || /api[ _-]?key/i.test(said)) return 'authFailed';
  return 'apiError';
}

const words = (s) => String(s ?? '').normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/**
 * Is the forecast our place's? BestTime looks the name and the address up on its own map: a
 * café in Andong came back as the museum next door, and a café in Mumbai as its old address
 * a kilometre away (2026-12-28, 5 of 222). The two sides share Google's place id; where one
 * has none, the names have to agree on the spot itself.
 * @param {{id?: string, name?: string, lat?: number, lng?: number} | undefined} place
 */
export function isSameVenue(place, info) {
  if (!place || !info) return true; // nothing to hold it against
  const known = [place.lat, place.lng, info.venue_lat, info.venue_lon].every((n) => typeof n === 'number');
  const metres = known
    ? Math.hypot((info.venue_lat - place.lat) * 111_320, (info.venue_lon - place.lng) * 111_320 * Math.cos((place.lat * Math.PI) / 180))
    : null;
  if (place.id && info.place_id) return place.id === info.place_id && (metres === null || metres <= 300);
  const [ours, theirs] = [words(place.name), words(info.venue_name)];
  const shared = ours.filter((w) => theirs.includes(w)).length;
  return metres !== null && metres <= 200 && shared > 0 && shared >= Math.min(2, ours.length, theirs.length);
}

/** @param {object} [place] ours, to hold the answer against (isSameVenue) */
export async function fetchBusyness(venueName, venueAddress, place) {
  missed = null;
  if (!PRIVATE_KEY) return miss('noKey');
  if (!venueName || !venueAddress) return miss('noAddress');
  const url =
    `${NEW_FORECAST}?api_key_private=${encodeURIComponent(PRIVATE_KEY)}` +
    `&venue_name=${encodeURIComponent(venueName)}` +
    `&venue_address=${encodeURIComponent(venueAddress)}`;
  let res;
  try {
    res = await fetch(url, { method: 'POST' });
  } catch { return miss('network'); }
  const data = await res.json().catch(() => null);
  // Out of credits or a rejected key means no venue will get data today, which is worth
  // saying out loud (missKind).
  if (!res.ok || !data || (data.status && data.status !== 'OK')) return miss(missKind(res.status, data));
  const out = forecastHours(data);
  if (!out) return miss('noData');
  if (!isSameVenue(place, data.venue_info)) return miss('otherPlace');
  diag.ok++;
  return out;
}

/** BestTime's reply { status:"OK", analysis:[...7 days], venue_info:{venue_id} } as our four hour lists, or null. */
export function forecastHours(data) {
  const analysis = data?.analysis;
  if (!Array.isArray(analysis) || analysis.length === 0) return null;

  const byDay = (n) => analysis.find((a) => a?.day_info?.day_int === n);
  const weekdays = [0, 1, 2, 3, 4].map(byDay).filter(Boolean);
  const weekend = [5, 6].map(byDay).filter(Boolean);
  if (!weekdays.length && !weekend.length) return null;

  const quiet = (d) => d?.quiet_hours;
  const busy = (d) => d?.busy_hours;

  const out = {
    weekdayQuiet: majorityHours(weekdays, quiet),
    weekdayBusy: majorityHours(weekdays, busy),
    weekendQuiet: majorityHours(weekend, quiet),
    weekendBusy: majorityHours(weekend, busy),
    venueId: data.venue_info?.venue_id || null,
  };
  // Nothing usable → treat as no data (don't write an empty box).
  if (!out.weekdayQuiet.length && !out.weekdayBusy.length &&
      !out.weekendQuiet.length && !out.weekendBusy.length) return null;
  return out;
}
