// When the daily social card may go out (2026-12-12, owner: "아침에 업로드되던
//게 왜 최근 저녁에 올라가지?").
//
// The morning run is dispatched at 07:30 KST by the social-alarm worker, with
// GitHub's own crons (07:25 / 08:25 / 10:25 KST) as backups. GitHub delivered
// those backups 10–15 hours late (12-10 15:27 UTC, 12-11 16:34 UTC, 12-12
// 15:40 UTC) — just after midnight KST, when the day guard reads a NEW day and
// let the late run post at once: 22:27, 23:34 and 22:40 in Vietnam, beating
// the morning dispatch to it. New material is now made only inside the
// morning window; a late run outside it leaves the day to the next morning.
export const WINDOW_KST = { from: 7, to: 12 }; // 07:00–11:59 KST = 05:00–09:59 Vietnam

/** @param {Date} [now] */
export function inMorningWindow(now = new Date()) {
  const h = new Date(now.getTime() + 9 * 3600e3).getUTCHours();
  return h >= WINDOW_KST.from && h < WINDOW_KST.to;
}
