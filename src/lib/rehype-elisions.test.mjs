import { test } from 'node:test';
import assert from 'node:assert/strict';
import rehypeElisions, { fixElisions } from './rehype-elisions.mjs';
import rehypeCjkQuotes from './rehype-cjk-quotes.mjs';
import { elisionIssues } from './cjk-quote-scan.mjs';

test('live 2027-01-02: a cut-off word starts with an apostrophe', () => {
  assert.equal(fixElisions('Fares are paid with a Touch ‘n Go card.'), 'Fares are paid with a Touch ’n Go card.');
  assert.equal(fixElisions('built for Expo ‘92 on former royal hunting grounds'), 'built for Expo ’92 on former royal hunting grounds');
  assert.equal(fixElisions('“Summer of ‘69”, “Run to You”, and Bryan’s “Heaven”'), '“Summer of ’69”, “Run to You”, and Bryan’s “Heaven”');
  assert.equal(fixElisions('rock ‘n’ roll'), 'rock ’n’ roll');
  assert.equal(fixElisions('恩杜亚（‘nduja）是一种软糯的香肠'), '恩杜亚（’nduja）是一种软糯的香肠');
});

test('live 2027-01-02: the double quote before a decade opens', () => {
  assert.equal(fixElisions('his ”90s Kids” Europe Tour brings'), 'his “90s Kids” Europe Tour brings');
  assert.equal(fixElisions('he asked for “5”, then left'), 'he asked for “5”, then left');
  assert.equal(fixElisions('Read the ”++” on the menu.'), 'Read the “++” on the menu.');
});

test('a quotation that begins with such a word, and every other quote, stays', () => {
  for (const same of ['노선 번호가 ‘N’으로 시작합니다', 'buses marked with an ‘N’ and a number', '12월 4일, ‘90s Kids’ 유럽 투어', 'the ‘new’ wing', 'say ‘no’ twice', 'the ‘90s Kids’ tour, Jooyoung’s first', 'a “12-minute” walk']) {
    assert.equal(fixElisions(same), same);
  }
});

test('code is not touched, and the CJK pairing still works after it', () => {
  const t = (value) => ({ type: 'text', value });
  const el = (tagName, children) => ({ type: 'element', tagName, properties: {}, children });
  const flat = (n) => (n.type === 'text' ? n.value : n.children.map(flat).join(''));
  const tree = el('root', [el('p', [t('터치앤고(Touch ‘n Go)를 쓰고 ‘바(bar)‘라면 '), el('code', [t('a ‘n b')])])]);
  rehypeElisions()(tree);
  rehypeCjkQuotes()(tree, { path: '/repo/src/content/i18n/ko/x.md' });
  assert.equal(flat(tree), '터치앤고(Touch ’n Go)를 쓰고 ‘바(bar)’라면 a ‘n b');
});

test('rock ’n’ roll is not a pair of quotes in a Korean paragraph', () => {
  const p = { type: 'element', tagName: 'p', properties: {}, children: [{ type: 'text', value: '로큰롤(Rock ‘n’ Roll) 마라톤은 ‘레포르마 대로(Paseo)‘를 달립니다.' }] };
  const tree = { type: 'root', children: [p] };
  rehypeElisions()(tree);
  rehypeCjkQuotes()(tree, { path: '/repo/src/content/i18n/ko/x.md' });
  assert.equal(p.children[0].value, '로큰롤(Rock ’n’ Roll) 마라톤은 ‘레포르마 대로(Paseo)’를 달립니다.');
});

test('live-check reader: finds the mark, passes a right page', () => {
  assert.equal(elisionIssues('<p>a Touch &#8216;n Go card</p>').length, 1);
  assert.deepEqual(elisionIssues('<p>a Touch ’n Go card</p><li>the ‘new’ wing</li>'), []);
});
