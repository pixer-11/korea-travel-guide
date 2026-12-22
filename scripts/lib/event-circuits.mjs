// International competition circuits — a discovery lane of its own (2026-12-01).
//
// Bing, 08-28..11-27, clicks per live event guide by host country: China 12.5,
// United States 2.7, every other country 1.9 or less; the site-wide event
// average is 1.0 and a place guide 0.24. Inside China it is not "China" that
// earns but six international tournaments and an expo — China Open tennis 100
// clicks, BWF World Tour Finals 80, International Championship snooker 73, CIIE
// 60, Shanghai Masters 29, Xi'an Grand Prix snooker 17 — almost all read in
// Chinese. The same readers found the same kind of event abroad: LoL Worlds in
// New York 96, the Arc in Paris 52, the Asian Table Tennis Championships in
// Tashkent 33, WTT Frankfurt 11. Concerts and city marathons in China, by
// contrast, earned close to nothing.
//
// The per-country search finds these only by luck: it asks for "events in
// <country>", eight at most, of every kind. China's list came back as Hong Kong
// K-pop dates three runs in a row (11-22, 11-25, 11-29: zero China guides), and
// the UK, Australia and Germany — home of the snooker Masters, the All England,
// the Australian Open — earn 0.1-0.7 a guide because their lists hold festivals.
// This lane asks for the circuits by name, across every active country, and
// routes each find to the country it is held in. Its guides are counted apart
// from the per-country cap, so they add to a country's events instead of
// displacing them; every candidate still passes the same verification and
// gates (lib/event-verify, planDiscovered).

export const CIRCUITS = [
  'BWF World Tour badminton (Super 300 and above, World Tour Finals) and BWF championships',
  'WTT table tennis (Champions, Star Contender, Contender, Smash, Finals) and ITTF/Asian championships',
  'World Snooker Tour ranking and invitational events',
  'ATP and WTA tennis tournaments, including the Grand Slams',
  'ISU figure skating (Grand Prix, Four Continents, World Championships)',
  'Formula 1 and MotoGP grands prix',
  'World Athletics Diamond League and World Indoor Tour meetings',
  'FIVB volleyball (Nations League, World Championships)',
  'international esports tournaments (League of Legends, Valorant, Dota 2, Counter-Strike, Honor of Kings, PUBG Mobile)',
  'FIDE chess events (Candidates, Grand Swiss, Grand Prix, World Championship)',
  'World Aquatics diving and swimming World Cup stops',
];

// How many candidates the circuit search may return, and how many guides it
// may add in one run. Eight a run, two runs a week: about 70 guides a month at
// ~$0.2 each to discover and write (claude-cost ledger, 11-19..11-30: $7 for
// ~38 guides) before translation.
export const MAX_CIRCUIT_CANDIDATES = 14;
export const CIRCUIT_VERIFY_SPARE = 3;

// Territories with a search of their own. "Events in China" was answered with
// Hong Kong and Macau dates; each is filed under its own country later, so the
// China slot was spent on guides China never got.
const SEARCHED_APART = {
  China: ['Hong Kong', 'Macau', 'Taiwan'],
};

/** The active countries a country's own event search should leave out. */
export function searchedApart(country, activeNames) {
  const active = new Set(activeNames);
  return (SEARCHED_APART[country] || []).filter((c) => active.has(c));
}

/** The sentence that keeps a country's search inside its own borders, or ''. */
export function apartSentence(country, activeNames) {
  const apart = searchedApart(country, activeNames);
  return apart.length
    ? `Only events held in ${country} itself: ${apart.join(', ')} ${apart.length > 1 ? 'are' : 'is'} searched separately, so leave out anything held there. `
    : '';
}

/** The opening of the circuit search; the caller appends the shared rules and item shape. */
export function circuitLead(activeNames) {
  return (
    `Search the web for upcoming international competitions in these circuits: ${CIRCUITS.join('; ')}. ` +
    `Only competitions held in one of these countries: ${activeNames.join(', ')}. ` +
    `Look across the whole list of circuits, not only the most famous one, and prefer competitions with a large following in China, Japan, Korea, Taiwan and Hong Kong. ` +
    `"country" must be the country it is held in, spelled exactly as in that list. `
  );
}

/**
 * Big competitions whose dates an organiser has already published
 * (data/circuit-calendar.json), as candidates once they start inside the search
 * window. The search finds them only if it happens to think of them: on
 * 2026-12-22 the All England, WTT Champions Chongqing and VALORANT Masters
 * Seoul were inside the twelve weeks and had no guide, while a guide to such an
 * event reached Bing's first five for most Chinese queries. They pass the same
 * verification and duplicate checks as any find and share the circuit cap.
 */
export function calendarCandidates(calendar, today, weeks = 12) {
  const limit = new Date(Date.parse(today) + weeks * 7 * 864e5).toISOString().slice(0, 10);
  return (Array.isArray(calendar) ? calendar : [])
    .filter((e) => e?.startDate > today && e.startDate <= limit)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    // `source` is where the dates were read, often a news page: it stays here.
    // Handed on as the official site, the guide sends readers there for tickets.
    .map(({ source, officialSite, ...e }) => ({
      ...e, category: 'event', recurring: e.recurring === true, ...(officialSite && { organizerUrl: officialSite }),
      date: e.startDate === e.endDate ? e.startDate : `${e.startDate} to ${e.endDate}`,
    }));
}

/**
 * Circuit finds into the per-country lists, ahead of that country's own finds
 * (they are the better bet) and marked so the caps count them apart. A find
 * whose country is not an active one is dropped and logged.
 */
export function routeCircuits(items, lists, log = () => {}) {
  let routed = 0;
  for (const raw of Array.isArray(items) ? items : []) {
    const country = String(raw?.country || '').trim();
    const list = lists.get(country);
    if (!list) { log(`   circuit "${raw?.name ?? '?'}": ${country || 'no country'} is not an active country — skipped`); continue; }
    const item = { ...raw, circuit: true };
    delete item.country;
    list.splice(list.filter((x) => x?.circuit).length, 0, item);
    routed++;
  }
  return routed;
}
