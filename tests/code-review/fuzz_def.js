// Oversight fuzz: the scripted players from defend/balance.js plus a chaos player, with per-step invariant checks.
const N = +(process.argv[2] || 40);
const B = require('../../defend/balance.js'), { POL, L, H, DEFSim } = B;
const rnd = () => L.ctx.Math.random();
const bad = {}, note = (k, d) => { (bad[k] = bad[k] || { n: 0, ex: d }).n++; };
const fin = v => typeof v === 'number' && isFinite(v);
let leakRD = 0, regDays = 0, tintDays = 0, steps = 0, games = 0, evNoChoice = 0, stale = 0, afterOver = 0;
const ends = {};
POL.chaos = { tap: .5, ev: (sim, e) => { const ok = e.choices.map((c, i) => [sim.choiceOk(c), i]).filter(x => x[0].tree && x[0].cost); return ok.length ? ok[rnd() * ok.length | 0][1] : -1; },
  step(sim, g) { if (rnd() < .3 && sim.fireInfo().ok) { sim.fire(); if (g.over) return; }
    for (let k = 0; k < 2; k++) if (rnd() < .08) { const i = rnd() * H.REG.length | 0, a = sim.actions(i).filter(x => x.ok); if (a.length) sim.act(i, a[rnd() * a.length | 0].id); if (g.over) return; }
    if (rnd() < .3) { const c = sim.MEAS.filter(m => sim.quote(m.id).ok); if (c.length) sim.buy(c[rnd() * c.length | 0].id); } } };
function check(sim, g, where) { const D = g.def;
  for (const k of ['S', 'O', 'Al', 'cp', 'day']) if (!fin(g[k])) note('nonfinite g.' + k, where + ' ' + g[k]);
  for (const k of ['M', 'race', 'aicp']) if (!fin(D[k])) note('nonfinite D.' + k, where + ' ' + D[k]);
  if (g.S < 0 || g.S > 100) note('S range', g.S); if (g.O < 0 || g.O > 100) note('O range', g.O); if (g.Al < 0 || g.Al > 100) note('Al range', g.Al);
  if (D.M < 0 || D.M > 100) note('M range', D.M); if (D.race < 0 || D.race > 100) note('race range', where + ' ' + D.race); if (g.cp < -1e-9) note('cp negative', where + ' ' + g.cp);
  if (D.aicp < -1e-9) note('aicp negative', where + ' ' + D.aicp);
  if (D.roll != null && (!fin(D.roll) || D.roll < 0)) note('roll', D.roll); if (D.fin && (!fin(D.fin.p) || D.fin.p < 0 || D.fin.p > 100)) note('fin.p', D.fin.p);
  for (let i = 0; i < H.REG.length; i++) { const a = g.A[i], c = g.C[i], e = sim.est(i);
    if (!fin(a) || a < 0 || a > 1) note('A range', a); if (!fin(c) || c < 0 || c > 1) note('C range', c); if (c > a + 1e-9) note('C > A', where + ' C=' + c + ' A=' + a);
    if (!(e.lo <= c + 1e-9 && c <= e.hi + 1e-9)) note('truth outside estimate', where + ' lo=' + e.lo + ' C=' + c + ' hi=' + e.hi);
    const cm = sim.comp(i); if (!fin(cm) || cm < 0 || cm > 1) note('comp range', cm); }
  if (D.lab === false && !sim.copies() && !g.over) note('lab off, no copies, game not over', where + ' day ' + g.day);
}
for (const diff of ['easy', 'norm', 'hard']) for (const p of Object.keys(POL)) for (let s = 1; s <= N; s++) {
  L.ctx.reseed(s * 7919 + 13); const P = POL[p]; let pending = null, ended = 0;
  const sim = DEFSim.create(H, L.win.DEFDATA, { ring(b) { if (b.kind === 'inc' && !(b.k >= 0 && b.k < H.REG.length)) note('ring bad region', b.k); if (rnd() < P.tap) sim.tap(b); else sim.expire(b); },
    event(e) { if (pending) note('two events in one step', e.id); pending = e; }, news(t) { if (/undefined|NaN/.test(t)) note('bad news text', t); if (g && g.over && ended) afterOver++; }, toast(t) { if (/undefined|NaN/.test(String(t))) note('bad toast text', t); }, end() { ended++; } });
  const g = sim.newGame({ diff }); games++;
  while (!g.over && g.day < 6000) { sim.step(); steps++; if (g.over) break;
    if (pending) { const i = P.ev(sim, pending); if (i >= 0) { if (!sim.choose(pending, i)) note('choose refused', pending.id); } else evNoChoice++; pending = null; if (g.over) break; check(sim, g, 'after event'); }
    P.step(sim, g); if (g.over) break; check(sim, g, 'after step');
    // what fx/atmos.js reads in this mode: true control (G.C) and G.O/G.Al as "threats"
    for (let i = 0; i < H.REG.length; i++) { regDays++; if (g.C[i] > .55 && g.Cv[i] <= .55) leakRD++; }
    if (Math.max(g.O, g.Al) > 70) tintDays++;
  }
  if (ended > 1) note('end emitted more than once', ended);
  const r = sim.report(); if (/undefined|NaN/.test(JSON.stringify(r.miss))) note('report text', JSON.stringify(r.miss).slice(0, 200));
  ends[g.over || 'TIMEOUT'] = (ends[g.over || 'TIMEOUT'] || 0) + 1;
}
console.log('games', games, 'steps', steps, 'ends', JSON.stringify(ends), 'events with no usable choice', evNoChoice);
// Exposure only, not a failure: how often the hidden truth and the shown estimate sit on opposite sides of the data-rain threshold.
// fx/atmos.js now reads the shown estimate (G.Cv) and ignores O/Al in this mode; tests/code-review/repro_atmos.js and fx_lifecycle.js assert that.
console.log('info: region-days where true control > .55 but shown lower bound <= .55:', leakRD, 'of', regDays, '| days with O or Al > 70:', tintDays, 'of', steps);
console.log('invariant violations:', Object.keys(bad).length ? JSON.stringify(bad, null, 1) : 'none');
if (Object.keys(bad).length || ends.TIMEOUT || !games) process.exitCode = 1;
