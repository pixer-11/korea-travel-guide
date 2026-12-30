// Moves the clock, for a rehearsal of a day that has not come yet (2026-12-30: the
// site's first change of year was two days off and nothing had ever run on a 2027 date).
//
//   WA_CLOCK_OFFSET_MS=172800000 NODE_OPTIONS="--require <abs>/scripts/lib/shift-clock.cjs" node …
//
// Everything that process starts inherits both. The live checks also hand the same
// shift to every page they open (scripts/live/lib.mjs), so a check and the page it
// reads always share one clock. Without WA_CLOCK_OFFSET_MS nothing changes.
function shiftClock(off) {
  if (!off || globalThis.__waClock) return;
  const Real = Date;
  const now = () => Real.now() + off;
  globalThis.__waClock = off;
  globalThis.Date = new Proxy(Real, {
    construct: (t, args, nt) => Reflect.construct(t, args.length ? args : [now()], nt === globalThis.Date ? t : nt),
    apply: () => new Real(now()).toString(),
    get: (t, k) => (k === 'now' ? now : Reflect.get(t, k)),
  });
}
module.exports = { shiftClock };
if (typeof process !== 'undefined') shiftClock(Number(process.env.WA_CLOCK_OFFSET_MS) || 0);
