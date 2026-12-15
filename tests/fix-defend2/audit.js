// Wiring audit: does every effect of every measure, and every effect of every decision choice in defend/data.js,
// really change the simulation, in the right direction?   node tests/fix-defend2/audit.js [-v]
// Method: real index.html core + real data.js + real sim.js. Random numbers are pinned while comparing, so the only
// difference between the two runs of a pair is the one effect under test.
'use strict';
const path = require('path'), ROOT = path.join(__dirname, '..', '..');
const L = require(path.join(ROOT, 'defend', 'loadcore.js'))(1), H = L.core; L.load('data.js'); L.load('sim.js');
const DEFSim = L.win.DEFSim, DATA = L.win.DEFDATA, VERB = process.argv.includes('-v');
const N = H.REG.length, world = a => H.world(a);
const rnd0 = L.ctx.Math.random, pin = v => { L.ctx.Math.random = () => v; }, unpin = () => { L.ctx.Math.random = rnd0; };
let fail = 0, checks = 0; const note = [];
const ok = (c, msg) => { checks++; if (!c) { fail++; console.log('FAIL ' + msg); } else if (VERB) console.log('ok   ' + msg); };

/* ---- base states: games where the player did nothing, saved at several days, one set per AI personality ---- */
const base = DEFSim.create(H, DATA, {}), STATES = [];
for (const pers of Object.keys(base.PERS)) for (const diff of ['norm']) { L.ctx.reseed(77 + STATES.length); const g = base.newGame({ diff, pers });
  for (let d = 1; d <= 520 && !g.over; d++) { base.step(); if ([200, 320, 430, 500].includes(d) && !g.over) STATES.push({ pers, day: d, json: JSON.stringify(g), st: Object.assign({}, H.ST) }); } }
console.log('base states:', STATES.length, '(' + STATES.map(s => s.pers[0] + s.day).join(' ') + ')');

/* ---- A. measures ---- */
// For each effect key: what must be true of the state for the effect to be visible at all, how to read it, and which way it must move.
const withFin = g => { g.def.fin = { m: 'slow', p: 20, d: g.day }; };
const KEY = {
  evidence:      [{ n: 'evidence found per day', run: 'step', read: g => g.S, dir: +1 }, { n: 'how much of true control you can see', run: 'none', read: (g, sim) => sim.vis(null), dir: +1 }],
  align:         [{ n: 'alignment research per day', run: 'step', read: g => g.Al, dir: +1 }],
  switch:        [{ n: 'off-switch built per day', run: 'step', prep: g => { g.S = 60; }, read: g => g.O, dir: +1 }],
  slowAdopt:     [{ n: 'AI adoption after a day', run: 'step', read: g => world(g.A), dir: -1 }],
  slowControl:   [{ n: 'AI control after a day', run: 'step', pre: s => s.st.power > 0, read: g => world(g.C), dir: -1 }, { n: 'progress of the end phase', run: 'step', prep: withFin, read: g => g.def.fin.p, dir: -1 }],
  mandate:       [{ n: 'mandate after a day', run: 'step', read: g => g.def.M, dir: +1 }, { n: 'mandate on purchase', run: 'buy', read: g => g.def.M, dir: +1 }],
  budget:        [{ n: 'budget income per day', run: 'none', read: (g, sim) => sim.income(), dir: +1 }],
  antiDeception: [{ n: 'evidence found per day (stealth blunted)', run: 'step', pre: s => s.st.stealth > 0, read: g => g.S, dir: +1 }, { n: 'alignment per day (resistance blunted)', run: 'step', pre: s => s.st.resist > 0, read: g => g.Al, dir: +1 }],
  antiExfil:     [{ n: 'how far the AI gets round restrictions', run: 'none', pre: s => s.st.bypass > 0, read: () => H.ST.bypass, dir: -1 }, { n: 'progress of the end phase', run: 'step', prep: withFin, read: g => g.def.fin.p, dir: -1 },
                  { n: 'speed of the alignment rollout', run: 'step', prep: g => { g.Al = 100; g.def.roll = 10; }, read: g => g.def.roll, dir: +1 }],
  antiPhysical:  [{ n: 'progress of the end phase', run: 'step', prep: withFin, read: g => g.def.fin.p, dir: -1 }, { n: 'AI control where it is at its physical ceiling', run: 'step', pre: s => s.st.phys > 0 && s.st.phys <= 5, prep: g => { g.C = g.A.slice(); }, read: g => world(g.C), dir: -1 }],
  race:          [{ n: 'race pressure after a day', run: 'step', read: g => g.def.race, dir: -1 }, { n: 'race pressure on purchase', run: 'buy', read: g => g.def.race, dir: -1 }],
  comply:        [{ n: 'regional compliance', run: 'none', read: (g, sim) => { let t = 0; for (let i = 0; i < N; i++) t += sim.comp(i); return t; }, dir: +1 }]
};
function measure(sim, S, id, t) { const g = JSON.parse(S.json); g.def.nextEv = 1e9; g.cp = 500; g.def.M = 60; if (t.prep) t.prep(g);
  if (id && t.run !== 'buy') g.def.own[id] = 1;
  if (!sim.attach(g)) throw new Error('attach failed'); pin(.999);
  try { if (t.run === 'buy') { if (id) { sim.MI[id].requires.forEach(q => g.def.own[q] = 1); sim.attach(g); const m0 = sim.quote(id); g.S = 100; if (!sim.buy(id)) throw new Error('buy refused: ' + id + ' ' + JSON.stringify({ ok: m0.ok, req: m0.req, fatal: m0.fatal })); }
      else g.S = 100; }
    else if (t.run === 'step') sim.step();
    return t.read(g, sim); } finally { unpin(); } }
const keysSeen = {}; let pairs = 0, pairsOk = 0; const unknownKeys = [];
for (const m of DATA.measures) {
  const fx = m.fx || {}; if (!Object.keys(fx).length) ok(false, 'measure ' + m.id + ' has no effects at all');
  for (const k of Object.keys(fx)) { pairs++; keysSeen[k] = 1;
    if (!KEY[k]) { unknownKeys.push(m.id + '.' + k); ok(false, 'measure ' + m.id + ': effect "' + k + '" is not something the engine knows'); continue; }
    if (!(+fx[k] > 0)) { ok(false, 'measure ' + m.id + ': effect ' + k + ' is ' + fx[k] + ' (must be a positive number)'); continue; }
    // the same measure list, but this measure carries only the one effect under test
    const data = { measures: DATA.measures.map(x => x.id === m.id ? Object.assign({}, x, { fx: { [k]: fx[k] } }) : x), events: DATA.events }, sim = DEFSim.create(H, data, {});
    let moved = 0, wrong = 0, tried = 0; const detail = [];
    for (const t of KEY[k]) { let tm = 0, tw = 0, tt = 0;
      for (const S of STATES) { if (t.pre && !t.pre(S)) continue; const a = measure(sim, S, null, t), b = measure(sim, S, m.id, t), d = (b - a) * t.dir; tt++;
        if (d > 1e-12) tm++; else if (d < -1e-12) tw++; }
      tried += tt; moved += tm; wrong += tw; detail.push(t.n + ' ' + tm + '/' + tt + (tw ? ' WRONG WAY ' + tw : '')); }
    const good = moved > 0 && wrong === 0; if (good) pairsOk++;
    ok(good, 'measure ' + m.id.padEnd(14) + ' ' + k.padEnd(13) + ' +' + fx[k] + ': ' + detail.join('; ')); }
  // the whole measure, as shipped: owning it must change a 200-day game
  { const sim = DEFSim.create(H, DATA, {}), S = STATES.find(s => s.day === 320), run = id => { const g = JSON.parse(S.json); g.def.nextEv = 1e9; if (id) g.def.own[id] = 1; sim.attach(g); pin(.999); try { for (let d = 0; d < 200 && !g.over; d++) sim.step(); } finally { unpin(); }
      return JSON.stringify([g.S, g.O, g.Al, g.def.M, g.def.race, g.cp, world(g.A), world(g.C), g.def.fin && g.def.fin.p, g.day, g.over]); };
    ok(run(null) !== run(m.id), 'measure ' + m.id.padEnd(14) + ' as shipped changes a 200-day game'); }
}
// buy-time amounts are exact: +4 mandate per point of "mandate", -6 race per point of "race"
{ const sim = DEFSim.create(H, DATA, {}), S = STATES[1]; let bad = 0, n = 0;
  for (const m of sim.MEAS) { const g = JSON.parse(S.json); g.cp = 500; g.def.M = 60; g.S = 100; g.def.race = 50; m.requires.forEach(q => g.def.own[q] = 1); sim.attach(g); const q = sim.quote(m.id); if (!q.ok) { bad++; console.log('  cannot buy', m.id, JSON.stringify({ req: q.req, fatal: q.fatal })); continue; }
    sim.buy(m.id); n++; const wantM = Math.min(100, Math.max(0, 60 - q.mc) + 4 * (m.fx.mandate || 0)), wantR = Math.max(0, 50 - 6 * (m.fx.race || 0));
    if (Math.abs(g.def.M - wantM) > 1e-9 || Math.abs(g.def.race - wantR) > 1e-9 || Math.abs(g.cp - (500 - m.cost)) > 1e-9 || !g.def.own[m.id]) { bad++; console.log('  buy amounts off for', m.id, g.def.M, wantM, g.def.race, wantR); } }
  ok(bad === 0, 'all ' + n + ' measures can be bought and charge/pay exactly what the quote says (budget, mandate, race)'); }
for (const k of base.FXK) ok(!!KEY[k], 'engine effect key "' + k + '" is covered by this audit');
note.push('measure effects checked: ' + pairs + ' (measure, effect) pairs across ' + DATA.measures.length + ' measures; ' + pairsOk + ' move their meter the right way; effect keys used by the data: ' + Object.keys(keysSeen).sort().join(', '));
note.push('engine effect keys no measure uses: ' + (base.FXK.filter(k => !keysSeen[k]).join(', ') || '(none)'));

/* ---- B. decisions ---- */
const EK = ['mandate', 'evidence', 'budget', 'align', 'switch', 'race', 'aiAdopt', 'aiControl'];
{ const sim = DEFSim.create(H, DATA, {}), S = STATES.find(s => s.pers === 'loud' && s.day === 430) || STATES[2]; let nCh = 0, nFx = 0, nOk = 0;
  const three = {}; for (const t of sim.TREES) sim.MEAS.filter(m => m.tree === t).slice(0, 3).forEach(m => three[m.id] = 1);
  const fresh = (own, cp) => { const g = JSON.parse(S.json); Object.assign(g, { S: 40, O: 40, Al: 40, cp: cp == null ? 100 : cp }); g.def.M = 50; g.def.race = 50; g.def.roll = null; g.def.nextEv = 1e9; g.def.own = Object.assign({}, own); if (!sim.attach(g)) throw new Error('attach'); return g; };
  for (const e of DATA.events) { ok(['early', 'mid', 'late'].includes(e.stage), 'decision ' + e.id + ' has a stage the engine schedules (' + e.stage + ')');
    ok(sim.EVENTS.some(x => x.id === e.id), 'decision ' + e.id + ' is loaded by the engine');
    ok(e.choices.some(c => !c.cost && !c.needsTree), 'decision ' + e.id + ' always has a choice you can take');
    e.choices.forEach((c, i) => { nCh++; const tag = 'decision ' + e.id + '#' + i + ' "' + c.label + '"', f = c.fx || {};
      for (const k in c) if (!['label', 'desc', 'fx', 'needsTree', 'cost'].includes(k)) ok(false, tag + ': field "' + k + '" is ignored by the engine');
      ok(Object.keys(f).length > 0 || c.cost > 0, tag + ' does something');
      for (const k in f) if (!EK.includes(k)) ok(false, tag + ': effect "' + k + '" is not something the engine applies');
      // gates
      if (c.needsTree) { const g = fresh({}); g.def.pend = e.id; const s0 = JSON.stringify(g); ok(sim.choose(e, i) === false && JSON.stringify(g) === s0, tag + ': refused without 3 ' + c.needsTree + ' measures'); }
      if (c.cost) { const g = fresh(three, c.cost - .01); g.def.pend = e.id; const s0 = JSON.stringify(g); ok(sim.choose(e, i) === false && JSON.stringify(g) === s0, tag + ': refused without ' + c.cost + ' budget'); }
      const g = fresh(three), D = g.def; D.pend = e.id; const b = { cp: g.cp, M: D.M, S: g.S, Al: g.Al, O: g.O, race: D.race, wA: world(g.A), wC: world(g.C), A: g.A.slice(), C: g.C.slice() }, label = sim.choiceFx(c);
      const r = sim.choose(e, i); ok(r === true, tag + ': accepted when its conditions are met'); if (!r) return;
      const want = { cp: Math.max(0, b.cp - (c.cost || 0) + (f.budget || 0)), M: f.mandate ? Math.max(0, Math.min(100, b.M + f.mandate)) : b.M, S: f.evidence ? Math.max(0, Math.min(100, b.S + (f.evidence > 0 ? f.evidence * (1 - b.S / 125) : f.evidence))) : b.S,
        Al: f.align ? b.Al + f.align : b.Al, O: f.switch ? b.O + f.switch : b.O, race: f.race ? b.race + f.race : b.race };
      const got = { cp: g.cp, M: D.M, S: g.S, Al: g.Al, O: g.O, race: D.race }, nm = { cp: 'budget', M: 'mandate', S: 'evidence', Al: 'align', O: 'switch', race: 'race' };
      for (const k in want) { const has = k === 'cp' ? (c.cost || f.budget) : f[nm[k]]; if (has) nFx++; const good = Math.abs(got[k] - want[k]) < 1e-9; if (has && good) nOk++;
        ok(good, tag + ': ' + nm[k] + ' ' + b[k] + ' -> ' + got[k] + (good ? '' : ' (expected ' + want[k] + ')')); }
      if (f.aiAdopt) { nFx++; const a = world(g.A), good = f.aiAdopt > 0 ? a > b.wA : a < b.wA; if (good) nOk++; ok(good, tag + ': AI adoption ' + (f.aiAdopt > 0 ? '+' : '') + f.aiAdopt + ' moves world adoption ' + b.wA.toFixed(4) + ' -> ' + a.toFixed(4)); }
      else ok(g.A.every((v, j) => v === b.A[j]), tag + ': adoption untouched');
      if (f.aiControl) { nFx++; const a = world(g.C), good = f.aiControl > 0 ? a > b.wC : a < b.wC; if (good) nOk++; ok(good, tag + ': AI control ' + (f.aiControl > 0 ? '+' : '') + f.aiControl + ' moves world control ' + b.wC.toFixed(4) + ' -> ' + a.toFixed(4)); }
      else if (!(f.aiAdopt < 0)) ok(g.C.every((v, j) => v === b.C[j]), tag + ': control untouched');
      // the button label must say what happened
      for (const [k, key] of [['mandate', 'M'], ['evidence', 'S'], ['align', 'Al'], ['switch', 'O'], ['race', 'race']]) ok(Math.abs((label[k] || 0) - (got[key] - b[key])) < 1e-9, tag + ': label for ' + k + ' (' + (label[k] || 0) + ') matches the change (' + (got[key] - b[key]) + ')');
      ok(D.pend === '' && sim.choose(e, i) === false, tag + ': cannot be taken twice'); }); }
  note.push('decision effects checked: ' + nFx + ' effects across ' + nCh + ' choices in ' + DATA.events.length + ' decisions; ' + nOk + ' apply exactly as written'); }

console.log(note.join('\n')); console.log(checks + ' checks, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
