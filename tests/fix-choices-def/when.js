// When do decisions of each stage arrive, and what do the player's meters look like then? node tests/fix-choices-def/when.js [games=60]
const { makeEnv } = require('../balance-oversight/lib'); const env = makeEnv({}), H = env.H, L = env.L, DEFSim = L.win.DEFSim, rnd = () => L.ctx.Math.random();
const n = +(process.argv[2] || 60), rows = { early: [], mid: [], late: [] };
for (let seed = 1; seed <= n; seed++) { L.ctx.reseed(seed * 7919 + 13); const P = env.POL.sensible; let pending = null; const st = { fires: 0, acts: {}, buys: [], gated: {}, gateDays: 0, gateAffordDays: 0, forcedBuys: 0 };
  const sim = DEFSim.create(H, env.DATA, { ring(b) { if (rnd() < .75) sim.tap(b); else sim.expire(b); }, event(e) { pending = e; } }); const g = sim.newGame({ diff: 'norm' });
  while (!g.over && g.day < 4000) { sim.step(); if (g.over) break;
    if (pending) { const D = g.def; rows[pending.stage].push({ day: g.day, M: D.M, S: g.S, Al: g.Al, O: g.O, cp: g.cp, race: D.race, wA: 100 * H.world(g.A), wC: 100 * H.world(g.C), roll: D.roll != null ? 1 : 0, fin: D.fin ? 1 : 0, det: sim.ownIn('detect') >= 3 ? 1 : 0, ali: sim.ownIn('align') >= 3 ? 1 : 0, gov: sim.ownIn('govern') >= 3 ? 1 : 0, con: sim.ownIn('contain') >= 3 ? 1 : 0 });
      const i = P.ev(sim, pending); if (i >= 0) sim.choose(pending, i); pending = null; if (g.over) break; }
    P.step(sim, g, st); } }
for (const s in rows) { const r = rows[s]; if (!r.length) continue; console.log(s, 'n=' + r.length); for (const k of Object.keys(r[0])) { const v = r.map(x => x[k]).sort((a, b) => a - b), q = p => v[Math.min(v.length - 1, Math.floor(p * v.length))]; console.log('  ' + k.padEnd(5), 'p10', q(.1).toFixed(1).padStart(6), 'med', q(.5).toFixed(1).padStart(6), 'p90', q(.9).toFixed(1).padStart(6), 'mean', (v.reduce((a, b) => a + b, 0) / v.length).toFixed(2)); } }
