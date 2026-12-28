import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import remarkCjkEmphasis from './remark-cjk-emphasis.mjs';
import remarkBracketNames, { bracketName } from './remark-bracket-names.mjs';

// The pages are made by the markdown processor that astro itself brings along, so
// the test takes that very copy, from astro's own folder. Were it declared a second
// time in package.json, the two could drift apart and the test would prove nothing.
const fromAstro = createRequire(createRequire(import.meta.url).resolve('astro/package.json'));
const { createMarkdownProcessor } = await import(pathToFileURL(fromAstro.resolve('@astrojs/markdown-remark')).href);

const plain = await createMarkdownProcessor({ remarkPlugins: [remarkCjkEmphasis] });
const site = await createMarkdownProcessor({ remarkPlugins: [remarkCjkEmphasis, remarkBracketNames] });
const html = async (p, md) => (await p.render(md)).code.trim();
const shown = (s) => s.replace(/<[^>]+>/g, '').replace(/&#x3C;/g, '<').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();

test('a tour name in angle brackets is printed', async () => {
  for (const [md, want] of [
    ['It is a stop on the 2026-27 world tour <LiMiNaL>.', 'It is a stop on the 2026-27 world tour <LiMiNaL>.'],
    ['ITZY 3RD WORLD TOUR <TUNNEL VISION> のロンドン公演です。', 'ITZY 3RD WORLD TOUR <TUNNEL VISION> のロンドン公演です。'],
    ['빅뱅 20주년 월드 투어 <XX : COSMOS> 일정은', '빅뱅 20주년 월드 투어 <XX : COSMOS> 일정은'],
    ['- **Tour:** <Run It>', 'Tour: <Run It>'],
    ['## The <IMPULSE> set', 'The <IMPULSE> set'],
    ['<ANDLESS>', '<ANDLESS>'],
    ['<liminal> in small letters', '<liminal> in small letters'],
    ['<MAP OF THE SOUL> and <TIME> are records', '<MAP OF THE SOUL> and <TIME> are records'],
  ]) {
    assert.ok(!shown(await html(plain, md)).includes('<'), `이 이름은 원래 사라져야 시험이 된다: ${md}`);
    assert.equal(shown(await html(site, md)), want);
  }
});

test('a real tag, a comment and a comparison stay what they were', async () => {
  for (const md of [
    'first line<br>second line',
    'H<sub>2</sub>O and <em>this</em>',
    '<div class="note">\n\ntext\n\n</div>',
    'before <!-- a note --> after',
    'Below 3 < 5 and a heart <3 here',
    'https://example.org and <https://example.org/a>',
    '<리미널>은 투어 이름입니다',
    'the show <GIVE ME FIVE, KEEP THAT VIBE> has a comma',
  ]) assert.equal(await html(site, md), await html(plain, md), md);
});

test('bracketName: lower-case HTML is a tag, the rest is a name', () => {
  for (const s of ['<br>', '</div>', '<a href="x">', '<!-- c -->', '<?php', '<h2>']) assert.equal(bracketName(s), false, s);
  for (const s of ['<LiMiNaL>', '<TIME>', '</LiMiNaL>', '<Run It>', '<liminal>']) assert.equal(bracketName(s), true, s);
});

test('the site uses it', () => {
  const config = readFileSync(new URL('../../astro.config.mjs', import.meta.url), 'utf8');
  assert.match(config, /remarkPlugins: \[remarkCjkEmphasis, remarkBracketNames\]/);
});
