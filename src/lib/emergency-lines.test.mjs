import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dialable, emergencyLines } from './emergency-lines.mjs';

// Singapore's cards as the refresh of 2027-01-01 wrote them.
const EN = [
  { number: '999', label: 'Police', note: 'Police Emergency SMS (when unsafe to talk) at 70999' },
  { number: '995', label: 'Fire or ambulance (SCDF)', note: 'SMS channel at 70995; non-emergency conveyance charged around S$274' },
  { number: '6262 6262', label: 'NurseFirst helpline', note: 'For non-urgent medical advice from trained nurses' },
];
const KO = ['말하기 어려운 상황에서는 70999로 경찰 긴급 SMS', 'SMS 채널 70995; 비응급 이송 시 약 S$274 부과', '훈련된 간호사의 비긴급 의료 상담용'];
const rows = (notes) => EN.map((n, i) => ({ ...n, note: notes?.[i] ?? n.note, en: n.label, enNote: n.note }));

test('a text-only number in a note becomes a line of its own, right after the voice line', () => {
  const out = emergencyLines(rows());
  assert.deepEqual(out.map((n) => n.number), ['999', '70999', '995', '70995', '6262 6262']);
  assert.equal(out[0].note, '');
  assert.equal(out[1].label, 'Police Emergency SMS (when unsafe to talk) at 70999');
  assert.equal(out[3].label, 'SMS channel at 70995');
  assert.equal(out[2].note, 'non-emergency conveyance charged around S$274');
  assert.match(out[1].en, /sms/i); // what makes the page open the messages app
});

test('a translated note is cut at the same number', () => {
  const out = emergencyLines(rows(KO));
  assert.equal(out[1].label, '말하기 어려운 상황에서는 70999로 경찰 긴급 SMS');
  assert.equal(out[2].note, '비응급 이송 시 약 S$274 부과');
});

test('a number that already has its own card, or a line that takes both, stays as it is', () => {
  const own = [{ number: '999', label: 'Police', note: 'SMS 70999', en: 'Police', enNote: 'SMS 70999' }, { number: '70999', label: 'Police SMS', note: '', en: 'Police SMS', enNote: '' }];
  assert.deepEqual(emergencyLines(own), own);
  const both = [{ number: '112', label: 'Police', note: 'free call; SMS also possible', en: 'Police', enNote: 'free call; SMS also possible' }];
  assert.deepEqual(emergencyLines(both), both);
});

test('"118 or 119" is two numbers in every language, never 118119', () => {
  for (const number of ['118 or 119', '118 또는 119', '118または119', '118 o 119', '118或119', '118/119']) {
    const out = emergencyLines([{ number, label: 'Ambulance', note: 'n', en: 'Ambulance', enNote: 'n' }]);
    assert.deepEqual(out.map((n) => n.number), ['118', '119'], number);
    assert.deepEqual(out.map((n) => n.note), ['n', '']);
  }
  assert.equal(dialable('118 또는 119'), null);
});

test('only one plain number can be dialled', () => {
  assert.equal(dialable('+852 2527 7177'), '+85225277177');
  assert.equal(dialable('050-3816-2787'), '05038162787');
  assert.equal(dialable('(01) 460-1060'), '014601060');
  for (const not of ['VHF Channel 16', 'VHF 채널 16', '16频道', '111 TXT', '', undefined]) assert.equal(dialable(not), null, String(not));
});

test('the cards of every country give the same numbers to dial in all five languages', () => {
  const { countries } = JSON.parse(readFileSync(new URL('../../data/essentials-facts.json', import.meta.url), 'utf8'));
  for (const [name, c] of Object.entries(countries)) {
    const en = c.en?.emergency?.numbers ?? [];
    const lines = (lang) => emergencyLines((c[lang]?.emergency?.numbers ?? []).map((n, i) => ({ ...n, en: en[i]?.label, enNote: en[i]?.note }))).map((n) => dialable(n.number));
    for (const lang of ['ko', 'ja', 'es', 'zh']) if (c[lang]?.emergency?.numbers?.length) assert.deepEqual(lines(lang), lines('en'), `${name} ${lang}`);
  }
});
