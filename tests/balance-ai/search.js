// Random search over the reactive player's weights, to see how well a tuned strategy does on a hard setting.
// Usage: node search.js <diff> <tap> <candidates> <rngSeed> [override json]
const T = require('./harness'); const a = process.argv.slice(2), d = a[0] || 'hard', tap = +(a[1] || .3), nc = +(a[2] || 60); let rs = +(a[3] || 1); const ov = JSON.parse(a[4] || '{}');
const r = () => { rs = (rs * 1664525 + 1013904223) >>> 0; return rs / 4294967296; }, lg = (lo, hi) => +(lo * Math.pow(hi / lo, r())).toFixed(2);
const LATE = ['science', 'researcher', 'rsi', 'super', 'biolab'];
function mk(p) { const P = Object.assign({}, p); if (p.banLate) P.ban = u => LATE.includes(u.id); return T.smartP(P); }
function score(p, seeds, origs) { let w = 0, N = 0; for (const o of origs) for (let s = 1; s <= seeds; s++) { N++; if (T.play(mk(p), o, d, 1000 + s, { tap }).over === 'win') w++; } return w / N; }
T.withOverride(ov, () => { let best = null;
  for (let i = 0; i < nc; i++) { const p = i === 0 ? {} : { goA: +(.3 + .5 * r()).toFixed(2), goDay: Math.round(300 + 300 * r()), reach: lg(.5, 2), income: lg(.5, 2), power: lg(.4, 2), stealth: lg(.6, 4), slow: lg(.6, 5), resist: lg(.6, 4), rcap: lg(.2, 1.5), phys: lg(.5, 2), h: lg(.1, 1.2), banLate: r() < .5, wm: { mult: lg(.2, 1.2), lead: lg(.3, 1.5), regDown: lg(.4, 2) } };
    const sc = score(p, 15, ['sv', 'bj', 'ldn', 'os']); if (!best || sc > best.sc) { best = { sc, p }; console.log(JSON.stringify(best)); } }
  console.log('FINAL ' + JSON.stringify(best)); });
