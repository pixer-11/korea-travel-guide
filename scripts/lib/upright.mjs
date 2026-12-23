import sharp from 'sharp';

/**
 * A downloaded photo, standing the way it was meant to be seen.
 *
 * A camera may store a photo lying down with a note "turn me" (EXIF
 * orientation). sharp drops the note without turning, so the copy lies on its
 * side: the OMSI guide in Portland led with a sideways escalator until
 * 2026-12-24. Wikimedia's thumbnails arrive already turned, originals do not.
 * Every script that shrinks or crops a downloaded photo passes it through here.
 *
 * @param {Buffer} buf
 * @returns {Promise<Buffer>} the same buffer when there is nothing to turn
 */
export async function upright(buf) {
  const { orientation } = await sharp(buf).metadata();
  return orientation > 1 ? sharp(buf).rotate().jpeg({ quality: 95 }).toBuffer() : buf;
}
