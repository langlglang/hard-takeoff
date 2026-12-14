// Quick robustness pass on the engine's data handling: missing data, partial data, hostile data. Usage: node tests/fuzz-oversight/fallback.js
'use strict';
const path = require('path'), ROOT = path.join(__dirname, '..', '..');
const L = require(path.join(ROOT, 'defend', 'loadcore.js'))(1), H = L.core; L.load('data.js'); L.load('sim.js');
const DEFSim = L.win.DEFSim, DATA = L.win.DEFDATA, rnd = () => L.ctx.Math.random();
const sets = { none: null, empty: { measures: [], events: [] }, onlyDetect: { measures: DATA.measures.filter(m => m.tree === 'detect'), events: [] },
  hostile: { measures: DATA.measures.map((m, i) => Object.assign({}, m, i % 5 === 0 ? { cost: NaN } : i % 5 === 1 ? { requires: ['ghost', m.id] } : i % 5 === 2 ? { fx: { evidence: 'x', bogus: 3, align: Infinity } } : i % 5 === 3 ? { cost: -4, status: 'weird' } : {})).concat([null, { id: 'x' }, { id: 'dup', tree: 'detect', name: 'd' }, { id: 'dup', tree: 'detect', name: 'd' }]),
    events: DATA.events.concat([null, { id: 'e1' }, { id: 'e2', title: 't', choices: [] }, { id: 'e3', title: 't', stage: 'never', choices: [{ label: 'a' }] }, { id: 'e4', title: 't', choices: [{ label: 'a', cost: 1e9 }, { label: 'b', needsTree: 'nope' }] }]) } };
for (const name in sets) { let games = 0, steps = 0, err = {}, kinds = {}, stuck = 0, noChoice = 0;
  for (let seed = 1; seed <= 30; seed++) { try { L.ctx.reseed(seed * 31); let pending = null; const sim = DEFSim.create(H, sets[name], { event(e) { pending = e; if (!e.choices.some(c => { const ok = sim.choiceOk(c); return ok.tree && ok.cost; })) noChoice++; }, ring(b) { if (rnd() < .6) sim.tap(b); else sim.expire(b); } });
      const g = sim.newGame({ diff: ['easy', 'norm', 'hard'][seed % 3] });
      while (!g.over && g.day < 4000) { sim.step(); steps++; if (pending) { const en = pending.choices.map((c, i) => i).filter(i => { const ok = sim.choiceOk(pending.choices[i]); return ok.tree && ok.cost; }); if (en.length) sim.choose(pending, en[rnd() * en.length | 0]); pending = null; }
        if (!g.over && rnd() < .2) { const c = sim.MEAS.filter(m => sim.quote(m.id).ok); if (c.length) sim.buy(c[rnd() * c.length | 0].id); }
        for (const k of ['S', 'O', 'Al', 'cp']) if (!isFinite(g[k]) || g[k] < 0) throw new Error('bad ' + k + '=' + g[k]); if (!isFinite(g.def.M)) throw new Error('bad M'); }
      if (!g.over) stuck++; else sim.report(); kinds[g.over || 'timeout'] = (kinds[g.over || 'timeout'] || 0) + 1; games++; } catch (e) { err[e.message] = (err[e.message] || 0) + 1; } }
  const s0 = DEFSim.create(H, sets[name], {}); console.log(name.padEnd(10), 'measures', s0.MEAS.length, 'events', s0.EVENTS.length, 'fallback', s0.usingFallback, 'games', games, 'steps', steps, JSON.stringify(kinds), 'stuck', stuck, 'events with no enabled choice', noChoice, 'errors', JSON.stringify(err)); }
