// 때가 지난 문장 찾기 — 예문은 모두 2026-12-31 에 공개돼 있던 글에서 가져왔다. 양쪽을 다 본다: 지난 약속은 잡고,
// 지난 일의 기록과 아직 맞는 문장은 건드리지 않는다(주간 알림이 헛지적으로 채워지면 아무도 안 읽는다).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expiredOn, expiredSentences, datesIn, readerText } from './expired-dates.mjs';

const LATER = '2040-01-01';

test('지난 약속: 그날이 지나면 잡고, 그날까지는 두고 본다', () => {
  for (const [day, s] of [
    ['2027-01-17', 'La Pedrera is closed from 11 to 17 January 2027 inclusive.'],
    ['2027-01-01', 'The tower is closed from 26 December 2026 to 1 January 2027 while the countdown is set up.'],
    ['2028-03-31', 'The road is closed to cars and walkers until the end of March 2028, so you reach it on foot by the Student Trail.'],
    ['2026-12-30', "The 53rd show is planned to open on December 30, 2026 with free entry; the park has been closed since December 17 while it's built."],
    ['2027-03-11', 'From January 27 to March 11, 2027, the museum opens at 1pm on Tuesdays, Wednesdays and Thursdays.'],
    ['2027-03-21', 'From 4 December 2026 through 21 March 2027, admission requires an India Biennale Pass, available online or at authorised counters.'],
    ['2027-07-31', 'From 6 January to the end of July 2027, the Tower 3 lobby and driveway are closed for renovation.'],
    ['2027-06-30', 'Part of the Water Lily Garden is closed and expected to reopen between April and June 2027.'],
    ['2029-12-31', "The People's Palace museum there is closed, with reopening planned for December 2029."],
    ['2027-05-31', "- drawers and cases of specimens, upstairs in Nature's Library (closed until May 2027, like the Vivarium and its live frogs)"],
    ['2027-06-30', 'The funicular up to Vomero closed in May 2026 for an overhaul and is due back in spring 2027.'],
    ['2027-03-31', 'The cable car has been closed since January 2026, and the city plans to reopen it in the first quarter of 2027.'],
    ['2026-12-31', "The restaurant's website says that first branch closes on 31 December 2026."],
    ['2027-03-07', '- On loan from Taipei until 7 March 2027: the Jadeite Cabbage, in Gallery S302'],
    ['2026-12-31', 'Demand is likely to be elevated through 2026 before it normalizes.'],
    ['2027-12-31', 'Because entry policy and the rollout schedule are all changing through 2026 and 2027, always confirm current requirements.'],
    ['2027-12-31', 'The new terminal will open in 2027.'],
    // 2027-01-03: 지난 뒤에 다시 읽어 보고서야 드러난, 그때까지 이 검사가 못 보던 모양들
    ['2027-02-19', "- **Kurashiki Ivy Square** is the ivy-covered former cotton mill on the quarter's eastern side (closed 15 to 19 February 2027)."],
    ['2027-01-10', 'In the week of 4 to 10 January 2027 the closing day is Thursday 7 January, and the palace opens on Wednesday 6 January.'],
    ['2027-01-12', 'Titanic Belfast and SS Nomadic are both closed on January 12, 2027.'],
    ['2027-03-22', 'Ordinary tickets return on March 22, 2027.'],
    ['2027-02-06', 'Book early for New Year and for the week of Lunar New Year, which falls on February 6, 2027.'],
    ['2027-03-31', 'The garden closes for renovation after 31 March 2027.'],
    ['2027-01-19', 'The park announced a repair closure of the trail from Xiaoyoukeng to Qixing Mountain, its highest peak, from October 27, 2026, through January 19, 2027.'],
    ['2027-02-28', '- **Independence Hall**, self-guided visits to the first floor in order of arrival until February 28, 2027, and a free timed ticket with a ranger-led tour after that'],
  ]) {
    assert.equal(expiredOn(s, LATER), day, s);
    assert.equal(expiredOn(s, day), null, `그날은 아직 맞다: ${s}`);
  }
});

test('기간이 둘이면 먼저 끝나는 것부터', () => {
  const s = 'Parts of the beachfront are closed from November 2026 through October 2027 in Area C and through March 2027 in Area F.';
  assert.equal(expiredOn(s, '2027-04-05'), '2027-03-31');
  assert.equal(expiredOn(s, '2027-03-20'), null);
});

test('지난 일의 기록은 때가 지나도 맞다', () => {
  for (const s of [
    'The Hong Kong Story was completely redone and reopened on April 1, 2026.',
    'In May 2026, El País put it at 440 square metres, with a terrace and room for 160 diners.',
    'From June to early November 2026 shops couldn\'t sell alcohol after 10pm, and nobody could sell it to take away after midnight.',
    "On December 12, 2026, Thailand's prime minister said the checkpoints would not reopen yet.",
    'In March 2026 the park director said the shrine would reopen in 2029 at the earliest and the others not before 2031.',
    'Centre Block closed in 2019 for a renovation expected to run into the 2030s.',
    'In October 2026 the area was shut completely for four days while drainage pipes were laid under the road.',
    'Le Grand Café was serving guests by May 2025.',
    'The bistro closes on Tuesday and Wednesday, according to the April 2026 review in Scatti di Gusto.',
    'Roast8ry is the first Bangkok outpost of the coffee brand founded by 2017 World Latte Art Champion Arnon Thitiprasert.',
    'This is what visitors met on the way up before 2025:',
    'In Easter week and in summer (15 June to 13 September in 2026) the museum stays open until 8pm, and it also opens on summer Mondays.',
    'The roads down to Sormiou are closed to motor vehicles every day from mid-June to the last weekend of August (12 June to 30 August in 2026).',
    'At the end of the year the tower can close for several days while the countdown is set up (26 December to 1 January in 2026), so check its site.',
    'On 20 September 2026, the European Union confirmed that the system will not launch in 2026, and that the working date has moved to 2027.',
    'Exchange rates have swung sharply through 2026.',
    'It shut after 31 December 2025 for a large-scale repair of the building.',
    'In December 2026 the city announced a new combined ticket for the two museums.',
    'The daily visitor limit has applied since 1 January 2026, and ranger-led walks began on 3 March 2026.',
    'The ESTA fee has risen in stages through 2026: the official fee is higher than it was.',
    "The National Museum of Modern Art Tainan is the white building near Confucius Temple that was Tainan Art Museum's Building 2 until the end of 2025.",
  ]) assert.equal(expiredOn(s, LATER), null, s);
});

test('시작한 날과 본 날은 끝나지 않는다', () => {
  for (const s of [
    'From 1 January 2027 a guided tour includes entry to the cathedral, so you don\'t need a separate ticket.',
    'Mosaic is closed for renovation from February 1, 2027, with no reopening date announced.',
    'The café has been closed since the end of May 2026, so bring your own water and breakfast.',
    'The fortress there is closed for restoration (December 2026).',
    'Groups start between 8am and 11:30am and again between 1pm and 4:30pm, every day (as of late 2026).',
    'As of December 2026 there is no reopening date.',
  ]) assert.equal(expiredOn(s, LATER), null, s);
});

test('해가 없는 날짜는 해마다 되풀이되는 말일 수 있어 보지 않는다', () => {
  assert.deepEqual(datesIn('Shigure-tei closes every year from December 29 to January 3.'), []);
  assert.equal(expiredOn('Shigure-tei closes every year from December 29 to January 3.', LATER), null);
});

test('글을 문장으로 나눈다: 굵은 글씨로 끝나는 문장이 다음 문장의 날짜를 물려받지 않는다', () => {
  assert.deepEqual(expiredSentences('**The crater is closed for now.** Bromo erupted on 5 November 2026.\n\nThe top is closed for its yearly maintenance from 4 January to 5 February 2027.', LATER),
    [{ day: '2027-02-05', text: 'The top is closed for its yearly maintenance from 4 January to 5 February 2027.' }]);
});

test('일정표는 날마다의 소개와 들르는 곳 설명까지 읽는다', () => {
  const page = { description: 'Three days.', faq: [{ q: 'q', a: 'Yes.' }], itinerary: [
    { intro: 'Start at the temple.', stops: [{ slug: 'a', why: 'The Jadeite Cabbage is on show at the Southern Branch until 7 March 2027.' }] },
    { intro: 'The gate is covered for restoration until November 2032.', stops: [] }] };
  assert.deepEqual(expiredSentences(readerText(page), '2027-03-08').map((x) => x.day), ['2027-03-07']);
  assert.equal(expiredSentences(readerText(page), '2027-03-07').length, 0);
  assert.equal(expiredSentences(readerText(page), '2032-12-01').length, 2);
});
