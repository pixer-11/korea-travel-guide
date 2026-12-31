// Take the cover off a guide so that it stays off.
//
// Four places remember a cover besides the guide itself, and each can bring it
// back: the verdict store (the patrol asks it before spending a vision call),
// the proof that a photo came from the act's own category, the list of event
// covers a person has read, and the pin. The pin was the one reject-hero.mjs
// did not know: reassert-hero-pins.mjs restores every pinned cover a run
// removed, so refusing a pinned photo by hand lasted until the next job
// (found 2026-12-31).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readFrontmatter, withoutHero } from './frontmatter-edit.mjs';
import { loadHeroPins, saveHeroPins, isPinnedHero } from './hero-pins.mjs';
import { recordHeroVerdict } from './vision-check.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const read = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : {});

/**
 * @param {string} slug
 * @param {string|null} reason  written to the verdict store as a refusal; null = the photo itself is not refused
 * @returns {Promise<string|null>} the url taken off, or null when the guide has no cover
 */
export async function takeHeroOff(slug, reason, { root = ROOT, record = recordHeroVerdict } = {}) {
  const path = `${root}src/content/posts/${slug}.md`;
  const raw = readFileSync(path, 'utf8');
  const url = readFrontmatter(raw)?.heroImage?.url;
  if (!url) return null;
  if (reason) await record(slug, url, 'MISMATCH', reason.slice(0, 200));
  writeFileSync(path, withoutHero(raw));
  const proofPath = `${root}data/performer-category-heroes.json`, readPath = `${root}data/event-hero-identity-reviewed.json`, pinPath = `${root}data/hero-pins.json`;
  const proof = read(proofPath), reviewed = read(readPath), pins = loadHeroPins(pinPath);
  if (proof[slug]?.url === url) { delete proof[slug]; writeFileSync(proofPath, JSON.stringify(proof, null, 1) + '\n'); }
  if (reviewed[slug] === url) { delete reviewed[slug]; writeFileSync(readPath, JSON.stringify(reviewed, null, 1) + '\n'); }
  if (isPinnedHero(pins, slug, url)) { delete pins[slug]; saveHeroPins(pins, pinPath); }
  return url;
}
