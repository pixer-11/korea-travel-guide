// Sights a visitor cannot get into although Google may still call them open.
//
// Curated targets leave such places out (scripts/targets-visitable.test.mjs),
// but a template search ("top attraction in Almaty") picks its own venue, and
// the only thing it asks about being open is Google's business status. The Aga
// Khan Mausoleum showed what that is worth: closed since 1997, listed as
// operating with 302 reviews. Checked against news and operator pages on
// 2026-12-22, when Kazakhstan was added.
//
// `until` is the date the bar lifts by itself. It is set a little after the
// announced reopening; a row without one is closed for good or until edited.
export const CLOSED_VENUES = [
  { country: 'Kazakhstan', match: /^(?:the )?mede[uo]$|\bmede[uo]\b.*\b(?:rink|skating|ice|stadium|sports? complex)\b/i, until: '2029-01-31', why: 'the rink is being rebuilt until the end of 2028 (24.kz, 2026-10-07)' },
  { country: 'Kazakhstan', match: /\b(?:big|great|large|bolshoe|ulken) almat(?:y|insk\w*)(?: \w+)? (?:lake|ozero|kol)\b/i, why: 'the road is closed to private cars and the shore is off limits' },
  { country: 'Kazakhstan', match: /\bfirst president\b.*\bpark\b|\bpark\b.*\bfirst president\b/i, until: '2027-06-01', why: 'the park is closed for rebuilding until spring 2027' },
  { country: 'Kazakhstan', match: /\bnur[- ]?alem\b|\bmuseum of future energy\b|\bfuture energy museum\b/i, why: 'the museum has taken no visitors since December 2024' },
  { country: 'United Arab Emirates', match: /\bpalm fountain\b|\bfountain at the pointe\b|^the pointe\b/i, why: 'the fountain closed on 15 May 2023 and The Pointe is being redeveloped (gulfnews.com, thenationalnews.com)' },
];

/** Why this venue cannot be visited on `today` (YYYY-MM-DD), or null. */
export function closedVenueReason(country, name, today = new Date().toISOString().slice(0, 10), rows = CLOSED_VENUES) {
  const hit = rows.find((r) => r.country === country && r.match.test(String(name ?? '').trim()) && !(r.until && today >= r.until));
  return hit ? hit.why : null;
}
