// Who owns a place's opening hours. Google's are re-read every week, and most of
// the time that is right. Two fields say it is not:
//   hoursOmitted — no hours on purpose; the value is the reason (Bromo, 2026-08-14)
//   hoursSource  — we typed the hours in from this official page because Google's
//                  are wrong (Giza, 2026-12-24: Google says 8am and the ministry's
//                  ticket page says 7am with last entry at 4pm)
// While either is present, nothing automatic may write openingHours.
export const hoursAreOurs = (place) => Boolean(place?.hoursOmitted || place?.hoursSource);

// The same for the address line: `addressSource` is the page it was read from,
// because Google's own line names another street than its pin (Mong Kok Night
// Market, 2026-12-25: pinned on Tung Choi Street, addressed to Portland St).
export const addressIsOurs = (place) => Boolean(place?.addressSource);
