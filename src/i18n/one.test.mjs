import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { one } from './one.mjs';

test('하나면 단수로 적는다', () => {
  assert.equal(one('1 guides', 'en'), '1 guide');
  assert.equal(one('1 countries · 100 guides', 'en'), '1 country · 100 guides');
  assert.equal(one('1 lugares · 1 guías', 'es'), '1 lugar · 1 guía');
  assert.equal(one('Africa 1 países', 'es-ES'), 'Africa 1 país');
  assert.equal(one('In 1 days', 'en'), 'In 1 day');
  assert.equal(one('Faltan 1 días', 'es'), 'Falta 1 día');
  assert.equal(one('1 places were shared with you.', 'en'), '1 place was shared with you.');
  assert.equal(one('1 good places to go in April', 'en'), '1 good place to go in April');
  assert.equal(one('1 buenos destinos para abril', 'es'), '1 buen destino para abril');
});

test('둘 이상, 소수, 다른 언어, 모르는 낱말은 그대로', () => {
  for (const [t, l] of [['21 guides', 'en'], ['1,001 guides', 'en'], ['4.1 places', 'en'], ['가이드 1편', 'ko'], ['1 篇指南', 'zh'], ['1 metros', 'es'], ['Formula 1 events in Singapore', 'en'], ['Faltan 21 días', 'es'], ['11 places were shared with you.', 'en']]) assert.equal(one(t, l), t);
});

test('개수를 채우는 목록 화면들이 실제로 부른다', () => {
  for (const f of ['DestinationsIndex', 'RegionsIndex', 'EssentialsCountryHub', 'ContinentHub', 'WhenToGoIndex', 'MyTripPage', 'EsimPage', 'TripChecklist', 'ItineraryIndex', 'events/EventsPicks']) assert.match(readFileSync(new URL(`../components/${f}.astro`, import.meta.url), 'utf8'), /\bone\(/, f);
  for (const f of ['events-strings.ts', 'home-strings.ts', 'itinerary-ui-strings.ts']) assert.match(readFileSync(new URL(`./${f}`, import.meta.url), 'utf8'), /return one\(/, f);
});
