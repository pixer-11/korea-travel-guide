import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isModelRemark, modelRemark, dropOpeningRemark, fieldNameIn, fieldNameShown } from './model-remark.mjs';

test('the line that stood on the live page for three months is caught', () => {
  const body = 'Here is the repaired markdown body:\n\nYou come down Empress Place with the Singapore River on one side.';
  assert.equal(modelRemark(body), 'Here is the repaired markdown body:');
  assert.equal(dropOpeningRemark(body), 'You come down Empress Place with the Singapore River on one side.');
  assert.equal(dropOpeningRemark(body.replace(/\n/g, '\r\n')), 'You come down Empress Place with the Singapore River on one side.');
});

test('introductions and afterwords in every language of the site', () => {
  for (const line of [
    "Sure! Here's the corrected article:",
    'Below is the rewritten section.',
    '**Changes made:**',
    'I have removed the invented figures and kept the headings.',
    "I've corrected the opening hours.",
    'Let me know if you want a shorter version.',
    '다음은 수정된 본문입니다:',
    '아래는 번역한 글입니다.',
    '以下は修正後の本文です。',
    '以下是修改后的正文：',
    'Aquí tienes el texto corregido:',
    'A continuación, la versión traducida:',
  ]) assert.ok(isModelRemark(line), line);
  assert.equal(modelRemark('Now I have enough information to write the guide.\n\nTokyo.'), 'Now I have enough information to write the guide.');
  assert.equal(modelRemark('충분한 정보를 모았습니다.\n\n도쿄.'), '충분한 정보를 모았습니다.');
});

test('a guide that introduces its own list is not a remark', () => {
  for (const line of [
    'Here is what regulars usually do:',
    "Here's a route that fits inside the opening hours:",
    'Here are the facts for this edition:',
    'Here is the layout as most gig-goers find it:',
    'This is the version most visitors remember.',
    'The fixed menu is the short version of the full one.',
    '다음은 리엘이 공개한 예시 메뉴입니다. 계절에 따라 실제 메뉴는 달라질 수 있습니다.',
    '여기서 자연스럽게 이어 가기 좋은 곳은 다음과 같습니다.',
    '以下はLielleが公開しているコースの一例です。季節によって内容が変わることがあります。',
    '以下是当地人和常客们常遵循的几个实用小习惯：',
    'A continuación, el recorrido habitual:',
    'The original palace was rewritten into legend by its guides.',
  ]) assert.equal(isModelRemark(line), false, line);
  // The researcher's opener counts only as the first line, as before.
  assert.equal(modelRemark('Tokyo station.\n\nI now prefer the east exit.'), '');
  const body = 'Here is what regulars usually do:\n\n- Come early.';
  assert.equal(dropOpeningRemark(body), body);
  assert.equal(dropOpeningRemark(''), '');
});

test('a key of our own data in a sentence is found in every language', () => {
  assert.equal(fieldNameIn('With localSignals pointing to a quieter spot, you can often find space.'), 'localSignals');
  assert.equal(fieldNameIn('価格帯は手頃(priceLevel 1)なので、気軽に立ち寄れます。'), 'priceLevel');
  assert.equal(fieldNameIn('El nivel de precios es económico (priceLevel 1).'), 'priceLevel');
  assert.equal(fieldNameIn('The weekendBusy hours run from 11am.'), 'weekendBusy');
  assert.equal(fieldNameIn("It's mid-range (price level 2 of 4), so expect moderate prices."), 'price level 2');
  assert.equal(fieldNameIn('Expect a mid-range, price-level-2 bill for coffee and a snack.'), 'price-level-2');
  assert.equal(fieldNameShown({ title: 'Garden to Table', faq: [{ q: 'How much does a meal cost?', a: 'It has priceLevel 1.' }] }), 'priceLevel');
  assert.equal(fieldNameShown({ quickAnswer: 'openingHours are not given.' }), 'openingHours');
});

test('the same words as a person writes them are left alone', () => {
  for (const s of [
    'Opening hours are posted at the gate, and the price level is fair.',
    'Getting there is half the fun. Weekday mornings are quiet, weekends busy.',
    'The lead photo shows the old bridge.',
    'There are hotels at every price level, and the price level is mid-range for the Old Town.',
    'Entry rules: bring the passport you booked with.',
  ]) assert.equal(fieldNameIn(s), '', s);
  // The keys themselves stand in every file's front matter; only what is printed counts.
  assert.equal(fieldNameShown({ title: 'Harbin', place: { openingHours: ['Monday: Closed'], priceLevel: 1 }, faq: [] }), '');
  assert.equal(fieldNameShown(undefined), '');
});
