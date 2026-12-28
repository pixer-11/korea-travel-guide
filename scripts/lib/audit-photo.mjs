// What the weekly audit says about one post's photo, and when it need not ask.
//
// 2026-12-28 (revenue meeting: "narrow the weekly audit"). The text half was
// already narrow: since 2026-08-17 only new and changed guides are read. The
// photo half was not. The daily patrol skips events by design, so an event's
// hero never has a stored verdict, and the audit asked about it every time the
// guide changed. Most of those photos are the owner's third tier (2026-09-11):
// an event with no photograph of its own wears its city's or its venue's. For
// them every answer led to the same place, a log line. Runs 12-13, 12-20 and
// 12-27 threw away 66, 77 and 85 paid answers that way, 27 to 33% of the bill.
//
// It cost more than the call. A city photo that could not be downloaded (57 of
// the 58 "not measured" rows on 12-27) kept the guide out of the memory file,
// so the next run read the same text again. Now neither happens.
import { heroTierReason } from './event-hero-tier.mjs';

const UNMEASURED = /vision unavailable|no-api-key|vision check failed/i;

/**
 * An event standing on a photo of its city or venue. The vision gate has no say
 * in it: whatever it answers, the photo stays.
 * @param {any} data    the post's frontmatter
 * @param {any} [covers] data/region-covers.json
 */
export const wearsCityPhoto = (data, covers) =>
  data?.category === 'event' && heroTierReason(data?.heroImage?.url, data, covers) !== null;

/**
 * @param {{ data: any, verdict?: any, covers?: any, ask: () => Promise<{ ok: boolean, reason?: string }> }} args
 *   verdict: the stored answer for this exact photo, if any. ask: the paid question.
 * @returns {Promise<{ image?: string, imageError?: string, cityPhoto?: true }>}
 */
export async function judgePhoto({ data, verdict, covers, ask }) {
  if (!data?.heroImage?.url) return { image: 'NO HERO' };
  // Already judged for this exact hero: reuse it rather than pay twice.
  if (verdict) return verdict.verdict === 'MISMATCH' ? { image: verdict.reason } : {};
  if (wearsCityPhoto(data, covers)) return { cityPhoto: true };
  const vis = await ask();
  if (vis.ok) return {};
  // A download or API failure is not an image defect; as imageError it is
  // retried next week instead of banked as a finding (2026-09-02).
  if (UNMEASURED.test(vis.reason || '')) return { imageError: String(vis.reason).slice(0, 60) };
  return { image: vis.reason };
}

/**
 * A photo finding from an earlier run, restated for the photo the post wears
 * today. Findings are banked against the BODY, so they outlive the photo: on
 * 2026-12-28 the report called 55 posts photoless and 37 of them had one.
 * @param {string | undefined} image
 * @param {{ data: any, verdict?: any, covers?: any }} now
 * @returns {string | undefined} undefined when there is nothing left to say
 */
export function photoFindingNow(image, { data, verdict, covers }) {
  if (!image) return undefined;
  if (!data?.heroImage?.url) return 'NO HERO';
  if (image === 'NO HERO') return undefined;
  if (verdict) return verdict.verdict === 'MISMATCH' ? image : undefined;
  return wearsCityPhoto(data, covers) ? undefined : image;
}
