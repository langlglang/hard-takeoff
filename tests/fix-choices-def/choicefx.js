// Is any answer the obvious one in practice? The sensible scripted player plays whole games but answers every decision at random
// (among the choices it can take). For each choice: win rate of games that took it, minus win rate of games that could have taken it
// but took another, compared only between games that had the same choices on offer. Random assignment makes that difference the choice's real effect on winning.
//   node tests/fix-choices-def/choicefx.js [n=16000] [diff=norm] [DATAJS=..., SIMJS=... in the environment for older copies]
const { fork } = require('child_process'), path = require('path'), os = require('os'), fs = require('fs');
if (process.argv[2] === '--worker') {
  const { makeEnv } = require('../balance-oversight/lib'); const env = makeEnv({}), H = env.H, L = env.L, DEFSim = L.win.DEFSim, rnd = () => L.ctx.Math.random();
  const play = (diff, seed) => { L.ctx.reseed(seed * 7919 + 13); const P = env.POL.sensible; let pending = null; const st = { fires: 0, acts: {}, buys: [], gated: {}, gateDays: 0, gateAffordDays: 0, forcedBuys: 0 }, picks = [];
    const sim = DEFSim.create(H, env.DATA, { ring(b) { if (rnd() < .75) sim.tap(b); else sim.expire(b); }, event(e) { pending = e; } });
    const g = sim.newGame({ diff });
    while (!g.over && g.day < 4000) { sim.step(); if (g.over) break;
      if (pending) { const e = pending, av = []; e.choices.forEach((c, i) => { const ok = sim.choiceOk(c); if (ok.tree && ok.cost) av.push(i); }); pending = null;
        if (av.length) { const i = av[rnd() * av.length | 0]; sim.choose(e, i); picks.push([e.id, i, av]); } if (g.over) break; }
      P.step(sim, g, st); }
    return { w: g.over === 'aligned' || g.over === 'shutdown' ? 1 : 0, picks }; };
  process.on('message', m => { if (m.quit) process.exit(0); const R = {}; let W = 0;
    for (let s = m.s0; s < m.s0 + m.n; s++) { const r = play(m.diff, s); W += r.w; for (const [id, i, av] of r.picks) { const k = id + '|' + av.join(''), x = R[k] = R[k] || {}; const y = x[i] = x[i] || [0, 0]; y[0]++; y[1] += r.w; } }
    process.send({ R, W, n: m.n }); });
} else {
  const n = +(process.argv[2] || 16000), diff = process.argv[3] || 'norm', chunk = 250, tasks = [], R = {}; let W = 0, N = 0;
  for (let s0 = 1; s0 <= n; s0 += chunk) tasks.push({ diff, s0, n: Math.min(chunk, n - s0 + 1) });
  let ti = 0, done = 0; const jobs = Math.min(20, os.cpus().length);
  const fin = () => { const data = JSON.parse(fs.readFileSync(process.env.EVENTS || path.join(__dirname, '..', '..', 'research', 'defend_events.json'), 'utf8'));
    console.log('diff', diff, 'games', N, 'win%', (100 * W / N).toFixed(1));
    console.log('effect = win% when taken minus win% when another was taken instead (both among games where it was on offer); n = times taken; SE about 100*sqrt(.25/n*2)');
    let worst = 0, sum = 0, cnt = 0; const flagged = [];
    for (const e of data) { const row = e.choices.map((c, i) => { let num = 0, n = 0, v = 0;   // within each set of choices on offer: this choice's win rate minus the others'; then averaged over sets
        for (const k in R) { if (k.split('|')[0] !== e.id) continue; const x = R[k], me = x[i]; if (!me) continue; let on = 0, ow = 0; for (const j in x) if (+j !== i) { on += x[j][0]; ow += x[j][1]; } if (!on) continue;
          num += me[0] * (me[1] / me[0] - ow / on); n += me[0]; v += me[0] * me[0] * (.25 / me[0] + .25 / on); }
        return n ? { d: 100 * num / n, n, se: 100 * Math.sqrt(v) / n } : null; });
      const ds = row.filter(Boolean).map(r => r.d), sp = ds.length ? Math.max(...ds) - Math.min(...ds) : 0; worst = Math.max(worst, sp); row.forEach((r, i) => { if (r) { sum += Math.abs(r.d); cnt++; if (Math.abs(r.d) > 3 * r.se) flagged.push(e.id + '#' + i + ' ' + r.d.toFixed(1)); } });
      console.log(e.stage.padEnd(6), e.id.padEnd(18), row.map(r => r ? ((r.d >= 0 ? '+' : '') + r.d.toFixed(1)).padStart(6) + ' (n ' + String(r.n).padStart(4) + ')' : '     -        ').join(' '), '  spread', sp.toFixed(1)); }
    console.log('mean |effect| ' + (sum / cnt).toFixed(2) + ' pts; largest spread within a decision ' + worst.toFixed(1) + ' pts; effects beyond 3 SE: ' + (flagged.join(', ') || 'none')); process.exit(0); };
  for (let j = 0; j < jobs; j++) { const w = fork(__filename, ['--worker']); const next = () => { if (ti < tasks.length) w.send(tasks[ti++]); else w.send({ quit: 1 }); };
    w.on('message', m => { for (const k in m.R) { const x = R[k] = R[k] || {}; for (const i in m.R[k]) { const y = x[i] = x[i] || [0, 0]; y[0] += m.R[k][i][0]; y[1] += m.R[k][i][1]; } } W += m.W; N += m.n; if (++done === tasks.length) fin(); else next(); }); next(); }
}
