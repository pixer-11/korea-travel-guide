import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flippedTimes, translatedTimes } from './clock-flip.mjs';

const body = (en, tr, lang) => flippedTimes({ body: en }, { body: tr }, lang).map((f) => f.said);

test('the sentences that were live on 2026-12-27 are caught', () => {
  assert.deepEqual(body('Weekends from 11am to 5pm are the busiest.', '避けたいのは週末の午後11時から午後5時の間です。', 'ja'), ['午後11時から午後5時']);
  assert.deepEqual(body('Weekends from 11am to 4pm are the busiest.', '周末下午11点到4点人流最多。', 'zh'), ['下午11点到4点']);
  assert.deepEqual(body('Avoid weekends between 10am to 3pm.', '주말 오후 10시부터 3시 사이에는 붐빕니다.', 'ko'), ['오후 10시부터 3시']);
  assert.deepEqual(body('It opens daily from 8:30am to 9:30pm.', 'Abre a diario de 8:30 a 9:30.', 'es'), ['8:30 a 9:30']);
  assert.deepEqual(body('The last lift is usually around 11pm.', '마지막 엘리베이터는 보통 오전 11시경입니다.', 'ko'), ['오전 11시']);
  // 1am is 凌晨1点 on this site; 晚上1点 is not a time anyone would look up.
  assert.deepEqual(body('Sunday to Thursday it closes at 1am.', '周日到周四晚上1点打烊。', 'zh'), ['晚上1点']);
});

test('a time that is right elsewhere in the paragraph does not hide a wrong pair', () => {
  const en = 'Open 8:30am to 9:30pm. The first lift goes up at 8:30am and the queue is longest at 9:30am.';
  const es = 'Abre de 8:30 a 9:30. El primer ascensor sube a las 8:30 y la cola es más larga a las 9:30.';
  assert.deepEqual(body(en, es, 'es'), ['8:30 a 9:30']);
});

test('every ordinary way of writing the same time passes', () => {
  const en = 'Open 9am to 6pm, on Fridays until midnight. Lunch is from noon to 1:30pm, and the bar closes at 2am.';
  assert.deepEqual(body(en, '오전 9시부터 오후 6시까지, 금요일에는 밤 12시까지 엽니다. 점심은 정오부터 오후 1시 30분까지이고, 바는 새벽 2시에 닫습니다.', 'ko'), []);
  assert.deepEqual(body(en, '9:00~18:00, 금요일은 자정까지. 점심은 낮 12시~오후 1시 반, 바는 새벽 2시까지.', 'ko'), []);
  assert.deepEqual(body(en, '午前9時から午後6時まで、金曜は深夜0時まで。ランチは正午から13時30分、バーは深夜2時まで。', 'ja'), []);
  assert.deepEqual(body(en, '上午9点到下午6点，周五开到午夜。午餐中午12点到下午1:30，酒吧凌晨2点关门。', 'zh'), []);
  assert.deepEqual(body(en, 'De 9:00 a 18:00, los viernes hasta medianoche. Se almuerza de 12:00 a 13:30 y el bar cierra a las 2:00.', 'es'), []);
  assert.deepEqual(body(en, 'De 9am a 6pm, los viernes hasta medianoche. Se almuerza de mediodía a 1:30pm y el bar cierra a las 2 de la madrugada.', 'es'), []);
});

test('one am/pm for both ends, in English and in Spanish', () => {
  assert.deepEqual(body('The light is best at 4:30–5:30pm.', 'La mejor luz es de 4:30 a 5:30pm.', 'es'), []);
  assert.deepEqual(body('The light is best at 4:30–5pm.', 'La mejor luz es entre las 4:30 y las 5 de la tarde.', 'es'), []);
  assert.deepEqual(body('The light is best at 4:30–5:30pm.', '傍晚4:30到5:30光线最好。', 'zh'), []);
  // "12:30–3:30" says neither half in English either.
  assert.deepEqual(body('Check the 12:30–3:30 closure.', 'Consulta el cierre de 12:30 a 15:30.', 'es'), []);
});

test('fields are read beside their own field, paragraphs beside their own paragraph', () => {
  const english = { description: 'Open 9am–5pm.', quickAnswer: 'Go at 9am.', faq: [{ q: 'When?', a: 'Closed after 9pm.' }], body: 'One.\n\nTwo at 7am.' };
  assert.deepEqual(flippedTimes(english, { description: '9:00-17:00.', quickAnswer: '오후 9시에 가세요.', faq: [{ q: '언제?', a: '오후 9시 이후에는 닫습니다.' }], body: '하나.\n\n둘은 오후 7시.' }, 'ko'),
    [{ said: '오후 9시', english: '9am' }, { said: '오후 7시', english: '7am' }]);
  assert.deepEqual(flippedTimes(english, english, 'en'), [], 'English is not a translation');
  assert.deepEqual(flippedTimes({}, {}, 'ko'), []);
});

test('wiring: the translator asks once, by name, and a patch is not asked', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../translate-posts.mjs', import.meta.url), 'utf8');
  assert.match(src, /const flipped = msg\.patched \? \[\] : flippedTimes\(data, out, langCode\)/);
  assert.match(src, /if \(!data\.clockFeedback && attempt < 3\)/);
  assert.match(src, /clockFeedback: flipped\.slice\(0, 6\)/);
  assert.match(src, /\$\{data\.clockFeedback\?\.length \?/, 'the retry names the time');
});

test('a length of time, a score or a date is not a clock time', () => {
  assert.deepEqual(translatedTimes('2시간 30분 걸리고 24시간 열며 평점은 4.7점입니다.', 'ko'), []);
  assert.deepEqual(translatedTimes('2時間ほど。3月10日から。', 'ja'), []);
  assert.deepEqual(translatedTimes('需要2点钟头，评分4.5分，1.5小时。', 'zh').map((t) => t.text), []);
  assert.deepEqual(translatedTimes('Son 12 euros y 5 minutos a pie.', 'es'), []);
});

test('"the next day" says which day, not which half of it', () => {
  // Bariloche, 2026-12-31: the road is open both ways from 7:30pm to 9am, and
  // 翌9:00 was read as nine in the evening.
  assert.deepEqual(flippedTimes({ body: 'Both ways from 7:30pm to 9am.' }, { body: '19:30〜翌9:00は双方向に通行できます。' }, 'ja'), []);
  assert.deepEqual(flippedTimes({ body: 'Open from 6pm to 2am.' }, { body: '18:00から翌2時まで営業しています。' }, 'ja'), []);
  assert.deepEqual(flippedTimes({ body: 'Open from 10pm to 9am.' }, { body: '晚上10点到次日9点开放。' }, 'zh'), []);
  // A half that is said still counts, next day or not.
  assert.deepEqual(flippedTimes({ body: 'Both ways from 7:30pm to 9am.' }, { body: '午後7時30分から翌日の午後9時まで通行できます。' }, 'ja').length, 1);
});
