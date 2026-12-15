// Random search over Hard-only knobs. Usage: node search.js <workerSeed> <evals> [n per origin=10]
// Prints one JSON line per config: knobs, win% per policy on hard, and distance from the targets.
const path = require('path'), fs = require('fs');
const lcPath = require.resolve(path.join(__dirname, '..', '..', 'defend', 'loadcore.js'));
const real = fs.readFileSync(lcPath, 'utf8').replace("fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')", "globalThis.__HT_SRC()");
globalThis.__HT_SRC = () => { const s = fs.readFileSync(path.join(__dirname, '..', '..', 'index.html'), 'utf8'), a = "/(1+K.st*s.stealth)"; if (!s.includes(a)) return s; return s.replace(a, "/(1+K.st*s.stealth*(D.sm==null?1:D.sm))").replace("G.S+u.h/(1+.2*ST.stealth)", "G.S+u.h/(1+.2*ST.stealth*(DIFF[G.diff].sm==null?1:DIFF[G.diff].sm))"); };
const m = new module.constructor(lcPath, module); m.filename = lcPath; m.paths = module.paths; m._compile(real, lcPath); m.loaded = true; require.cache[lcPath] = m;
const T = require(path.join(__dirname, '..', 'balance-ai', 'harness.js'));
const sm = T.smartP({}); const impulse = g => { const a = T.U.filter(u => !g.own[u.id] && T.reqOk(g, u) && g.cp >= u.c); if (a.length) T.HT.buy(a[T.rnd() * a.length | 0].id); };
T.POL.human = { tap: .55, buy: g => { if (g.day % 5 === 0) T.rnd() < .25 ? impulse(g) : sm.buy(g); }, ev: (g, e) => T.rnd() < .25 ? T.evPick(g, e, T.W_RANDOM) : T.evPick(g, e, T.W_SMART), fin: T.finFast };
let seed = +(process.argv[2] || 1) * 99991; const R = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const evals = +(process.argv[3] || 10), n = +(process.argv[4] || 10);
const TGT = { stealth: 40, human: 28, smart: 15, tuned: 35, reach: 17 }, WT = { stealth: 1, human: 1.5, smart: 1, tuned: 1, reach: .5 };
const r2 = (a, b, q) => Math.round((a + R() * (b - a)) / q) * q;
const fixed = process.argv[5] ? JSON.parse(process.argv[5]) : null;
for (let i = 0; i < evals; i++) {
  const k = fixed || { o: r2(2.2, 3.0, .05), oDay: r2(120, 360, 20), ob: r2(.04, .14, .01), os: r2(.8, 1.5, .05), oe: r2(1, 1.4, .1), sm: R() < .5 ? 1 : r2(.5, 1, .1), l: R() < .5 ? 2.6 : r2(2.0, 3.2, .1), r: R() < .6 ? 1 : r2(1, 2, .1) };
  for (const x in k) k[x] = +k[x].toFixed(2);
  const ov = { K: { ob: k.ob, os: k.os, oe: k.oe }, DIFF: { hard: { o: k.o, oDay: k.oDay, sm: k.sm, l: k.l, r: k.r } } }, res = {}; let dist = 0;
  T.withOverride(ov, () => { for (const p in TGT) { let w = 0; for (const o of ['sv', 'bj', 'ldn', 'os']) w += T.cell(p, o, 'hard', n, { tap: T.POL[p].tap == null ? .7 : T.POL[p].tap }, fixed ? 500 : 0).c.win; res[p] = Math.round(100 * w / (4 * n)); dist += WT[p] * Math.abs(res[p] - TGT[p]); } });
  console.log(JSON.stringify({ dist: Math.round(dist), res, k }));
}
