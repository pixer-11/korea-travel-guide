// Which posts the nightly photo patrol (backfill-photos-alt.mjs) looks at.
//
// Extracted so it can be tested. The predicate lived inline for months, and in
// that form it silently lost a whole class twice — a post can be published,
// showing no photograph at all, and match none of the patrol's conditions, so
// nothing ever tries to fill it again. It happened to 51 released events on
// 2026-08-10, and again on 2026-08-14 to venue guides whose wrong-place heroes
// the identity strip had removed: six of the eleven were unreachable, and the
// only reason the other five were not is an unrelated stale MISMATCH verdict
// still sitting in the store under their slug.
//
// The rule that closes it for good: A LIVE POST WITH NO HERO IS ALWAYS A
// TARGET. Not "a live event with no hero" — any of them. The vision bill
// self-limits, because filling one removes it from the set.
//
// This decides only whether the photo hunt keeps running. Whether a venue
// guide should be PUBLISHED without a photo is a per-post judgement call for
// the owner (2026-08-07), and nothing here publishes or unpublishes anything.

/** A published post showing no photograph — always worth another search. */
export function isPhotolessLive({ draft, heroUrl }) {
  return draft !== true && !heroUrl;
}

/** Holds the publish gate / topic audit write: not photo quarantines, so a new
 *  photo cannot lift them and the photo patrol has nothing to do there. */
// 'duplicate': a second guide to the same event (the Kuala Lumpur F✦FOREVER
// pair, 2026-08-23) is unpublished on purpose and has a perfectly good photo —
// the patrol must not read its draft flag as "lost its hero" and republish it.
// 'past-event': published as upcoming, but the show had already happened a
// year earlier (Tokyo Tyler, the Creator — Sept 2025 shipped as Sept 2026).
// 'cancelled': the organiser called it off (Christina Aguilera Abu Dhabi,
// 25 Sept 2026). Both keep their photos; neither may be republished by a
// photo patrol. (2026-08-23)
// 'wrong-region' / 'wrong-country': the publish gate's placement holds (2026-09-02).
// On 2026-09-03 07:18 the photo patrol republished three wrong-region drafts the
// moment it found them a hero — this list did not know the new reasons, so a
// misfiled guide went live as soon as it had a photo. Reasons may now also be
// '+'-joined (hours+wrong-region), so the test matches any component.
// 'rating' AND 'below-rating-floor' are the SAME hold under two spellings, and
// listing only the second is why the hole stayed open after 09-16: refresh.mjs
// writes 'rating' when it auto-unpublishes a venue whose rating fell, so every
// automatic rating hold was invisible here and a new hero republished it. See
// lib/rating-floor.mjs — one spelling from now on, both accepted on read.
// 'below-rating-floor': the venue is rated under the 4.0 the methodology page
// promises. On 2026-09-16 22:17 the photo patrol found tokyo-smith-wollensky a
// better hero and republished it six hours after it had been unpublished for
// exactly that — the fourth time this list has learned a reason the hard way,
// which is why heldFinal (a written-down decision) is now an independent brake
// in backfill-photos-alt.mjs: a new reason name can be missing from this regex
// and a decided post still cannot go back up.
export const NON_PHOTO_HOLD = /(?:^|\+)(hours|content|generic-topic|duplicate|past-event|unconfirmed-date|cancelled|wrong-region|wrong-country|rating|below-rating-floor|closed)(?:\+|$)/;

/**
 * @param {object} p
 * @param {boolean} p.draft        frontmatter draft flag
 * @param {string}  p.heroUrl      current hero URL ('' when there is none)
 * @param {boolean} p.flaggedNow   a MISMATCH/WEAK verdict against the hero it still shows
 * @param {boolean} p.auditAll     AUDIT_ALL=1
 * @param {boolean} p.named        named explicitly via SLUGS
 * @param {boolean} p.clearedHero  the store already holds a MATCH for THIS hero (any judge)
 * @param {string}  p.heldReason   frontmatter heldReason, if any
 */
export function isPatrolTarget({ draft, heroUrl = '', flaggedNow = false, auditAll = false, named = false, clearedHero = false, heldReason = '' }) {
  if (named) return true;
  // A gate/topic hold is not a photo problem: no photo search, no vision call.
  if (draft === true && NON_PHOTO_HOLD.test(String(heldReason || ''))) return false;
  return (
    draft === true ||
    flaggedNow ||
    isPhotolessLive({ draft, heroUrl }) ||
    heroUrl.includes('placeholder') ||
    // AUDIT_ALL re-judges heroes the store has NEVER cleared. A hero already
    // recorded MATCH (publish gate, an earlier patrol night, the weekly audit)
    // is not judged again for being there: on 2026-08-18 the nightly run
    // scanned 1,060 posts — 957 of them already MATCH for the very hero they
    // showed — and fixed 5. ~1,000 vision calls a night for duplicate verdicts.
    (auditAll && !clearedHero)
  );
}
