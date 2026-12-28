// A second, per-event look before a guide is written (2026-12-01).
//
// Discovery asks one search for up to eight events in a whole country, and the
// dates, venue and city come from whatever snippets that search happened to
// read. Nothing checked them one by one. A sample of the guides published
// 11-17 to 12-01 found 5 of 22 event guides wrong, each confirmed against the
// organiser or the press:
//   · "Big Mountain Music Village near Sisophon, Cambodia" — it is held at
//     Farm Chokchai 3, Pak Chong, Thailand (12-13 Dec);
//   · Cancún Marathon "December 1" — Saturday 5 December;
//   · Joey Yung AURA "January 16-17, venue the Coliseum or AsiaWorld-Expo" —
//     18, 19, 22, 23, 24 January at Kai Tak Stadium;
//   · Tata Steel Chess India "2027-01-07" — the 2026 dates; 2027 is not announced;
//   · KATSEYE in Miami "January 31, 2027" — Miami was 13 October 2026; the 2027
//     leg is Asia and Oceania only.
// Every one of those is a question a single targeted search answers. So each
// candidate gets one: confirmed facts go through, corrected ones are used, and
// one the search cannot tie to a source is not written.
import { objectInText } from './json-list.mjs';
import { normalizeOffer, officialPage } from '../../src/lib/eventOffers.mjs';
import { moneyClaims } from './money-claim.mjs';
import { splitSentences } from './invented-outcomes.mjs';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const isIso = (s) => ISO.test(String(s ?? '')) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
/** A day that exists: "2027-02-31" reads back as another one. */
export const isDay = (s) => isIso(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const fold = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Any script: `fold` empties "東京ドーム", so a guide without a hall never got it.
// Accents come off Latin letters only: カーデン and ガーデン are two words.
const foldAny = (s) => String(s ?? '').normalize('NFKD').replace(/(?<=\p{Script=Latin})\p{M}+/gu, '').normalize('NFKC')
  .toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();
/** Two spellings of one hall. */
export const sameVenue = (a, b) => foldAny(a) === foldAny(b);

/**
 * @param {{ directions?: boolean, entry?: boolean, access?: boolean }} [ask] what else to bring
 *   back, never with a search of its own: only what the check has open.
 *   directions: how the venue's own page says to get there. For guides about to be written:
 *     211 of 554 sent readers wrong when the way was written from memory (2026-12-25).
 *   entry: what someone who goes has to bring or collect, and by when. Of 43 much-read event
 *     guides held against the organisers' pages on 2026-12-28, about twenty did not say that
 *     only an original photo ID gets you in, or that race kits are not handed out on the day.
 *   access: is it sold out, or registration closed? Nine of those 43 still sent readers to buy.
 */
export function verifyPrompt(item, country, { directions = false, entry = false, access = false } = {}) {
  const claim = {
    name: item.name, city: item.city, country,
    startDate: item.startDate ?? null, endDate: item.endDate ?? null,
    venue: item.venue ?? null, summary: item.summary ?? null,
  };
  return (
    `A travel guide is about to be written about this upcoming event. Check it before anyone reads it.\n\n` +
    `Claim: ${JSON.stringify(claim)}\n\n` +
    `Search the web for THIS edition of the event in THIS city. Trust, in order: the organiser's or artist's official site or official social account, the official ticketing page, then reputable news. ` +
    `A listing aggregator, an old edition's page, a resale site or a "tour dates" fan list is not enough on its own. ` +
    (claim.startDate ? '' : `The claim leaves the dates out on purpose: find the current or next edition yourself and give its days as "corrected"; "unconfirmed" when you cannot tell which occurrence is meant.\n`) +
    `Decide:\n` +
    `- "confirmed": a source states this edition's dates and city, and they match the claim.\n` +
    `- "corrected": a source states this edition's dates, city or venue and at least one differs from the claim — give the source's values.\n` +
    `- "unconfirmed": the event exists but no source states dates for this edition (e.g. next year's dates are not announced yet, only last year's are).\n` +
    `- "not_found": no source shows this event happening in this city around these dates (the act is not playing there, or it was a different city or year).\n` +
    `Respond with ONLY one JSON object, no prose, no code fence: ` +
    `{"status":"confirmed|corrected|unconfirmed|not_found","startDate":"YYYY-MM-DD or null","endDate":"YYYY-MM-DD or null (last day; same as startDate if one day)","city":"the city it is held in, or null","country":"the country it is held in, or null","inClaimedCity":true if it is held in the claimed city (any spelling or language of the same city) else false,"inClaimedCountry":true or false,"venue":"the named venue as the source names it, or null","sourceUrl":"the page that states the dates, or null","ticketUrl":"the page where tickets for THIS edition are sold by the organiser, the venue or the ticket seller a source names as the official one, or null; never a resale site, a listing or a news article, and never a guess","calledOff":"the first day (YYYY-MM-DD, or YYYY-MM when only the month is stated) of the edition in this city that the organiser, the venue or the official ticket seller has called off altogether, or postponed without a new date; null when none of them says so, when only one night of several is off, or when it was another year's edition","repeats":true if it comes round more than once a year in this city, each time an event of its own (a weekly or monthly market, a club's home games), else false; one run of days or nights is one event,${directions ? `"gettingThere":{"text":"how to reach the venue by public transport as the venue's own page or the transport operator's gives it: station, line, exit, minutes on foot, shuttle; at most 60 words, no fares","url":"that page"} or null; only when a page you already have in this check says it, never from memory and never with a search of its own,` : ''}` +
    (entry ? `"entry":{"text":"what the organiser, the venue or the official ticket seller asks of people who come to THIS edition: original photo ID or a ticket in the holder's own name, where and until when a race kit, wristband or ticket is collected, when the doors or the start area close, the bag limit, re-entry; short sentences, at most 70 words, no prices","url":"that page"} or null; only when a page you already have in this check says it, never from memory, never another year's rules and never with a search of its own,` : '') +
    (access ? `"access":{"closed":"tickets or entries","words":"the page's own words that say so, copied, at most 15 words","url":"that page","free":"what a source says can still be watched or joined without a ticket, or null"} or null; "tickets" only when the organiser, the venue or the official ticket seller says that every ticket for every date of this edition in this city is sold out, "entries" only when they say that registration to take part has ended; one category or one night, "selling fast", a resale page or another city is null; never with a search of its own,` : '') +
    `"summary":"1-2 factual sentences: what, where, when — using the source's facts","note":"one short line: what differed, or why unconfirmed"}. ` +
    `For several dates (e.g. concerts on 18, 19 and 22 January) give the first as startDate and the last as endDate and list them in summary. A concert that sells out often gains an extra night weeks after the first announcement, before or after the original ones: look for added shows, and count them. Never guess a date.`
  );
}

/** Words read on a page, or null. The page's address has to come with them, and prices go: guides never carry one. */
function readOnPage(reply, max) {
  const text = typeof reply?.text === 'string' ? reply.text.replace(/\s+/g, ' ').trim() : '';
  if (text.length < 15 || !/^https?:\/\/\S+$/.test(String(reply.url ?? ''))) return null;
  // "…from Exit A. The shuttle…": the splitter takes "A." for an initial, as in "J. Smith".
  const kept = splitSentences(text.replace(/\b(Exit [A-Z]\d{0,2}\.) /g, '$1\n')).map((s) => s.trim()).filter((s) => !moneyClaims(s, { all: true }).length).join(' ').slice(0, max);
  return kept.length < 15 ? null : kept;
}

/** The way to the venue as its own page gives it, or null. */
export const wayThere = (reply) => readOnPage(reply, 600);

// "entry.saitama-marathon.jp" is the site of "www.saitama-marathon.jp"; "co.jp" alone is none.
const siteOf = (url) => {
  const parts = url.split('/')[2].toLowerCase().replace(/:\d+$/, '').split('.');
  return parts.slice(/^(?:com?|org?|net?|gov?|edu|ac|lg|gr|in|mil)$/.test(parts.at(-2)) && parts.at(-1).length === 2 ? -3 : -2).join('.');
};

/**
 * What is asked of someone who goes (photo ID, kit collection, closing doors, bags), or null.
 * Only from the site that states the dates or sells the tickets. In the trial of 2026-12-28 the
 * rules for two of twelve events stood on somebody else's page: a buying service's advice for
 * Tokyo shows in general, and a race calendar.
 * @param {unknown[]} pages  the verdict's own pages
 */
export function entryRules(reply, pages) {
  const site = (url) => { const page = officialPage(url); return page && siteOf(page); };
  const from = site(reply?.url);
  return from && pages.some((p) => site(p) === from) ? readOnPage(reply, 700) : null;
}

/**
 * "Sold out" or "registration closed" as one reply tells it, in one line for the log, or null.
 * Only logged (2026-12-28): most events are not sold out, so a few wrong replies would put as
 * many wrong notices on guides as right ones. How often a reply is right is counted first.
 */
export function closedLine(verdict) {
  const a = verdict?.access;
  if (!a || typeof a !== 'object' || !/^(?:tickets|entries)$/.test(String(a.closed ?? ''))) return null;
  const said = (v, max) => (typeof v === 'string' && v.trim() && v.trim().toLowerCase() !== 'null' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const page = officialPage(a.url);
  return `${a.closed} closed: "${said(a.words, 160) || '?'}" ${page ?? `not an official page: ${said(a.url, 120) || '?'}`}${said(a.free, 160) ? ` | without a ticket: ${said(a.free, 160)}` : ''}`;
}

/** The verdict object in a reply (the first JSON object with a "status"), or null. */
export const parseVerdict = (text) => objectInText(text, 'status');

/**
 * Has the very edition of this claim been called off? The reply gives the first day
 * of the edition that was. Reading it out of the note instead ("hasn't been
 * cancelled", "the January 3 show was", "cancelled on 3 December") took a good guide
 * down in one way or another in every review of 2026-12-24.
 * @param {{ startDate?: string, endDate?: string }} claim
 * @param {boolean} [monthOnly] the claim only knows its month: any day in it counts.
 */
export function calledOff(verdict, claim, monthOnly = false) {
  const day = String(verdict?.calledOff ?? ''), start = String(claim?.startDate ?? '');
  if (!isIso(start)) return false;
  const inMonths = (m) => m >= start.slice(0, 7) && m <= String(claim.endDate || start).slice(0, 7);
  if (/^\d{4}-\d{2}$/.test(day)) return inMonths(day);
  return isDay(day) && (day === start || (monthOnly && inMonths(day.slice(0, 7))));
}

const sameCity = (a, b) => {
  const x = fold(a), y = fold(b);
  return !!x && !!y && (x === y || x.includes(y) || y.includes(x));
};

/** "December 5, 2026" / "January 18-24, 2027" / "December 30, 2026 - January 2, 2027". */
export function humanDate(start, end) {
  const d = (iso) => new Date(`${iso}T00:00:00Z`);
  const M = (iso) => d(iso).toLocaleString('en-US', { month: 'long', timeZone: 'UTC' });
  const D = (iso) => d(iso).getUTCDate();
  const Y = (iso) => d(iso).getUTCFullYear();
  if (!end || end === start) return `${M(start)} ${D(start)}, ${Y(start)}`;
  if (Y(start) !== Y(end)) return `${M(start)} ${D(start)}, ${Y(start)} - ${M(end)} ${D(end)}, ${Y(end)}`;
  if (M(start) !== M(end)) return `${M(start)} ${D(start)} - ${M(end)} ${D(end)}, ${Y(start)}`;
  return `${M(start)} ${D(start)}-${D(end)}, ${Y(start)}`;
}

/**
 * What the verdict lets through. Returns { ok:false, why } or { ok:true, item, changed }.
 * The item that comes back carries the source's dates, venue and summary, so
 * the writer and the date gates downstream see what the source says.
 */
export function applyVerdict(item, verdict, country) {
  if (!verdict) return { ok: false, why: 'no usable verification reply' };
  // Off on the very days the reply gives. "The January date is off, it is in February
  // now" is another matter: that is moved.
  if (calledOff(verdict, verdict)) return { ok: false, why: `called off${verdict.note ? ` — ${String(verdict.note).slice(0, 140)}` : ''}` };
  const status = String(verdict.status || '').toLowerCase();
  if (status !== 'confirmed' && status !== 'corrected') {
    return { ok: false, why: `${status || 'no status'}${verdict.note ? ` — ${String(verdict.note).slice(0, 140)}` : ''}` };
  }
  if (!/^https?:\/\/\S+$/.test(String(verdict.sourceUrl || ''))) return { ok: false, why: `${status} without a source page` };
  // The search judges place names ("Ciudad de México" is Mexico City); the
  // strings are the fallback when it does not say. The city names the guide's
  // slug and hub, so a different city is a different guide, not a correction.
  const inCountry = typeof verdict.inClaimedCountry === 'boolean' ? verdict.inClaimedCountry
    : !verdict.country || fold(verdict.country) === fold(country);
  if (!inCountry) return { ok: false, why: `held in ${verdict.country || 'another country'}, not ${country}` };
  const inCity = typeof verdict.inClaimedCity === 'boolean' ? verdict.inClaimedCity
    : !verdict.city || sameCity(verdict.city, item.city);
  if (!inCity) return { ok: false, why: `held in ${verdict.city || 'another city'}, not ${item.city}` };
  if (!isIso(verdict.startDate)) return { ok: false, why: `${status} without a start date` };
  const start = verdict.startDate;
  const end = isIso(verdict.endDate) && verdict.endDate >= start ? verdict.endDate : start;
  const out = { ...item };
  const changed = [];
  if (out.startDate !== start || (out.endDate || out.startDate) !== end) {
    changed.push(`dates ${out.startDate || '?'}..${out.endDate || out.startDate || '?'} → ${start}..${end}`);
    out.startDate = start; out.endDate = end; out.date = humanDate(start, end);
  }
  const venue = typeof verdict.venue === 'string' ? verdict.venue.trim() : '';
  if (venue && !sameVenue(venue, out.venue)) { changed.push(`venue "${out.venue || '—'}" → "${venue}"`); out.venue = venue; }
  const way = wayThere(verdict.gettingThere);
  if (way) out.gettingThere = way;
  const rules = entryRules(verdict.entry, [verdict.sourceUrl, verdict.ticketUrl]);
  if (rules) out.entryRules = rules;
  // The search's own summary carried the wrong dates in every case above; once
  // anything changed, the source's summary replaces it.
  if (changed.length && typeof verdict.summary === 'string' && verdict.summary.trim().length > 20) out.summary = verdict.summary.trim();
  // Where tickets are sold, when the same search saw it (2026-12-22: 6 of 61
  // upcoming competitions had a ticket page, so their button read "official
  // site" or was missing). normalizeOffer refuses resellers and listings. On other
  // days than claimed, the page seen with the right ones is the one to link.
  if (start !== item.startDate || !normalizeOffer({ url: out.ticketUrl })?.url) {
    const offer = normalizeOffer({ url: verdict.ticketUrl });
    if (offer?.url) out.ticketUrl = offer.url;
  }
  out.verifiedSource = verdict.sourceUrl;
  return { ok: true, item: out, changed };
}
