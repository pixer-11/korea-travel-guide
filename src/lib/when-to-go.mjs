// "Is March a good time for Japan?" answered from data the site already holds:
// the official averages of one city's weather station, public holidays, and the
// venues we have published. Nothing here is generated prose — every claim is a computed
// fact, so these pages can be built unattended without anyone checking them.
//
// The unit of the page is COUNTRY × MONTH rather than city × month, because
// climate normals exist per country at full coverage (17/17) while the venue
// catalogue averages under three guides per city. Building the finer grid would
// mean padding, and padded template pages are what search engines drop first.

// Data comes in as arguments rather than being imported here: Astro resolves a
// JSON import happily, plain Node needs an import attribute, and a module that
// cannot be exercised outside the build is a module nobody tests. These stay
// pure functions over data the caller loads.

import { comesBackHere } from './eventRecurrence.mjs';
import { isWholeYear } from './eventDates.mjs';

export const MONTHS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

export const MONTH_SLUGS = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];

export const monthSlug = (m) => MONTH_SLUGS[m - 1];
export const monthFromSlug = (slug) => MONTH_SLUGS.indexOf(String(slug).toLowerCase()) + 1 || null;

/** Countries with a full 12-month climate record — the rest get no page at all. */
export function eligibleCountries(countryFacts) {
  const all = countryFacts?.countries ?? countryFacts ?? {};
  return Object.entries(all)
    .filter(([, f]) => (f.climate ?? []).length === 12)
    .map(([name]) => name)
    .sort();
}

const rank = (values, target, dir) => {
  // 1 = most extreme in `dir`. Ties share the better rank, which is what a reader
  // means by "the third wettest month".
  const sorted = [...values].sort((a, b) => (dir === 'desc' ? b - a : a - b));
  return sorted.indexOf(target) + 1;
};

// How many months share the top spot. A superlative is only true when it is
// unique: seven UAE months each round to 0mm, so all seven printed "the driest
// month of the year" — a page contradicting itself six times over. 175 pages
// across the site carried one of these.
const tiedAtTop = (values, dir) => {
  const best = dir === 'desc' ? Math.max(...values) : Math.min(...values);
  return values.filter((v) => v === best).length;
};
const ties = (values, v) => values.filter((x) => x === v).length;

/**
 * Everything one country-month page needs. Pure: same inputs, same output.
 * Returns null when the country has no usable climate record.
 */
export function whenToGo(country, month, { countryFacts, events = [], posts = [], now = Date.now() } = {}) {
  const facts = (countryFacts?.countries ?? countryFacts ?? {})[country];
  const climate = facts?.climate ?? [];
  if (climate.length !== 12) return null;

  const here = climate.find((c) => c.m === month);
  if (!here) return null;

  const highs = climate.map((c) => c.hi);
  const rains = climate.map((c) => c.rain);
  const yearRain = rains.reduce((a, b) => a + b, 0);

  // Holidays of the COMING instance of this month only: this year's if the month
  // has not ended yet, otherwise next year's — and within the current month, the
  // days still ahead. One page, one year, the one a reader can still plan for.
  // Until 2026-10-05 this kept every year the dataset covers and de-duplicated by
  // name, keeping the first: Korea's February page printed the 2026 Seollal
  // (already past) beside the 2027 substitute holiday, with no year shown, and
  // 143 of 190 holiday pages listed at least one date already gone. Movable
  // holidays (lunar, Islamic, Easter) were simply wrong for the next trip.
  // The dataset is this year + next, refreshed monthly, so the coming instance
  // of every month is always inside it.
  // The current month whose holidays are all behind us (Germany's October on the
  // 5th, after Unity Day) moves to next year's October rather than showing none.
  const today = new Date(now);
  const todayIso = today.toISOString().slice(0, 10);
  const thisMonth = today.getUTCMonth() + 1;
  const inMonth = (y) => {
    const prefix = `${y}-${String(month).padStart(2, '0')}-`;
    const seen = new Set();
    return (facts.holidays ?? [])
      .filter((h) => h.date.startsWith(prefix) && h.date >= todayIso)
      .sort((a, b) => a.date.localeCompare(b.date))
      .filter((h) => (seen.has(h.name) ? false : (seen.add(h.name), true)));
  };
  const y0 = today.getUTCFullYear();
  let holidays = inMonth(month >= thisMonth ? y0 : y0 + 1);
  if (!holidays.length && month === thisMonth) holidays = inMonth(y0 + 1);

  // Event POSTS for this country+month — the site's best-performing page class
  // (2026-08 audit: best impressions/page and clicks/page), linked from its
  // most efficient tool class. Ended one-off events are noindexed by the post
  // template, so linking them would point crawlers at pages we told them to
  // ignore — only future one-offs and recurring events qualify. A week of
  // grace keeps a just-finished event linked while its tense repair lands.
  // An event belongs to every month it is on, not only the one it opens in:
  // London's Van Eyck show runs from November to April and January's page did
  // not know it (2026-12-24).
  const y = month >= thisMonth ? y0 : y0 + 1;
  const from = Date.UTC(y, month - 1, 1), next = Date.UTC(y, month, 1);
  const todayMs = Date.parse(todayIso);
  const inRun = (s, e) => {
    const a = new Date(s), b = new Date(e);
    const span = (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth();
    return (month - 1 - a.getUTCMonth() + 12) % 12 <= span;
  };
  const eventPosts = posts
    .filter((p) => p.data.category === 'event' && !p.data.draft)
    .filter((p) => (p.data.country ?? 'South Korea') === country)
    .filter((p) => {
      const s = new Date(p.data.eventStartDate).getTime();
      if (!Number.isFinite(s) || isWholeYear(s, p.data.eventEndDate)) return false; // only its year is known
      const e = Math.max(s, new Date(p.data.eventEndDate ?? p.data.eventStartDate).getTime() || s);
      const opens = new Date(s).getUTCMonth() + 1 === month;
      if (e >= todayMs && (opens ? s >= from : s < next && e >= from)) return true;
      if (opens && s >= now - 7 * 86400e3) return true;
      return comesBackHere(p.data) && inRun(s, e);
    })
    .sort((a, b) => {
      const ta = a.data.eventStartDate instanceof Date ? a.data.eventStartDate.getTime() : Date.parse(a.data.eventStartDate);
      const tb = b.data.eventStartDate instanceof Date ? b.data.eventStartDate.getTime() : Date.parse(b.data.eventStartDate);
      return ta - tb;
    });

  const monthEvents = (Array.isArray(events) ? events : events?.events ?? [])
    .filter((e) => e.country === country && (e.months ?? []).includes(month));

  // Venues we can actually show for this country, best-rated first. Quiet-hours
  // venues lead: they are the thing no other travel site can print.
  const countryPosts = posts.filter((p) => (p.data.country ?? 'South Korea') === country);
  const withCrowd = countryPosts.filter((p) => p.data.place?.busyness);
  const score = (p) =>
    (p.data.place?.rating ?? 0) * Math.log10((p.data.place?.userRatingsTotal ?? 0) + 10);

  return {
    country,
    month,
    hi: here.hi,
    lo: here.lo,
    rain: here.rain,
    // Where this month sits in the year — the comparison a traveller is making.
    heatRank: rank(highs, here.hi, 'desc'),
    coolRank: rank(highs, here.hi, 'asc'),
    rainRank: rank(rains, here.rain, 'desc'),
    dryRank: rank(rains, here.rain, 'asc'),
    driest: rank(rains, here.rain, 'asc') === 1 && tiedAtTop(rains, 'asc') === 1,
    coolest: rank(highs, here.hi, 'asc') === 1 && tiedAtTop(highs, 'asc') === 1,
    hottest: rank(highs, here.hi, 'desc') === 1 && tiedAtTop(highs, 'desc') === 1,
    wettest: rank(rains, here.rain, 'desc') === 1 && tiedAtTop(rains, 'desc') === 1,
    heatTies: ties(highs, here.hi),
    rainTies: ties(rains, here.rain),
    // Singapore's highs span one degree and New York's rain is much the same all
    // year: there a rank says nothing (yearPlace).
    heatFlat: Math.max(...highs) - Math.min(...highs) <= 3,
    rainEven: Math.min(...rains) > 0 && Math.max(...rains) <= 1.85 * Math.min(...rains),
    // Share of the year's rain that falls this month, rounded — a monsoon month
    // is obvious in this number in a way that millimetres alone are not.
    rainShare: yearRain ? Math.round((here.rain / yearRain) * 100) : 0,
    climate,
    // Named on the page so the provenance line is checkable.
    climateCity: facts.climateCity ?? null,
    climateSource: facts.climateSource ?? null,
    climatePeriod: facts.climatePeriod ?? null,
    holidays,
    events: monthEvents,
    eventPosts,
    topVenues: [...countryPosts].sort((a, b) => score(b) - score(a)).slice(0, 8),
    quietVenues: [...withCrowd].sort((a, b) => score(b) - score(a)).slice(0, 6),
    venueCount: countryPosts.length,
  };
}


/**
 * The month's place in its year, as the string to say it with and the rank inside.
 * "The 11th warmest month" is arithmetic, and five Thai months cannot all be "the
 * second-coolest". People name the top three from the nearer end, call the next few
 * warmer or cooler than most, and say so when the year hardly changes. The rank is 2 or 3.
 */
export function yearPlace(d) {
  const place = (up, down, tied, [top, topTie, nth, above, mid, below, nthLow, lowTie, low]) => {
    const r = Math.min(up, down), high = up < down;
    if (r === 1 && tied === 1) return [high ? top : low];
    if (tied === 1 && r <= 3) return [high ? nth : nthLow, r];
    if (r <= 3 && r + tied <= 5) return [high ? topTie : lowTie];
    // Of the other eleven months, more than half on one side of it.
    return down - 1 >= 6 ? [above] : up - 1 >= 6 ? [below] : [mid];
  };
  const heat = d.heatFlat ? ['wtg.heatFlat'] : place(d.heatRank, d.coolRank, d.heatTies,
    ['wtg.hottest', 'wtg.hotTie', 'wtg.heatRank', 'wtg.warmer', 'wtg.heatMid', 'wtg.cooler', 'wtg.coolRank', 'wtg.coolTie', 'wtg.coolest']);
  const rain = d.rain < 10 ? [d.lo < 0 ? 'wtg.noRainSnow' : 'wtg.noRain'] : d.rainEven ? ['wtg.rainEven'] : place(d.rainRank, d.dryRank, d.rainTies,
    ['wtg.wettest', 'wtg.wetTie', 'wtg.rainRank', 'wtg.wetter', 'wtg.rainMid', 'wtg.drier', 'wtg.dryRank', 'wtg.dryTie', 'wtg.driest']);
  return { heat, rain };
}

/**
 * How one country's twelve months compare TO EACH OTHER.
 *
 * Deliberately relative, and the page says so. The first attempt scored months
 * against an absolute comfort band (18-28C, low rain) and fell over in the
 * tropics: Bangkok and Siem Reap sit above 32C every month of the year, so the
 * dry season everyone actually travels in came back "avoid" along with the
 * monsoon. Ranking each month inside its own country fixes that and holds in
 * every climate — Seoul's April and Bangkok's December both come out at the
 * mild, dry end of their own year, which is the question a reader is asking.
 *
 * Checked against the twenty countries we publish: Cambodia/Thailand/Vietnam
 * peak Nov-Feb, Hong Kong and Taiwan avoid Jun-Sep, Korea peaks Apr-May and
 * Oct. Those are the real seasons.
 *
 * Rain carries slightly more weight than temperature: a wet month is felt every
 * day of a trip, a warm one is planned around.
 *
 * Three absolute guards on top of the ranking, the first two added 2026-10-05 after the desert
 * countries came out backwards. Dubai's whole year spans 1-25mm of rain, yet
 * stretched to 0..1 that 24mm decided the answer, and September (38C, 1mm) was
 * ranked the UAE's third easiest month while the city's real season, Nov-Mar,
 * sat behind it; Uzbekistan listed August at 37C.
 *   - Rain carries its full weight only where the wettest and driest months
 *     differ by RAIN_FULL_MM. Less than that and the difference goes to
 *     temperature. The first guard was a floor of 40mm, enough for Dubai and not
 *     for New York: 81 to 117mm a month, and October came out no better than
 *     January. In the same way temperature needs a spread of TEMP_FULL_C before
 *     it counts in full: in Singapore 31C against 32C is not a season. Held
 *     against the months 57 cities are known for, the order is right for 91% of
 *     pairs instead of 84%, and no monsoon city moved (2026-12-24).
 *   - Each degree of average high above HEAT_LIMIT adds HEAT_PER_DEGREE no
 *     matter how the month ranks, so a 38C month is never "easy" just because
 *     its neighbours are 40C. This also marks the tropical hot season (Bangkok
 *     and Saigon at 37-38C in Mar-Apr) as harsh, which is the honest answer;
 *     their Nov-Feb dry season, at 30-33C, is barely touched.
 *   - The same for cold and for sheer rain (2026-12-24). Harbin's dry March came
 *     out easy at 2C, and Alishan's September at 403mm because August has 813.
 *     A high under COLD_LIMIT and rain past WET_LIMIT_MM now count against a
 *     month wherever it ranks. Against the 57 cities: 92% of pairs in order.
 *
 * NOT a claim about a whole country. The climate record is one city's (the United
 * States is New York), so anything rendering this must name that city beside it.
 */
const RAIN_FULL_MM = 150; // mm between the wettest and driest month
const TEMP_FULL_C = 6; // C between the months nearest to and furthest from 22C
const HEAT_LIMIT = 32; // C, average daily high
const HEAT_PER_DEGREE = 0.08;
const COLD_LIMIT = 12; // C, average daily high
const COLD_PER_DEGREE = 0.03;
const WET_LIMIT_MM = 200; // mm in one month
const WET_PER_MM = 0.002;

export function monthComfort(climate) {
  if (!Array.isArray(climate) || climate.length !== 12) return null;
  const rains = climate.map((c) => c.rain);
  const his = climate.map((c) => c.hi);
  const yearRain = rains.reduce((a, b) => a + b, 0) || 1;
  // Distance from 22C, the middle of what most people walk around in happily.
  const dist = his.map((h) => Math.abs(h - 22));
  const spread = (arr) => Math.max(...arr) - Math.min(...arr);
  const place = (arr, v) => (spread(arr) ? (v - Math.min(...arr)) / spread(arr) : 0);
  const rainWeight = 0.55 * Math.min(1, spread(rains) / RAIN_FULL_MM);
  const heatWeight = (1 - rainWeight) * Math.min(1, spread(dist) / TEMP_FULL_C);
  const extreme = (c) => Math.max(0, c.hi - HEAT_LIMIT) * HEAT_PER_DEGREE
    + Math.max(0, COLD_LIMIT - c.hi) * COLD_PER_DEGREE
    + Math.max(0, c.rain - WET_LIMIT_MM) * WET_PER_MM;
  const months = climate.map((c, i) => {
    // Capped at 1: pages draw bar heights from 1 - score.
    const score = Math.min(1, rainWeight * place(rains, c.rain) + heatWeight * place(dist, dist[i]) + extreme(c));
    return {
      m: c.m,
      hi: c.hi,
      lo: c.lo,
      rain: c.rain,
      share: Math.round((c.rain / yearRain) * 100),
      score,
    };
  });
  // Every year has a best month, and the ones a hair behind it are as good: rain
  // spread over Tokyo's year left it without one good month, April and May
  // included. Not where even the best month is too hot, cold or wet (2026-12-24).
  const best = months.reduce((a, b) => (b.score < a.score ? b : a));
  const good = extreme(best) > 0 ? 0.28 : Math.max(0.28, best.score + 0.06);
  // Four bands because that is as fine as this evidence gets.
  return months.map((x) => ({ ...x, band: x.score <= good ? 'good' : x.score <= 0.5 ? 'fine' : x.score <= 0.72 ? 'fair' : 'harsh' }));
}

/**
 * The easiest months as runs, across New Year where they join: [1,2,3,11,12] is
 * one run from November to March. [[start, end], …]
 */
export function monthRuns(months) {
  const has = new Set(months);
  if (has.size === 12) return [[1, 12]];
  return MONTHS.filter((m) => has.has(m) && !has.has(m === 1 ? 12 : m - 1)).map((start) => {
    let end = start;
    while (has.has((end % 12) + 1)) end = (end % 12) + 1;
    return [start, end];
  });
}

/** The mildest, driest month of that country's own year, or null. */
export function bestMonth(climate) {
  const c = monthComfort(climate);
  if (!c) return null;
  return [...c].sort((a, b) => a.score - b.score)[0];
}
