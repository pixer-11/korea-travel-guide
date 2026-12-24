import test from 'node:test';
import assert from 'node:assert/strict';
import { labelSlips } from './label-slips.mjs';

const page = (body) => `<!DOCTYPE html><html><head><title>1 guides</title></head><body>${body}</body></html>`;
const rules = (body, lang = 'en') => labelSlips(page(body), lang).map(([rule]) => rule);

test('하나인데 복수: 영어와 스페인어, 태그가 갈라놓아도', () => {
  assert.deepEqual(rules('<li>Avellaneda<span>1 guides</span></li>'), ['ONE-PLURAL']);
  assert.deepEqual(rules('<p><b>1</b> countries · 100 guides</p>'), ['ONE-PLURAL']);
  assert.deepEqual(rules('<button>All 1 events on now</button>'), ['ONE-PLURAL']);
  assert.deepEqual(rules('<em>Faltan 1 días</em>', 'es'), ['ONE-PLURAL']);
  for (const [s, l] of [['1 guide', 'en'], ['21 guides', 'en'], ['3.1 guides', 'en'], ['1 guía', 'es'], ['가이드 1편', 'ko'], ['1 guides', 'ko']]) assert.deepEqual(rules(`<p>${s}</p>`, l), [], s);
});

test('이름에 붙은 숫자는 개수가 아니다', () => {
  assert.deepEqual(rules('<h2>Formula 1 events in Singapore</h2><p>Terminal 1 places</p>'), []);
  assert.deepEqual(rules('<h2>Fórmula 1 eventos</h2>', 'es'), []);
  assert.deepEqual(rules('<p>Line 1 stops at the museum, and Exit 1 places you by the gate.</p>'), []);
  assert.deepEqual(rules('<p>The park pairs easily with other District 1 stops. TransJakarta Corridor 1 stops at Gelora.</p><p>What sets it apart from most other F1 stops is the scale.</p>'), []);
  // A label ends after its noun, a name in front of it or not.
  assert.deepEqual(rules('<li><b>Seoul</b> <span>1 places</span></li><li>Hanoi<span>1 stops</span></li><p>All 1 places open now</p>'), ['ONE-PLURAL', 'ONE-PLURAL', 'ONE-PLURAL']);
});

test('같은 이름이 나란히 두 번', () => {
  assert.deepEqual(rules('<nav><a>Home</a> · <a>Singapore</a> · <a>Singapore</a> · <a>Cafés</a></nav>'), ['NAME-TWICE']);
  assert.deepEqual(rules('<p>무비자 관광 · 전자비자 · 전자비자</p>', 'ko'), ['NAME-TWICE']);
  assert.deepEqual(rules('<nav><a>Home</a> · <a>Mexico</a> · <a>Mexico City</a></nav><p>Kuwait · Kuwait City</p>'), []);
});

test('속이 빈 괄호. 노래 제목 "()" 는 이름이다', () => {
  assert.deepEqual(rules('<h1>Jumunjin Lighthouse ( )</h1><p>등대（）</p>'), ['HOLLOW-BRACKET', 'HOLLOW-BRACKET']);
  assert.deepEqual(rules('<h1>the () pieces tour</h1><p>f(x) &amp; (G)I-DLE</p>'), []);
});

test('화면에 보이지 않는 자리는 읽지 않는다', () => {
  assert.deepEqual(rules('<script>const T = "1 guides · e-Visa · e-Visa ( )"</script><!-- 1 guides --><a title="1 > 0 guides">Seoul</a>'), []);
});
