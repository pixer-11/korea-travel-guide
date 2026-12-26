import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fitHeadingFont, headingChars, HEADING_CLASSES, HEADING_TAGS } from './heading-font.mjs';

const SC = 'https://fonts.googleapis.com/css2?family=Noto+Serif+SC:wght@700&display=swap';
const page = (body, url = SC) => `<html><head><link rel="stylesheet" href="${url}" media="print"><noscript><link rel="stylesheet" href="${url}"></noscript></head><body>${body}</body></html>`;
const asked = (html) => [...html.matchAll(/&text=([^"]*)"/g)].map((m) => decodeURIComponent(m[1]));

test('the characters of headings, however they are nested, and nothing of the text', () => {
  const chars = [...headingChars('<h2 class="x">热<head-words>门<wbr>景点</head-words></h2><p>正文<b>粗</b></p><div class="a evp-name"><div>名</div>字</div><span>外</span><img alt="图"><h3>完')].join('');
  assert.equal(chars, '热门景点粗名字完');
});
test('scripts, styles, drawings, comments and attributes are not text', () => {
  assert.equal([...headingChars('<h2 title="甲" onclick="a>b"><svg><title>乙</title></svg><!-- 丙 --><script>"丁"</script>戊&amp;&#24049;</h2>')].join(''), '戊&己');
});
test('a list name in the text face does not count', () => {
  assert.equal([...headingChars('<strong class="ev-name h1-words">跨年</strong><strong>夜</strong>')].join(''), '夜');
});
test('both links ask for the same characters, with digits, letters and dates always in', () => {
  const [a, b, ...rest] = asked(fitHeadingFont(page('<h1>东京</h1>'), '/zh/regions/tokyo/'));
  assert.equal(a, b); assert.equal(rest.length, 0);
  for (const c of '东京09AZaz月日（）') assert.ok(a.includes(c), c);
  assert.ok(!/[\t\n\r]/.test(a));
});
test('the space is always asked for: the height of a line comes from the face that has it', () => {
  for (const face of ['Noto+Serif+SC', 'Noto+Serif+JP', 'Hahmlet']) assert.ok(asked(fitHeadingFont(page('<h1>京</h1>', SC.replace('Noto+Serif+SC', face)), '/ja/'))[0].startsWith(' '), face);
});
test('no face, too many characters, or headings written by scripts: the page stays as it was', () => {
  const plain = '<h1>Tokyo</h1>'; assert.equal(fitHeadingFont(plain, '/zh/'), plain);
  const many = page(`<h1>${Array.from({ length: 900 }, (_, i) => String.fromCharCode(0x4e00 + i)).join('')}</h1>`);
  assert.equal(fitHeadingFont(many, '/zh/events/'), many);
  for (const at of ['/zh/my-trip/', '/ko/tools/best-time/', '/ja/tools/whats-closed/']) assert.equal(fitHeadingFont(page('<h1>东</h1>'), at), page('<h1>东</h1>'));
});
test('running it twice changes nothing more', () => {
  const once = fitHeadingFont(page('<h1>东京</h1>'), '/zh/'); assert.equal(fitHeadingFont(once, '/zh/'), once);
});

// A rule that puts --font-display on something this file does not know would draw that
// text half in the heading face and half in another.
test('every style rule with the heading face points at a tag or class known here', () => {
  const src = path.resolve(import.meta.dirname, '..'); const unknown = [];
  for (const f of readdirSync(src, { recursive: true }).map(String)) {
    if (!/\.(astro|css)$/.test(f)) continue;
    const raw = readFileSync(path.join(src, f), 'utf8');
    const css = (f.endsWith('.css') ? raw : [...raw.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join('\n')).replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, selectors, rule] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/font(-family)?\s*:[^;]*var\(--font-display/.test(rule)) continue;
      for (const selector of selectors.split(/,(?![^(]*\))/)) {
        const last = selector.trim().replace(/:global\(([^)]*)\)/g, '$1').replace(/::?[\w-]+(\([^)]*\))?/g, '').split(/[\s>+~]+/).filter(Boolean).at(-1) ?? '';
        const known = HEADING_TAGS.has(last.match(/^[a-z][\w-]*/)?.[0]) || [...last.matchAll(/\.([\w-]+)/g)].some((m) => HEADING_CLASSES.has(m[1]));
        if (!known) unknown.push(`${f}: ${selector.trim()}`);
      }
    }
    assert.ok(!/style=(\{`|")[^`"]*font-display/.test(raw), `${f}: the heading face in a style attribute`);
  }
  assert.deepEqual(unknown, []);
});
