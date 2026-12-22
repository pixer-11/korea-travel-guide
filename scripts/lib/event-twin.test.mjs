// node --test scripts/lib/event-twin.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { eventKey, isEventTwin } from './event-twin.mjs';

const k = (title, region, country, start, end, venue) => eventKey({ title, region, country, start, end, venue });
const twin = (a, b) => isEventTwin(a, b) && isEventTwin(b, a);

test('the four live twins of 2026-10-05 are caught', () => {
  assert.ok(twin(
    k('EDC Korea (Electric Daisy Carnival): Dates, Tickets & Venue (Incheon)', 'Incheon', 'South Korea', '2026-10-03', '2026-10-04', 'INSPIRE Entertainment Resort'),
    k('Electric Daisy Carnival (EDC) Korea 2026: Dates, Tickets & Venue (Incheon)', 'Incheon', 'South Korea', '2026-10-11', '2026-10-11', 'INSPIRE Arena')));
  assert.ok(twin(
    k('Charlie Puth Seoul 2026: Dates, Tickets & Venue (Goyang)', 'Goyang', 'South Korea', '2026-10-11', '2026-10-11', 'Goyang Stadium'),
    k('Charlie Puth Concert: Dates, Tickets & Venue (Goyang)', 'Goyang', 'South Korea', '2026-10-17', '2026-10-18', 'Goyang Stadium')));
  assert.ok(twin(
    k("5SOS: Everyone's A Star! World Tour: Dates, Tickets & Venue (Manila)", 'Manila', 'Philippines', '2026-11-11', '2026-11-12', 'SM Mall of Asia Arena'),
    k("5 Seconds of Summer: Everyone's a Star! World Tour: Dates, Tickets & Venue (Pasay)", 'Pasay', 'Philippines', '2026-11-11', '2026-11-12', 'SM Mall of Asia Arena')));
  assert.ok(twin(
    k('Pertamina Grand Prix of Indonesia (MotoGP Mandalika): Dates, Tickets & Venue (Mandalika)', 'Mandalika', 'Indonesia', '2026-10-09', '2026-10-11', 'Pertamina Mandalika International Circuit'),
    k('MotoGP Indonesia (Pertamina Grand Prix of Indonesia): Dates, Tickets & Venue (Lombok)', 'Lombok', 'Indonesia', '2026-10-09', '2026-10-11', 'Pertamina Mandalika International Street Circuit')));
});

test('different events that share a city, a stadium or a generic word are not twins', () => {
  assert.ok(!twin(
    k('Istanbul Marathon: Dates, Tickets & Venue (Istanbul)', 'Istanbul', 'Turkey', '2026-11-01'),
    k('WTT Contender Istanbul: Dates, Tickets & Venue (Istanbul)', 'Istanbul', 'Turkey', '2026-11-10')));
  assert.ok(!twin(
    k('Palermo Marathon (Maratona Internazionale di Palermo): Dates, Tickets & Venue (Palermo)', 'Palermo', 'Italy', '2026-11-15'),
    k("Ravenna Marathon (Maratona di Ravenna Città d'Arte): Dates, Tickets & Venue (Ravenna)", 'Ravenna', 'Italy', '2026-11-07')));
  assert.ok(!twin(
    k('PLK Stade de France Concerts: What to Know (Paris)', 'Paris', 'France', '2026-09-04', '2026-09-05', 'Stade de France'),
    k('Jay-Z Stade de France 2026: Dates, Tickets & Venue (Saint-Denis)', 'Saint-Denis', 'France', '2026-09-10', '2026-09-10', 'Stade de France')));
  assert.ok(!twin(
    k('2026 Vietnam National Games: Dates, Tickets & Venue (Ho Chi Minh City)', 'Ho Chi Minh City', 'Vietnam', '2026-11-20', '2026-12-10'),
    k('Miss Charm 2026: Dates, Tickets & Venue (Ho Chi Minh City)', 'Ho Chi Minh City', 'Vietnam', '2026-12-05')));
  assert.ok(!twin(
    k('ITZY TUNNEL VISION World Tour – Taipei: What to Know (Taipei)', 'Taipei', 'Taiwan', '2026-09-05'),
    k('IVE World Tour 2026 "SHOW WHAT I AM" – Taipei: What to Know (Taipei)', 'Taipei', 'Taiwan', '2026-09-11')));
});

// 12-01: two city marathons on the same Sunday anchored on "marathon" alone.
test('city races on the same day in different cities are not twins; the same race in one city still is', () => {
  const kunming = k('Kunming Marathon: Dates, Tickets & Venue (Kunming)', 'Kunming', 'China', '2026-12-06', '2026-12-06', 'Yunnan Haigeng Hall');
  const shanghai = k('Shanghai Marathon: Dates, Tickets & Venue (Shanghai)', 'Shanghai', 'China', '2026-12-06', '2026-12-06', 'The Bund (start), Shanghai Stadium (finish)');
  assert.equal(kunming.anchor, 'marathon', 'the premise: both anchor on the generic word');
  assert.ok(!twin(kunming, shanghai));
  assert.ok(!twin(
    k('Shenzhen Marathon: Dates, Tickets & Venue (Shenzhen)', 'Shenzhen', 'China', '2026-12-06'),
    k('Guangzhou Marathon: Dates, Tickets & Venue (Guangzhou)', 'Guangzhou', 'China', '2026-12-07')));
  // same city, same race under two names: still caught through the place
  assert.ok(twin(shanghai, k('Shanghai International Marathon 2026: Dates, Tickets & Venue (Shanghai)', 'Shanghai', 'China', '2026-12-06')));
  // a distinctive anchor keeps the old 3-day rule
  assert.ok(twin(
    k('EDC Korea (Electric Daisy Carnival): Dates, Tickets & Venue (Incheon)', 'Incheon', 'South Korea', '2026-10-03', '2026-10-04'),
    k('EDC Korea 2026: Dates, Tickets & Venue (Seoul)', 'Seoul', 'South Korea', '2026-10-04', '2026-10-04')));
});

test('the same act in another country, or months later, is a different stop', () => {
  const a = k('The Weeknd After Hours Til Dawn Tour: Dates, Tickets & Venue (Singapore)', 'Singapore', 'Singapore', '2026-10-02');
  assert.ok(!twin(a, k('The Weeknd After Hours Til Dawn Tour: Dates, Tickets & Venue (Saitama)', 'Saitama', 'Japan', '2026-10-20')));
  assert.ok(!twin(a, k('The Weeknd After Hours Til Dawn Tour: Dates, Tickets & Venue (Singapore)', 'Singapore', 'Singapore', '2027-03-01')));
});

// Codex, 10-05: the alias answered "Frankfurt" and the plain spelling
// "frankfurt", so the same-place rule never saw one city.
test('an alias spelling of the city is the same place', () => {
  assert.equal(k('X Concert: Dates (Frankfurt am Main)', 'Frankfurt am Main', 'Germany', '2026-10-11').region,
    k('X Concert: Dates (Frankfurt)', 'Frankfurt', 'Germany', '2026-10-11').region);
  assert.ok(twin(
    k('Charlie Puth Concert: Dates, Tickets & Venue (Frankfurt am Main)', 'Frankfurt am Main', 'Germany', '2026-10-11'),
    k('Charlie Puth Concert: Dates, Tickets & Venue (Frankfurt)', 'Frankfurt', 'Germany', '2026-10-17')));
});

// 11-09: one marathon filed under its township and again under its county, a
// day apart in date. Written on names the alias table does not know, because
// the real pair now also agrees through it (Tianzhong → Changhua).
const townshipRace = k('Ohtawara Marathon (Golden Harvest Marathon): Dates, Tickets & Venue (Tochigi)', 'Tochigi', 'Japan', '2026-11-08');

test('an event named after the place of the other post is the same event', () => {
  assert.ok(twin(townshipRace,
    k("Japan's Golden Harvest Ohtawara Marathon: Dates, Tickets & Venue (Ohtawara)", 'Ohtawara', 'Japan', '2026-11-07')));
  assert.ok(twin(
    k('Tianzhong Marathon (Rice Heaven Marathon): Dates, Tickets & Venue (Changhua)', 'Changhua', 'Taiwan', '2026-11-08'),
    k("Taiwan's Rice Heaven Tianzhong Marathon: Dates, Tickets & Venue (Tianzhong)", 'Tianzhong', 'Taiwan', '2026-11-07')));
});

test('a name that is the other post\'s place proves nothing without a shared name word', () => {
  // "Tokyo Game Show" is held in Chiba; Ultra Japan and the sumo are in Tokyo.
  const tgs = k('Tokyo Game Show 2026 (TGS): Dates, Tickets & Venue (Chiba)', 'Chiba', 'Japan', '2026-09-17', '2026-09-20');
  assert.ok(!twin(tgs, k('Ultra Japan 2026: Dates, Tickets & Venue (Tokyo)', 'Tokyo', 'Japan', '2026-09-19', '2026-09-20')));
  assert.ok(!twin(tgs, k('September Grand Sumo Tournament (Aki Basho): Dates, Tickets & Venue (Tokyo)', 'Tokyo', 'Japan', '2026-09-13', '2026-09-27')));
});

test('the place in the name still needs the same country and the ten-day window', () => {
  assert.ok(!twin(townshipRace,
    k('Golden Harvest Ohtawara Marathon: Dates, Tickets & Venue (Ohtawara)', 'Ohtawara', 'Japan', '2026-12-01')));
  assert.ok(!twin(townshipRace,
    k('Golden Harvest Ohtawara Marathon: Dates, Tickets & Venue (Ohtawara)', 'Ohtawara', 'South Korea', '2026-11-08')));
});

// 12-22: four pairs were live with the same city, first day and last day.
const kv = (title, region, country, start, end, venue) => eventKey({ title, region, country, start, end, venue });
test('the same dates with the same act, market or contest are one event', () => {
  assert.ok(twin(kv('Skriptonit Tashkent Concert', 'Tashkent', 'Uzbekistan', '2027-02-27', '2027-02-27', 'Humo Arena'),
    kv('Skryptonite Tashkent Concert', 'Tashkent', 'Uzbekistan', '2027-02-27', '2027-02-27', 'Humo Arena')));
  assert.ok(twin(kv('Malaysia Open (BWF Super 1000)', 'Kuala Lumpur', 'Malaysia', '2027-01-21', '2027-01-31', 'Unifi Arena'),
    kv('2027 Malaysia Open (Petronas Malaysia Open) Badminton', 'Kuala Lumpur', 'Malaysia', '2027-01-21', '2027-01-31', 'Axiata Arena, Bukit Jalil')));
  assert.ok(twin(kv('Berlin WeihnachtsZauber Gendarmenmarkt', 'Berlin', 'Germany', '2026-11-23', '2026-12-31', 'Gendarmenmarkt'),
    kv('Gendarmenmarkt Christmas Market Berlin', 'Berlin', 'Germany', '2026-11-23', '2026-12-31', 'Gendarmenmarkt')));
});
test('two acts at one venue on one day, and two trade fairs in one centre, stay two events', () => {
  assert.ok(!twin(kv('Hayley Williams Lima', 'Lima', 'Peru', '2026-11-27', '2026-11-27', 'Costa 21'),
    kv('CA7RIEL & Paco Amoroso Lima 2026', 'Lima', 'Peru', '2026-11-27', '2026-11-27', 'Multiespacio Costa 21')));
  assert.ok(!twin(kv('KinderExpo Uzbekistan 2026', 'Tashkent', 'Uzbekistan', '2026-12-09', '2026-12-11', 'Uzexpocentre'),
    kv('BeautyExpo Uzbekistan 2026', 'Tashkent', 'Uzbekistan', '2026-12-09', '2026-12-11', 'Uzexpocentre')));
});
