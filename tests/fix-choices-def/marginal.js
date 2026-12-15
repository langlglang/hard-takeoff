// What is one point of each decision effect worth? Sensible scripted player, one-off shock at a fixed day, win rate vs no shock.
// node tests/fix-choices-def/marginal.js [n=2400] [diff=norm]
const { fork } = require('child_process'), path = require('path'), os = require('os'), fs = require('fs');
const SH = { base: {}, 'mandate+15': { mandate: 15 }, 'mandate-15': { mandate: -15 }, 'evidence+15': { evidence: 15 }, 'evidence-10': { evidence: -10 }, 'budget+20': { budget: 20 }, 'budget-20': { cost: 20 },
  'align+12': { align: 12 }, 'align-12': { align: -12 }, 'switch+15': { switch: 15 }, 'race+15': { race: 15 }, 'race-15': { race: -15 }, 'adopt+12': { aiAdopt: 12 }, 'adopt-12': { aiAdopt: -12 }, 'control+12': { aiControl: 12 }, 'control-12': { aiControl: -12 } };
const DAYS = (process.argv.find(a => /^days=/.test(a)) || 'days=150,400,600').slice(5).split(',').map(Number), ONLY = (process.argv.find(a => /^only=/.test(a)) || '').slice(5), PERS = (process.argv.find(a => /^pers=/.test(a)) || '').slice(5) || undefined, TOV = JSON.parse((process.argv.find(a => /^T=/.test(a)) || 'T={}').slice(2));
if (ONLY) for (const k of Object.keys(SH)) if (k !== 'base' && !ONLY.split(',').some(o => k.startsWith(o))) delete SH[k];
if (process.argv[2] === '--worker') {
  const { makeEnv } = require('../balance-oversight/lib'); const env = makeEnv({ T: TOV }), H = env.H, L = env.L, DEFSim = L.win.DEFSim, rnd = () => L.ctx.Math.random();
  const play = (diff, seed, day, sh) => { L.ctx.reseed(seed * 7919 + 13); const P = env.POL.sensible; let pending = null; const st = { fires: 0, acts: {}, buys: [], gated: {}, gateDays: 0, gateAffordDays: 0, forcedBuys: 0 };
    const sim = DEFSim.create(H, env.DATA, { ring(b) { if (rnd() < .75) sim.tap(b); else sim.expire(b); }, event(e) { pending = e; } });
    const g = sim.newGame({ diff, pers: PERS });
    while (!g.over && g.day < 4000) { sim.step(); if (g.over) break;
      if (pending) { const i = P.ev(sim, pending); if (i >= 0) sim.choose(pending, i); pending = null; if (g.over) break; }
      if (g.day === day && (sh.cost || Object.keys(sh).length)) { const fx = Object.assign({}, sh); delete fx.cost; const keep = g.def.pend; g.def.pend = '__s'; if (sh.cost) g.cp = Math.max(0, g.cp - sh.cost); sim.choose({ id: '__s', choices: [{ fx }] }, 0); g.def.pend = keep; if (g.over) break; }
      P.step(sim, g, st); }
    return g.over === 'aligned' || g.over === 'shutdown' ? 1 : 0; };
  process.on('message', m => { if (m.quit) process.exit(0); let w = 0; for (let s = m.s0; s < m.s0 + m.n; s++) w += play(m.diff, s, m.day, SH[m.k]); process.send({ key: m.key, w, n: m.n }); });
} else {
  const pa = process.argv.slice(2).filter(a => !/=/.test(a)), n = +(pa[0] || 2400), diff = pa[1] || 'norm', chunk = 200, tasks = [], res = {};
  for (const day of DAYS) for (const k of Object.keys(SH)) { if (k === 'base' && day !== DAYS[0]) continue; for (let s0 = 1; s0 <= n; s0 += chunk) tasks.push({ key: day + '|' + k, day, k, diff, s0, n: Math.min(chunk, n - s0 + 1) }); }
  let ti = 0, done = 0; const jobs = Math.min(20, os.cpus().length);
  const fin = () => { const b = res[DAYS[0] + '|base'], bp = 100 * b.w / b.n; console.log('diff', diff, 'pers', PERS || 'any', 'n', n, 'base win%', bp.toFixed(1), ' (SE of a difference about ' + (Math.sqrt(2 * .25 / n) * 100).toFixed(1) + ' pts)');
    console.log('shock'.padEnd(14), DAYS.map(d => ('day ' + d).padStart(9)).join(''), '   change in win%, and per point');
    for (const k of Object.keys(SH)) { if (k === 'base') continue; const mag = Math.abs(+k.replace(/^[a-z]+/, '')); console.log(k.padEnd(14), DAYS.map(d => { const r = res[d + '|' + k]; return ((100 * r.w / r.n - bp).toFixed(1)).padStart(9); }).join(''), '  ', DAYS.map(d => { const r = res[d + '|' + k]; return ((100 * r.w / r.n - bp) / mag).toFixed(2).padStart(6); }).join('')); }
     process.exit(0); };
  for (let j = 0; j < jobs; j++) { const w = fork(__filename, ['--worker'].concat(process.argv.slice(2).filter(a => /=/.test(a)))); const next = () => { if (ti < tasks.length) w.send(tasks[ti++]); else w.send({ quit: 1 }); };
    w.on('message', m => { const r = res[m.key] = res[m.key] || { w: 0, n: 0 }; r.w += m.w; r.n += m.n; if (++done === tasks.length) fin(); else next(); }); next(); }
}
