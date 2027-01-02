import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { LANGS, applyItem, dueEdits, editText } from './dated-edits.mjs';
import { srcHashOfPostFile, storedHashIn } from './src-hash.mjs';
import { readFrontmatter } from './frontmatter-edit.mjs';

const sha = (t) => createHash('sha1').update(t).digest('hex').slice(0, 12);
const CUT = { en: 'It is closed for maintenance from 12 to 18 January 2027.', ko: '2027년 1월 12일부터 18일까지 점검으로 문을 닫습니다.', ja: '2027年1月12日から18日まで保守のため休館します。', es: 'Cierra por mantenimiento del 12 al 18 de enero de 2027.', zh: '2027年1月12日至18日因维护闭馆。' };
const file = (l, hash) => `---
title: House
${l === 'en' ? "updatedDate: '2026-12-31'" : `slug: house\nsrcHash: '${hash}'`}
description: ${l === 'en' ? 'A house by the sea.' : 'x'}
quickAnswer: Open daily. ${CUT[l]} Book a table.
faq:
  - q: When?
    a: ${CUT[l]} Otherwise daily.
---

Daily from ten. ${CUT[l]}

${CUT[l]}

Last words.
`;
const en = file('en');
const files = Object.fromEntries(LANGS.map((l) => [l, l === 'en' ? en : file(l, srcHashOfPostFile(en))]));
const item = { after: '2027-01-18', slug: 'house', edits: Object.fromEntries(LANGS.map((l) => [l, [[CUT[l], '']]])) };

test('an item is due the day after its last day, not on it', () => {
  assert.equal(dueEdits([item], '2027-01-18').length, 0);
  assert.equal(dueEdits([item], '2027-01-19').length, 1);
});

test('the sentence goes from every place it stands, with the space beside it', () => {
  const r = applyItem(files, item, { today: '2027-01-19' });
  const d = readFrontmatter(r.files.en);
  assert.equal(d.quickAnswer, 'Open daily. Book a table.');
  assert.equal(d.faq[0].a, 'Otherwise daily.');
  assert.equal(d.updatedDate, '2027-01-19');
  assert.ok(r.files.en.endsWith('\nDaily from ten.\n\nLast words.\n'), r.files.en);
  for (const l of LANGS) assert.ok(!r.files[l].includes('2027-01-18') && !r.files[l].includes(CUT[l]), l);
});

test('the translations stay fresh, and one that was stale stays stale', () => {
  const r = applyItem({ ...files, ja: files.ja.replace(/srcHash: '.*'/, "srcHash: 'aaaaaaaaaaaa'") }, item, { today: '2027-01-19' });
  const now = srcHashOfPostFile(r.files.en);
  assert.equal(storedHashIn(r.files.ko), now);
  assert.equal(storedHashIn(r.files.ja), 'aaaaaaaaaaaa');
});

test('the stamps of the weekly reading and the judging go along only when they were right', () => {
  const body = en.split('---\n').slice(2).join('---\n');
  const seen = { house: { bodyHash: sha(body) } }, quality = { 'ko/house': { hash: sha(files.ko) }, 'zh/house': { hash: 'old' } };
  const r = applyItem(files, item, { today: '2027-01-19', seen, quality });
  assert.equal(seen.house.bodyHash, sha(r.files.en.split('---\n').slice(2).join('---\n')));
  assert.equal(quality['ko/house'].hash, sha(r.files.ko));
  assert.equal(quality['zh/house'].hash, 'old');
});

test('a guide that reads otherwise in one language is left alone in all', () => {
  assert.match(applyItem({ ...files, es: files.es.replaceAll(CUT.es, 'Cerrado.') }, item, { today: '2027-01-19' }).why, /^es: not there/);
  assert.match(applyItem(files, { ...item, edits: { ...item.edits, zh: undefined } }, { today: '2027-01-19' }).why, /zh is missing/);
  assert.match(applyItem({ ...files, ko: '' }, item, { today: '2027-01-19' }).why, /ko is missing/);
});

test('a new text instead of the old one, CRLF kept, and no empty line left behind', () => {
  const crlf = en.replaceAll('\n', '\r\n');
  const r = editText(crlf, [[CUT.en, 'It opens every day.']]);
  assert.ok(r.text.includes('Daily from ten. It opens every day.\r\n') && !/[^\r]\n/.test(r.text));
  assert.match(editText(en.replace('Last words.', `- ${CUT.en}\n- Last words.`), [[CUT.en, '']]).why, /nothing would be left/);
  const list = en.replace('Last words.', `- One\n- ${CUT.en}\n- Two`);
  assert.ok(editText(list, [[`- ${CUT.en}`, ''], [CUT.en, '']]).text.endsWith('\n\n- One\n- Two\n'));
  assert.match(editText(en.replace('Otherwise daily.', ''), [[CUT.en, '']]).why, /nothing would be left/);
});

test('the nightly job runs it and commits what it changes', () => {
  const yml = readFileSync(new URL('../../.github/workflows/refresh.yml', import.meta.url), 'utf8');
  assert.match(yml, /node scripts\/apply-dated-edits\.mjs/);
  const add = yml.slice(yml.indexOf('git add src/content/posts'), yml.indexOf('git diff --staged --name-only --diff-filter=D'));
  for (const f of ['data/dated-edits.json', 'data/full-audit-seen.json', 'data/translation-quality.json', 'src/content/i18n']) assert.ok(add.includes(f), f);
  assert.ok(yml.indexOf('apply-dated-edits.mjs') < yml.indexOf('git add src/content/posts'));
});
