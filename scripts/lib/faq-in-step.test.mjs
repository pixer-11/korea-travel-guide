import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { faqInStep } from './faq-in-step.mjs';

const q = (n) => ({ q: `¿${n}?`, a: `${n}.` });

test('an English page without questions gets a translation without questions', () => {
  assert.deepEqual(faqInStep([q('uno'), q('dos')], []), []);
  assert.deepEqual(faqInStep([q('uno')], undefined), []);
});

test('every question the English asks is kept, in order, and an extra one is not', () => {
  const three = [q('uno'), q('dos'), q('tres')];
  assert.deepEqual(faqInStep(three, three), three);
  assert.deepEqual(faqInStep(three, three.slice(0, 2)), three.slice(0, 2));
  assert.deepEqual(faqInStep('not a list', three), []);
  assert.deepEqual(faqInStep([q('uno'), { q: '¿sin respuesta?' }], three), [q('uno')]);
});

test('the daily audit reports a translation that answers more than the English asks', () => {
  const audit = fileURLToPath(new URL('../audit-translations.mjs', import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'wa-faq-in-step-'));
  const page = (title, faq) => `---\ntitle: "${title}"\ndescription: "A temple."\nsrcHash: aaaaaaaaaaaa\n${faq}---\n\n${title}.\n`;
  const list = (n) => (n ? `faq:\n${Array.from({ length: n }, (_, i) => `  - q: "¿Pregunta ${i}?"\n    a: "Respuesta ${i}."\n`).join('')}` : 'faq: []\n');
  try {
    for (const d of ['posts', 'i18n/es']) mkdirSync(join(dir, 'src/content', d), { recursive: true });
    const put = (en, es) => {
      writeFileSync(join(dir, 'src/content/posts/temple.md'), page('Temple', list(en)));
      writeFileSync(join(dir, 'src/content/i18n/es/temple.md'), page('Templo', list(es)));
      return spawnSync(process.execPath, [audit], { cwd: dir, encoding: 'utf8' });
    };
    const more = put(0, 2);
    assert.match(more.stdout, /FAQ-NOT-IN-ENGLISH/);
    assert.notEqual(more.status, 0);
    for (const [en, es] of [[2, 2], [0, 0], [2, 1]]) assert.doesNotMatch(put(en, es).stdout, /FAQ-NOT-IN-ENGLISH/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
