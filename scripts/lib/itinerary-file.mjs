import { createHash } from 'node:crypto';
import { neverOpen } from '../../src/lib/itinerary.mjs';

/**
 * The English text of an itinerary as one fingerprint, copied into each translation when it
 * is made (`sourceText`).
 *
 * `stopsHash` says which places the plan holds, not what is written about them: an answer
 * corrected on the same plan stayed wrong in Korean, Japanese, Spanish and Chinese, and no
 * check could see it. A translation without the field was made before 2026-12-25 and is
 * judged by the plan alone.
 */
export function itineraryTextHash(fm) {
  const text = [
    fm?.title, fm?.description, fm?.quickAnswer,
    (fm?.faq ?? []).map((f) => [f?.q, f?.a]),
    (fm?.itinerary ?? []).map((d) => [d?.label, d?.intro, (d?.stops ?? []).map((s) => [s?.slug, s?.why])]),
  ];
  return createHash('sha1').update(JSON.stringify(text)).digest('hex');
}

export const NO_GUIDE = 'no such guide';

/** Why an itinerary may not lead through this guide any more, or null. */
export function goneReason(post) {
  if (!post) return NO_GUIDE;
  if (post.data?.draft === true) return 'unpublished';
  return /^CLOSED/.test(post.data?.place?.businessStatus ?? '') || neverOpen(post) ? 'closed' : null;
}

/** Every guide an itinerary page links to: its stops and its rainy-day swaps. */
export const itinerarySlugs = (fm) => [...new Set((fm?.itinerary ?? [])
  .flatMap((d) => [...(d?.stops ?? []).map((s) => s?.slug), d?.rainSwapSlug]).filter(Boolean))];
