// Oversight-mode balance harness. Loads the real inline script + real defend/sim.js headless (via defend/loadcore.js).
// Nothing in the game is edited: tuning is injected by mutating the tables sim.js exposes (T, DIFF, PERS),
// by DEFDATA.overrides, and (for hard-coded numbers) by patching the sim.js SOURCE TEXT in memory before eval.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const loadCore = require(path.join(ROOT, 'defend', 'loadcore.js'));

function makeEnv(cfg) {
  cfg = cfg || {};
  const L = loadCore(1), H = L.core;
  L.load(process.env.DATAJS ? path.relative(path.join(ROOT, 'defend'), path.resolve(process.env.DATAJS)) : 'data.js');   // DATAJS=path runs an older copy of the data
  let src = fs.readFileSync(process.env.SIMJS || path.join(ROOT, 'defend', 'sim.js'), 'utf8');   // SIMJS=path runs an older copy of the rules for before/after tables
  for (const [a, b] of cfg.patch || []) { if (!src.includes(a)) throw new Error('patch target not found: ' + a); src = src.split(a).join(b); }
  vm.runInContext(src, L.ctx, { filename: 'sim.js' });
  const DEFSim = L.win.DEFSim, DATA = Object.assign({}, L.win.DEFDATA);
  if (cfg.overrides) DATA.overrides = cfg.overrides;
  const rnd = () => L.ctx.Math.random();
  const probe = DEFSim.create(H, DATA, {});
  Object.assign(probe.T, cfg.T || {});
  for (const k in cfg.DIFF || {}) Object.assign(probe.DIFF[k], cfg.DIFF[k]);
  for (const k in cfg.PERS || {}) Object.assign(probe.PERS[k], cfg.PERS[k]);

  const W_BAL = { evidence: 1.2, antiDeception: 1, align: 1.3, switch: 1.1, slowControl: 1, slowAdopt: .6, mandate: .9, budget: 1.6, antiExfil: .7, antiPhysical: .6, race: .7, comply: .7 };
  function pickMeasure(sim, g, w, allowForce, o) {
    let best = null, bs = -1;
    for (const m of sim.MEAS) { if (o.trees && !o.trees.includes(m.tree)) continue; if (o.ban && o.ban[m.id]) continue;
      const q = sim.quote(m.id); if (q.own || q.req.length) continue; if (q.force && !allowForce) continue;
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
  const evBal = (sim, e) => evChoice(sim, e, valBal(sim, e));
  const evRand = (sim, e) => evChoice(sim, e, () => rnd());
  const evFirst = (sim, e) => evChoice(sim, e, c => -e.choices.indexOf(c));
  const evPopular = (sim, e) => evChoice(sim, e, c => ((c.fx || {}).mandate || 0) - (c.cost || 0));

  // The "sensible" player (same logic as defend/balance.js "balanced"), with switches for ablations.
  function sensible(o) {
    o = Object.assign({ tap: .75, force: false, fire: true, acts: { takedown: 1, audit: 1, dc: 1, robots: 1, restrict: 1 }, ev: evBal, w: W_BAL, adapt: true }, o || {});
    return { tapFund: o.tapFund != null ? o.tapFund : o.tap, tapInc: o.tapInc != null ? o.tapInc : o.tap, ev: o.ev, step(sim, g, st) { const D = g.def;
      if (o.fire && sim.fireInfo().ok) { sim.fire(); st.fires++; if (g.over) return; }
      if (g.day % 4 === 0) for (let i = 0; i < H.REG.length; i++) {
        const a = sim.actions(i), get = id => a.find(x => x.id === id), e = sim.est(i), A = o.acts;
        const doAct = id => { const r = sim.act(i, id); if (r) st.acts[id] = (st.acts[id] || 0) + 1; };
        const td = get('takedown'); if (A.takedown && td && td.ok && !td.force) doAct('takedown');
        const au = get('audit'); if (A.audit && au.ok && g.cp >= 9 && g.A[i] > .08 && g.day % 12 === 0 && rnd() < .5 && (!o.audMaxE || g.S < o.audMaxE || (D.lab === false && sim.copies(2) === 0))) doAct('audit');
        const dc = get('dc'); if (A.dc && dc.ok && !dc.force && D.M > 45 && e.lo > .22) doAct('dc');
        const rb = get('robots'); if (A.robots && rb.ok && !rb.force && H.ST.phys >= 2 && D.M > 40 && H.REG[i].tech >= .8 && g.cp > 12) doAct('robots');
        const rs = get('restrict'); if (A.restrict && rs.ok && !rs.lift && !rs.force && (o.resHard ? D.M > 45 && g.A[i] > .12 && rs.mc < 12 : D.M > 55 && e.hi > .3 && rs.mc < 8)) doAct('restrict');
        if (g.over) return; }
      const w = Object.assign({}, o.w); if (o.adapt) { if (D.M < 45) w.mandate = 2.5; if (g.S < 30) w.evidence = 1.8;
        if (g.day > 200) { if (g.Al >= g.O) w.align *= 2; else w.switch *= 2; } }
      if (o.finLean !== false && D.fin) { w.antiPhysical *= 2.5; w.antiExfil *= 1.5; w.slowControl *= 1.5; }   // once the end has begun, a sensible player buys time
      const m = pickMeasure(sim, g, w, o.force, o);
      if (!o.force) { const m2 = pickMeasure(sim, g, w, true, o); if (m2 && m2 !== m) { st.gateDays++; if (g.cp >= m2.cost) st.gateAffordDays++; st.gated[m2.id] = (st.gated[m2.id] || 0) + 1; } }
      if (m && g.cp >= m.cost) { const q = sim.quote(m.id); if (sim.buy(m.id)) { st.buys.push([g.day, m.id]); if (q.force) st.forcedBuys++; } } } };
  }
  const ALLT = ['detect', 'align', 'govern', 'contain'], without = t => ALLT.filter(x => x !== t);
  const POL = {
    nothing: { tapFund: 0, tapInc: 0, step() {}, ev: evRand },
    sensible: sensible(),
    // ring sensitivity
    taps0: sensible({ tap: 0 }), taps25: sensible({ tap: .25 }), taps50: sensible({ tap: .5 }), taps100: sensible({ tap: 1 }),
    fundonly: sensible({ tapFund: .75, tapInc: 0 }), inconly: sensible({ tapFund: 0, tapInc: .75 }), fund100: sensible({ tapFund: 1, tapInc: 0 }), inc100: sensible({ tapFund: 0, tapInc: 1 }),
    // regional actions
    noregion: sensible({ acts: {} }), tdonly: sensible({ acts: { takedown: 1 } }), noaudit: sensible({ acts: { takedown: 1, dc: 1, robots: 1, restrict: 1 } }),
    notakedown: sensible({ acts: { audit: 1, dc: 1, robots: 1, restrict: 1 } }),
    // smarter reference: stops auditing once evidence is plentiful (a human sees "+0.2%" and stops)
    smart: sensible({ audMaxE: 70 }), smart_tap50: sensible({ audMaxE: 70, tap: .5 }), smart_tap0: sensible({ audMaxE: 70, tap: 0 }), smart_tap100: sensible({ audMaxE: 70, tap: 1 }),
    td_aud: sensible({ audMaxE: 70, acts: { takedown: 1, audit: 1 } }), td_dc: sensible({ acts: { takedown: 1, dc: 1 } }), td_rob: sensible({ acts: { takedown: 1, robots: 1 } }),
    td_res: sensible({ acts: { takedown: 1, restrict: 1 }, resHard: true }), aud_only: sensible({ audMaxE: 70, acts: { audit: 1 } }),
    td_forcer: sensible({ acts: { takedown: 1 }, force: true }), td_nofire: sensible({ acts: { takedown: 1 }, fire: false }),
    td_onlyAlign: sensible({ acts: { takedown: 1 }, trees: ['align'] }), td_noDetect: sensible({ acts: { takedown: 1 }, trees: without('detect') }), td_noContain: sensible({ acts: { takedown: 1 }, trees: without('contain') }), td_noGovern: sensible({ acts: { takedown: 1 }, trees: without('govern') }), td_noAlign: sensible({ acts: { takedown: 1 }, trees: without('align') }),
    // evidence gating
    forcer: sensible({ force: true }),
    // off-switch path
    nofire: sensible({ fire: false }), oldbot: sensible({ finLean: false }), oldbot_noContain: sensible({ finLean: false, trees: without('contain') }), noAlignContain: sensible({ trees: ['detect', 'govern'] }),
    // event judgement
    evrandom: sensible({ ev: evRand }), evfirst: sensible({ ev: evFirst }), evpopular: sensible({ ev: evPopular }),
    // tree ablations
    noDetect: sensible({ trees: without('detect') }), noAlign: sensible({ trees: without('align') }), noGovern: sensible({ trees: without('govern') }), noContain: sensible({ trees: without('contain') }),
    onlyDetect: sensible({ trees: ['detect'] }), onlyAlign: sensible({ trees: ['align'] }), onlyGovern: sensible({ trees: ['govern'] }), onlyContain: sensible({ trees: ['contain'] }),
    // specialists
    alignrush: sensible({ w: { align: 2, antiDeception: .8, evidence: .5, budget: 1 }, trees: ['align', 'detect'], adapt: false, acts: {} }),
    switchrush: sensible({ w: { switch: 2.5, evidence: 1.2, antiExfil: 1.2, antiDeception: .6, mandate: .8, budget: 1 }, adapt: false, acts: { takedown: 1 } }),
    detectfirst: sensible({ w: Object.assign({}, W_BAL, { evidence: 2.4, antiDeception: 1.8 }) }),
    governfirst: sensible({ w: Object.assign({}, W_BAL, { mandate: 1.8, comply: 1.6, race: 1.5, slowAdopt: 1.2, budget: 2 }) }),
    containfirst: sensible({ w: Object.assign({}, W_BAL, { slowControl: 2, antiExfil: 1.5, antiPhysical: 1.4, switch: 1.6 }) }),
    // casual human: buys the cheapest thing it is allowed to, catches half the rings, picks the popular answer
    casual: { tapFund: .5, tapInc: .5, ev: evPopular, step(sim, g, st) { if (sim.fireInfo().ok) { sim.fire(); st.fires++; if (g.over) return; }
      if (g.day % 6 === 0) for (let i = 0; i < H.REG.length; i++) { const td = sim.action(i, 'takedown'); if (td.ok && !td.force) { sim.act(i, 'takedown'); st.acts.takedown = (st.acts.takedown || 0) + 1; } if (g.over) return; }
      let best = null; for (const m of sim.MEAS) { const q = sim.quote(m.id); if (!q.ok || q.force) continue; if (!best || m.cost < best.cost) best = m; } if (best && sim.buy(best.id)) st.buys.push([g.day, best.id]); } },
    harsh: { tapFund: .75, tapInc: .75, ev: (sim, e) => evChoice(sim, e, c => -((c.fx || {}).aiControl || 0) - ((c.fx || {}).aiAdopt || 0)), step(sim, g, st) {
      for (let i = 0; i < H.REG.length && !g.over; i++) for (const id of ['dc', 'restrict', 'robots']) { const a = sim.action(i, id); if (a.ok && !a.lift && g.A[i] > .02) { sim.act(i, id); st.acts[id] = (st.acts[id] || 0) + 1; break; } }
      if (g.over) return; const m = pickMeasure(sim, g, { slowAdopt: 2, slowControl: 2, antiPhysical: 1, switch: 1 }, true, { trees: ['govern', 'contain'] }); if (m && g.cp >= m.cost && sim.buy(m.id)) st.buys.push([g.day, m.id]); } },
    random: { tapFund: .5, tapInc: .5, ev: evRand, step(sim, g, st) { if (sim.fireInfo().ok && rnd() < .2) { sim.fire(); st.fires++; if (g.over) return; }
      if (rnd() < .02) { const i = rnd() * H.REG.length | 0, a = sim.actions(i).filter(x => x.ok); if (a.length) sim.act(i, a[rnd() * a.length | 0].id); if (g.over) return; }
      if (rnd() < .1) { const c = sim.MEAS.filter(m => sim.quote(m.id).ok); if (c.length) { const m = c[rnd() * c.length | 0]; if (sim.buy(m.id)) st.buys.push([g.day, m.id]); } } } }
  };
  function addBanPolicy(id) { const b = {}; b[id] = 1; POL['ban:' + id] = sensible({ ban: b }); }
  probe.MEAS.forEach(m => addBanPolicy(m.id));
  probe.MEAS.forEach(m => { const b = {}; b[m.id] = 1; POL['tdban:' + m.id] = sensible({ ban: b, acts: { takedown: 1 } }); });

  function play(policy, diff, seed, pers) {
    L.ctx.reseed(seed * 7919 + 13);
    const P = POL[policy]; if (!P) throw new Error('no policy ' + policy);
    let pending = null; const st = { fires: 0, acts: {}, buys: [], forcedBuys: 0, gateDays: 0, gateAffordDays: 0, gated: {}, ringCp: 0, fundRings: 0, incRings: 0, evN: 0, maxCopies: 0, minM: 100, rollDay: null, armDay: null, e60: null, E: {}, wC: {}, lastTick: 0 };
    const sim = DEFSim.create(H, DATA, {
      ring(b) { const p = b.kind === 'fund' ? P.tapFund : P.tapInc; if (b.kind === 'fund') st.fundRings++; else st.incRings++; if (rnd() < p) { if (b.kind === 'fund') st.ringCp += b.v; sim.tap(b); } else sim.expire(b); },
      event(e) { pending = e; } });
    const g = sim.newGame({ diff, pers }), D = g.def;
    let incCp = 0;
    while (!g.over && g.day < 4000) {
      incCp += sim.income();
      sim.step(); if (g.over) break;
      if (pending) { const i = P.ev(sim, pending); if (i >= 0) sim.choose(pending, i); st.evN++; pending = null; if (g.over) break; }
      P.step(sim, g, st);
      const nc = sim.copies(); if (nc > st.maxCopies) st.maxCopies = nc; if (D.M < st.minM) st.minM = D.M;
      if (D.roll != null && st.rollDay == null) st.rollDay = g.day; if (D.armed && st.armDay == null) st.armDay = g.day;
      if (st.e60 == null && g.S >= 60) st.e60 = g.day;
      if (g.day % 100 === 0 && g.day <= 600) { st.E[g.day] = +g.S.toFixed(1); st.wC[g.day] = +H.world(g.C).toFixed(3); }
    }
    const own = Object.keys(D.own);
    return { over: g.over || 'timeout', day: g.day, pers: D.pers, win: g.over === 'aligned' || g.over === 'shutdown', own, nOwn: own.length, forced: D.forced, acts: st.acts, fires: D.fires,
      finDay: D.fin ? D.fin.d : null, finM: D.fin ? D.fin.m : null, finP: D.fin ? +D.fin.p.toFixed(0) : null, peakE: +D.peakE.toFixed(1), E: +g.S.toFixed(1), M: +D.M.toFixed(1), minM: +st.minM.toFixed(1), Al: +g.Al.toFixed(1), O: +g.O.toFixed(1),
      ringCp: st.ringCp, incCp: +incCp.toFixed(1), fundRings: st.fundRings, incRings: st.incRings, taps: D.inc.t, gateDays: st.gateDays, gateAffordDays: st.gateAffordDays, gated: st.gated, buys: st.buys,
      maxCopies: st.maxCopies, copiesLeft: sim.copies(), taken: D.taken, e60: st.e60, rollDay: st.rollDay, armDay: st.armDay, aiOwn: Object.keys(g.own).length, Et: st.E, wCt: st.wC, wC: +H.world(g.C).toFixed(3), wA: +H.world(g.A).toFixed(3), race: +D.race.toFixed(0), ml: D.ml };
  }
  return { play, POL, H, L, sim: probe, DATA };
}
module.exports = { makeEnv };
