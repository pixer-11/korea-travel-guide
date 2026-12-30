import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { headlineWords, dotPieces, longWord, nameIndex, breakHeadings, joinStart } from './word-breaks.mjs';

test('Chinese headlines break between words and keep their marks', () => {
  const t = 'WTT冠军赛上海站：日程、门票与场馆（上海）';
  const w = headlineWords(t, 'zh');
  assert.equal(w.join(''), t);
  assert.ok(w.includes('日程、'), w.join('|'));
  assert.ok(!w.some((x) => /门$|^票|场$|^馆/.test(x)), w.join('|')); // Codex, 12-22
  assert.ok(!w.some((x) => /^[：、）]/.test(x)), w.join('|'));
  assert.equal(headlineWords('豫园:上海旅行指南(4.5★)', 'zh').join(''), '豫园:上海旅行指南(4.5★)');
});

test('Japanese headlines break between words too', () => {
  const cases = {
    'メルボルン博物館 旅行ガイド（4.6★）': ['旅行ガイド'],
    'BWFワールドツアーファイナルズ：日程・チケット・会場（杭州）': ['ワールドツアーファイナルズ：', '日程・', 'チケット・'],
    'ケルティック・コネクションズ（グラスゴー）の日程・チケット・会場ガイド': ['ケルティック・', '（グラスゴー）の', '会場ガイド'],
    'パレ・ブロンニャール200周年：会期・チケット・会場（パリ）': ['200周年：'],
  };
  for (const [t, words] of Object.entries(cases)) {
    const w = headlineWords(t, 'ja');
    assert.equal(w.join(''), t);
    for (const x of words) assert.ok(w.includes(x), `${x} ← ${w.join('|')}`);
    assert.ok(!w.some((x) => /^[・：、。）」ー]/.test(x) || /[（「]$/.test(x)), w.join('|'));
  }
});

test('the other languages are left alone, and a Korean dot stays with its word', () => {
  assert.equal(headlineWords('일정', 'ko'), null);
  assert.equal(headlineWords('Dates', 'en'), null);
  assert.deepEqual(dotPieces('눈축제 일정·입장권·장소'), ['눈축제 일', '정·', '입장', '권·', '장소']);
  assert.deepEqual(dotPieces('경복궁'), ['경복궁']);
  assert.deepEqual(dotPieces('방콕 · 6편'), ['방', '콕 ·', ' 6편'], '줄이 " · "으로 시작하지 않는다');
  // In a flex row every loose piece becomes a column of its own, so they come in one element.
  const src = readFileSync(new URL('../components/HeadlineText.astro', import.meta.url), 'utf8');
  assert.match(src, /<head-words>\{dotPieces\(text\)\.map\(.*\)\}<\/head-words>/);
  for (const l of ['zh', 'ja']) assert.ok(!headlineWords('席琳·迪翁巴黎驻演', l).some((x) => x.startsWith('·')), l);
});

test('a lone Chinese character goes with the word it belongs to', () => {
  const cases = {
    '圣家族大教堂旅行指南': '圣家族', '2026年F1拉斯维加斯大奖赛': '2026年', '第23届东京电影节': '第23届',
    '小皮皮岛旅行指南': '小皮皮岛', '皮萨克遗址旅行指南': '皮萨克',
  };
  for (const [t, first] of Object.entries(cases)) {
    const w = headlineWords(t, 'zh');
    assert.equal(w.join(''), t);
    assert.equal(w[0], first, w.join('|'));
  }
  assert.ok(headlineWords('日期、门票与场馆', 'zh').includes('与场馆'), '줄 끝에 与 가 남지 않는다');
});

test('no Chinese headline breaks inside a city name', () => {
  const names = nameIndex(['安塔利亚', '伊斯坦布尔', '布宜诺斯艾利斯', '第比利斯', '大城', undefined, '安东']);
  const cases = {
    '安塔利亚玩具博物馆旅行指南': '安塔利亚', '第30届伊斯坦布尔戏剧节：日期（伊斯坦布尔）': '伊斯坦布尔',
    '丹尼尔·凯撒布宜诺斯艾利斯演唱会': '布宜诺斯艾利斯', '泰民世界巡演第比利斯站：日期': '第比利斯站：',
  };
  for (const [t, name] of Object.entries(cases)) {
    const w = headlineWords(t, 'zh', names);
    assert.equal(w.join(''), t);
    assert.ok(w.some((x) => x.startsWith(name)), w.join('|'));
  }
  assert.ok(headlineWords('第30届伊斯坦布尔戏剧节', 'zh', names).includes('第30届'));
  // a short name inside a longer word cuts nothing: 大城市, 圣安东尼奥
  for (const t of ['大城市夜景', '圣安东尼奥旅行指南']) assert.ok(!headlineWords(t, 'zh', names).some((x) => x === '大城' || x === '圣安东'), t);
});

test('Japanese prefixes go with what follows, and a very long word may break by the usual rules', () => {
  const w = headlineWords('ニューヨーク・チャイナタウン旧正月パレード', 'ja');
  assert.ok(w.includes('チャイナタウン') && w.includes('旧正月'), w.join('|'));
  assert.equal(headlineWords('聖マング修道院', 'ja')[0], '聖マング');
  assert.ok(longWord('サンフランシスコ・') && !longWord('チャイニーズ・') && !longWord('Botanical Garden'));
});

test('a Japanese honorific opens the word after it, and a way of doing something stays whole', () => {
  const ja = (t) => headlineWords(t, 'ja').join('|');
  assert.equal(ja('京都への旅行をご計画中ですか？'), '京都への|旅行を|ご計画中ですか？');
  assert.equal(ja('食事・お酒と、お店でのお会計'), '食事・|お酒と、|お店での|お会計');
  assert.equal(ja('（ご注意）お祭りの日程'), '（ご注意）|お祭りの|日程');
  // ご inside a verb or at a word's end is no honorific
  assert.equal(ja('夜の過ごし方と歩き方'), '夜の|過ごし方と|歩き方');
  assert.equal(ja('いちご狩りの季節'), 'いちご|狩りの|季節');
});

test('headings inside an article: same words, same id, nothing else touched', () => {
  const html = '<h2 id="a">為什麼</h2><p>三泷寺的安静</p><h2 id="b" class="x">在伊斯坦布尔餐饮版图中的位置</h2><h3 id="c">R&amp;B 之夜</h3><h2 id="d"><a href="/x/">三泷寺</a></h2>';
  const out = breakHeadings(html, 'zh', nameIndex(['伊斯坦布尔']));
  assert.equal(out.replace(/<\/?head-words[^>]*>|<wbr>/g, ''), html);
  assert.match(out, /<h2 id="b" class="x"><head-words class="h1-words">在<?/);
  assert.ok(/餐饮/.test(out), out);
  assert.ok(out.includes('<h3 id="c">R&amp;B 之夜</h3>') && out.includes('<a href="/x/">三泷寺</a>') && out.includes('<p>三泷寺的安静</p>'), out);
  for (const l of ['en', 'ko', 'es']) assert.equal(breakHeadings(html, l), html);
});

test('in a list of names the start of a name carries no break marks', () => {
  assert.deepEqual(joinStart(['香港', '跨年', '烟花：', '日期、', '门票', '与场馆'], 8), ['香港跨年烟花：', '日期、', '门票', '与场馆']);
  assert.deepEqual(joinStart(['布宜诺斯艾利斯站：', '日期'], 8), ['布宜诺斯艾利斯站：', '日期']);
  assert.deepEqual(joinStart(['K-pop', '之夜'], 8), ['K-pop之夜']);
});
