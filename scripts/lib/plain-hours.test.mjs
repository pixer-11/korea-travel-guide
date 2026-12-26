import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { plainGuide, plainHours } from './plain-hours.mjs';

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
    ["This one doesn't. At the moment, PROCOFFEE's doors open at 7am.", "This one doesn't. PROCOFFEE's doors open at 7am."],
    ['No. At the moment it opens 9am–11pm.', 'No. It opens 9am–11pm.'],
    ['At the moment the hours are:', 'The hours are:'],
    ['At the moment it opens 9am–2pm and closes through the hottest part of the afternoon.', 'It opens 9am–2pm and closes through the hottest part of the afternoon.'],
    ['Opening hours are currently:', 'Opening hours are:'],
    // What may happen some day is no news of today.
    ['Google currently lists the lookout as open 24 hours, but the road can be affected by maintenance or fire danger, so check first.', 'Google lists the lookout as open 24 hours, but the road can be affected by maintenance or fire danger, so check first.'],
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
    'Not at the moment: it is closed on Mondays.',
    "Go before dinner (7-9pm), since it's currently a buzzed-about new opening.",
    "It's currently one of the hardest bookings in the city, open 5pm–11pm.",
    'The annex is currently closed long-term, every day of the week.',
  ]) assert.equal(plainHours(s), s, s);
});

test('the four translations lose the word as well, and nothing is left hanging', () => {
  for (const [lang, was, is] of [
    ['ko', '현재는 매일 오전 10시~오후 4시에 문을 엽니다.', '매일 오전 10시~오후 4시에 문을 엽니다.'],
    ['ko', '걸어서 올라갑니다. 현재 구글에는 24시간 개방으로 나와 있습니다.', '걸어서 올라갑니다. 구글에는 24시간 개방으로 나와 있습니다.'],
    ['ko', '- **현재 운영 시간:** 화요일–금요일 오전 9시\\~오후 10시', '- **운영 시간:** 화요일–금요일 오전 9시\\~오후 10시'],
    ['ko', '아닙니다. 현재 일정으로는 월요일에 휴관합니다.', '아닙니다. 월요일에 휴관합니다.'],
    ['ko', '지금은 매일 오후 9시에 문을 닫습니다.', '매일 오후 9시에 문을 닫습니다.'],
    ['ko', '현재 영업시간은 매일 오전 10시–오후 9시라 비를 피해 쉬어 가기에도 좋습니다.', '영업시간은 매일 오전 10시–오후 9시라 비를 피해 쉬어 가기에도 좋습니다.'],
    ['ja', '現在の開館時間は毎日午前9時–午後5時です。', '開館時間は毎日午前9時–午後5時です。'],
    ['ja', 'Googleでは現在24時間開放と表示されています。', 'Googleでは24時間開放と表示されています。'],
    ['ja', '開館時間は現在、毎日午前7:00〜午後5:30です。', '開館時間は毎日午前7:00〜午後5:30です。'],
    ['ja', '閉店時刻は現在、営業日はいずれも午後5時30分です。', '閉店時刻は、営業日はいずれも午後5時30分です。'],
    ['ja', 'なお現在、月曜と火曜は休館しています。', 'なお、月曜と火曜は休館しています。'],
    ['ja', 'いいえ。現在のスケジュールでは月曜が休館です。', 'いいえ。月曜が休館です。'],
    ['ja', '現在の情報では曜日による違いはなく、毎日午前6時から開いています。', '掲載情報では曜日による違いはなく、毎日午前6時から開いています。'],
    ['zh', '目前的开放时间为上午10点–下午4点。', '开放时间为上午10点–下午4点。'],
    ['zh', '博物馆目前周一闭馆。', '博物馆周一闭馆。'],
    ['zh', '书店目前的营业时间是周一至周六上午10点至下午6点。', '书店的营业时间是周一至周六上午10点至下午6点。'],
    ['zh', '根据目前的信息，市场每天早上8点开门。', '根据公布的信息，市场每天早上8点开门。'],
    ['zh', '最好赶在目前的开门时间上午10点前到。', '最好赶在开门时间上午10点前到。'],
    ['zh', '这是目前的开放时间，周六、周日闭馆。', '这是开放时间，周六、周日闭馆。'],
    ['zh', '园区目前每天上午9:00开放，晚上10:45关闭。', '园区每天上午9:00开放，晚上10:45关闭。'],
    ['es', 'Es gratis. Actualmente abre todos los días de 10am–5pm.', 'Es gratis. Abre todos los días de 10am–5pm.'],
    ['es', 'Una sala con guía. Actualmente abre de 10am–5pm.', 'Una sala con guía. Abre de 10am–5pm.'],
    ['es', 'Tenga presente que, por ahora, el museo cierra los lunes.', 'Tenga presente que el museo cierra los lunes.'],
    ['es', '- **Martes:** por ahora, el museo cierra los martes.', '- **Martes:** el museo cierra los martes.'],
    ['es', 'El horario es amplio: actualmente, City Books abre de lunes a sábado.', 'El horario es amplio: City Books abre de lunes a sábado.'],
    ['es', 'Abre de 8:30am a 5:30pm y, por ahora, no figura ningún día de cierre.', 'Abre de 8:30am a 5:30pm y no figura ningún día de cierre.'],
    ['es', 'Según la información actual, el restaurante abre las 24 horas.', 'Según la información publicada, el restaurante abre las 24 horas.'],
    ['es', 'El parque abre a las 9am, aunque el horario actual varía según la temporada.', 'El parque abre a las 9am, aunque el horario varía según la temporada.'],
  ]) assert.equal(plainHours(was, lang), is);
});

test('and keep it where it tells the reader something', () => {
  for (const [lang, s] of [
    ['ko', '출발 전에 현재 운영 시간과 휴무일을 꼭 확인하세요.'],
    ['ko', '박물관은 현재 보수 공사로 매일 오후 3시에 문을 닫습니다.'],
    ['ko', '지금도 매일 예배를 드립니다.'],
    ['ko', '현재 진행 중인 전시는 매일 오전 10시부터 볼 수 있습니다.'],
    ['ko', '현재 화제의 신규 오픈 매장인 만큼 저녁(오후 7시~9시)은 피하세요.'],
    ['ja', '出かける前に、現在の営業時間と定休日を確認しておきましょう。'],
    ['ja', '2026年12月現在、台8線は1日5回、決まった時間にしか開きません（午前6時30分〜）。'],
    ['ja', '現在開催中の企画展は毎日午前10時からです。'],
    ['ja', '現在は長期休館と案内されています。'],
    ['ja', '展望フロアは、現在休業中です。'],
    ['zh', '出发前请确认当前的开放时间，每天都可能不同。'],
    ['zh', '目前闭馆翻修，预计2027年秋季重新开放。'],
    ['zh', '高峰出现在周末上午9点到下午1点。'],
    ['zh', '平日一开门（上午10点）就到，这是目前为止最清静的时段。'],
    ['zh', '目前没有公开数据能说明每天的清静时段。'],
    ['zh', '最好避开晚上7点到9点，因为目前这里是热度很高的新店。'],
    ['zh', '目前知道这里的外国游客还不多，这一点很明显：工作日晚上都是本地家庭。'],
    ['es', 'Consulte el horario actual antes de ir.'],
    ['es', 'Mejor no al mediodía: es una de las aperturas más comentadas de la ciudad en este momento.'],
    ['es', 'Ahora mismo es una de las reservas más difíciles de la ciudad; abre a las 5pm.'],
    ['es', 'Se llena rápido, y por ahora el horario no está publicado.'],
    ['es', 'La torre está cerrada actualmente por obras todos los días.'],
    ['es', 'La antigua capital queda junto a la actual Sukhothai y abre a las 9am.'],
  ]) assert.equal(plainHours(s, lang), s, s);
});

test('a second pass changes nothing in any language', () => {
  for (const [lang, s] of [['ko', '현재 구글에는 매일 오전 6시부터 연다고 나와 있습니다.'], ['ja', '現在、Googleでは毎日24時間開放と案内されています。'], ['zh', '目前谷歌显示每天上午9点开放。'], ['es', 'Por ahora Google indica que abre a las 9am.']]) {
    const once = plainHours(s, lang);
    assert.notEqual(once, s); assert.equal(plainHours(once, lang), once);
  }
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

test('so do the translator and the pass that rewrites hours, on places only', () => {
  const t = readFileSync(new URL('../translate-posts.mjs', import.meta.url), 'utf8');
  assert.match(t, /const plain = \(t\) => \(data\.event \? t : plainHours\(t, langCode\)\);/);
  for (const field of ['plain(D(out.description))', 'plain(D(out.quickAnswer))', 'plain(D(out.body))', 'plain(D(f.a))']) assert.ok(t.includes(field), field);
  const h = readFileSync(new URL('../fix-hours-claims.mjs', import.meta.url), 'utf8');
  assert.match(h, /if \(fm\.category !== 'event'\) r\.guide = plainGuide\(r\.guide\);/);
});

test('a whole guide, as the hours repair holds it, goes through without falling over', () => {
  const g = { description: '', quickAnswer: 'A park. It currently opens at 9am.', faq: [{ q: 'Is it currently open on Monday?', a: 'No. At the moment it is closed on Mondays.' }], body: 'Go early.\n\n## Hours\n\nAt the moment it opens at 9am.', extra: 1 };
  assert.deepEqual(plainGuide(g), {
    description: '', quickAnswer: 'A park. It opens at 9am.', faq: [{ q: 'Is it currently open on Monday?', a: 'No. It is closed on Mondays.' }], body: 'Go early.\n\n## Hours\n\nIt opens at 9am.', extra: 1,
  });
  assert.deepEqual(plainGuide({ description: undefined, quickAnswer: undefined, faq: undefined, body: 'x' }).faq, []);
});
