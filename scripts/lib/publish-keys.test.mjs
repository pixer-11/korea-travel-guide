// Every secret the generator reads must reach the steps that run it.
//
// A key the code reads but the workflow never passes is not an error anywhere:
// the code treats a missing key as "this source is off" and carries on. Twice
// that hid for months on the daily publish job: BESTTIME_API_KEY (07-28, no
// busy-hours on any post) and FOURSQUARE_API_KEY (11-29, every candidate
// without a Commons photo skipped, so 3 posts instead of 5 while the nightly
// patrol, which had the key, found Foursquare photos for the same places).
//
// The keys are read from the code, not listed here, so a key the generator
// starts reading tomorrow is checked without anyone remembering this file.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';

const WF_DIR = '.github/workflows';
const PKG = JSON.parse(fs.readFileSync('package.json', 'utf8')).scripts;

// Read by the code, deliberately not passed: there is no such secret.
const NOT_PASSED = {
  // Flickr API keys need a paid PRO account since 07-26; the source idles.
  FLICKR_API_KEY: 'no secret: Flickr keys need paid PRO (07-26)',
};

// Secret names the repository uses anywhere: a process.env read of anything
// else (DRY, LIMIT, COUNTRY …) is a setting, not a key.
export function secretNames(dir = WF_DIR) {
  const out = new Set();
  for (const f of fs.readdirSync(dir).filter((x) => /\.ya?ml$/.test(x))) {
    for (const m of fs.readFileSync(path.join(dir, f), 'utf8').matchAll(/secrets\.([A-Z0-9_]+)/g)) out.add(m[1]);
  }
  out.delete('GITHUB_TOKEN'); // provided by Actions, not a key we hold
  return out;
}

// Every relative module a file reaches, static imports and literal dynamic
// imports alike: the Foursquare fallback is an `await import(...)`.
export function importClosure(file, seen = new Set()) {
  const abs = path.resolve(file);
  if (seen.has(abs) || !fs.existsSync(abs)) return seen;
  seen.add(abs);
  const src = fs.readFileSync(abs, 'utf8');
  for (const m of src.matchAll(/(?:\bimport\s*(?:[^'"]*?\bfrom\s*)?|\bimport\(\s*)['"](\.{1,2}\/[^'"]+)['"]/g)) {
    importClosure(path.resolve(path.dirname(abs), m[1]), seen);
  }
  return seen;
}

export function envKeysRead(file, names) {
  const keys = new Set();
  for (const f of importClosure(file)) {
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/process\.env\.([A-Z0-9_]+)|process\.env\[['"]([A-Z0-9_]+)['"]\]/g)) {
      const k = m[1] || m[2];
      if (names.has(k)) keys.add(k);
    }
  }
  return keys;
}

// A key is passed only when the step's value is that very secret: a name
// bound to '' or to another secret passes a presence check and still leaves
// the source off (Codex, 11-29).
export const passes = (env, k) =>
  String(env.get(k) ?? '').trim() === '${{ secrets.' + k + ' }}';

// The steps of a workflow that run a given npm script, with the env each sees
// (step over job over workflow, as Actions resolves them).
export function stepsRunning(wfFile, npmScript) {
  const wf = yaml.load(fs.readFileSync(wfFile, 'utf8'));
  const out = [];
  for (const job of Object.values(wf.jobs || {})) {
    for (const st of job.steps || []) {
      if (!st.run || !new RegExp(String.raw`npm run ${npmScript}\b`).test(st.run)) continue;
      out.push({ name: st.name || '(unnamed)', env: new Map(Object.entries({ ...(wf.env || {}), ...(job.env || {}), ...(st.env || {}) })) });
    }
  }
  return out;
}

const entry = (npmScript) => PKG[npmScript].match(/node\s+(scripts\/\S+\.mjs)/)[1];

test('발행 작업의 새 글 만들기 두 단계는 생성기가 읽는 키를 전부 받는다 (포스퀘어 11-29)', () => {
  const names = secretNames();
  const needed = [...envKeysRead(entry('generate'), names)].filter((k) => !(k in NOT_PASSED));
  // Not blind: these are the keys the generator has read since summer.
  for (const k of ['GOOGLE_MAPS_API_KEY', 'ANTHROPIC_API_KEY', 'BESTTIME_API_KEY', 'FOURSQUARE_API_KEY']) {
    assert.ok(needed.includes(k), `생성기 키 목록에 ${k} 가 없다 — 키 찾기가 눈을 감았다`);
  }
  const steps = stepsRunning(path.join(WF_DIR, 'publish.yml'), 'generate');
  assert.ok(steps.length >= 2, `npm run generate 단계가 ${steps.length}개뿐 — 본 발행과 보충 발행 둘이어야 한다`);
  for (const st of steps) {
    const missing = needed.filter((k) => !passes(st.env, k));
    assert.deepEqual(missing, [], `"${st.name}" 단계에 ${missing.join(', ')} 가 제 값으로 전달되지 않는다`);
  }
});

test('역방향: 키를 빼거나, 빈 값·다른 키로 묶으면 잡는다', () => {
  const k = 'FOURSQUARE_API_KEY';
  const S = (n) => '${{ secrets.' + n + ' }}';
  assert.equal(passes(new Map([[k, S(k)]]), k), true);
  assert.equal(passes(new Map(), k), false);
  assert.equal(passes(new Map([[k, '']]), k), false);
  assert.equal(passes(new Map([[k, S('BESTTIME_API_KEY')]]), k), false);
  assert.equal(passes(new Map([[k, S('FOURSQUARE_API_KEY_OLD')]]), k), false);
});

test('역방향: 동적 import 너머의 키도 본다 (포스퀘어 대체 경로는 await import 다)', () => {
  const closure = [...importClosure('scripts/generate.mjs')].map((f) => path.basename(f));
  assert.ok(closure.includes('photo-sources.mjs'));
});

test('명소 글의 대표사진 대체 경로는 포스퀘어에 명소 표시를 넘긴다 (같은 이름 카페 사진 거름, 코덱스 11-29)', () => {
  const src = fs.readFileSync('scripts/generate.mjs', 'utf8');
  // Lazy up to the call's own "})": the argument holds `${…}` braces.
  const call = src.match(/await venuePhotoCandidates\(\{[\s\S]*?\}\)/);
  assert.ok(call, 'generate.mjs 에서 venuePhotoCandidates 호출을 못 찾았다 — 검사가 눈을 감았다');
  assert.match(call[0], /landmark:\s*isLandmarkPost\(/);
});

// 12-01: backfill.yml CALLS publish.yml every evening, so a Monday-only step
// ran twice each Monday (UTC). The weekly translation audit must run on the
// publish workflow's own pass only — guarded by the caller's name.
test('weekly translation audit runs only when publish.yml is the caller', () => {
  const wf = yaml.load(fs.readFileSync('.github/workflows/publish.yml', 'utf8'));
  const steps = Object.values(wf.jobs).flatMap((j) => j.steps || []);
  const step = steps.find((s) => /Translation quality catch-up/.test(s.name || ''));
  assert.ok(step, 'step not found');
  assert.equal(step.env?.RUN_WORKFLOW, '${{ github.workflow }}');
  const guard = step.run.match(/if \[ "\$RUN_WORKFLOW" != "([^"]+)" \]; then\s+echo[^\n]*\n\s+exit 0/);
  assert.ok(guard, 'caller guard missing');
  assert.equal(guard[1], wf.name, 'guard must name publish.yml exactly');
  assert.ok(step.run.indexOf(guard[0]) < step.run.indexOf('audit-translation-quality.mjs'), 'guard must come before the audit');
});
