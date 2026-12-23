// A small reader for one thing: a few vector tiles out of a PMTiles v3 archive
// over HTTP range requests (2026-12-23, for build-city-maps.mjs). Written here
// instead of adding three packages for about a hundred lines.
// Formats: github.com/protomaps/PMTiles spec v3, Mapbox Vector Tile 2.1.
import zlib from 'node:zlib';

/** Protobuf cursor: varints and length-delimited fields are all MVT needs. */
class Cur {
  constructor(buf) { this.b = buf; this.p = 0; }
  get more() { return this.p < this.b.length; }
  varint() {
    let r = 0, m = 1;
    for (;;) {
      if (this.p >= this.b.length) throw new Error('cut short');
      const x = this.b[this.p++];
      r += (x & 127) * m;
      if (x < 128) return r;
      m *= 128;
    }
  }
  bytes() { const n = this.varint(); const s = this.b.subarray(this.p, this.p + n); this.p += n; return s; }
  skip(wire) { if (wire === 0) this.varint(); else if (wire === 1) this.p += 8; else if (wire === 2) this.bytes(); else if (wire === 5) this.p += 4; else throw new Error(`wire type ${wire}`); }
}

/** Position of tile z/x/y along the archive's Hilbert curve. */
export function tileId(z, x, y) {
  let id = 0;
  for (let i = 0; i < z; i++) id += 4 ** i;
  let tx = x, ty = y;
  for (let s = 2 ** (z - 1); s >= 1; s /= 2) {
    const rx = Math.floor(tx / s) % 2;
    const ry = Math.floor(ty / s) % 2;
    id += s * s * ((3 * rx) ^ ry);
    if (ry === 0) {
      if (rx === 1) { tx = s - 1 - (tx % s); ty = s - 1 - (ty % s); }
      [tx, ty] = [ty, tx];
    }
    tx %= s; ty %= s;
  }
  return id;
}

export function readDirectory(buf) {
  const c = new Cur(buf);
  const n = c.varint();
  const list = [];
  let id = 0;
  for (let i = 0; i < n; i++) { id += c.varint(); list.push({ id }); }
  for (const e of list) e.run = c.varint();
  for (const e of list) e.len = c.varint();
  list.forEach((e, i) => { const v = c.varint(); e.off = v === 0 && i ? list[i - 1].off + list[i - 1].len : v - 1; });
  return list;
}

/** The entry that covers `id`: a tile (run > 0), a leaf directory (run 0) or none. */
export function findEntry(list, id) {
  let lo = 0, hi = list.length - 1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (list[mid].id <= id) lo = mid + 1; else hi = mid - 1; }
  const e = list[hi];
  return e && (e.run === 0 || id < e.id + e.run) ? e : null;
}

const gunzip = (b) => (b[0] === 0x1f && b[1] === 0x8b ? zlib.gunzipSync(b) : b);

export async function openArchive(url, headers = {}) {
  const range = async (off, len) => {
    const r = await fetch(url, { headers: { ...headers, Range: `bytes=${off}-${off + len - 1}` }, signal: AbortSignal.timeout(60_000) });
    if (r.status !== 206) { await r.body?.cancel(); throw Object.assign(new Error(`HTTP ${r.status}`), { status: r.status }); }
    return Buffer.from(await r.arrayBuffer());
  };
  const head = await range(0, 16384);
  if (head.toString('latin1', 0, 7) !== 'PMTiles' || head[7] !== 3) throw new Error('not a PMTiles v3 archive');
  const n = (i) => Number(head.readBigUInt64LE(8 + i * 8));
  const [rootOff, rootLen, , , leafOff, , dataOff] = [0, 1, 2, 3, 4, 5, 6].map(n);
  const root = readDirectory(gunzip(head.subarray(rootOff, rootOff + rootLen)));
  const leaves = new Map();
  return async function tile(z, x, y) {
    const id = tileId(z, x, y);
    let dir = root;
    for (let depth = 0; depth < 4; depth++) {
      const e = findEntry(dir, id);
      if (!e) return null; // open sea or nothing mapped
      if (e.run > 0) return gunzip(await range(dataOff + e.off, e.len));
      if (!leaves.has(e.off)) leaves.set(e.off, readDirectory(gunzip(await range(leafOff + e.off, e.len))));
      dir = leaves.get(e.off);
    }
    return null;
  };
}

/** Layers of one tile: [{ type: 1|2|3, tags, lines: [[x,y]…][] }], coordinates 0…1. */
export function readTile(buf, wanted) {
  const out = {};
  const c = new Cur(buf);
  while (c.more) {
    const t = c.varint();
    if (t >> 3 !== 3) { c.skip(t & 7); continue; }
    const l = new Cur(c.bytes());
    let name = '', extent = 4096;
    const feats = [], keys = [], values = [];
    while (l.more) {
      const k = l.varint();
      if (k >> 3 === 1) name = l.bytes().toString('utf8');
      else if (k >> 3 === 2) feats.push(l.bytes());
      else if (k >> 3 === 3) keys.push(l.bytes().toString('utf8'));
      else if (k >> 3 === 4) {
        const v = new Cur(l.bytes());
        let val = null;
        while (v.more) { const f = v.varint(); if (f >> 3 === 1) val = v.bytes().toString('utf8'); else if (f >> 3 === 7) val = v.varint() === 1; else v.skip(f & 7); }
        values.push(val); // text and true/false; numbers are not needed here
      } else if (k >> 3 === 5) extent = l.varint();
      else l.skip(k & 7);
    }
    if (!wanted.includes(name)) continue;
    out[name] = feats.map((raw) => {
      const f = new Cur(raw);
      const tags = {}, lines = [];
      let type = 0;
      while (f.more) {
        const k = f.varint();
        if (k >> 3 === 2) { const g = new Cur(f.bytes()); while (g.more) { const a = g.varint(); tags[keys[a]] = values[g.varint()]; } }
        else if (k >> 3 === 3) type = f.varint();
        else if (k >> 3 === 4) {
          const g = new Cur(f.bytes());
          let x = 0, y = 0, line = null;
          const z = () => { const v = g.varint(); return v % 2 ? -(v + 1) / 2 : v / 2; };
          while (g.more) {
            const cmd = g.varint();
            const op = cmd & 7;
            if (op === 7) { if (line) line.push([...line[0]]); continue; }
            for (let i = cmd >> 3; i > 0; i--) {
              x += z(); y += z();
              if (op === 1) { line = []; lines.push(line); }
              line.push([x / extent, y / extent]);
            }
          }
        } else f.skip(k & 7);
      }
      return { type, tags, lines };
    });
  }
  return out;
}
