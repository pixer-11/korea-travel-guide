// The writer's guidance for an event guide — one string for every path that
// writes one: discovery (discover-events.mjs) and the re-check that rewrites a
// guide whose date moved (recheck-upcoming-events.mjs). Two copies had begun
// to drift on 12-01 within hours.
//
// 2026-10-06: this used to ask for the standing instruction "Confirm timing and
// tickets on the official site" — the sentence the ended-event ADVICE check
// flags, so 162 of 166 upcoming guides were due a rewrite the day they ended.
// Say where the facts live, as a fact. 12-01: name the venue and the official
// site when the facts carry them (they reached only the frontmatter before).
// 2026-12-28: what gets a reader turned away at the door (a photo of a passport
// instead of the passport, race kits not handed out on the day) is said when it
// was read on the organiser's page, and never made up.
// 2026-12-31: four of that morning's 41 guides said how sales stood, and two were wrong
// (a night on sale that was sold out, a "sold out" the promoter's page did not bear out).
export const EVENT_GUIDANCE = 'Time-sensitive event discovered via web search. Use the given facts and state the date as announced. The page stays online after the event, so every sentence must still be true the day after it ends: say where dates, venue and tickets are published as a FACT ("The organiser publishes the dates and ticket links on its official site"), naming the organiser or ticketing platform when the facts name it — when facts.venue is given, name that venue in the venue section; when facts.gettingThere is given, the way there comes from it and nothing is added; without it, name the district and leave out exits, compass directions, line colours and minutes on foot; when facts.entryRules is given, one short paragraph gives those rules as the ones the organiser sets, each with its day and time ("Race kits were set to be handed out on January 16 only", "The organiser asks for original photo ID in the name on the ticket"), and nothing is added; without it, state no rule about ID, bags, closing doors or kit collection; when facts.officialTicketPage or facts.officialSite is given, say tickets and the schedule are published there, naming the site by its domain (e.g. "chinaopen.com"), never a price — and give practical tips as what attendees usually do ("Fans typically arrive an hour before doors"), never as an instruction to the reader. NEVER write "confirm/check/verify ... before", "book ahead", "arrive early", "closer to the date/event", "will be announced/confirmed", "have not been confirmed yet", "tickets go on sale", "lineup has yet to", or "once released". Say nothing about whether tickets or places are sold out, still available or going fast: that changes from day to day, and the ticket page shows it. Do not invent lineup, prices, or times.';
