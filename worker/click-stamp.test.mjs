import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { freshClickStamp } from './index.mjs';

const NOW = Date.parse('2026-12-12T04:00:00Z');
const at = (k) => new URL(`https://wanderatlasguides.com/go/klook/?to=x${k == null ? '' : `&k=${k}`}`);

test('a link stamped by the page a moment ago counts', () => {
  assert.equal(freshClickStamp(at((NOW - 3000).toString(36)), NOW), true);
});

test('a reader whose clock is a day off still counts', () => {
  assert.equal(freshClickStamp(at((NOW + 86400000).toString(36)), NOW), true);
  assert.equal(freshClickStamp(at((NOW - 86400000).toString(36)), NOW), true);
});

test('an href replayed straight from the HTML (no stamp) does not count', () => {
  assert.equal(freshClickStamp(at(null), NOW), false);
  assert.equal(freshClickStamp(at(''), NOW), false);
});

test('an old stamped URL replayed days later, or garbage, does not count', () => {
  assert.equal(freshClickStamp(at((NOW - 3 * 86400000).toString(36)), NOW), false);
  assert.equal(freshClickStamp(at('1'), NOW), false);
  assert.equal(freshClickStamp(at('zzzz%20zz'), NOW), false);
});

test('the relay checks the stamp after the reader test and before it mints a click', () => {
  const src = readFileSync(new URL('./index.mjs', import.meta.url), 'utf8');
  const fn = src.match(/async function handleKlookGo[\s\S]*?\n}/)?.[0] ?? '';
  const gate = fn.indexOf('if (!freshClickStamp(reqUrl)) return Response.redirect(dest, 302);');
  assert.ok(gate > fn.indexOf('isReaderClick(request)'));
  assert.ok(gate < fn.indexOf('fetch(shortLink'));
});

test('every page stamps /go/klook links on pointerdown, keydown, click, auxclick and contextmenu', () => {
  const layout = readFileSync(new URL('../src/layouts/BaseLayout.astro', import.meta.url), 'utf8');
  assert.match(layout, /u\.searchParams\.set\('k', Date\.now\(\)\.toString\(36\)\)/);
  assert.match(layout, /\['pointerdown', 'keydown', 'click', 'auxclick', 'contextmenu'\]/);
});
