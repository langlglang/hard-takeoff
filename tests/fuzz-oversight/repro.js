// Targeted repros for defects found by fuzz.js. Usage: node tests/fuzz-oversight/repro.js
'use strict';
const path = require('path'), ROOT = path.join(__dirname, '..', '..');
const L = require(path.join(ROOT, 'defend', 'loadcore.js'))(1), H = L.core; L.load('data.js'); L.load('sim.js');
const DEFSim = L.win.DEFSim, DATA = L.win.DEFDATA;
const mk = (seed, out) => { L.ctx.reseed(seed); const sim = DEFSim.create(H, DATA, out || {}); const g = sim.newGame({ diff: 'norm', pers: 'loud' }); return { sim, g }; };
const ev = (sim, id) => sim.EVENTS.find(e => e.id === id);

{ // R1: a positive alignment choice lowers alignment when it is above 99.5
  const { sim, g } = mk(7); const e = sim.EVENTS.find(e => e.choices.some(c => (c.fx || {}).align > 0 && !c.cost && !c.needsTree)), i = e.choices.findIndex(c => (c.fx || {}).align > 0 && !c.cost && !c.needsTree);
  g.Al = 99.9; const r = sim.choose(e, i); console.log('R1 align 99.9 +' + e.choices[i].fx.align + ' (' + e.id + '#' + i + ') ->', g.Al, 'ok=' + r);
  // how often is Al inside (99.5,100) for a real player: days per game at the natural research rate
  const { sim: s2, g: g2 } = mk(8); g2.Al = 99.4; for (const m of s2.MEAS) if (m.tree === 'align') g2.def.own[m.id] = 1; s2.attach(g2); let days = 0; while (g2.def.roll == null && days < 50) { s2.step(); if (g2.Al > 99.5 && g2.def.roll == null) days++; } console.log('   days spent in (99.5,100) with the whole align tree owned:', days);
  const { sim: s3, g: g3 } = mk(8); g3.Al = 99.4; let d3 = 0; while (g3.def.roll == null && d3 < 500) { s3.step(); if (g3.Al > 99.5 && g3.def.roll == null) d3++; } console.log('   days spent in (99.5,100) with no align measures:', d3);
}
{ // R2: the same decision can be answered again and again
  const { sim, g } = mk(7); const e = sim.EVENTS.find(e => e.choices.some(c => (c.fx || {}).budget > 0 && !c.cost && !c.needsTree)), i = e.choices.findIndex(c => (c.fx || {}).budget > 0 && !c.cost && !c.needsTree);
  const cp0 = g.cp; let n = 0; for (let k = 0; k < 10; k++) if (sim.choose(e, i)) n++; console.log('R2 choose("' + e.id + '",' + i + ') accepted', n, 'times in a row, never shown by the engine; budget', cp0, '->', g.cp, ' evSeen:', JSON.stringify(g.def.evSeen));
}
{ // R3: actions after game over
  const { sim, g } = mk(7); let ends = 0; const s = DEFSim.create(H, DATA, { end() { ends++; } }); L.ctx.reseed(7); const g2 = s.newGame({ diff: 'norm', pers: 'loud' }); while (!g2.over) s.step();
  const b = { cp: g2.cp, S: g2.S, M: g2.def.M, O: g2.O, wA: H.world(g2.A) };
  s.tap({ kind: 'fund', k: 0, v: 2 }); const afterFund = g2.cp; s.tap({ kind: 'inc', k: 0 }); const e = ev(s, 'pause_letter'); const r = s.choose(e, 0);
  console.log('R3 over=' + g2.over + ' day ' + g2.day + '; after tap(fund): cp', b.cp.toFixed(2), '->', afterFund.toFixed(2), '; tap(inc): S', b.S.toFixed(2), '->', g2.S.toFixed(2), 'M', b.M.toFixed(2), '->', g2.def.M.toFixed(2), '; choose returned', r, 'world adoption', b.wA.toFixed(3), '->', H.world(g2.A).toFixed(3), '; buy:', s.buy(s.MEAS[0].id), 'act:', s.act(0, 'audit'), 'fire:', s.fire(), 'ends', ends);
}
{ // R4: junk ids
  const { sim } = mk(7); for (const id of ['__proto__', 'constructor', 'toString', 'nope']) { try { console.log('R4 buy(' + id + ') ->', sim.buy(id), '; quote ->', JSON.stringify(sim.quote(id)).slice(0, 80)); } catch (e) { console.log('R4 buy(' + id + ') THROWS', e.message); } }
}
{ // R5: the number printed on a decision button versus what the engine applies
  const { sim, g } = mk(7); const e = sim.EVENTS.find(e => e.choices.some(c => (c.fx || {}).evidence >= 5 && !c.cost && !c.needsTree)), i = e.choices.findIndex(c => (c.fx || {}).evidence >= 5 && !c.cost && !c.needsTree);
  for (const S of [0, 30, 60, 90]) { g.S = S; sim.choose(e, i); console.log('R5 ' + e.id + '#' + i + ' says Evidence +' + e.choices[i].fx.evidence + '; at ' + S + '% it adds', (g.S - S).toFixed(2)); }
}
