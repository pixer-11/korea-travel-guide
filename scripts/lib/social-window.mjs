// When a NEW daily social card may be made (2026-12-12, owner: "아침에
// 업로드되던 게 왜 최근 저녁에 올라가지?" … "건너뛰라는 게 아니라 오전에 하루
// 한 번씩 되도록").
//
// One card per KST day, posted in the morning. The social-alarm worker
// dispatches this job at 07:30 KST (05:30 Vietnam) — it has fired every day
// since 10-05 (69 of 69) — and GitHub's own crons (07:25 / 08:25 / 10:25 KST)
// are backups. GitHub delivered those backups 10–15 hours late (12-10 15:27
// UTC, 12-11 16:34 UTC, 12-12 15:40 UTC): just after midnight KST, when the
// day guard reads a NEW day, so the late run made and posted the card at once
// — 22:27, 23:34 and 22:40 in Vietnam — and the morning dispatch found the
// day already done.
//
// So a new card is not made between midnight and 07:00 KST. Nothing is
// skipped: the day's card still goes out, from the 07:30 morning dispatch a
// few hours later. And if the morning attempts all fail, any later run that
// same KST day still makes it — late beats missing.
export const EARLIEST_KST_HOUR = 7; // 07:00 KST = 05:00 Vietnam

/** @param {Date} [now] */
export function newCardAllowed(now = new Date()) {
  const h = new Date(now.getTime() + 9 * 3600e3).getUTCHours();
  return h >= EARLIEST_KST_HOUR;
}
