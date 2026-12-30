import test from 'node:test';
import assert from 'node:assert/strict';
import { withSecondLook } from './second-look.mjs';

/** Checks by name; each answers with the exit codes listed for it, one per run. */
const fake = (codes) => {
  const seen = [];
  const run = async (name, again = false) => { seen.push(again ? `${name}*` : name); return { code: codes[name].shift(), out: again ? 'second' : 'first' }; };
  return { seen, run };
};

test('a one-off failure passes on the second look, which comes after the whole round', async () => {
  const { seen, run } = fake({ a: [0], b: [1, 0], c: [0] });
  const r = await withSecondLook(['a', 'b', 'c'], run);
  assert.deepEqual(seen, ['a', 'b', 'c', 'b*']);
  assert.deepEqual(r.get('b'), { code: 0, out: 'second', again: true });
  assert.equal(r.get('a').again, false);
});

test('a real defect fails twice and stays a failure', async () => {
  const { run } = fake({ a: [1, 1] });
  assert.equal((await withSecondLook(['a'], run)).get('a').code, 1);
});

test('a site that is down is reported at once', async () => {
  const names = ['a', 'b', 'c'];
  const { seen, run } = fake({ a: [1], b: [1], c: [1] });
  const r = await withSecondLook(names, run, { most: 2 });
  assert.deepEqual(seen, names);
  assert.ok(names.every((n) => r.get(n).code === 1));
});

test('late in the round a failure is reported as it stands', async () => {
  const { seen, run } = fake({ a: [1], b: [0] });
  const r = await withSecondLook(['a', 'b'], run, { until: 0 });
  assert.deepEqual(seen, ['a', 'b']);
  assert.equal(r.get('a').code, 1);
});
