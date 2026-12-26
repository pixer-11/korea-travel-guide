import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deployPatterns, notShipped, reachesSite } from './reaches-site.mjs';

const REPO = fileURLToPath(new URL('../../', import.meta.url));

test('the real list: pages, photos and site data ship; notes, checks and workflows do not', () => {
  const p = deployPatterns(REPO);
  for (const f of ['src/components/Header.astro', 'src/content/posts/a.md', 'data/wall.json', 'public/wall/a.webp', 'astro.config.mjs', 'package-lock.json', 'wrangler.jsonc']) assert.equal(reachesSite(f, p), true, f);
  for (const f of ['data/published.json', 'data/logs/a/b.json', 'data/visual-audit.json', 'data/claude-cost.jsonl', 'scripts/live/home-day.mjs', '.github/workflows/live-checks.yml', 'README.md', 'docs/src/a.md', 'xastro.config.mjs']) assert.equal(reachesSite(f, p), false, f);
});

test('the last matching pattern decides', () => {
  assert.equal(reachesSite('data/a.json', ['data/**', '!data/a.json']), false);
  assert.equal(reachesSite('data/a.json', ['!data/a.json', 'data/**']), true);
  assert.equal(reachesSite('data/deep/a.json', ['data/*']), false, '* stops at a slash');
});

test('a full clone and a one-commit checkout give the same answer, and a full clone keeps its history', () => {
  const box = mkdtempSync(join(tmpdir(), 'wa-ship-'));
  const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    const src = join(box, 'src-repo');
    mkdirSync(join(src, '.github/workflows'), { recursive: true });
    mkdirSync(join(src, 'src')); mkdirSync(join(src, 'data'));
    git(src, 'init', '-q', '-b', 'main');
    writeFileSync(join(src, '.github/workflows/build-check.yml'), "on:\n  push:\n    paths:\n      - 'src/**'\n      - 'data/**'\n      - '!data/notes.json'\n");
    writeFileSync(join(src, 'src/a.txt'), '1');
    const commit = (f, t) => { writeFileSync(join(src, f), t); git(src, 'add', '-A'); git(src, 'commit', '-q', '-m', f); return git(src, 'rev-parse', 'HEAD'); };
    const live = commit('src/a.txt', '2');
    const notes = commit('data/notes.json', '{}');
    assert.deepEqual(notShipped(live, src), [], 'a bot note is not a change of the site');
    commit('src/b.txt', 'new');
    assert.deepEqual(notShipped(live, src), ['src/b.txt']);
    assert.deepEqual(notShipped(notes, src), ['src/b.txt']);

    const thin = join(box, 'thin');
    git(box, 'clone', '-q', '--depth', '1', pathToFileURL(src).href, thin);
    assert.equal(git(thin, 'rev-list', '--count', 'HEAD'), '1');
    assert.deepEqual(notShipped(live, thin), ['src/b.txt'], 'the runner fetches the one commit it lacks');

    const full = join(box, 'full');
    git(box, 'clone', '-q', pathToFileURL(src).href, full);
    commit('src/c.txt', 'later');
    assert.equal(notShipped(git(src, 'rev-parse', 'HEAD'), full), null, 'a commit a full clone lacks is unknown, not fetched');
    assert.equal(git(full, 'rev-list', '--count', 'HEAD'), '3');
    assert.equal(git(full, 'rev-parse', '--is-shallow-repository'), 'false');
    assert.equal(notShipped('not a sha; rm -rf', src), null);
  } finally { rmSync(box, { recursive: true, force: true }); }
});
