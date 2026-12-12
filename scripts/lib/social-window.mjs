// When a NEW daily social card may be made (2026-12-12, owner: "아침에
// 업로드되던 게 왜 최근 저녁에 올라가지?" … "건너뛰라는 게 아니라 오전에 하루
// 한 번씩 되도록").
//
// One card per KST day, in the Vietnam morning. The social-alarm worker
// dispatches this job at 07:30 KST (05:30 Vietnam) — every day since 10-05,
// 69 of 69, all green — GitHub's own crons (07:25 / 08:25 / 10:25 KST) back it
// up, and the workflow retries a failed attempt twice, 15 minutes apart.
//
// GitHub delivered those backup crons 10–15 hours late (12-10 15:27 UTC, 12-11
// 16:34 UTC, 12-12 15:40 UTC): just after midnight KST, when the day guard
// reads a NEW day, so the late run made and posted the card at once — 22:27,
// 23:34 and 22:40 in Vietnam — and the morning dispatch found the day done.
//
// So a new card is made only 07:00–13:59 KST = 05:00–11:59 Vietnam. A run
// outside it makes none; the next morning's run makes that day's card.
// (Retrying a card already made — a channel that failed to post — is not
// held to this window; see threads-daily.mjs.)
export const WINDOW_KST = { from: 7, to: 14 };

/** @param {Date} [now] */
export function newCardAllowed(now = new Date()) {
  const h = new Date(now.getTime() + 9 * 3600e3).getUTCHours();
  return h >= WINDOW_KST.from && h < WINDOW_KST.to;
}
