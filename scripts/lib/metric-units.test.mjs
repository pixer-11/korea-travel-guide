import { test } from 'node:test';
import assert from 'node:assert/strict';
import { metricUnits, toMetric } from './metric-units.mjs';

const is = (lang, rows, names) => { for (const [from, to] of rows) assert.equal(metricUnits(from, lang, names), to); };

test('the arithmetic is as exact as the source and no more', () => {
  assert.deepEqual(toMetric(3, 'mile'), [4.8, 'km']);
  assert.deepEqual(toMetric(3, 'mile', { loose: true }), [5, 'km']); // "about 3 miles"
  assert.deepEqual(toMetric(0.5, 'mile'), [800, 'm']);
  assert.deepEqual(toMetric(26.2, 'mile'), [42, 'km']);
  assert.deepEqual(toMetric(4200, 'foot'), [1280, 'm']); // the Golden Gate's main span
  assert.deepEqual(toMetric(1300, 'foot', { loose: true }), [400, 'm']);
  assert.deepEqual(toMetric(200, 'foot'), [60, 'm']);
  assert.deepEqual(toMetric(1, 'foot'), [30, 'cm']);
  assert.deepEqual(toMetric(843, 'acre'), [341, 'ha']); // Central Park
  assert.deepEqual(toMetric(1200000, 'acre'), [4900, 'km2']);
  assert.deepEqual(toMetric(3000, 'acre', { dir: -1 }), [1200, 'ha']); // "over 3,000 acres" stays true
});

test('Chinese, with its own numerals and half a mile', () => is('zh', [
  ['植物园占地125英亩，自1855年起', '植物园占地51公顷，自1855年起'],
  ['距市中心约三英里处', '距市中心约5公里处'],
  ['一条长约四分之一英里的步道，半英里外', '一条长约400米的步道，800米外'],
  ['在大道以北约4-5英里处', '在大道以北约6-8公里处'],
  ['40万平方英尺的工作空间', '37,000平方米的工作空间'],
  ['改建的五十五英亩园林', '改建的22公顷园林'],
  ['仅5英尺多乘9英尺的牢房', '仅1.5米多乘2.7米的牢房'],
]));

test('Japanese and Korean, particles included', () => {
  is('ja', [
    ['3,000エーカーを超える広大な', '1,200ヘクタールを超える広大な'],
    ['1マイル北にあるUTタワー', '1.6km北にあるUTタワー'],
    ['晴れた日には40〜50マイル先まで', '晴れた日には65〜80km先まで'],
    ['空港から約12〜17マイル、東へ約3マイル', '空港から約19〜27km、東へ約5km'],
    ['並木が4分の1マイルにわたって続く', '並木が400メートルにわたって続く'],
  ]);
  is('ko', [
    ['약 1마일을 걸어야 합니다', '약 1.6km를 걸어야 합니다'],
    ['길이는 1마일이 넘고 3마일은 됩니다', '길이는 1.6km가 넘고 4.8km는 됩니다'],
    ['약 1마일이라 걸어가도 되고', '약 1.6km라 걸어가도 되고'],
    ['북쪽으로 약 4\\~5마일, 약 4~5마일', '북쪽으로 약 6\\~8km, 약 6~8km'], // a body escapes its tilde
    ['4분의 1마일 구간', '400미터 구간'],
    ['높이 70피트의 성벽과 240에이커를', '높이 21미터의 성벽과 97헥타르를'],
  ]);
});

test('Spanish changes the gender of what stands around it, and both sides of "5 por 9 pies"', () => is('es', [
  ['A unas 2.5 millas al sureste', 'A unos 4 km al sureste'],
  ['Las últimas dos millas se hacen a pie', 'Los últimos 3,2 km se hacen a pie'],
  ['recorrer los 240 acres completos', 'recorrer las 97 hectáreas completas'],
  ['117 acres divididos en zonas, un complejo de 28 acres aferrado a la ladera', '47 hectáreas divididas en zonas, un complejo de 11 hectáreas aferrado a la ladera'],
  ['una celda de poco más de 5 por 9 pies', 'una celda de poco más de 1,5 por 2,7 metros'],
  ['a media milla del centro', 'a 800 metros del centro'],
  ['con los dos pies en el agua, a los pies de la torre', 'con los dos pies en el agua, a los pies de la torre'],
]));

test('names, slogans and figures that already stand beside metric ones are left alone', () => {
  for (const [lang, s] of [
    ['zh', '沿着“华丽一英里”一路步行'], ['zh', '码头一英里（Marina Mile）'], ['zh', '附近的五英里湾海滩'], ['zh', '印着“18英里长的书架”这句话'],
    ['zh', '雪道总长7英里多（约11公里）'], ['zh', '**10公里**：合6.2英里'], ['zh', '标准距离26.2英里/42.2公里'], ['zh', '第一英里'],
    ['ja', 'マイルス・デイヴィス'], ['ja', 'ジャバル・ハフィート山'], ['ja', '30フィート(約9m)離れた'], ['ja', 'トレイルの1マイル目'], ['ja', '17マイルドライブ'],
    ['ko', '제벨 하피트 산과 마일스 스미스'], ['ko', '90마일 비치'], ['ko', '18만㎡(45에이커) 규모'],
    ['es', 'por albergar las 500 Millas de Indianápolis'], ['zh', '印第安纳波利斯500英里大奖赛'],
    ['es', 'una milla escocesa'], ['es', '21.1 km, es decir, 13.1 millas'], ['es', 'semillas y acreditaciones'],
    ['ko', '8K는 5마일에 조금 못 미치는 거리'], ['en', 'about 3 miles away'],
    ['zh', '见[说明](https://x.com/3英里)和`3英里`'],
  ]) assert.equal(metricUnits(s, lang), s);
  // one side of a range is never converted alone
  assert.equal(metricUnits('약3~5마일', 'ko'), '약3~5마일');
  // hundreds of acres: 2.5 times fewer hectares, so no word for word
  assert.equal(metricUnits('占地数百英亩', 'zh'), '占地数百英亩');
});

test('a figure the event is named after keeps it, with the metric beside it', () => {
  assert.equal(metricUnits('共70.3英里，赛事名称正是由此而来', 'zh', 'Ironman 70.3 Turkey in Belek'), '共70.3英里（113公里），赛事名称正是由此而来');
  assert.equal(metricUnits('2.5마일 트랙, 500마일 경주', 'ko', 'Daytona 500 2027'), '4km 트랙, 500마일(800km) 경주');
});

test('running it twice changes nothing more', () => {
  for (const [lang, s] of [['zh', '约三英里，占地125英亩，共70.3英里'], ['ja', '1マイル先、70フィート'], ['ko', '3마일을 걸어 40에이커'], ['es', 'unas 3 millas y 40 acres']]) {
    const once = metricUnits(s, lang, 'Ironman 70.3');
    assert.equal(metricUnits(once, lang, 'Ironman 70.3'), once);
  }
});
