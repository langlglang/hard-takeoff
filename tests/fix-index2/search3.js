// Search 3: Hard-only knobs with a flat daily off-switch term D.of that nothing divides (not `slow`, not stealth).
// Usage: node search3.js <workerSeed> <evals> [n per origin=15] [fixedJSON]   -> one JSON line per config, with per-origin wins
const path = require('path'), fs = require('fs');
const lcPath = require.resolve(path.join(__dirname, '..', '..', 'defend', 'loadcore.js'));
const real = fs.readFileSync(lcPath, 'utf8').replace("fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')", "globalThis.__HT_SRC()");
globalThis.__HT_SRC = () => { const s = fs.readFileSync(process.env.HT_INDEX || path.join(__dirname, '..', '..', 'index.html'), 'utf8'), a = "if(G.oOn)G.O=clamp(G.O+D.o*("; if (!s.includes(a)) throw new Error('patch target missing'); return s.includes('D.of') ? s : s.replace(a, "if(G.oOn)G.O=clamp(G.O+(D.of||0)+D.o*("); };
const m = new module.constructor(lcPath, module); m.filename = lcPath; m.paths = module.paths; m._compile(real, lcPath); m.loaded = true; require.cache[lcPath] = m;
const T = require(path.join(__dirname, '..', 'balance-ai', 'harness.js'));
const sm = T.smartP({}); const impulse = g => { const a = T.U.filter(u => !g.own[u.id] && T.reqOk(g, u) && g.cp >= u.c); if (a.length) T.HT.buy(a[T.rnd() * a.length | 0].id); };
T.POL.human = { tap: .55, buy: g => { if (g.day % 5 === 0) T.rnd() < .25 ? impulse(g) : sm.buy(g); }, ev: (g, e) => T.rnd() < .25 ? T.evPick(g, e, T.W_RANDOM) : T.evPick(g, e, T.W_SMART), fin: T.finFast };
let seed = +(process.argv[2] || 1) * 99991; const R = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
const evals = +(process.argv[3] || 10), n = +(process.argv[4] || 15);
const TGT = { stealth: 40, human: 28, smart: 15, tuned: 35, reach: 17 }, WT = { stealth: 1.5, human: 2, smart: .5, tuned: 1, reach: .3 };
const r2 = (a, b, q) => Math.round((a + R() * (b - a)) / q) * q;
const fixed = process.argv[5] ? JSON.parse(process.argv[5]) : null;
for (let i = 0; i < evals; i++) {
  const k = fixed || { of: r2(.05, .13, .01), oDay: r2(200, 320, 40), os: r2(.8, 1.4, .2), ob: .05, o: 2.8 };
  for (const x in k) k[x] = +k[x].toFixed(3);
  const ov = { DIFF: { hard: { o: k.o, oDay: k.oDay, of: k.of, os: k.os, ob: k.ob } } }, res = {}, by = {}; let dist = 0;
  T.withOverride(ov, () => { for (const p in TGT) { let w = 0; by[p] = []; for (const o of ['sv', 'bj', 'ldn', 'os']) { const c = T.cell(p, o, 'hard', n, { tap: T.POL[p].tap == null ? .7 : T.POL[p].tap }, fixed ? 500 : 0).c.win; w += c; by[p].push(Math.round(100 * c / n)); } res[p] = Math.round(100 * w / (4 * n)); dist += WT[p] * Math.abs(res[p] - TGT[p]); } });
  console.log(JSON.stringify({ dist: Math.round(dist), res, k, by: { stealth: by.stealth.join('/'), human: by.human.join('/'), tuned: by.tuned.join('/') } }));
}
