import { test } from 'node:test';
import assert from 'node:assert/strict';
import { micromark } from 'micromark';
import { gfm, gfmHtml } from 'micromark-extension-gfm';
import { cjkEmphasis } from './remark-cjk-emphasis.mjs';

const plain = (md) => micromark(md, { extensions: [gfm()], htmlExtensions: [gfmHtml()] });
const ours = (md) => micromark(md, { extensions: [gfm(), cjkEmphasis], htmlExtensions: [gfmHtml()] });

test('a glossed word followed by a particle is emphasised, not starred', () => {
  for (const [md, want] of [
    ['도착해서 *보나 닛(bona nit)*이나 *부에나스 노체스(buenas noches)*라고', '도착해서 <em>보나 닛(bona nit)</em>이나 <em>부에나스 노체스(buenas noches)</em>라고'],
    ['二言語です。*クロイソ（Croeso）*は「ようこそ」、*アランヴァ（Allanfa）*は「出口」', '二言語です。<em>クロイソ（Croeso）</em>は「ようこそ」、<em>アランヴァ（Allanfa）</em>は「出口」'],
    ['受賞した*『アンドラ』*の陽に', '受賞した<em>『アンドラ』</em>の陽に'],
    ['演出在**麦花臣场馆（麥花臣場館）**举行', '演出在<strong>麦花臣场馆（麥花臣場館）</strong>举行'],
    ['실내 공연장 **맥퍼슨 스타디움(麥花臣場館)**이고', '실내 공연장 <strong>맥퍼슨 스타디움(麥花臣場館)</strong>이고'],
  ]) {
    assert.ok(plain(md).includes('*'), `이 문장은 원래 별표가 남아야 한다: ${md}`);
    assert.equal(ours(md), `<p>${want}</p>`);
  }
});

test('what already rendered renders the same', () => {
  for (const md of [
    'The *Vergulde Draeck* and **Batavia** wrecks, *_both_* here.',
    '한국어 *기울임* 과 **굵게**, 그리고 ***둘 다***.',
    '* 목록 하나\n* 목록 **둘**\n\n가격은 3 * 4 * 5 입니다',
    '**시티라인(Cityline)**: cityline.com',
    '日付は**2026年12月1日（火）**、会場は',
    '[*링크*](https://a.b) `*코드*` \\*그대로\\*',
    '| a | *b* |\n|---|---|\n| **c(d)** | 5*6 |',
  ]) assert.equal(ours(md), plain(md), md);
});

test('English keeps its own rule, and a censored word keeps its stars', () => {
  const kin = 'every line of "F**kin\' Problems" and "Praise the Lord"';
  assert.equal(ours(kin), plain(kin));
  // No CJK letter on either side: CommonMark's answer stands, stars and all.
  assert.equal(ours('the *word (gloss)*s here'), plain('the *word (gloss)*s here'));
  assert.ok(ours('the *word (gloss)*s here').includes('*word'));
});

test('a star with nothing to pair with stays a star', () => {
  assert.equal(ours('5성급* 호텔'), '<p>5성급* 호텔</p>');
  assert.equal(ours('각주(주석)*은 아래'), '<p>각주(주석)*은 아래</p>');
});
