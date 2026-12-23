import test from 'node:test';
import assert from 'node:assert/strict';
import { isRecurringEventTitle, isRecurringEvent, comesBackHere } from './eventRecurrence.mjs';

test('genuinely annual events are recurring', () => {
  for (const t of [
    'Aomori Nebuta Matsuri: What to Know (Aomori)',
    'La Mercè Festival: What to Know (Barcelona)',
    'MotoGP Aragon Grand Prix: What to Know (Alcañiz)',
    'US Open Tennis Championships 2026: What to Know (New York)',
    'Sturgis Motorcycle Rally (86th Anniversary): What to Know (Sturgis)',
    'World Athletics Continental Tour Silver Meet (Indian Open): What to Know (Bhubaneswar)',
    'Comic Market 108 (Summer Comiket): What to Know in Tokyo',
  ]) {
    assert.equal(isRecurringEventTitle(t), true, t);
  }
});

test('one-off concerts and tour stops are not recurring', () => {
  for (const t of [
    'XG Concert (AsiaWorld-Expo): What to Know (Hong Kong)',
    'BTS World Tour – Arlington: What to Know (Arlington)',
    'HONNE 10th Anniversary Tour: What to Know (Pasay City)',
    'Christina Aguilera Live: What to Know (Abu Dhabi)',
  ]) {
    assert.equal(isRecurringEventTitle(t), false, t);
  }
});

test('empty and missing titles are not recurring', () => {
  assert.equal(isRecurringEventTitle(''), false);
  assert.equal(isRecurringEventTitle(undefined), false);
});

// ── the stored fact beats the guess ──────────────────────────
test('a stored eventRecurring wins over the title heuristic', () => {
  // The whole point: these two names carry no keyword, so the heuristic calls
  // them one-offs and the pages leave the index the day they end.
  assert.equal(isRecurringEvent({ category: 'event', title: 'Lollapalooza 2026: What to Know (Chicago)', eventRecurring: true }), true);
  assert.equal(isRecurringEvent({ category: 'event', title: 'ChinaJoy: What to Know (Shanghai)', eventRecurring: true }), true);
  // And the reverse: a name full of festival words that is genuinely one-off.
  assert.equal(isRecurringEvent({ category: 'event', title: 'One Universe Festival 2026: What to Know (Incheon)', eventRecurring: false }), false);
});

test('without the field it falls back to the title heuristic', () => {
  assert.equal(isRecurringEvent({ category: 'event', title: 'Aomori Nebuta Matsuri: What to Know (Aomori)' }), true);
  assert.equal(isRecurringEvent({ category: 'event', title: 'Christina Aguilera Live: What to Know (Abu Dhabi)' }), false);
  // Not a boolean is not an answer — fall back rather than coerce.
  assert.equal(isRecurringEvent({ category: 'event', title: 'Lollapalooza 2026', eventRecurring: 'yes' }), false);
});

test('non-event posts are never recurring', () => {
  assert.equal(isRecurringEvent({ category: 'attraction', title: 'Annual Festival Park', eventRecurring: true }), false);
  assert.equal(isRecurringEvent(null), false);
  assert.equal(isRecurringEvent(undefined), false);
});

// Yearly, but somewhere else next year. Real titles, both ways (2026-12-24).
const yearly = (title) => ({ category: 'event', eventRecurring: true, title });
test('an event that changes host city is not promised for next year', () => {
  for (const t of [
    '2026 UN Climate Change Conference (COP31): Dates, Tickets & Venue (Antalya)', '20th Francophonie Summit: Dates, Tickets & Venue (Siem Reap)',
    'BWF World Championships 2026: What to Know (New Delhi)', '2026 Asian Table Tennis Championships: Dates, Tickets & Venue (Tashkent)',
    'CEV EuroVolley Women 2026 Istanbul: Dates, Tickets & Venue', 'Chess Olympiad 2026: Dates, Tickets & Venue (Samarkand)',
    '113th Grey Cup: Dates, Tickets & Venue (Calgary)', 'Super Bowl LXI: Dates, Tickets & Venue (Inglewood)', '2027 NHL All-Star Game: Dates, Tickets & Venue (Elmont)',
    'SIGGRAPH Asia 2026: Dates, Tickets & Venue (Kuala Lumpur)', 'Miss World 2026: Dates, Host Cities & Tickets (Vietnam)', 'Golden Disc Awards (GDA): Dates, Tickets & Venue (Hanoi)',
    'Davis Cup: Argentina vs. Slovakia: Dates, Tickets & Venue (Neuquén)', 'La Vuelta a España 2026: What to Know (Monaco Start, Granada Finale)', 'PUBG Mobile Global Championship 2026: Dates, Tickets & Venue (Istanbul)',
  ]) { assert.equal(comesBackHere(yearly(t)), false, t); assert.equal(isRecurringEvent(yearly(t)), true, 'still yearly: ' + t); }
});
test('one that returns to its own city is', () => {
  for (const t of [
    'Antholz Biathlon World Cup: Dates, Tickets & Venue (Antholz)', "Val d'Isère Alpine Ski World Cup (Critérium): Dates, Tickets & Venue (Val-d'Isère)", 'PDC World Darts Championship 2026/27: Dates, Tickets & Venue (London)',
    "Bol d'Or (FIM Endurance World Championship Finale): What to Know (Le Castellet)", 'DP World Tour Championship: Dates, Tickets & Venue (Dubai)', 'Davis Cup Finals 2026: Dates, Tickets & Venue (Bologna)',
    'US Open Tennis Championships 2026: What to Know (New York)', 'Formula 1 Singapore Grand Prix 2026: What to Know (Singapore)', '73rd Macau Grand Prix: Dates, Tickets & Venue (Macau)', 'Sapporo Snow Festival: Dates, Tickets & Venue (Sapporo)',
    'Awa Odori: What to Know (Tokushima)', 'CrossFire Legends Vietnam Championship 2026: Dates, Tickets & Venue (Hanoi)', 'Tour de France 2026 (Final Stages & Paris Finish): What to Know (Paris)', 'Mongolian National Wrestling Championship: Dates, Tickets & Venue (Ulaanbaatar)',
  ]) assert.equal(comesBackHere(yearly(t)), true, t);
  assert.equal(comesBackHere({ category: 'event', title: 'Harry Styles Residency', eventRecurring: false }), false);
  assert.equal(comesBackHere(undefined), false);
});
