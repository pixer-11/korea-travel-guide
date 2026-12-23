// The phone-size copy of a mirrored lead photo: /og/<hash>.webp (1200px) has
// /og/<hash>-p.webp (1000px) beside it. scripts/mirror-og-images.mjs uploads the
// small one first and writes the table entry last, so a mirrored photo always
// has both. Anything not in the mirror has no copy and gets ''.
export const PHONE_W = 1000;
export const PHONE_MEDIA = '(max-width: 640px)';

/** @param {string | null | undefined} src "/og/<hash>.webp" or the bare "<hash>.webp" */
export function phonePhoto(src) {
  const m = String(src ?? '').match(/^(\/og\/)?([0-9a-f]{16})\.webp$/);
  return m ? `${m[1] ?? ''}${m[2]}-p.webp` : '';
}
