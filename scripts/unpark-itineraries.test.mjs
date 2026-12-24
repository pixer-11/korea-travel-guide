// The way back for a page the nightly run took down, and only for that one.
//
//   node --test scripts/unpark-itineraries.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('./unpark-itineraries.mjs', import.meta.url));

test('a parked page comes back when its places are there again; an editor\'s draft stays', () => {
  const dir = mkdtempSync(join(tmpdir(), 'unpark-'));
  try {
    for (const d of ['src/content/itineraries', 'src/content/posts']) mkdirSync(join(dir, d), { recursive: true });
    const guide = (slug, extra = '') => writeFileSync(join(dir, 'src/content/posts', `${slug}.md`), `---\ntitle: ${slug}\ndraft: false\nplace:\n  businessStatus: OPERATIONAL\n${extra}---\ntext\n`);
    guide('open-a'); guide('open-b');
    guide('shut', `  openingHours:\n${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d) => `    - 'Monday: Closed'`.replace('Monday', d)).join('\n')}\n`);
    const page = (name, head, stops) => writeFileSync(join(dir, 'src/content/itineraries', `${name}.md`), `---\ntitle: ${name}\n${head}itinerary:\n  - label: One\n    stops:\n${stops.map((s) => `      - slug: ${s}`).join('\n')}\n---\n`);
    page('back-3-days', 'draft: true\nparked: true\n', ['open-a', 'open-b']);
    page('editor-3-days', 'draft: true\n', ['open-a', 'open-b']);
    page('closed-3-days', 'draft: true\nparked: true\n', ['open-a', 'shut']);
    page('missing-3-days', 'draft: true\nparked: true\n', ['open-a', 'no-such-guide']);
    const out = execFileSync('node', [SCRIPT], { cwd: dir, encoding: 'utf8' });
    assert.match(out, /UNPARK_SUMMARY freed=1 held=2/);
    const draft = (name) => /^draft: (\w+)/m.exec(readFileSync(join(dir, 'src/content/itineraries', `${name}.md`), 'utf8'))[1];
    assert.deepEqual(['back', 'editor', 'closed', 'missing'].map((n) => draft(`${n}-3-days`)), ['false', 'true', 'true', 'true']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
