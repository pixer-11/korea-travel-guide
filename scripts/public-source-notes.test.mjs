// Working notes stay out of the public page, and an inline script parses.
//
// An HTML comment in a template is printed on every page it builds, and so is a
// comment inside an is:inline script. Until 2026-12-29 each country page's source
// said it "was earning a commission without saying so" (mended in September, the
// note stayed), and every page said how many of its views were the owner's. In a
// template a note goes in {/* … */}, which Astro drops; for an inline script it
// goes above the tag.
//   node --test scripts/public-source-notes.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const walk = (d) => readdirSync(d).flatMap((f) => {
  const p = join(d, f);
  return statSync(p).isDirectory() ? (f === 'content' ? [] : walk(p)) : f.endsWith('.astro') ? [p] : [];
});

// An opening tag's attributes may hold {expressions} with a ">" of their own.
const TAG = /<(script|style)\b((?:[^>{"']|"[^"]*"|'[^']*'|\{(?:[^{}]|\{[^{}]*\})*\})*)>/g;

/** Comments the template would print, and the inline scripts it carries. */
function read(source) {
  const src = source.replace(/\r\n/g, '\n').replace(/^---\n[\s\S]*?\n---\n/, '');
  const notes = [];
  const scripts = [];
  let markup = '';
  let at = 0;
  TAG.lastIndex = 0;
  for (let m; (m = TAG.exec(src));) {
    markup += src.slice(at, m.index);
    at = TAG.lastIndex;
    if (m[2].trimEnd().endsWith('/')) continue;
    const end = src.indexOf(`</${m[1]}>`, at);
    assert.ok(end >= 0, `<${m[1]}> is never closed`);
    const body = src.slice(at, end);
    at = end;
    TAG.lastIndex = end;
    if (!/\bis:inline\b|\bdefine:vars\b/.test(m[2])) continue; // bundled: Astro minifies it
    notes.push(...(body.match(m[1] === 'script' ? /^[ \t]*\/\/.*|\/\*[\s\S]*?\*\//gm : /\/\*[\s\S]*?\*\//g) ?? []));
    if (m[1] === 'script' && body.trim()) scripts.push({ body, module: /type="module"/.test(m[2]) });
  }
  markup += src.slice(at);
  notes.push(...(markup.replace(/\{\/\*[\s\S]*?\*\/\}/g, '').match(/<!--[\s\S]*?-->/g) ?? []));
  return { notes: notes.map((n) => n.trim().split('\n')[0].slice(0, 90)), scripts };
}

test('the reader finds the notes a page would print, and only those', () => {
  const page = `---\n// kept in the build\nconst a = '<!-- not markup -->';\n---\n{/* <!-- dropped --> */}\n<script type="application/ld+json" set:html={JSON.stringify({ a: 1 > 0 })} />\n<!-- printed -->\n<script is:inline>\n  // printed too\n  var u = 'https://x.example'; // eslint\n</script>\n<style is:global>\n  /* minified away */\n</style>\n<script>\n  // bundled\n</script>`;
  const { notes, scripts } = read(page);
  assert.deepEqual(notes, ['// printed too', '<!-- printed -->']);
  assert.equal(scripts.length, 1);
});

test('no template prints a working note on the public page', () => {
  const bad = [];
  let inline = 0;
  const files = walk(SRC);
  for (const p of files) {
    const { notes, scripts } = read(readFileSync(p, 'utf8'));
    inline += scripts.length;
    bad.push(...notes.map((n) => `${p.slice(SRC.length)}: ${n}`));
    for (const s of scripts) if (!s.module) assert.doesNotThrow(() => new vm.Script(s.body), `${p.slice(SRC.length)}: an inline script does not parse`);
  }
  assert.ok(files.length > 50 && inline >= 5, `only ${files.length} templates and ${inline} inline scripts read`);
  assert.deepEqual(bad, []);
});

test('robots.txt gives crawlers rules, not our reasons', () => {
  // Why /go/ is closed to them: worker/index.mjs, above the /go/klook relay.
  const robots = readFileSync(new URL('../public/robots.txt', import.meta.url), 'utf8');
  assert.match(robots, /^Disallow: \/go\/\r?$/m);
  assert.doesNotMatch(robots, /#/);
});
