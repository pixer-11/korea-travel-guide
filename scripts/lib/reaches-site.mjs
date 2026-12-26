// Which files change the live site, and which of them the live build does not have yet.
//
// The live checks call a fault "not deployed yet" while the site is behind the
// checkout. Until 2026-12-26 any newer commit counted, and bots commit their
// notes all day: at 20:45 that evening a page 41px too wide went out as a
// warning, because data/published.json had moved half an hour before.
//
// The list of paths has one home, build-check.yml's own `push.paths`.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';

/** @returns {string[]} the deploy workflow's path patterns, in its order */
export function deployPatterns(root) {
  const doc = yaml.load(readFileSync(join(root, '.github/workflows/build-check.yml'), 'utf8'));
  const paths = (doc.on ?? doc[true])?.push?.paths; // YAML reads a bare `on` as true
  if (!Array.isArray(paths) || !paths.length) throw new Error('build-check.yml has no push.paths');
  return paths;
}

const asRegex = (glob) => new RegExp(`^${glob.split(/(\*\*|\*)/).map((s) => (s === '**' ? '.*' : s === '*' ? '[^/]*' : s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))).join('')}$`);

/** GitHub's rule: the last pattern that matches decides, and one that starts with "!" says no. */
export function reachesSite(file, patterns) {
  let yes = false;
  for (const p of patterns) {
    const no = p.startsWith('!');
    if (asRegex(no ? p.slice(1) : p).test(file)) yes = !no;
  }
  return yes;
}

/**
 * Site files that differ between a commit and the checkout.
 * @returns {string[] | null} null when git cannot tell
 */
export function notShipped(sha, root) {
  if (!/^[0-9a-f]{40}$/.test(sha ?? '')) return null;
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 27, timeout: 90_000 });
  try {
    try { git('cat-file', '-e', `${sha}^{commit}`); } catch {
      // The runner's checkout holds one commit. Never with --depth in a full
      // clone: that would cut its history short.
      if (git('rev-parse', '--is-shallow-repository').trim() !== 'true') return null;
      git('fetch', '--quiet', '--depth=1', 'origin', sha);
    }
    const patterns = deployPatterns(root);
    return git('-c', 'core.quotepath=off', 'diff', '--name-only', '--no-renames', sha, 'HEAD').split('\n').filter((f) => f && reachesSite(f, patterns));
  } catch { return null; }
}
