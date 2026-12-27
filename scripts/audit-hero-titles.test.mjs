import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TOOL = fileURLToPath(new URL('./audit-hero-titles.mjs', import.meta.url));
const C = 'https://upload.wikimedia.org/wikipedia/commons/';
const LOGO = C + 'a/a9/HK_Arena_AsiaWorld-Expo_west_side_n_Hong_Kong_Logo.JPG';

// A repository of three guides whose photo is called "… Logo".
const repo = ({ pins = {}, store = {} } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'hero-titles-'));
  mkdirSync(join(dir, 'src/content/posts'), { recursive: true });
  mkdirSync(join(dir, 'data'));
  writeFileSync(join(dir, 'data/hero-pins.json'), JSON.stringify(pins));
  writeFileSync(join(dir, 'data/visual-audit.json'), JSON.stringify(store));
  for (const slug of ['picked', 'unpicked', 'swapped']) {
    writeFileSync(join(dir, 'src/content/posts', slug + '.md'), `---\ntitle: AsiaWorld-Expo\nheroImage:\n  url: ${LOGO}\n---\nbody\n`);
  }
  return dir;
};
const run = (dir, ...args) => spawnSync(process.execPath, [TOOL, ...args], { cwd: dir, encoding: 'utf8' });
const named = (out) => [...out.matchAll(/^unusable\s+(\S+)\.md(.*)$/gm)].map((m) => m[1] + m[2]).sort();

test('a photo a person picked is not judged by its file name; the others still are', () => {
  const dir = repo({ pins: { picked: { url: LOGO }, swapped: { url: C + '1/11/Another_photo.jpg' } } });
  const r = run(dir);
  assert.deepEqual(named(r.stdout), ['swapped', 'unpicked'], 'a pin covers the picture it names, not whatever stands there now');
  assert.equal(r.status, 1);
});

test('nothing to report ends green', () => {
  const pin = { url: LOGO };
  assert.equal(run(repo({ pins: { picked: pin, unpicked: pin, swapped: pin } })).status, 0);
});

test('each line says what happens next, and only a queued photo is called queued', () => {
  const key = 'unpicked\x01' + LOGO;
  const dir = repo({ pins: { picked: { url: LOGO } }, store: { [key]: { slug: 'unpicked', verdict: 'MATCH' } } });
  assert.deepEqual(named(run(dir, '--fix').stdout), ['swapped (교체 대기)', 'unpicked (사진 검사는 맞다고 봄, 눈으로 확인)']);
  const store = JSON.parse(readFileSync(join(dir, 'data/visual-audit.json'), 'utf8'));
  assert.equal(store['swapped\x01' + LOGO].verdict, 'MISMATCH');
  assert.equal(store[key].verdict, 'MATCH');
  assert.equal(store['picked\x01' + LOGO], undefined);
  assert.deepEqual(named(run(dir).stdout), ['swapped (교체 대기)', 'unpicked (사진 검사는 맞다고 봄, 눈으로 확인)'], 'the alert asks again without --fix');
});
