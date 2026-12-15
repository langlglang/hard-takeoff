// UI-level checks for this pass, in the DOM stub from tests/state-save/env.js: the day-cap end screen, ring handling through defend.js, decision labels at the mandate floor.
'use strict';
const path = require('path'), makeEnv = require(path.join(__dirname, '..', 'state-save', 'env.js'));
let fail = 0; const ok = (c, name, extra) => { if (!c) fail++; console.log((c ? 'ok   ' : 'FAIL ') + name + (extra !== undefined ? ' -> ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : '')); };
function boot(seed, diff) { const E = makeEnv({ seed }); E.modalClick({ dataset: { m: 'def' } }); E.modalClick({ dataset: { d: diff }, closest: s => s === '[data-d]' ? { dataset: { d: diff } } : null }); E.modalClick({ id: 'dgo' }); return E; }
{ // 1. day cap
  const E = boot(3, 'norm'), sim = E.win.HTDefend.sim, g = E.G; g.day = sim.T.maxDay - 2; g.def.nextEv = 1e9; let n = 0; while (!g.over && n++ < 10) { g.def.M = 60; if (g.def.fin) g.def.fin.p = 0; sim.step(); E.flush(); }
  const html = E.modalHtml();
  ok(g.over === 'defunded' && g.def.timeUp === 1 && g.day === sim.T.maxDay, 'a game still running on day ' + sim.T.maxDay + ' ends there', [g.over, g.day]);
  ok(E.modalOpen() && /neither fixed nor switched off/.test(html) && !/your mandate ran out/.test(html), 'the end screen says time ran out, not that the mandate ran out');
  ok(/Time ran out/.test(html) && !/undefined|NaN/.test(html.replace(/<a [^>]*>/g, '')), 'the "what you missed" list explains it, with no stray values');
  const saved = JSON.parse(JSON.stringify(g)), E2 = makeEnv({ seed: 1, hot: { G: saved } }); ok(E2.G && E2.G.def.timeUp === 1 && /neither fixed nor switched off/.test(E2.modalHtml()), 'and a save of that ending restores to the same screen'); }
{ // 2. rings through defend.js
  const E = boot(4, 'norm'), sim = E.win.HTDefend.sim, H = E.win.HTCore, g = E.G; let fund = 0, inc = 0, vals = {};
  for (let d = 0; d < 700 && !g.over; d++) { sim.step(); E.flush(); if (g.over) break; if (E.modalOpen()) { const c = E.choices().filter(x => x.ok); E.modalClick({ dataset: { c: String(c[0].i) } }); }
    let b; while ((b = H.takeB())) { if (b.kind === 'fund') { fund++; vals[b.v] = 1; const cp = g.cp; if (fund % 2) { E.win.HTDefend.sim.tap(b); if (Math.abs(g.cp - cp - b.v) > 1e-9) fail++; } else { sim.expire(b); if (Math.abs(g.cp - cp - .8 * b.v) > 1e-9) fail++; } } else { inc++; sim.tap(b); } } }
  ok(fund > 3 && Object.keys(vals).every(v => v === '1' || v === '2'), 'funding rings reach the map through defend.js and are worth 1 or 2', { fund, inc, values: Object.keys(vals) }); }
{ // 3. decision labels at the mandate floor
  const E = boot(5, 'norm'), sim = E.win.HTDefend.sim, g = E.G, D = g.def;
  const ev = sim.EVENTS.find(e => e.choices.some(c => (c.fx || {}).mandate <= -5 && !c.cost && !c.needsTree)), i = ev.choices.findIndex(c => (c.fx || {}).mandate <= -5 && !c.cost && !c.needsTree);
  const res = []; for (const M of [50, 4, 1.5, .6]) { D.M = M; D.pend = ev.id; const lab = sim.choiceFx(ev.choices[i]).mandate; sim.choose(ev, i); res.push([M, +lab.toFixed(3), +D.M.toFixed(3), g.over]); if (g.over) break; }
  ok(res.every(r => !r[3] && r[2] > 0 && r[2] < r[0] && Math.abs(r[0] + r[1] - r[2]) < 1e-9), 'a mandate cost always costs something, never closes the institute, and the label matches (start, label, after)', res); }
console.log(fail ? fail + ' FAILED' : 'all passed'); process.exit(fail ? 1 : 0);
