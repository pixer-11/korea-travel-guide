import test from 'node:test';
import assert from 'node:assert/strict';
import { clockTimes } from './clock-times.mjs';

const read = (s) => clockTimes(s).map((t) => `${t.text}=${t.mins.map((m) => m / 60).join('/')}`);

test('the plain spellings', () => {
  assert.deepEqual(read('It opens at 8:30 a.m. sharp and shuts at 5 PM.'), ['8:30 a.m.=8.5', '5 PM=17']);
  assert.deepEqual(read('12pm to 12am'), ['12pm=12', '12am=0']);
});

test('noon and midnight are times, a midday crowd is not', () => {
  assert.deepEqual(read('It opens at noon and closes at midnight.'), ['noon=12', 'midnight=0']);
  assert.deepEqual(read('Doors open at midday.'), ['midday=12']);
  assert.deepEqual(read('The midday heat is fierce, and midday crowds are thick.'), []);
});

test('the first half of a range takes its morning or evening from the second', () => {
  assert.deepEqual(read('Open 9–5pm.'), ['9=9', '5pm=17']);
  assert.deepEqual(read('from 9 to 5pm'), ['9=9', '5pm=17']);
  assert.deepEqual(read('between 2:30 and 4pm'), ['2:30=14.5', '4pm=16']);
  assert.deepEqual(read('roughly 9–11 a.m.'), ['9=9', '11 a.m.=11']);
  assert.deepEqual(read('8 to 10pm'), ['8=20/8', '10pm=22'], 'can be either');
  assert.deepEqual(read('11–10pm'), ['11=11', '10pm=22']);
  assert.deepEqual(read('8:30 or 9 am'), ['8:30=8.5', '9 am=9']);
});

test('a time without am or pm can mean two hours, a late one only itself', () => {
  assert.deepEqual(read('opening, generally around 9:00)'), ['9:00=9/21']);
  assert.deepEqual(read('around 14:30–17:00'), ['14:30=14.5', '17:00=17']);
  assert.deepEqual(read("when it's open until 10."), ['10=10/22']);
  assert.deepEqual(read('the museum closes at 5, and the café later'), ['5=5/17']);
});

test('what is not a time of the day', () => {
  for (const s of [
    'It sits at 47 Cliff St.', 'Allow around 90 minutes.', 'At 4.7 stars it is loved.', 'at 2,281 metres', 'at 8/63 Sewala Jat',
    'at 8, W Tank St', 'at 1 The Terrace', 'around 1.5–2 hours', 'from 1 October to 10 November', 'plan for 2 to 3 hours', 'Level 4', 'a 24-hour garden',
    'from 12 January to 19 March 2027', 'It opened in 1987.', 'Bus 10 goes there.',
  ]) assert.deepEqual(read(s), [], s);
});
