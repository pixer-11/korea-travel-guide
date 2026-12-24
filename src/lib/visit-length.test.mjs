// How long does a visit take? Sentences from our own guides, with what a reader takes from them.
//
//   node --test src/lib/visit-length.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { durations, visitLength } from './visit-length.mjs';

const guide = (body, data = {}) => ({ body, data });
const read = (body, data) => visitLength(guide(body, data));

test('durations: every shape an amount of time takes', () => {
  const one = (text) => { const [d] = durations(text); return d && [d.min, d.max]; };
  for (const [text, min, max] of [
    ['45 minutes', 45, 45], ['a 45-minute stop', 45, 45], ['an hour', 60, 60], ['an hour or two', 60, 120],
    ['two hours', 120, 120], ['1.5–2 hours', 90, 120], ['2-3 hours', 120, 180], ['one and a half to two hours', 90, 120],
    ['an hour and a half', 90, 90], ['two and a half hours', 150, 150], ['half an hour', 30, 30], ['45 minutes to an hour', 45, 60],
    ['an hour to 90 minutes', 60, 90], ['a couple of hours', 120, 120], ['three-quarters of an hour', 45, 45],
    ['half a day', 240, 240], ['half a day (3-4 hours)', 180, 240],
  ]) assert.deepEqual(one(text), [min, max], text);
  assert.deepEqual(durations('Gate 45, bus 60, and 1,500 steps'), []);
});

test('the length of the visit, however it is put', () => {
  for (const [text, minutes] of [
    ['Budget 45 minutes to an hour for a relaxed walk through the shrines.', 52.5],
    ['Most visitors need 45 minutes to an hour to cover the main floors.', 52.5],
    ['An hour is enough for most people.', 60],
    ['Budget 1.5–2 hours to walk its 11 pavilions of Asian-Pacific art.', 105],
    ['Give the palace at least two and a half hours.', 150],
    ['A full visit takes about 90 minutes.', 90],
  ]) assert.equal(read(text), minutes, text);
});

test('the way there, the queue and the clock are not the visit', () => {
  for (const text of [
    'The museum is a 20-minute walk from Exit 5.',
    'Queues can run to two hours at weekends.',
    'Arrive 30 minutes early for the first tour.',
    'Buses run every 15 minutes from the station.',
    'It is an hour by train from the city centre.',
    'The bar has a 24-hour kitchen.',
    'The ferry crossing takes 45 minutes.',
    'The day tour takes eight hours.',
  ]) assert.equal(read(text), null, text);
});

test('one corner first, then the whole: the whole counts', () => {
  assert.equal(read('Spend twenty minutes in the Egyptian antiquities first. Plan on three hours for the main wings.'), 180);
});

test('this place and its neighbours together say nothing about this place', () => {
  assert.equal(read('The counter is an easy anchor for a half-day loop.'), null);
  assert.equal(read('Combine it with the temple next door for a full day out.'), null);
});

test('an answer to "how long" wins over a number in passing', () => {
  const faq = [{ q: 'How long should I spend here?', a: 'About two hours covers both floors.' }];
  assert.equal(read('Allow 20 minutes for the garden.', { faq }), 120);
  assert.equal(read('', { faq: [{ q: 'How long does it take to get there from the airport?', a: 'About 50 minutes by train.' }] }), null);
});

test('an answer to "how long" may still speak of a tour that goes to other places too', () => {
  const answer = (a) => read('', { faq: [{ q: 'How long should I spend here?', a }] });
  assert.equal(answer('The day tour takes 8 hours.'), null);
  assert.equal(answer('The day tour takes 8 hours. Allow two hours at the museum itself.'), 120);
  assert.equal(answer('Most group tours allot 20-30 minutes here before moving on.'), 25);
  assert.equal(answer('Budget an hour there.'), 60);
});

test('the way there from the airport or the station is not the visit', () => {
  assert.equal(read('From Phuket International Airport, budget closer to an hour.'), null);
  assert.equal(read('Coming from the old town, allow an hour.'), null);
  assert.equal(read('It is five minutes on foot from the station. Allow an hour for the galleries.'), 60);
});

// The Statue of Liberty stood in New York's plan at 53 minutes: the time its guide gives for the
// museum on the next island (2026-12-25).
test('the next stop on the same ticket is another place', () => {
  assert.equal(read('The same ferry ticket includes a stop at Ellis Island, home to the immigration museum, worth 45 minutes to an hour.'), null);
  assert.equal(read('Boats go on to Ellis Island. Budget 45 minutes to an hour there if family history interests you.'), null);
  assert.equal(read('Expect a full day there and back.'), 420);
});

test('a ride is the visit where the guide is about the ride', () => {
  const ferry = (title) => visitLength({ data: { title }, body: 'The crossing takes about ten minutes.' });
  assert.equal(ferry('Star Ferry: how to ride it'), 10);
  assert.equal(ferry('Old Fort: how to visit'), null);
  assert.equal(read('The standard boat tour runs about two hours.'), 120);
});

test('a guide that gives several lengths is read at the words named in the data, as long as they stand', () => {
  const body = 'Spend 45 minutes to an hour if you want one drink and the view. With dinner, allow three hours.';
  assert.equal(visitLength(guide(body), 'Spend 45 minutes to an hour if you want one drink'), 52.5);
  assert.equal(visitLength(guide('With dinner, allow three hours.'), 'Spend 45 minutes to an hour if you want one drink'), 180);
});
