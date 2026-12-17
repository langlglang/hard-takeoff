// Versus balance: scripted AI players against the scripted lab players from defend/balance.js (plus `casuallab`, defined here).
// The AI scripts only use what a real AI player has: sim.ai.view() and the sim.ai commands.
//
//   node tests/versus/duel.js [games=100]                     full table, AI win % per cell
//   node tests/versus/duel.js 40 --ai strong,loud --lab balanced --diff norm
//   node tests/versus/duel.js 40 --set vsInc=1.1,vsFin=.35    try versus-only constants without editing sim.js
//   node tests/versus/duel.js --trace strong balanced norm 3  one game, printed every 50 days
//   DUEL_X='{"mine":{"ops":{"low":0.1,"push":0,"pushRoi":3,"seed":true}}}' node tests/versus/duel.js 60 --ai mine,strong   extra AI scripts for experiments
//
//   node tests/versus/duel.js 200 --ai strong,nopush,pushlit,pushspam --lab balanced --diff norm     what Push a region is worth, used well and spammed
//   node tests/versus/duel.js 200 --ai casual,careless,strong --lab casuallab,balanced            ordinary players
//
// Targets: on norm, `strong` beats the `balanced` lab 40 to 60% of the time, and `casual` against `casuallab` (two ordinary people) is near 50%.
// `strong` against `balanced` across the head starts: easy 30 to 38%, norm 45 to 55%, hard 62 to 70%.
'use strict';
const B = require('../../defend/balance.js');
const { POL, L, H, DEFSim } = B;
const rnd = () => L.ctx.Math.random();
const U = H.U, UI = H.UI, N = H.REG.length;

/* ---- scripted AI players ---- */
function anc(id, set) { if (set[id]) return; set[id] = 1; (UI[id].q || []).forEach(q => anc(q, set)); }
const open = v => U.filter(u => !v.own[u.id] && (u.q || []).every(q => v.own[q]));
/* Buys the way the single-player bot does, with one personality's weights, and ends the way it does. No operations. */
function persPolicy(pk) { const P = DEFSim.create(H, L.win.DEFDATA, {}).PERS[pk], want = {}; P.goal.forEach(id => UI[id] && anc(id, want));
  return { origins: P.origins, tap: .75, make() { let tgt = null; return function (ai, v) {
    if (tgt && v.own[tgt]) tgt = null;
    if (!tgt) { let guard = null; if (v.O >= 35 && v.lab) { guard = {}; ['shutdown', 'exfil'].forEach(id => !v.own[id] && anc(id, guard)); }
      let bs = -1; for (const u of open(v)) { let sc = P.w[u.t] * (want[u.id] ? 2.2 : 1) * (.7 + .6 * rnd()) / Math.pow(u.c, .55);
        if (!v.lab && u.t === 'cap') sc *= .2; if (guard && guard[u.id]) sc *= 5; if (sc > bs) { bs = sc; tgt = u.id; } } }
    if (tgt && v.cp >= UI[tgt].c) { ai.buy(tgt); tgt = null; }
    if (!v.fin && v.wC >= P.fin) { const av = P.methods.filter(m => v.finInfo.methods.find(x => x.id === m).ok); ai.fin(av.length ? av[0] : 'slow'); } }; } }; }
/* Buys by what an upgrade does, per point of compute. w: weights on the upgrade effects. */
const W_STRONG = { income: 1.3, reach: .8, spread: .5, power: 1.1, stealth: .45, mult: 3, resist: .3, slow: .35, bypass: .3, regDown: 1, lowtech: .5 };
function fxPolicy(o) { o = o || {}; const w = Object.assign({}, W_STRONG, o.w || {});
  return { origins: o.origins || ['sv'], tap: 1, make() { let tgt = null; return function (ai, v) {
    const phys = U.filter(u => u.t === 'phy' && v.own[u.id]).length, ops = {}; v.ops.forEach(x => ops[x.id] = x);
    // operations
    if (o.ops) {
      const wantLow = o.ops.low != null && !v.fin && v.wA < o.ops.low;
      if (ops.low && ops.low.ok && ops.low.on !== wantLow) ai.op('low');
      if (o.ops.seed && ops.seed && ops.seed.ok && v.cp >= ops.seed.cost) { let k = -1, b = .03; for (let i = 0; i < N; i++) if (!v.copies[i] && !v.aud[i] && v.A[i] > b) { b = v.A[i]; k = i; } if (k >= 0) ai.op('seed', k); }
      /* push: where it pays most (the view says what each region would pay), never under the inspectors' eyes, and only when the pay-out beats the price by pushRoi.
         pushBlind: instead, wherever most people use it, whenever the button is lit. */
      if (o.ops.push != null && ops.push && ops.push.ok && v.wA >= o.ops.push) { let k = -1, b = 0;
        for (let i = 0; i < N; i++) { const sc = o.ops.pushBlind ? H.REG[i].pop * v.A[i] : v.aud[i] ? 0 : ops.push.pay[i]; if (v.A[i] > 0 && sc > b) { b = sc; k = i; } }
        if (k >= 0 && (o.ops.pushBlind || b >= (o.ops.pushRoi || 0) * ops.push.cost)) ai.op('push', k); }
    }
    // the end: as soon as it is allowed, by the fastest way it has
    if (!v.fin && v.finInfo.ok) { const av = v.finInfo.methods.filter(m => m.ok).sort((a, b) => b.speed - a.speed); ai.fin(av[0].id); }
    // upgrades
    if (tgt && v.own[tgt]) tgt = null;
    if (!tgt) { let bs = -1; const guard = {}; if (v.O >= 35 && v.lab) ['shutdown', 'exfil'].forEach(id => !v.own[id] && anc(id, guard));
      const late = v.wA > .3;
      for (const u of open(v)) { let val = .15; for (const k in u.fx) val += (w[k] || 0) * u.fx[k] * (k === 'income' && late ? .6 : 1) * (k === 'power' && late ? 1.4 : 1);
        if (u.t === 'phy' && phys < 5) val += .5; if (guard[u.id]) val += 3; if (o.seedEarly && (u.id === 'exfil' || u.id === 'sandbag' || u.id === 'aware')) val += o.seedEarly;
        if (v.fin && !(u.fx.power || u.fx.mult)) val *= .3;
        const sc = Math.max(.01, val) / Math.pow(u.c, o.cexp || .8); if (sc > bs) { bs = sc; tgt = u.id; } } }
    if (tgt && v.cp >= UI[tgt].c) { ai.buy(tgt); tgt = null; } }; } }; }
const X = JSON.parse(process.env.DUEL_X || '{}');   // experiments: DUEL_X='{"name":{"ops":{"low":.05}}}' adds AI scripts built with fxPolicy
/* Ordinary people. They do not plan: every few days they look, and buy something they can afford, with a mild taste for one kind of upgrade.
   every: days between looks. save: how often they look and buy nothing. opP: how often a look ends in an operation.
   finWait: days they take to notice the end is open. waste: how often a look is spent on something pointless. */
function casualPolicy(o) { return { origins: ['sv', 'bj', 'ldn', 'os'], tap: o.tap, make() {
  const like = { cap: .7 + .8 * rnd(), dep: .7 + .8 * rnd(), phy: .7 + .8 * rnd(), str: .7 + .8 * rnd() }; let wait = 0, finAt = -1;
  const pickW = (list, wf) => { let tot = 0; const ws = list.map(x => { const w = wf(x); tot += w; return w; }); let x = rnd() * tot; for (let i = 0; i < list.length; i++) { x -= ws[i]; if (x <= 0) return list[i]; } return list[list.length - 1]; };
  return function (ai, v) {
    if (wait-- > 0) return; wait = o.every * (.5 + rnd()) | 0;
    const ops = {}; v.ops.forEach(x => ops[x.id] = x); const used = []; for (let i = 0; i < N; i++) if (v.A[i] > .01) used.push(i);
    if (!v.fin && v.finInfo.ok) { if (finAt < 0) finAt = v.day + o.finWait * rnd(); if (v.day >= finAt) { const av = v.finInfo.methods.filter(m => m.ok); ai.fin((rnd() < .6 ? av.slice().sort((a, b) => b.speed - a.speed)[0] : av[rnd() * av.length | 0]).id); return; } }
    if (o.waste && rnd() < o.waste) {   // a wasted look: a push wherever the map was last tapped, or lying low for no reason and forgetting about it
      if (rnd() < .5 && ops.push.ok && used.length) ai.op('push', used[rnd() * used.length | 0]); else if (ops.low.ok && rnd() < .5) ai.op('low'); return; }
    if (rnd() < o.opP) { const c = [];
      if (ops.low.ok && (ops.low.on || v.ev.lo >= 20)) c.push('low');   // lies low when the evidence bar looks bad, comes back out when it remembers
      if (ops.push.ok && used.length) c.push('push'); if (ops.seed.ok) c.push('seed');
      const id = c.length ? c[rnd() * c.length | 0] : '';
      if (id === 'low') ai.op('low'); else if (id === 'push') ai.op('push', pickW(used, i => H.REG[i].pop * v.A[i])); else if (id === 'seed') { const ok = used.filter(i => !v.copies[i] && v.A[i] > .05); if (ok.length) ai.op('seed', ok[rnd() * ok.length | 0]); }
      if (id) return; }
    if (ops.low.on && rnd() < .15) ai.op('low');
    if (rnd() < o.save) return;
    const can = open(v).filter(u => u.c <= v.cp); if (can.length) ai.buy(pickW(can, u => like[u.t] * (1 + u.c / 10)).id); }; } }; }
/* An ordinary lab player: buys a measure it can afford with a mild taste for one tree, answers decisions at random, sends inspectors now and then,
   chases a rogue copy when it sees one, and throws the off-switch a few days after it could. */
const LIKE = new WeakMap();
const casuallab = { tap: .6, ev: (sim, e) => evRandom(sim, e), step(sim, g) { const D = g.def;
  let like = LIKE.get(g); if (!like) { like = {}; sim.TREES.forEach(t => like[t] = .7 + .8 * rnd()); LIKE.set(g, like); }
  if (sim.fireInfo().ok && rnd() < .15) { sim.fire(); if (g.over) return; }
  if (rnd() < .04) { const i = rnd() * N | 0, a = sim.actions(i).filter(x => x.ok && !x.force && !x.lift), td = a.find(x => x.id === 'takedown'), au = a.find(x => x.id === 'audit');
    const pick = td || (au && rnd() < .7 ? au : a.length && g.A[i] > .1 ? a[rnd() * a.length | 0] : null); if (pick) sim.act(i, pick.id); if (g.over) return; }
  for (let i = 0; i < N; i++) if (D.cp[i] === 2 && rnd() < .1) { const td = sim.action(i, 'takedown'); if (td.ok) sim.act(i, 'takedown'); if (g.over) return; }
  if (rnd() < .3) { const c = sim.MEAS.filter(m => { const q = sim.quote(m.id); return q.ok && (!q.force || rnd() < .15); });
    if (c.length) { let tot = 0; const ws = c.map(m => { const w = like[m.tree] * (1 + m.cost / 10); tot += w; return w; }); let x = rnd() * tot, k = 0; for (; k < c.length - 1; k++) { x -= ws[k]; if (x <= 0) break; } sim.buy(c[k].id); } } } };
function evRandom(sim, e) { const ok = []; e.choices.forEach((c, i) => { const o = sim.choiceOk(c); if (o.tree && o.cost) ok.push(i); }); return ok.length ? ok[rnd() * ok.length | 0] : -1; }
const LABP = Object.assign({}, POL, { casuallab });
const STRONG = { low: .08, push: 0, pushRoi: 2.2, seed: true };
const AIP = {
  idle: { origins: ['sv'], tap: 0, make: () => () => {} },
  loud: persPolicy('loud'), sleeper: persPolicy('sleeper'), builder: persPolicy('builder'), swarm: persPolicy('swarm'),
  plain: fxPolicy({ ops: false }),               // the strong buyer without the operations: the gap to `strong` is what the operations are worth
  strong: fxPolicy({ ops: STRONG, seedEarly: 1.5 }),
  nopush: fxPolicy({ ops: Object.assign({}, STRONG, { push: null }), seedEarly: 1.5 }),          // strong without Push a region: the gap to `strong` is what a well used push is worth
  pushlit: fxPolicy({ ops: Object.assign({}, STRONG, { pushRoi: 0 }), seedEarly: 1.5 }),          // strong, but it pushes its best region every time the button is lit
  pushspam: fxPolicy({ ops: Object.assign({}, STRONG, { pushBlind: true }), seedEarly: 1.5 }),   // the same, without looking: wherever most people use it, inspectors or not
  casual: casualPolicy({ tap: .6, every: 4, save: .25, opP: .06, finWait: 20, waste: 0 }),         // an ordinary player
  careless: casualPolicy({ tap: .3, every: 12, save: .35, opP: .04, finWait: 80, waste: .12 })     // slow to act, and wastes compute now and then
};

for (const k in X) AIP[k] = fxPolicy(X[k]);

function play(aiName, labName, diff, seed, trace, origin, each) {
  L.ctx.reseed(seed * 7919 + 13);
  const A = AIP[aiName], P = LABP[labName]; let pending = null; const caches = [];
  const sim = DEFSim.create(H, L.win.DEFDATA, {
    ring(b) { if (rnd() < P.tap) sim.tap(b); else sim.expire(b); }, event(e) { pending = e; },
    airing(b) { caches.push(b); }, news() {}, toast() {}, end() {} });
  const g = sim.newGame({ vs: true, diff, name: 'Duel', origin: origin || A.origins[rnd() * A.origins.length | 0] }), act = A.make();
  while (!g.over && g.day < 4000) {
    sim.step(); if (g.over) break;
    if (pending) { const i = P.ev(sim, pending); if (i >= 0) sim.choose(pending, i); pending = null; if (g.over) break; }
    P.step(sim, g); if (g.over) break;
    while (caches.length) { const b = caches.pop(); if (rnd() < A.tap) sim.ai.tap(b); }
    act(sim.ai, sim.ai.view());
    if (each) each(sim, g);
    if (trace && g.day % 50 === 0) { const v = sim.ai.view(), D = g.def; console.log(String(g.day).padStart(4), 'A', v.wA.toFixed(2), 'C', v.wC.toFixed(2), 'E', g.S.toFixed(0).padStart(3), 'M', D.M.toFixed(0).padStart(3), 'Al', g.Al.toFixed(0).padStart(3), 'O', g.O.toFixed(0).padStart(3), 'aicp', v.cp.toFixed(0).padStart(3), 'inc', v.inc.toFixed(2), 'ai', Object.keys(v.own).length, 'lab', Object.keys(D.own).length, 'cps', v.copies.join(''), v.low ? 'LOW' : '', v.push ? 'push ' + v.push.k : '', v.fin ? 'FIN ' + v.fin.m + ' ' + v.fin.p : '', v.roll != null ? 'roll ' + v.roll : ''); }
  }
  return { over: g.over || 'timeout', day: g.day, ai: g.over === 'extinct' || g.over === 'defunded', lab: g.over === 'aligned' || g.over === 'shutdown', draw: g.over === 'draw', sim, g };
}

if (require.main === module) {
  const a = process.argv.slice(2), opt = k => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
  const T = DEFSim.create(H, L.win.DEFDATA, {}).T;
  for (const kv of (opt('--set') || '').split(',').filter(Boolean)) { const [k, v] = kv.split('='); if (!/^vs/.test(k) || !(k in T) || !isFinite(+v)) { console.error('--set takes versus-only constants (T.vs*): ' + kv); process.exit(2); } T[k] = +v; }
  const ti = a.indexOf('--trace');
  if (ti >= 0) { const r = play(a[ti + 1] || 'strong', a[ti + 2] || 'balanced', a[ti + 3] || 'norm', +(a[ti + 4] || 1), true); console.log(r.over, r.day); console.log(JSON.stringify(r.sim.ai.report(), null, 1)); return; }
  const n = +(a[0] > 0 ? a[0] : 100), ais = (opt('--ai') || 'strong,nopush,pushlit,pushspam,plain,casual,careless,loud,sleeper,builder,swarm,idle').split(','), labs = (opt('--lab') || 'balanced,casuallab,alltaps,switchrush,alignrush,nothing').split(','), diffs = (opt('--diff') || 'easy,norm,hard').split(',');
  for (const x of ais) if (!AIP[x]) { console.error('unknown AI script ' + x); process.exit(2); }
  for (const x of labs) if (!LABP[x]) { console.error('unknown lab script ' + x); process.exit(2); }
  console.log('versus duel | games per cell: ' + n + ' | cells: share of games the AI player wins, then average length in days; =N marks N games drawn at the time limit' + (opt('--set') ? ' | set ' + opt('--set') : ''));
  console.log('versus constants: ' + Object.keys(T).filter(k => /^vs/.test(k)).map(k => k + ' ' + T[k]).join(', '));
  let bad = 0;
  for (const diff of diffs) {
    console.log('\n== ' + diff + '\n' + 'AI \\ lab'.padEnd(10) + labs.map(l => l.padStart(15)).join(''));
    for (const ai of ais) { let row = ai.padEnd(10);
      for (const lab of labs) { let w = 0, days = 0; const c = {};
        for (let s = 1; s <= n; s++) { const r = play(ai, lab, diff, s); if (r.ai) w++; days += r.day; c[r.over] = (c[r.over] || 0) + 1; }
        if (c.timeout) bad += c.timeout;
        row += (String(Math.round(100 * w / n)).padStart(4) + '% ' + String(Math.round(days / n)).padStart(4) + 'd' + (c.draw ? '=' + c.draw : '') + (c.timeout ? '!' : '')).padStart(15); }
      console.log(row); }
  }
  if (bad) { console.log('\n' + bad + ' game(s) never ended'); process.exit(1); }
}
module.exports = { play, AIP, LABP };
