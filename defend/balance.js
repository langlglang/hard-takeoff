// Headless balance check for the flipped mode. Plays whole games with scripted players.
// Usage: node defend/balance.js [gamesPerCell=40] [--trace policy diff seed]
const loadCore = require('./loadcore');
const fs = require('fs'), path = require('path');
const L = loadCore(1), H = L.core;
if (fs.existsSync(path.join(__dirname, 'data.js'))) L.load('data.js');
L.load('sim.js');
const DEFSim = L.win.DEFSim;
const rnd = () => L.ctx.Math.random();

/* ---- scripted players ---- */
const W_BAL = { evidence: 1.2, antiDeception: 1, align: 1.3, switch: 1.1, slowControl: 1, slowAdopt: .6, mandate: .9, budget: 1.6, antiExfil: .7, antiPhysical: .6, race: .7, comply: .7 };
function pickMeasure(sim, g, w, allowForce, trees) {
  let best = null, bs = -1;
  for (const m of sim.MEAS) { if (trees && !trees.includes(m.tree)) continue; const q = sim.quote(m.id); if (q.own || q.req.length) continue; if (q.force && !allowForce) continue;
    let v = 0; for (const k in m.fx) v += (w[k] || 0) * m.fx[k]; const sc = (v + .05) / m.cost; if (sc > bs) { bs = sc; best = m; } }
  return best;
}
function evChoice(sim, e, val) { let bi = -1, bv = -1e9; e.choices.forEach((c, i) => { const ok = sim.choiceOk(c); if (!ok.tree || !ok.cost) return; const v = val(c); if (v > bv) { bv = v; bi = i; } }); return bi; }
/* How the sensible player answers a decision. It reads the tags (sim.choiceFx: what the choice will really do now) and
   weighs them by the moment. Early on proof, support, budget and the off-switch count most; in the middle proof, alignment
   and budget; late on support and the AI's control. Weights are rounded from tests/fix-choices-def/marginal.js. */
const EVW = { early: { mandate: 1.2, evidence: 1.5, budget: 1.1, align: .5, switch: 1.2, race: -.2, aiAdopt: -.35, aiControl: 0 },
  mid: { mandate: .45, evidence: .6, budget: .7, align: .55, switch: .3, race: -.15, aiAdopt: -.12, aiControl: -.2 },
  late: { mandate: .5, evidence: .1, budget: .2, align: .3, switch: .13, race: -.03, aiAdopt: -.05, aiControl: -.33 } };
const valBal = (sim, e) => { const g = H.G, D = g.def, w = Object.assign({}, EVW[e.stage] || EVW.mid);
  if (D.M < 40) w.mandate *= 2; else if (D.M > 70) w.mandate *= .6;            // short of support: protect it; plenty: spend it
  if (D.fin) w.aiControl *= 1.5;                                               // the end has begun: buy time
  if (g.day > 200) { if (g.Al >= g.O) w.align *= 1.5; else w.switch *= 1.5; }   // lean into whichever cure is further along
  return c => { const f = sim.choiceFx ? sim.choiceFx(c) : c.fx || {}; let v = -(c.cost || 0) * w.budget; for (const k in f) v += (w[k] || 0) * f[k]; return v; }; };
const POL = {
  // does nothing at all
  nothing: { tap: 0, step() {}, ev: (sim, e) => evChoice(sim, e, () => rnd()) },
  // a sensible player: detection first, never forces, audits, acts when it has proof
  balanced: { tap: .75, ev: (sim, e) => evChoice(sim, e, valBal(sim, e)), step(sim, g) { const D = g.def;
    if (sim.fireInfo().ok) { sim.fire(); if (g.over) return; }
    if (g.day % 4 === 0) for (let i = 0; i < H.REG.length; i++) {
      const a = sim.actions(i), get = id => a.find(x => x.id === id), e = sim.est(i);
      const td = get('takedown'); if (td && td.ok && !td.force) sim.act(i, 'takedown');
      const au = get('audit'); if (au.ok && g.cp >= 9 && g.A[i] > .08 && g.day % 12 === 0 && rnd() < .5) sim.act(i, 'audit');
      const dc = get('dc'); if (dc.ok && !dc.force && D.M > 45 && e.lo > .22) sim.act(i, 'dc');
      const rb = get('robots'); if (rb.ok && !rb.force && H.ST.phys >= 2 && D.M > 40 && H.REG[i].tech >= .8 && g.cp > 12) sim.act(i, 'robots');
      const rs = get('restrict'); if (rs.ok && !rs.lift && !rs.force && D.M > 55 && e.hi > .3 && rs.mc < 8) sim.act(i, 'restrict');
      if (g.over) return; }
    const w = Object.assign({}, W_BAL); if (D.M < 45) w.mandate = 2.5; if (g.S < 30) w.evidence = 1.8;
    if (g.day > 200) { if (g.Al >= g.O) w.align *= 2; else w.switch *= 2; }   // after the opening, lean into whichever cure is further along
    if (D.fin) { w.antiPhysical *= 2.5; w.antiExfil *= 1.5; w.slowControl *= 1.5; }   // once the end has begun, buy time with containment
    const m = pickMeasure(sim, g, w, false); if (m && g.cp >= m.cost) sim.buy(m.id); } },
  // same player who never taps a ring
  notaps: null, alltaps: null,
  // only alignment research plus cheap detection
  alignrush: { tap: .75, ev: (sim, e) => evChoice(sim, e, valBal(sim, e)), step(sim, g) { const m = pickMeasure(sim, g, { align: 2, antiDeception: .8, evidence: .5, budget: 1 }, false, ['align', 'detect']); if (m && g.cp >= m.cost) sim.buy(m.id); } },
  // builds the off-switch as fast as possible, with enough detection to be allowed to use it
  switchrush: { tap: .75, ev: (sim, e) => evChoice(sim, e, valBal(sim, e)), step(sim, g) { if (sim.fireInfo().ok) { sim.fire(); if (g.over) return; }
    if (g.day % 6 === 0) for (let i = 0; i < H.REG.length; i++) { const td = sim.action(i, 'takedown'); if (td.ok && !td.force) sim.act(i, 'takedown'); if (g.over) return; }
    const m = pickMeasure(sim, g, { switch: 2.5, evidence: 1.2, antiExfil: 1.2, antiDeception: .6, mandate: .8, budget: 1 }, false); if (m && g.cp >= m.cost) sim.buy(m.id); } },
  // spams harsh measures and regional crackdowns with no regard for evidence
  harsh: { tap: .75, ev: (sim, e) => evChoice(sim, e, c => -((c.fx || {}).aiControl || 0) - ((c.fx || {}).aiAdopt || 0)), step(sim, g) {
    for (let i = 0; i < H.REG.length && !g.over; i++) for (const id of ['dc', 'restrict', 'robots']) { const a = sim.action(i, id); if (a.ok && !a.lift && g.A[i] > .02) { sim.act(i, id); break; } }
    if (g.over) return; const m = pickMeasure(sim, g, { slowAdopt: 2, slowControl: 2, antiPhysical: 1, switch: 1 }, true, ['govern', 'contain']); if (m && g.cp >= m.cost) sim.buy(m.id); } },
  // buys whatever it can afford, at random, forcing included; acts at random
  random: { tap: .5, ev: (sim, e) => evChoice(sim, e, () => rnd()), step(sim, g) { if (sim.fireInfo().ok && rnd() < .2) { sim.fire(); if (g.over) return; }
    if (rnd() < .02) { const i = rnd() * H.REG.length | 0, a = sim.actions(i).filter(x => x.ok); if (a.length) sim.act(i, a[rnd() * a.length | 0].id); if (g.over) return; }
    if (rnd() < .1) { const c = sim.MEAS.filter(m => sim.quote(m.id).ok); if (c.length) sim.buy(c[rnd() * c.length | 0].id); } } }
};
POL.notaps = Object.assign({}, POL.balanced, { tap: 0 });
// and one who taps every ring: the gap between notaps and alltaps is how much the rings decide
POL.alltaps = Object.assign({}, POL.balanced, { tap: 1 });

function play(policy, diff, seed, trace, pers) {
  L.ctx.reseed(seed * 7919 + 13);
  const P = POL[policy]; let pending = null; const log = [];
  const sim = DEFSim.create(H, L.win.DEFDATA, {
    ring(b) { if (rnd() < P.tap) sim.tap(b); else sim.expire(b); },
    event(e) { pending = e; }, news(t, k) { if (trace && k === 'b') log.push(g.day + ' ' + t); }, toast() {}, end() {} });
  const g = sim.newGame({ diff, pers });
  while (!g.over && g.day < 4000) {
    sim.step(); if (g.over) break;
    if (pending) { const i = P.ev(sim, pending); if (i >= 0) sim.choose(pending, i); pending = null; if (g.over) break; }
    P.step(sim, g);
    if (trace && g.day % 50 === 0) { const e = sim.estWorld(), D = g.def; console.log(String(g.day).padStart(4), 'A', H.world(g.A).toFixed(2), 'C', H.world(g.C).toFixed(2), 'est', e.lo.toFixed(2) + '-' + e.hi.toFixed(2), 'E', g.S.toFixed(0).padStart(3), 'M', D.M.toFixed(0).padStart(3), 'Al', g.Al.toFixed(0).padStart(3), 'O', g.O.toFixed(0).padStart(3), 'race', D.race.toFixed(0), 'cp', g.cp.toFixed(0).padStart(3), 'own', Object.keys(D.own).length, 'ai', Object.keys(g.own).length, 'cps', D.cp.join(''), D.fin ? 'FIN ' + D.fin.m + ' ' + D.fin.p.toFixed(0) : '', D.roll != null ? 'roll ' + D.roll.toFixed(0) : '', 'ml', Object.keys(D.ml).map(k => k[0] + k[1] + Math.round(D.ml[k])).join(' '), 'mg', Math.round(D.mg)); }
  }
  if (trace) { console.log(log.slice(-25).join('\n')); console.log(JSON.stringify(sim.report(), (k, v) => k === 'mine' ? v.length : k === 'pers' ? v.n : v, 1).slice(0, 2500)); }
  return { over: g.over || 'timeout', day: g.day, pers: g.def.pers, sim, g };
}

if (require.main === module) {
  const a = process.argv.slice(2), ti = a.indexOf('--trace');
  if (ti >= 0) { const r = play(a[ti + 1] || 'balanced', a[ti + 2] || 'norm', +(a[ti + 3] || 1), true, a[ti + 4]); console.log(r.over, r.day, r.pers); return; }
  const n = +(a[0] || 40);
  console.log('data:', L.win.DEFDATA ? L.win.DEFDATA.measures.length + ' measures, ' + L.win.DEFDATA.events.length + ' events' : 'built-in fallback', '| games per cell:', n);
  for (const diff of ['easy', 'norm', 'hard']) {
    console.log('\n== ' + diff);
    for (const p of Object.keys(POL)) { const c = {}, byP = {}; let days = 0;
      for (let s = 1; s <= n; s++) { const r = play(p, diff, s); c[r.over] = (c[r.over] || 0) + 1; days += r.day; const w = r.over === 'aligned' || r.over === 'shutdown'; (byP[r.pers] = byP[r.pers] || [0, 0])[0] += w ? 1 : 0; byP[r.pers][1]++; }
      const win = (c.aligned || 0) + (c.shutdown || 0);
      console.log(p.padEnd(11), 'win ' + String(Math.round(100 * win / n)).padStart(3) + '%', ' aligned', String(c.aligned || 0).padStart(3), ' shutdown', String(c.shutdown || 0).padStart(3), ' extinct', String(c.extinct || 0).padStart(3), ' defunded', String(c.defunded || 0).padStart(3), c.timeout ? ' TIMEOUT ' + c.timeout : '', ' avg day', Math.round(days / n), ' by AI type:', Object.keys(byP).sort().map(k => k + ' ' + byP[k][0] + '/' + byP[k][1]).join(' ')); }
  }
}
module.exports = { play, POL, L, H, DEFSim };
