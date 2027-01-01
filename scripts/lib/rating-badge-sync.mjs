// Keep the review-signal badge in a meta description TRUE.
//
// generate.mjs stamps "4.7★ (706 reviews)" into the description from the
// stored Google figures (see serp.mjs). The weekly refresh then updates
// place.rating and place.userRatingsTotal — and never touched the sentence, so
// 88 English descriptions and ~280 translated ones were quoting a review count
// from the day they were written. The number only ever grows, so the page was
// quietly understating the venue and, once the rating moved, stating something
// false outright (found 2026-08-06).
//
// The badge has the same shape in every language, because the number and the ★
// survive translation while the words around them do not:
//   en 4.7★ (706 reviews)      ko 4.7★ (리뷰 706개)
//   ja 4.7★(706件のレビュー)     zh 4.7★（706条评价）      es 4.7★ (706 reseñas)
// So: rewrite the rating and the digits, keep everything else exactly as the
// translator wrote it. No API call, no re-translation.

// rating ★ ( … digits … )  — ASCII or full-width parentheses.
//
// The decimal separator has to be part of the pattern, not assumed. Spanish
// writes the badge the way Spanish writes numbers — "4,2★ (27.451 reseñas)" —
// and a rating pattern of `\d(?:\.\d)?` matches only the "2" of "4,2". The
// rewrite then started mid-number and produced "4,4.2★ (27,451.451 reseñas)".
// Found 2026-08-17 on 129 of the 398 Spanish descriptions; it had never shipped
// only because refresh.yml was not staging src/content/i18n at all, so every
// corrupted file was discarded on the runner. Fixing that staging without this
// would have published the corruption to every Spanish page carrying a badge.
//
// The star is not always "★". The translator writes it in words about a
// quarter of the time in Chinese — "4.4星（29,423条评价）", "4.5星评分（…）" — and
// now and then in Korean ("4.5점(리뷰 1,234건)") and Japanese ("4.5つ星(…)").
// None of those matched, so on 2026-09-28 266 Chinese, 18 Korean and 5
// Japanese descriptions still quoted their day-one figures, and every weekly
// refresh left them un-restamped: 143 of the 156 translations the refresh
// sent to full re-translation in 30 days were exactly this.
const STAR = String.raw`(?:★|星(?:评分|评价|好评)?|つ星|점)`;
const BADGE = new RegExp(
  String.raw`(\d(?:[.,]\d)?)(\s*${STAR}\s*(?:好评|评分|评价)?\s*[（(][^）)]*?)([\d][\d.,，]*)([^）)]*?[）)])`,
  'd',
);
// The same figures written as a SENTENCE, no bracket after the star (2027-01-02):
//   ko 리뷰 6,590건에 평점 4.7★를 받은 …      12,235건의 리뷰에서 4.7★를 받은 …
//   es Tiene una valoración de 4.7★ con 10,618 reseñas.      (4,2★, 2.143 reseñas)
//   zh 评分4.8★，共48,065条评价。      and the star left out: 평점 4.7(리뷰 158개), 評価4.7（158件）
// 143 of 8,420 translated descriptions read like this, and because nothing here
// recognised them they counted as "quotes no figures": every refresh re-stamped
// them as current and left the day-one count standing, up to 3 % behind the
// English. In Korean the count comes first, so each shape names its two figures.
const SENTENCES = [
  /(?<r>\d[.,]\d)\s*(?:★|星(?:评分)?|つ星)[\s,，、]*(?:con|en|sobre|y|共有?|来自)?\s*(?<n>\d[\d.,，]*)\s*(?:reseñas|opiniones|valoraciones|条(?:评价|点评|评论)|件(?:の(?:レビュー|口コミ|クチコミ)))/d,
  /(?:리뷰|후기)\s*(?<n>\d[\d,]*)\s*(?:개|건)[^\d★(（]{0,14}(?<r>\d\.\d)\s*(?:★|점)/d,
  /(?<n>\d[\d,]*)\s*(?:개|건)의?\s*(?:리뷰|후기)[^\d★(（]{0,14}(?<r>\d\.\d)\s*(?:★|점)/d,
  /(?:평점|評価|评分)\s*(?<r>\d[.,]\d)\s*[（(][^）)\d]{0,8}(?<n>\d[\d.,，]*)\s*(?:개|건|件|条)[^）)]*[）)]/d,
];
// A worded star ("星", "점") is only a badge with a decimal rating in front of
// it: "4.5점(리뷰 1,234건)" is a rating, "10점(만점)" is not.
// → where the badge starts and ends, and the position of each figure inside it.
function matchBadge(s) {
  const m = BADGE.exec(s);
  if (m && (/★/.test(m[2]) || /[.,]/.test(m[1]))) {
    return { start: m.index, end: m.index + m[0].length, rating: m.indices[1], count: m.indices[3] };
  }
  for (const re of SENTENCES) {
    const q = re.exec(s);
    if (q) return { start: q.index, end: q.index + q[0].length, rating: q.indices.groups.r, count: q.indices.groups.n };
  }
  return null;
}
// Anything that LOOKS like a rating with a count — used to refuse a re-stamp
// when a badge is there in a shape this file cannot rewrite. Re-stamping then
// would mark wrong figures as current.
const BADGE_LIKE = /\d[.,]\d[^\d（(]{0,6}[（(][^）)]*\d[^）)]*[）)]/;

const groupDigits = (n) => Number(n).toLocaleString('en-US');
// Spanish groups with "." and decimalises with "," — the exact mirror of en.
const groupDigitsEs = (n) => Number(n).toLocaleString('de-DE');

/**
 * Rewrite the badge's figures in one description.
 * Returns the new text, or null when there is no badge to update.
 * Leaves the text alone when the figures already match — callers use the null
 * to decide whether a file needs writing at all.
 */
export function resyncBadge(text, rating, total) {
  const s = String(text ?? '');
  const m = matchBadge(s);
  if (!m) return null;
  if (!(Number(rating) > 0) || !(Number(total) > 0)) return null;

  // Each figure keeps ITS OWN convention, read off the text rather than assumed
  // from the language. They genuinely disagree inside one badge: Busan Tower's
  // Spanish description reads "4.2★ (9.727 reseñas)" — an English decimal on
  // the rating, a Spanish group separator on the count. Deciding both from the
  // rating rewrote that count as "9,727", which a Spanish reader parses as nine
  // point seven two seven.
  const oldRating = s.slice(...m.rating);
  const oldCount = s.slice(...m.count);
  const newRating = Number(rating).toFixed(1).replace('.', oldRating.includes(',') ? ',' : '.');
  // Match the digit grouping already in the text — but only when the old number
  // was big enough to HAVE grouping. "706" carries no evidence either way, and
  // reading it as "this text does not group" would drop the comma from every
  // venue that crossed a thousand reviews since it was written.
  const oldTotal = Number(oldCount.replace(/[.,，]/g, ''));
  const grouped = oldTotal >= 1000 ? /[.,，]/.test(oldCount) : true;
  const groupsWithPeriod = /\.\d{3}(?:\D|$)/.test(oldCount);
  const newTotal = grouped ? (groupsWithPeriod ? groupDigitsEs(total) : groupDigits(total)) : String(total);

  // Last figure first, so the earlier position still holds.
  const edits = [[m.rating, newRating], [m.count, newTotal]].sort((a, b) => b[0][0] - a[0][0]);
  const out = edits.reduce((x, [[from, to], v]) => x.slice(0, from) + v + x.slice(to), s);
  return out === s ? null : out;
}

/**
 * The same rewrite inside a file's frontmatter TEXT, and only inside its
 * description. The FAQ or the quick answer can quote a rating of its own; a
 * match there would be refused by the caller's read-back and the file skipped.
 */
export function resyncDescription(front, rating, total) {
  const s = String(front ?? '');
  const m = /^description:[\s\S]*?(?=^[A-Za-z_][\w-]*:|(?![\s\S]))/m.exec(s);
  if (!m) return null;
  const next = resyncBadge(m[0], rating, total);
  return next === null ? null : s.slice(0, m.index) + next + s.slice(m.index + m[0].length);
}

/** The figures a badge currently claims, or null when there is no badge. */
export function readBadge(text) {
  const s = String(text ?? '');
  const m = matchBadge(s);
  if (!m) return null;
  return {
    rating: Number(s.slice(...m.rating).replace(',', '.')),
    total: Number(s.slice(...m.count).replace(/[.,，]/g, '')),
  };
}

/**
 * True when two descriptions differ ONLY in their badge figures.
 * This is the safety catch for re-stamping a translation's srcHash: it lets the
 * sync say "this translation is still current" when the only English change was
 * a number it just copied across, and refuses when the prose itself moved.
 */
export function differsOnlyInBadge(before, after) {
  const strip = (s) => {
    const t = String(s ?? '');
    const m = matchBadge(t);
    return m ? t.slice(0, m.start) + '★' + t.slice(m.end) : t;
  };
  return before !== after && strip(before) === strip(after);
}

/**
 * Whether a translation's description is still current after an English
 * badge-only change, given the live figures: its badge now carries them, or it
 * never quoted figures at all. False when something rating-shaped is there that
 * this file cannot read — re-stamping would then certify figures nobody checked.
 */
export function translationBadgeCurrent(text, rating, total) {
  const s = String(text ?? '');
  const b = readBadge(s);
  if (b) return b.rating === Number(Number(rating).toFixed(1)) && b.total === Number(total);
  return !BADGE_LIKE.test(s);
}
