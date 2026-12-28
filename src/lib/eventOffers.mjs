// ─────────────────────────────────────────────────────────────
//  What may be stored as an Event's offer and performer.
//
//  Two callers need the identical rule and must not drift apart: the
//  discovery search that writes new event posts (scripts/discover-events.mjs)
//  and the backfill that fills in the older ones
//  (scripts/backfill-event-offers.mjs). The organizer field learned this the
//  hard way — its rule lived in two prompts and only one of them said "never
//  guess" — so the judgement lives here, once, with tests.
//
//  The governing principle is the same one that removed our fake organizers
//  on 2026-08-07: an absent optional property is worth strictly more than a
//  wrong one. Everything below is a reason to store NOTHING.
// ─────────────────────────────────────────────────────────────

// Whole names only: "aviatorsports.com" is not viator, and "biletix.com" is not x.com.
const named = (list) => new RegExp(`(?<![a-z0-9])(?:${list})(?![a-z0-9])`, 'i');

// Secondary-market sellers. Not the event's own offer, and half of them are
// dead links or scalper listings a year later. "We buy it for you" services for
// Japanese shows are the same thing with better manners: the ATEEZ Tokyo guide
// called one of them the official sales route in five languages (2026-12-24).
const RESELLER = named('viagogo|stubhub|seatgeek|vividseats|ticketswap|gigsberg|tickpick|ticombo|hellotickets|askjapantickets|japanconcerttickets|theticketmerchant');
// Aggregators, guides and listings — someone else's sales funnel, not the
// organiser's. (Our own affiliate partners included: an offer must point at
// the event, not at us.)
// A race or concert calendar lists the event; it does not sell it.
const LISTING = named('tripadvisor|klook|getyourguide|viator|wikipedia|wikidata|wanderatlasguides\\.com|runningcalendar|bandsintown|songkick|allevents\\.in|10times\\.com|worldsmarathons|ahotu|raceraves|asiaruncalendar|kpopofficial|klconcert|ensei-go|tokyocheapo');
// A profile is not a ticket page. For an organiser it can be all the web presence
// there is, but a button that says "official site" should not open one.
const SOCIAL = named('facebook\\.com|instagram\\.com|tiktok\\.com|twitter\\.com|x\\.com|weibo\\.com|linktr\\.ee|youtube\\.com|youtu\\.be|linkedin\\.com|threads\\.(?:net|com)|vk\\.com');

/**
 * The organiser's own page, or null: never a reseller, a calendar, an
 * encyclopedia or a social profile. http is allowed, since plenty of town halls
 * and athletics clubs still have nothing else.
 */
export function officialPage(raw) {
  const url = typeof raw === 'string' ? raw.trim() : '';
  if (!/^https?:\/\/[^\s"'<>]+$/.test(url)) return null;
  // The site by its host: "?utm_source=instagram.com" is still the festival's own page.
  // A reseller anywhere in the address is one, a tracking link in front of it included.
  const host = url.split('/')[2].toLowerCase();
  return RESELLER.test(url) || LISTING.test(host) || SOCIAL.test(host) ? null : url;
}

/**
 * The stored `eventOffers` object, or null when nothing is verifiable.
 * @param {{url?: unknown, free?: unknown, currency?: unknown}} raw
 */
export function normalizeOffer(raw = {}) {
  /** @type {{url?: string, free?: boolean, currency?: string}} */
  const out = {};
  const url = typeof raw.url === 'string' ? raw.url.trim() : '';
  // https only: an http ticket page in 2026 is either dead or not the official one.
  if (url.startsWith('https://') && officialPage(url)) {
    out.url = url;
  }
  if (raw.free === true) {
    const cur = typeof raw.currency === 'string' ? raw.currency.trim().toUpperCase() : '';
    // schema.org needs a currency alongside price 0. Without one, "free"
    // cannot be stated in structured data at all — so it is not stated.
    if (/^[A-Z]{3}$/.test(cur)) { out.free = true; out.currency = cur; }
  }
  return out.url || out.free ? out : null;
}

/**
 * The stored `eventPerformer`, or null.
 * Only a named act performing as itself. A festival line-up is never stored:
 * the line-up changes every edition while the page stays up, so saving one
 * turns a true fact into a false one with no edit at all.
 * @param {{name?: unknown, kind?: unknown}} raw
 */
export function normalizePerformer(raw = {}) {
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  const kind = raw.kind === 'person' || raw.kind === 'group' ? raw.kind : null;
  if (!name || !kind) return null;
  if (name.length > 80) return null;
  // Words that mean the model described a line-up instead of naming an act.
  if (/various|multiple|line-?up|artists|and more|tba|tbd|unknown/i.test(name)) return null;
  return { name, kind };
}
