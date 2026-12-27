import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSentenceEnd, lastSentenceEnd, nextSentenceEnd, bracketsBalanced, closeDanglingBracket, endsInAbbreviation } from './sentence-boundary.mjs';
import { endsMidThought } from './rewrite-guard.mjs';

// The post that caused this file: the dot in the street abbreviation was read
// as the end of a sentence, so the description shipped clipped inside an
// address with the bracket left open.
const LYON = "Jardin des Curiosités is a small hilltop garden in Lyon's Fourvière district (8 Pl. de l'Abbé Larue, 69005) with sweeping views over the Saône and the city's rooftops. It's open daily 8am–10pm.";

test('an abbreviation dot is not a sentence end', () => {
  const i = LYON.indexOf('Pl.') + 2;
  assert.equal(LYON[i], '.');
  assert.equal(isSentenceEnd(LYON, i), false);
});

test('the bandung-wheels shape ("No. 65") is not a sentence end either', () => {
  const s = 'A rental counter on Jl. R.E. Martadinata No. 65 with helmets included.';
  for (const frag of ['Jl.', 'No.']) {
    const i = s.indexOf(frag) + frag.length - 1;
    assert.equal(isSentenceEnd(s, i), false, `${frag} treated as a sentence end`);
  }
});

test('a real sentence end still counts', () => {
  const i = LYON.indexOf('rooftops.') + 'rooftops'.length;
  assert.equal(isSentenceEnd(LYON, i), true);
});

test('a boundary that would strand an open bracket is rejected', () => {
  const s = 'A garden (open daily. Bring a picnic) above the river.';
  const i = s.indexOf('daily.') + 'daily'.length;
  assert.equal(isSentenceEnd(s, i), false);
});

test('lastSentenceEnd skips abbreviations and finds the real one', () => {
  const cut = LYON.slice(0, 175); // past the first sentence, short of the second
  const i = lastSentenceEnd(cut, 60);
  assert.equal(cut.slice(0, i + 1).trim().endsWith("city's rooftops."), true);
});

test('lastSentenceEnd returns -1 when only abbreviations are in range', () => {
  assert.equal(lastSentenceEnd(LYON.slice(0, 100), 60), -1);
});

test('nextSentenceEnd reaches past the budget to the first real end', () => {
  const i = nextSentenceEnd(LYON, 100);
  assert.equal(LYON.slice(0, i + 1).endsWith("city's rooftops."), true);
});

// The guard has to cut both ways: catch the clips, and stay quiet on the
// endings that legitimately close a sentence. Both shapes are live on the site.
test('endsInAbbreviation flags a clip', () => {
  for (const s of [
    'A leafy, patio-filled all-day café on Jl.',
    'An open-air food court on Jl. Gajah Mada No.',
    'Best visited around sunset for views over the park, Mt.',
    'A gated park built in 1721 and framed by St.',
    "A hilltop garden in Lyon's Fourvière district (8 Pl.",
  ]) assert.equal(endsInAbbreviation(s), true, s);
});

test('endsInAbbreviation stays quiet on real sentence ends', () => {
  for (const s of [
    'A five-round main event between Magomed Ankalaev and Khalil Rountree Jr.',
    'It sits at the northwest corner of Millennium Park, 201 E Randolph St.',
    'The market runs the length of Orchard Rd.',
    'A quiet grill house on Mina Street.',
  ]) assert.equal(endsInAbbreviation(s), false, s);
});

test('bracketsBalanced counts full-width brackets too', () => {
  assert.equal(bracketsBalanced('a (b) c'), true);
  assert.equal(bracketsBalanced('a (b c'), false);
  assert.equal(bracketsBalanced('京都（祇園）'), true);
});

test('closeDanglingBracket drops the unclosed tail and closes the sentence', () => {
  assert.equal(closeDanglingBracket('A hilltop garden (8 Pl'), 'A hilltop garden.');
  assert.equal(closeDanglingBracket('Already fine.'), 'Already fine.');
});

test('a lone capital after a label word ends a sentence; a bare initial still does not (11-06)', () => {
  for (const s of ['The nearest station is EUR Palasport on Metro Line B.', 'Leave by Exit A.', 'Flights use Terminal C.', 'Seats are in Block D.']) {
    assert.equal(isSentenceEnd(s, s.length - 1), true, s);
    assert.equal(endsInAbbreviation(s), false, s);
  }
  assert.equal(endsMidThought('The nearest station is EUR Palasport on Metro Line B.'), false);
  // Initials and medial abbreviations are untouched.
  for (const s of ['Written by J.', 'on Jl. R.E. Martadinata No.', 'Meet at the corner of Main and B.']) {
    assert.equal(endsInAbbreviation(s), true, s);
  }
});

test('mid-text, a label letter stays medial so a clipper never cuts a name (Codex 11-06)', () => {
  const s = 'Housed inside Building B. Lee Hall, the annex.';
  assert.equal(isSentenceEnd(s, s.indexOf('B.') + 1), false);
  assert.equal(lastSentenceEnd(s.slice(0, 30)), -1);
});

// 2026-12-26: six live descriptions stopped at a street word the list did not know
// ("…sits at ул. 4.6★", "…bookshop at Av. 4.8★", "…on Av.").
test('a street word in front of its name never ends a sentence, in any of the languages the addresses use', () => {
  for (const s of ['The museum in Semey, Kazakhstan, sits at ул.', 'A 1919 theatre turned bookshop at Av.', 'A Mexican restaurant at Av. 10 Ote.',
    'It is on the Ctra.', 'The market is on Đ.', 'The office is at Gral.', 'It stands on просп.', 'Meet at пл.', 'The mosque is on көш.', 'The café is at д.']) {
    assert.equal(endsInAbbreviation(s), true, s);
  }
  const s = 'Dostoevsky House Museum sits at ул. Достоевского 118. It opens at ten.';
  assert.equal(isSentenceEnd(s, s.indexOf('ул.') + 2), false);
  assert.equal(isSentenceEnd(s, s.indexOf('118.') + 3), true);
});

// 2026-12-28: six live search snippets stopped inside a name ("…designed by I.M. 4.3★",
// "…the old-town quarter below Groß St. 4.5★", "…in the Old Town/St. 4.6★").
test('initials run together and a saint after a slash stand before a name', () => {
  for (const s of ['a slanted silver cone designed by I.M.', 'an open-air rooftop bar on Jl. L. L. R.E.', 'the old-town quarter below Groß St.', 'on Front Street East, in the Old Town/St.', 'a novel by J.R.R.']) {
    assert.equal(endsInAbbreviation(s), true, s);
  }
  const s = "Macao Science Center is a slanted silver cone designed by I.M. Pei's practice. It opens at ten.";
  assert.equal(isSentenceEnd(s, s.indexOf('I.M.') + 3), false);
  assert.equal(lastSentenceEnd(s.slice(0, 70)), -1);
  assert.equal(isSentenceEnd(s, s.indexOf('practice.') + 8), true);
});

test('a country, a time, a measure, a century and a possessive end a sentence', () => {
  for (const s of ['The largest market in the U.S.', 'It is five minutes from Union Station in Washington, D.C.', 'Doors open at 8 P.M.', 'The deck is at 450 m.', 'Abierta de 6 a 22 h.',
    'Tallados a mediados del siglo I.', "It stands right above the Ruins of St. Paul's.", 'It stands beside St. Paul’s.']) {
    assert.equal(endsInAbbreviation(s), false, s);
    assert.equal(isSentenceEnd(s, s.length - 1), true, s);
  }
  assert.equal(endsInAbbreviation("the bar called 'J."), true, 'an opening quote before an initial');
});

test('the words that come after a name still end a sentence', () => {
  for (const s of ['The show stars Jimmy Carr.', 'It is on Istiklal Cd.', 'The bar is on Torstr.', 'The café is in Almaty.',
    'Музей стоит на берегу.', 'They play in the Prom.', 'It is a five-minute walk to the Pavilion.', 'The gate is by the canal.']) {
    assert.equal(endsInAbbreviation(s), false, s);
  }
});
