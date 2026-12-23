import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { itineraryLead } from './itinerary-lead.mjs';
import { readFrontmatter } from '../../scripts/lib/frontmatter-edit.mjs';

test('제목을 되풀이하는 첫마디를 뺀다', () => {
  const tail = 'day one covers Santa Croce, the Bargello and Palazzo Vecchio; day two the Duomo.';
  assert.equal(itineraryLead(`This is a 3-day Florence itinerary: ${tail}`, 'en'), 'D' + tail.slice(1));
  assert.match(itineraryLead('This is a 5-day Bangkok itinerary that opens with riverside temples and royal history, moves on.', 'en'), /^The route opens with/);
  assert.match(itineraryLead('이것은 도쿄 3일 여행 코스입니다. 첫째 날은 메이지 신궁과 요요기 공원에서 시작해 시부야까지 걷고 다이칸야마로 이어집니다.', 'ko'), /^첫째 날은 메이지/);
  assert.match(itineraryLead('これはバリ島3日間の旅程です。1日目はバドゥン県とデンパサール市を巡り、カフェ、記念碑、ディナースポットを訪れます。', 'ja'), /^1日目は/);
  assert.match(itineraryLead('Este es un itinerario de 3 días en Hobart. El primer día recorre el centro y el frente marítimo de Salamanca.', 'es'), /^El primer día/);
  assert.match(itineraryLead('这是一份3天的巴厘岛行程:第一天走访巴东县和登巴萨市,包含一家咖啡馆、一座纪念碑和一处晚餐地点;第二天穿行于吉安雅县。', 'zh'), /^第一天/);
});

test('첫 문장이 본론이면 그대로 둔다', () => {
  for (const [s, l] of [
    ['This 3-day Chicago itinerary covers a packed museum-and-Loop day, a West Loop coffee and diner day.', 'en'],
    ['이 부산 3일 여행 코스는 첫째 날 중구의 시장과 전망 명소를 둘러본 뒤 사하구의 산자락 마을로 넘어갑니다.', 'ko'],
    ['短い', 'ja'], ['', 'en'],
  ]) assert.equal(itineraryLead(s, l), s);
  assert.equal(itineraryLead(undefined, 'ko'), '');
});

test('올라가 있는 모든 일정에서 첫마디가 남지 않고, 문장이 통째로 사라지지도 않는다', () => {
  const bad = { en: /^This is an? /, ko: /^(이것은|이 코스는 .{0,20}입니다)/, ja: /^こちらは|^これは.{0,20}です/, es: /^Este es un itinerario/, zh: /^这是/ };
  let n = 0;
  for (const lang of Object.keys(bad)) {
    const dir = fileURLToPath(new URL(lang === 'en' ? '../content/itineraries/' : `../content/itineraries-i18n/${lang}/`, import.meta.url));
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.md'))) {
      const q = readFrontmatter(readFileSync(dir + f, 'utf8')).quickAnswer;
      const lead = itineraryLead(q, lang);
      assert.doesNotMatch(lead, bad[lang], `${lang}/${f}: ${lead.slice(0, 60)}`);
      assert.ok(lead.length > q.length * 0.6, `${lang}/${f}`);
      n++;
    }
  }
  assert.ok(n >= 175, `읽은 일정 ${n}`);
});
