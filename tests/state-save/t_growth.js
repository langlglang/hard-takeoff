// Memory growth: array sizes over long runs, in the real frame loop and via the step hooks.
const makeEnv = require('./env'), { tick, pickR, playAI, playDef, stats } = require('./play');
const out = [], P = (...a) => out.push(a.join(' '));
const sz = (E) => { const D = E.DBG, G = E.G; return 'day ' + G.day + ' | hist ' + (G.hist || []).length + ' news ' + G.news.length + ' json ' + JSON.stringify(G).length + 'B | B ' + D.B.length + ' ARCS ' + D.ARCS.length + ' FL ' + D.FL.length + ' PT ' + D.PT.length + ' RINGS ' + D.RINGS.length + ' | timers ' + E.S.timers.length + ' listeners ' + E.S.listeners.length + ' rafs ' + E.S.rafs.length + (G.def ? ' | def.log ' + G.def.log.length + ' evSeen ' + Object.keys(G.def.evSeen).length : ' | seen ' + Object.keys(G.seen).length + ' own ' + Object.keys(G.own).length); };
// 1. AI, real loop, kept alive artificially for 5000 days
{ const E = makeEnv({ seed: 21 }); E.$('#nm').value = 'LONG'; E.modalClick({ id: 'go' }); E.spd[3].onclick(); const H = E.HT; let mx = { B: 0, ARCS: 0, FL: 0, PT: 0, RINGS: 0, timers: 0 }, next = 1000;
  while (E.G.day < 5000) { tick(E); const G = E.G; if (G.over) { P('AI long run ended early', G.over, G.day); break; } G.O = Math.min(G.O, 50); G.Al = Math.min(G.Al, 50); G.R = Math.min(G.R, 50); if (G.fin) G.fin.p = Math.min(G.fin.p, 50);
    if (E.modalOpen()) { const ok = E.choices().filter(c => c.ok); E.modalClick({ dataset: { c: String(pickR(E, ok).i) } }); }
    const c = H.U.filter(u => !G.own[u.id] && (u.q || []).every(q => G.own[q]) && G.cp >= u.c); if (c.length) H.buy(c[0].id);
    const D = E.DBG; for (const k of ['B', 'ARCS', 'FL', 'PT', 'RINGS']) mx[k] = Math.max(mx[k], D[k].length); mx.timers = Math.max(mx.timers, E.S.timers.length);
    if (G.day >= next) { P('AI  real loop', sz(E)); next += 1000; } }
  P('AI  real loop peak sizes over 5000 days:', JSON.stringify(mx), '| cp', E.G.cp.toExponential(2)); }
// 2. Oversight, real loop, kept alive for 5000 days
{ const E = makeEnv({ seed: 22 }); E.modalClick({ dataset: { m: 'def' } }); E.modalClick({ id: 'dgo' }); E.spd[3].onclick(); let mx = { B: 0, ARCS: 0, FL: 0, PT: 0, RINGS: 0, timers: 0 }, next = 1000; const sim = E.win.HTDefend.sim;
  while (E.G.day < 5000) { tick(E); const G = E.G; if (G.over) { P('DEF long run ended early', G.over, G.day); break; } G.def.M = Math.max(G.def.M, 50); if (G.def.fin) G.def.fin.p = Math.min(G.def.fin.p, 50); if (G.def.roll != null) G.def.roll = Math.min(G.def.roll, 50); G.O = Math.min(G.O, 99);
    if (E.modalOpen()) { const ok = E.choices().filter(c => c.ok); if (!ok.length) { P('DEF softlock', E.modalHtml().slice(0, 100)); break; } E.modalClick({ dataset: { c: String(pickR(E, ok).i) } }); }
    const D = E.DBG; for (const k of ['B', 'ARCS', 'FL', 'PT', 'RINGS']) mx[k] = Math.max(mx[k], D[k].length); mx.timers = Math.max(mx.timers, E.S.timers.length);
    if (G.day >= next) { P('DEF real loop', sz(E)); next += 1000; } }
  P('DEF real loop peak sizes over 5000 days:', JSON.stringify(mx), '| budget', E.G.cp.toFixed(0)); }
// 3. Hook-driven (no frames run, e.g. tests or a throttled background tab cannot do this; rAF stops with the loop)
{ const E = makeEnv({ seed: 23 }); E.$('#nm').value = 'HOOK'; E.modalClick({ id: 'go' }); const H = E.HT; let n = 0;
  for (; n < 5000; n++) { const G = E.G; G.O = Math.min(G.O, 50); G.Al = Math.min(G.Al || 0, 50); G.R = Math.min(G.R || 0, 50); H.step(); if (E.G.over) break; if (E.modalOpen()) { const ok = E.choices().filter(c => c.ok); E.modalClick({ dataset: { c: String(ok[0].i) } }); } }
  P('AI  __HT.step x' + n + ' without frames:', sz(E), '<- ARCS/B only drain inside frame()'); }
// 4. Natural game lengths: 120 AI + 120 Oversight games through the real loop, mixed bots
{ const res = { ai: [], def: [] }, ends = {}, errs = []; let soft = 0; const t0 = Date.now();
  for (let s = 1; s <= 120; s++) { const E = makeEnv({ seed: 1000 + s }); try { const r = playAI(E, { buyP: [0, .1, .5, 1][s % 4], diff: ['easy', 'norm', 'hard'][s % 3], origin: ['sv', 'bj', 'ldn', 'os'][s % 4], maxFrames: 4000 }); if (r.softlock) { soft++; errs.push('AI seed ' + (1000 + s) + ' ' + r.softlock); } const G = E.G; res.ai.push(G.day); ends['ai:' + (G.over || 'running@' + G.day)] = (ends['ai:' + (G.over || 'running')] || 0) + 1; } catch (e) { errs.push('AI seed ' + (1000 + s) + ' threw ' + e.message + ' ' + (e.stack.split('\n')[1] || '').trim()); } }
  for (let s = 1; s <= 120; s++) { const E = makeEnv({ seed: 2000 + s }); try { const r = playDef(E, { buyP: [0, .1, .4, 1][s % 4], actP: [0, .05, .3][s % 3], force: s % 5 === 0, diff: ['easy', 'norm', 'hard'][s % 3], maxFrames: 4000 }); if (r.softlock) { soft++; errs.push('DEF seed ' + (2000 + s) + ' ' + r.softlock); } const G = E.G; res.def.push(G.day); ends['def:' + (G.over || 'running')] = (ends['def:' + (G.over || 'running')] || 0) + 1; } catch (e) { errs.push('DEF seed ' + (2000 + s) + ' threw ' + e.message + ' ' + (e.stack.split('\n')[1] || '').trim()); } }
  const q = a => { a = a.slice().sort((x, y) => x - y); return 'min ' + a[0] + ' median ' + a[a.length >> 1] + ' max ' + a[a.length - 1]; };
  P('natural length AI  (120 games):', q(res.ai), '-> max hist', Math.ceil(Math.max(...res.ai) / 5)); P('natural length DEF (120 games):', q(res.def), '-> max hist', Math.ceil(Math.max(...res.def) / 5));
  P('ends', JSON.stringify(ends), '| softlocks', soft, '| exceptions', errs.length, '| ms', Date.now() - t0); errs.slice(0, 10).forEach(e => P('  ', e)); }
console.log(out.join('\n'));
