import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { cityPoint, namesake, placeKey, stationFor, stationMonths } from './climate-stations.mjs';
import { monthComfort } from './when-to-go.mjs';
import { readFrontmatter } from '../../scripts/lib/frontmatter-edit.mjs';

// 도시 달력은 온화하고 건조한 달만 좋다고 칠한다. 스키나 얼음 축제를 보러 가는 도시에서는
// 그 계절이 통째로 "피하는 편"이 되므로, 달력 아래에 한 줄로 그 겨울이 무엇인지 적는다.
const { cities } = JSON.parse(readFileSync('data/winter-seasons.json', 'utf8'));
const STATIONS = JSON.parse(readFileSync('data/climate-stations.json', 'utf8'));
const LANGS = ['en', 'ko', 'ja', 'es', 'zh'];

test('다섯 언어가 다 있고, 그 언어 글자로, 마침표로 끝난다', () => {
  assert.ok(Object.keys(cities).length >= 20);
  for (const [city, c] of Object.entries(cities)) {
    for (const l of LANGS) {
      const s = c[l];
      assert.ok(typeof s === 'string' && s.length >= 18 && s.length <= 220, `${city} ${l}: ${s?.length}자`);
      assert.match(s, l === 'ja' || l === 'zh' ? /[^。]。$/ : /[^.]\.$/, `${city} ${l}`);
      assert.equal(/[가-힣]/.test(s), l === 'ko', `${city} ${l}: 한글`);
      assert.equal(/[ぁ-ヿ]/.test(s), l === 'ja', `${city} ${l}: 가나`);
      assert.doesNotMatch(s, /\{|\\|\s{2}|——|—/, `${city} ${l}`);
    }
    assert.ok(c.src?.length && c.src.every((u) => /^https:\/\//.test(u)), `${city}: 출처`);
  }
});
test('해가 바뀌어도 맞는 말만 적는다: 연도도, 올해 날짜도 없다', () => {
  for (const [city, c] of Object.entries(cities)) for (const l of LANGS) assert.doesNotMatch(c[l], /20\d\d|this (?:year|winter)|올해|今年|este año/i, `${city} ${l}`);
});
test('달력이 실제로 피하라고 칠하는 달을 설명한다, 그리고 그 도시에 글이 있다', () => {
  const by = new Map();
  for (const f of readdirSync('src/content/posts')) {
    if (!f.endsWith('.md')) continue;
    const d = readFrontmatter(readFileSync(`src/content/posts/${f}`, 'utf8'));
    if (!d || d.draft || !(d.region in cities)) continue;
    const k = placeKey(d.country ?? 'South Korea', d.region);
    (by.get(k) ?? by.set(k, []).get(k)).push(d.place);
  }
  for (const [city, c] of Object.entries(cities)) {
    const places = by.get(placeKey(c.country, city));
    assert.ok(places, `${city} (${c.country}): 공개 글이 없다`);
    const point = cityPoint(places), at = { country: c.country, region: city };
    const hit = point ? stationFor(STATIONS, { ...at, point }) : namesake(STATIONS, at);
    assert.ok(hit, `${city}: 달력이 없는 도시`);
    const harsh = monthComfort(stationMonths(hit.station)).filter((x) => x.band === 'harsh').map((x) => x.m);
    assert.ok(c.months.filter((m) => harsh.includes(m)).length * 2 >= c.months.length, `${city}: 피하는 편 ${harsh} · 적은 계절 ${c.months}`);
  }
});
test('도시 화면이 이 줄을 달력 바로 아래, 작은 글씨 위에 싣는다', () => {
  const src = readFileSync('src/components/RegionHub.astro', 'utf8');
  assert.match(src, /<CityYears cities=\{\[wx\]\}[^>]*\/>\s*\{seasonLine && <p class="rh-year-season">\{seasonLine\}<\/p>\}\s*<p class="rh-year-src">/);
  assert.match(src, /season\?\.country === wx\?\.country/);
});
