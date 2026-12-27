// A venue Google reports closed comes down the same way from every job: a draft,
// the reason, and the status that reason is re-tested against.
//
// 2026-12-27: the Dome at Victoria Square in Belfast ("temporarily closed") was
// taken down by the phone/hours backfill with `draft: true` and nothing else.
// Its file still said OPERATIONAL. Read that way the guide was a plain photo
// draft: the photo patrol, which trusts the stored status, could have put a
// locked door back on the site with the next good picture, and the repair patrol
// skips a draft that carries no reason, so it would not have come back when the
// lift ran again either.
//
// With the reason and the status in the file the way back already exists:
// refresh.mjs re-reads the status on its rotation, drafts included, and
// repair-held-posts.mjs releases a `closed` hold the night the file reads
// OPERATIONAL (audit-closed-venues.mjs --drafts).
import { editFrontmatter, readFrontmatter } from './frontmatter-edit.mjs';

// The spelling repair-held-posts.mjs keys its re-check on.
export const CLOSED_HOLD = 'closed';

/**
 * The text of a guide whose venue Google says is not trading.
 * Another hold already written there stays: both have to clear before the guide
 * goes back up. A guide with a decision on it (heldFinal) keeps its reason.
 * @param {string} raw the guide file
 * @param {string} status Google's businessStatus, anything but OPERATIONAL
 */
export function holdAsClosed(raw, status) {
  if (!status || status === 'OPERATIONAL') throw new Error(`not a closed status: ${status}`);
  const data = readFrontmatter(raw);
  if (!data?.place) throw new Error('no readable place block to record the status in');
  const reasons = String(data.heldReason ?? '').split('+').map((s) => s.trim()).filter(Boolean);
  if (!data.heldFinal && !reasons.includes(CLOSED_HOLD)) reasons.push(CLOSED_HOLD);
  return editFrontmatter(raw, {
    draft: true,
    ...(reasons.length ? { heldReason: reasons.join('+') } : {}),
    place: { ...data.place, businessStatus: status },
  });
}
