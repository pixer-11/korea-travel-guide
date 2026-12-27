// 본문 맨 앞의 구분선은 글을 잡아먹는다 — 양방향으로 고정한다.
//   node --test scripts/lib/body-normalize.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import matter from 'gray-matter';
import { stripLeadingRule, demoteH1, keepHeadingLevels } from './body-normalize.mjs';

test('맨 앞 구분선을 지운다 (툴루즈 글이 CI 를 빨갛게 만든 모양)', () => {
  assert.equal(stripLeadingRule('---\n\n## What you are walking into\n\nbody'),
    '## What you are walking into\n\nbody');
  assert.equal(stripLeadingRule('***\n## T'), '## T');
  assert.equal(stripLeadingRule('___\n## T'), '## T');
  assert.equal(stripLeadingRule('  ---  \n\n## T'), '## T');
  assert.equal(stripLeadingRule('-----\r\n\r\n## T'), '## T');
});

test('맨 앞 하나만 지운다 — 두 줄이면 둘째는 본문이다', () => {
  assert.equal(stripLeadingRule('---\n---\n## T'), '---\n## T');
});

test('본문 중간의 구분선은 평범한 마크다운이므로 건드리지 않는다', () => {
  const md = '## A\n\ntext\n\n---\n\n## B';
  assert.equal(stripLeadingRule(md), md);
});

test('구분선이 없으면 그대로 돌려준다', () => {
  const md = '## Title\n\nbody with -- dashes and *stars*';
  assert.equal(stripLeadingRule(md), md);
  assert.equal(stripLeadingRule(''), '');
  assert.equal(stripLeadingRule(undefined), '');
});

// 이 함수가 존재하는 이유 자체를 테스트한다: 정규화한 본문은 수리 도구의
// 왕복을 견디고, 안 한 본문은 못 견딘다.
test('정규화하면 matter 왕복에서 본문이 살아남는다', () => {
  const data = { title: 'T', country: 'France' };
  const raw = '---\n\n## Heading\n\n' + 'word '.repeat(200).trim() + '\n';

  const broken = matter(matter.stringify(raw, data));
  assert.ok(broken.content.split(/\s+/).filter(Boolean).length < 200,
    '전제가 깨졌다 — 이 모양이 더는 위험하지 않다면 이 정규화는 필요 없다');

  const fixed = matter(matter.stringify(stripLeadingRule(raw), data));
  assert.ok(fixed.content.split(/\s+/).filter(Boolean).length >= 200,
    '정규화 후에도 본문이 줄었다');
  assert.equal(fixed.data.title, 'T');
});

// 2026-12-26: 주간 문장 손질이 "## Eight days, one trophy" 를 "# …" 로 돌려줘
// 체스 대회 글에 큰 제목이 두 개 나갔다.
test('본문의 외톨이 # 은 ## 로 돌린다', () => {
  assert.equal(demoteH1('# Eight days, one trophy\n\nText.'), '## Eight days, one trophy\n\nText.');
  assert.equal(demoteH1('Intro.\r\n\r\n# A\r\n'), 'Intro.\r\n\r\n## A\r\n');
  // 이미 맞는 제목, 샵으로 시작하는 단어, 문장 속 # 은 그대로
  for (const ok of ['## A\n\n### B', '#1 pick on the menu', 'Bus #1 stops here.', '']) assert.equal(demoteH1(ok), ok);
});

test('고쳐 쓴 글의 제목은 원래 글의 단계를 따른다', () => {
  const was = '## Why go\n\nA.\n\n### Lunch\n\nB.\n\n## Getting there\n\nC.';
  assert.equal(keepHeadingLevels('# Why go\n\nA.\n\n## Lunch\n\nB.\n\n### Getting there\n\nC.', was), was);
  assert.equal(keepHeadingLevels(was, was), was);
  // 글자는 바뀌어도 된다: 단계만 되돌린다
  assert.equal(keepHeadingLevels('# 가는 이유\n\n## 점심\n\n## 가는 길', was), '## 가는 이유\n\n### 점심\n\n## 가는 길');
  // 개수가 다르면 어느 것이 어느 것인지 알 수 없다: 외톨이 # 만 고친다
  assert.equal(keepHeadingLevels('# Why go\n\n### Lunch', was), '## Why go\n\n### Lunch');
  assert.equal(keepHeadingLevels('No heading at all.', 'No heading.'), 'No heading at all.');
});
