// 12-01: the HERO prompt accepted "a dish clearly photographed inside a real
// venue setting", so five food and drink close-ups became heroes in one night,
// against photo rule 3 (07-28): a close-up does not identify a venue.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('./vision-check.mjs', import.meta.url), 'utf8');
const hero = src.slice(src.indexOf('export async function verifyHeroImage'), src.indexOf('export async function auditHeroImage'));

test('the hero prompt rejects food, drink and menu close-ups unless the venue is visible', () => {
  assert.ok(hero.length > 1000, 'hero function not found');
  assert.match(hero, /A dish, drink or menu close-up — even on a real table — is NOT the place: REJECT it unless the venue itself/);
  assert.doesNotMatch(hero, /or a dish clearly photographed inside a real venue setting\)/);
});
test('the gallery prompt keeps the same rule', () => {
  assert.match(src, /A dish on a plain table, a drink or a menu close-up does NOT identify a venue/);
});
