import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plainHours } from './plain-hours.mjs';

test('the word goes, the hours stay, and the sentence still reads', () => {
  for (const [was, is] of [
    ['At the moment it opens 9am–5pm every day of the week.', 'It opens 9am–5pm every day of the week.'],
    ['Currently, the gates open at 9am every day and close at 11pm.', 'The gates open at 9am every day and close at 11pm.'],
    ['Currently 10am–5pm Monday and Wednesday to Sunday.', '10am–5pm Monday and Wednesday to Sunday.'],
    ['It currently opens 10am–4pm every day.', 'It opens 10am–4pm every day.'],
    ["That doesn't work on Sunday, because the palace currently closes at 3pm.", "That doesn't work on Sunday, because the palace closes at 3pm."],
    ['No. It is currently closed on Mondays.', 'No. It is closed on Mondays.'],
    ["With the building open until 11pm at the moment, you aren't racing a closing time.", "With the building open until 11pm, you aren't racing a closing time."],
    ['It opens at 9am, at the moment, and closes at 5pm.', 'It opens at 9am, and closes at 5pm.'],
    ['Right now it opens 10am to 4pm and closes on Tuesdays.', 'It opens 10am to 4pm and closes on Tuesdays.'],
    ['- **Timing:** at the moment the site opens 9am–4pm every day.', '- **Timing:** the site opens 9am–4pm every day.'],
    ['- **Hours:** Currently open 9am–4pm.', '- **Hours:** Open 9am–4pm.'],
    ['At the moment the museum opens Tuesday to Sunday, 10am–6pm, and is closed on Mondays.', 'The museum opens Tuesday to Sunday, 10am–6pm, and is closed on Mondays.'],
    ['The cellar exhibition currently opens Monday to Saturday, 10am–6pm.', 'The cellar exhibition opens Monday to Saturday, 10am–6pm.'],
  ]) assert.equal(plainHours(was), is);
});

test('where the word is the news, or the sentence gives no hours, nothing moves', () => {
  for (const s of [
    'The tower is currently closed for repairs until 3pm on Friday.',
    'Entry is currently suspended every day after 5pm because of storm damage.',
    'The path is currently flooded at weekends.',
    'The current exhibition is open 10am–6pm.',
    'It currently houses a small museum of clocks.',
    "Online tickets aren't available at the moment.",
    'At the moment the doors open, the queue starts to move and it is every day the same.',
    'The gallery currently on show at the museum is open until 6pm.',
    'At the moment of the last bell, around 9pm, the square goes quiet.',
    'If you are hungry right now, turn left.',
  ]) assert.equal(plainHours(s), s, s);
});

test('a body keeps its lines, its headings and everything else to the byte', () => {
  const body = ['## Currently 9am to 10pm', '', 'At the moment it opens 9am–10pm. The wall is old.', '', '- Bring water.', '- It currently closes at 6pm on Sundays.', ''].join('\n');
  const out = plainHours(body);
  assert.equal(out, ['## Currently 9am to 10pm', '', 'It opens 9am–10pm. The wall is old.', '', '- Bring water.', '- It closes at 6pm on Sundays.', ''].join('\n'));
  assert.equal(plainHours(out), out, 'a second run changes nothing');
  const same = 'It opens at 9am.\r\nClosed on Mondays.';
  assert.equal(plainHours(same), same);
  assert.equal(plainHours(undefined), undefined);
});

test('the writer runs it on every field of a place and on no event', () => {
  const w = readFileSync(new URL('./writer.mjs', import.meta.url), 'utf8');
  assert.match(w, /const plain = \(s\) => \(category === 'event' \? s : plainHours\(s\)\);/);
  for (const field of ['plain(day(out.quickAnswer', 'plain(day(body))', 'plain(day(x.a))']) assert.ok(w.includes(field), field);
});
