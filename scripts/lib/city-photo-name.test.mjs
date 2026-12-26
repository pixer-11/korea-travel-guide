import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cityPhotoNameProblem, statesIn, hasCity } from './city-photo-name.mjs';

const ohio = { region: 'Columbus', country: 'United States', venue: 'The Bluestone', about: 'EVNNE play The Bluestone in Columbus, Ohio.' };
const at = (region, country, more = {}) => ({ region, country, ...more });

test('the files the city tier really placed are refused by their names', () => {
  assert.equal(cityPhotoNameProblem('Columbus_Bridge-Columbus_MS.jpg', ohio), 'somewhere in Mississippi');
  assert.match(cityPhotoNameProblem('Old_Frisco_Depot,_550_West_Dickson,_Fayetteville,_Washington_County,_AR_HABS_ARK,72-FAYV,4-1.tif', at('Frisco', 'United States', { about: 'Frisco, Texas' })), /old|Arkansas/);
  assert.equal(cityPhotoNameProblem('31932-Dresden-1997-wie_31931-Brück_&_Sohn_Kunstverlag.jpg', at('Dresden', 'Germany')), 'an old photograph');
  assert.equal(cityPhotoNameProblem('Coliseum_exterior_photo_ca_1922.jpg', at('Toronto', 'Canada', { venue: 'Coliseum', venuePhoto: true })), 'an old photograph');
  for (const [f, r, c] of [['Ulaanbaatar,_Mongolia_(ASTER).jpg', 'Ulaanbaatar', 'Mongolia'], ['Ulaanbaatar_Pollution.jpg', 'Ulaanbaatar', 'Mongolia'],
    ['TRIAL_MART,_Gimhae,_South_Korea,_2015-05-07.jpg', 'Gimhae', 'South Korea'], ['Boutique_Lancel,_Champs_Elysées,_Paris.jpg', 'Paris', 'France'],
    ['Farnsworth_&_Chambers_Building_Houston_NASA_HQ.jpg', 'Houston', 'United States']]) {
    assert.equal(cityPhotoNameProblem(f, at(r, c)), 'not a view of the city', f);
  }
  assert.equal(cityPhotoNameProblem('Al-Furqon_mosque_interior_Denpasar.jpg', at('Denpasar', 'Indonesia')), 'taken indoors');
});

test('a namesake town in America is not the city, in either direction', () => {
  assert.equal(cityPhotoNameProblem('London,_Ontario_skyline.jpg', at('London', 'United Kingdom')), 'somewhere in Ontario');
  assert.equal(cityPhotoNameProblem('Paris_Texas_Eiffel_Tower.jpg', at('Paris', 'France')), 'somewhere in Texas');
  assert.equal(cityPhotoNameProblem('Columbus-ohio-skyline-panorama.jpg', ohio), '');
  assert.equal(cityPhotoNameProblem('Downtown_Austin_TX_skyline.jpg', at('Austin', 'United States', { about: '1100 Congress Ave, Austin, TX 78701, USA' })), '');
  // Unknown state: skipping one candidate is free, showing the wrong town is not.
  assert.equal(cityPhotoNameProblem('Arlington_Virginia_skyline.jpg', at('Arlington', 'United States', { about: 'AT&T Stadium, Texas' })), 'somewhere in Virginia');
});

test('ordinary city views pass', () => {
  for (const [f, r, c, more] of [
    ['Granada_and_Sierra_Nevada.jpg', 'Granada', 'Spain'], ['Tbilisi,_Georgia_-_panorama.jpg', 'Tbilisi', 'Georgia'], ['New_York_City_skyline.jpg', 'New York', 'United States'],
    ['Kansas_City_skyline.jpg', 'Kansas City', 'United States'], ['Oblast_Museum_Almaty.jpg', 'Almaty', 'Kazakhstan'], ['MANILA_SKYLINE_AT_NIGHT_IN_MAY.jpg', 'Manila', 'Philippines'],
    ['Seoul_Tower_DD_12-14_HDR.jpg', 'Seoul', 'South Korea'], ['LA_skyline_from_Griffith.jpg', 'Los Angeles', 'United States'], ['Quebec_City_old_town.jpg', 'Quebec City', 'Canada'],
    ['Smithfield_Market_Dublin.jpg', 'Dublin', 'Ireland'], ['2018_Kuala_Lumpur_KLCC.jpg', 'Kuala Lumpur', 'Malaysia'],
  ]) assert.equal(cityPhotoNameProblem(f, at(r, c, more)), '', f);
  // The venue's own hall may be photographed from inside.
  assert.equal(cityPhotoNameProblem('Carnegie_Hall_interior.jpg', at('New York', 'United States', { venue: 'Carnegie Hall', venuePhoto: true })), '');
});

test('state names: whole words, West Virginia once, codes only in capitals', () => {
  assert.deepEqual(statesIn('Harpers Ferry West Virginia'), ['West Virginia']);
  assert.deepEqual(statesIn('ms columbus', { codes: true }), []);
  assert.deepEqual(statesIn('Beach IN SUMMER OR ME', { codes: true }), []);
});

test('a guide filed under a country has no city to show; a city-state has', () => {
  assert.equal(hasCity('Spain', 'Spain'), false);
  assert.equal(hasCity('Singapore', 'Singapore'), true);
  assert.equal(hasCity('Madrid', 'Spain'), true);
});
