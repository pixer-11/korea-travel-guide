import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { upright } from './upright.mjs';

// Four coloured corners, 40 × 20, so a turn shows.
const photo = async (orientation) => {
  const box = (background) => ({ create: { width: 20, height: 10, channels: 3, background } });
  const base = await sharp({ create: { width: 40, height: 20, channels: 3, background: '#0000ff' } })
    .composite([{ input: box('#ff0000'), left: 0, top: 0 }, { input: box('#00ff00'), left: 20, top: 0 }]).jpeg({ quality: 100 }).toBuffer();
  return orientation ? sharp(base).withMetadata({ orientation }).jpeg({ quality: 100 }).toBuffer() : base;
};
const at = async (buf, left, top) => {
  const [r, g, b] = await sharp(buf).extract({ left, top, width: 1, height: 1 }).raw().toBuffer();
  return r > 200 && g < 60 ? 'red' : g > 200 && r < 60 ? 'green' : b > 200 && r < 60 ? 'blue' : `${r},${g},${b}`;
};

test('a photo stored lying down stands up', async () => {
  // 6 = the camera was turned: show it 90° clockwise. Red was top left, it ends top right.
  const lying = await photo(6);
  const m0 = await sharp(lying).metadata();
  assert.deepEqual([m0.width, m0.height, m0.orientation], [40, 20, 6]);
  const out = await upright(lying);
  const m = await sharp(out).metadata();
  assert.deepEqual([m.width, m.height], [20, 40]);
  assert.ok(!(m.orientation > 1), 'no second turn is left for the next reader');
  assert.equal(await at(out, 15, 5), 'red');
  assert.equal(await at(out, 15, 35), 'green');
  assert.equal(await at(out, 4, 20), 'blue');
});

test('a photo that already stands is passed through untouched', async () => {
  const plain = await photo();
  assert.equal(await upright(plain), plain);
  const one = await photo(1);
  assert.equal(await upright(one), one);
});

// The rule for every script: sharp drops the "turn me" note without turning, so
// whoever downloads a photo and hands it to sharp stands it up first.
const cutsUnturned = (src) => /\.arrayBuffer\(\)/.test(src) && /from 'sharp'/.test(src) && !/\bupright\(/.test(src);
test('every script that cuts a downloaded photo stands it up first', () => {
  const dir = fileURLToPath(new URL('..', import.meta.url));
  const files = readdirSync(dir, { recursive: true }).map(String).filter((f) => /\.mjs$/.test(f) && !/\.test\.mjs$/.test(f) && !/node_modules/.test(f) && statSync(dir + f).isFile());
  const cutters = files.filter((f) => { const s = readFileSync(dir + f, 'utf8'); return /\.arrayBuffer\(\)/.test(s) && /from 'sharp'/.test(s); });
  assert.ok(cutters.length >= 6, `only ${cutters.length} photo scripts found — the scan is blind`);
  assert.deepEqual(cutters.filter((f) => cutsUnturned(readFileSync(dir + f, 'utf8'))), []);
});
test('the rule itself notices a script that forgets', () => {
  assert.ok(cutsUnturned("import sharp from 'sharp';\nconst b = Buffer.from(await r.arrayBuffer());\nawait sharp(b).resize(10);"));
  assert.ok(!cutsUnturned("import sharp from 'sharp';\nconst b = await upright(Buffer.from(await r.arrayBuffer()));"));
});
