// A live check that failed is run once more at the end of the round, and only a
// second failure counts. What is wrong with a page is wrong again ten minutes
// later; a dropped connection, a 500 while a deploy settles or another site's
// frame is not. Four of the 19 failure mails between 11-01 and 12-27 were such
// one-offs (11-03 twice, 11-04, 12-12), on top of the second try each single
// request already gets (retryRequest and goto in live/lib.mjs).
//
// More than `most` failures at once is no one-off: the round ends there and the
// alert goes out without the second half hour. No second look starts later than
// `until`, or checks that hang could run the job into its two-hour limit, which
// ends it without any alert.
export async function withSecondLook(todo, run, { most = 8, until = 70 * 60_000 } = {}) {
  const t0 = performance.now();
  const results = new Map();
  for (const check of todo) results.set(check, { ...(await run(check)), again: false });
  const failed = todo.filter((c) => results.get(c).code !== 0);
  if (failed.length > most) return results;
  for (const check of failed) if (performance.now() - t0 < until) results.set(check, { ...(await run(check, true)), again: true });
  return results;
}
