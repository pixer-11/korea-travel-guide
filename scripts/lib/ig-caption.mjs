// The Instagram caption for the morning social card: the writer's prose, then
// hashtags built from the post's own record.
//
// Hashtags are DATA, not prose. The writer once returned the caption with a
// bare '#' where the tags should have been (Ubud monkey forest, 2026-08-22)
// and the owner got an unusable card. Whatever the model returns, the card
// always ends with real tags built from the post's own record — place, city,
// country, category — and the model's tags ride along only as extras.
//
// At most five. Instagram capped hashtags at 5 per post and Reel in December
// 2025 (Mosseri; it replaced the old limit of 30), and this assembly still
// allowed ten — six of our own, two of them the generic #travel and
// #wanderatlas, which crowded out the writer's specific tags (2026-12-11).
// Order is most specific first, so the cap drops the generic ones.
//
// This lived inline in threads-daily.mjs with a hand-copied mirror in the test,
// so the test could pass while the real assembly drifted. One function now.
export const IG_HASHTAG_CAP = 5;

const tagify = (v) => String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '');

export function buildIgCaption(igCaptionRaw, fm, region, country) {
  const raw = String(igCaptionRaw ?? '');
  const modelTags = raw.match(/#[\p{L}\p{N}_]{2,}/gu) || [];
  const captionBody = raw
    .split('\n')
    .map((l) => l.replace(/#[\p{L}\p{N}_]*/gu, '').replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (!captionBody) return '';
  const own = (list) => list.map(tagify).filter((t) => t.length >= 3).map((t) => '#' + t);
  const categoryTag = fm?.category === 'event' ? 'events' : fm?.category === 'restaurant' ? 'foodie' : 'travelguide';
  const ordered = [
    ...own([fm?.place?.name, region, country, categoryTag]),
    ...modelTags,
    ...own(['travel', 'wanderatlas']),
  ];
  const seen = new Set();
  const tags = [];
  for (const t of ordered) {
    const k = t.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    tags.push(t);
    if (tags.length >= IG_HASHTAG_CAP) break;
  }
  return `${captionBody}\n\n${tags.join(' ')}`;
}
