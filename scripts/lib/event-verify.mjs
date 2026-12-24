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
import { normalizeOffer } from '../../src/lib/eventOffers.mjs';

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const isIso = (s) => ISO.test(String(s ?? '')) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const fold = (s) => String(s ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Any script: `fold` empties "東京ドーム", so a guide without a hall never got it.
// Accents come off Latin letters only: カーデン and ガーデン are two words.
const foldAny = (s) => String(s ?? '').normalize('NFKD').replace(/(?<=\p{Script=Latin})\p{M}+/gu, '').normalize('NFKC')
  .toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim();
/** Two spellings of one hall. */
export const sameVenue = (a, b) => foldAny(a) === foldAny(b);

export function verifyPrompt(item, country) {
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
    `Decide:\n` +
    `- "confirmed": a source states this edition's dates and city, and they match the claim.\n` +
    `- "corrected": a source states this edition's dates, city or venue and at least one differs from the claim — give the source's values.\n` +
    `- "unconfirmed": the event exists but no source states dates for this edition (e.g. next year's dates are not announced yet, only last year's are).\n` +
    `- "not_found": no source shows this event happening in this city around these dates (the act is not playing there, or it was a different city or year).\n` +
    `Respond with ONLY one JSON object, no prose, no code fence: ` +
    `{"status":"confirmed|corrected|unconfirmed|not_found","startDate":"YYYY-MM-DD or null","endDate":"YYYY-MM-DD or null (last day; same as startDate if one day)","city":"the city it is held in, or null","country":"the country it is held in, or null","inClaimedCity":true if it is held in the claimed city (any spelling or language of the same city) else false,"inClaimedCountry":true or false,"venue":"the named venue as the source names it, or null","sourceUrl":"the page that states the dates, or null","ticketUrl":"the page where tickets for THIS edition are sold by the organiser, the venue or the ticket seller a source names as the official one, or null; never a resale site, a listing or a news article, and never a guess","summary":"1-2 factual sentences: what, where, when — using the source's facts","note":"one short line: what differed, or why unconfirmed"}. ` +
    `For several dates (e.g. concerts on 18, 19 and 22 January) give the first as startDate and the last as endDate and list them in summary. A concert that sells out often gains an extra night weeks after the first announcement, before or after the original ones: look for added shows, and count them. Never guess a date.`
  );
}

/** The verdict object in a reply (the first JSON object with a "status"), or null. */
export const parseVerdict = (text) => objectInText(text, 'status');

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
  // The search's own summary carried the wrong dates in every case above; once
  // anything changed, the source's summary replaces it.
  if (changed.length && typeof verdict.summary === 'string' && verdict.summary.trim().length > 20) out.summary = verdict.summary.trim();
  // Where tickets are sold, when the same search saw it (2026-12-22: 6 of 61
  // upcoming competitions had a ticket page, so their button read "official
  // site" or was missing). normalizeOffer refuses resellers and listings.
  if (!normalizeOffer({ url: out.ticketUrl })?.url) {
    const offer = normalizeOffer({ url: verdict.ticketUrl });
    if (offer?.url) out.ticketUrl = offer.url;
  }
  out.verifiedSource = verdict.sourceUrl;
  return { ok: true, item: out, changed };
}
