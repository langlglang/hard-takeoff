// Versus rules in defend/sim.js: the sim.ai API, the AI player's view, operations, bot hand-over, report.
// Plain node, no test framework:  node tests/versus/sim.test.js   (exit code 1 if anything fails)
'use strict';
const assert = require('assert');
const { L, H, DEFSim, POL } = require('../../defend/balance.js');
const duel = require('./duel.js');
const DATA = L.win.DEFDATA, N = H.REG.length, UI = H.UI;
let pass = 0, fail = 0;
function test(name, fn) { try { fn(); pass++; console.log('ok   ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + String(e && e.stack || e).split('\n').slice(0, 4).join('\n     ')); } }
const snap = () => JSON.stringify(H.G);
/* Strict structural equality. The game runs in its own vm context, so its objects have other prototypes than ours:
   compare by shape and value only. Still strict about types, missing keys, undefined, NaN and -0. */
function same(a, b, msg, path) { path = path || 'value';
  const fail = () => assert.fail((msg ? msg + ': ' : '') + path + ' differs: ' + JSON.stringify(a) + ' vs ' + JSON.stringify(b));
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') { if (!Object.is(a, b)) fail(); return; }
  if (Array.isArray(a) !== Array.isArray(b)) fail();
  const ka = Object.keys(a), kb = Object.keys(b); if (ka.length !== kb.length) fail();
  for (const k of ka) { if (!Object.prototype.hasOwnProperty.call(b, k)) fail(); same(a[k], b[k], msg, path + '.' + k); } }
function mk(seed, o, out) { L.ctx.reseed(seed); const log = { ainews: [], aitoast: [], airing: [], news: [], toast: [], end: [] };
  const cb = {}; Object.keys(log).forEach(k => cb[k] = function (a, b) { log[k].push(k === 'airing' || k === 'end' ? a : [a, b]); });
  const sim = DEFSim.create(H, DATA, Object.assign(cb, out || {})), g = sim.newGame(Object.assign({ vs: true, name: 'Test', origin: 'sv', diff: 'norm' }, o || {}));
  return { sim, g, log, ai: sim.ai, run(n) { for (let i = 0; i < n && !g.over; i++) sim.step(); } }; }
const give = (g, ids) => ids.forEach(id => g.own[id] = 1);

test('single-player: a person is never drawn as the personality', () => {
  const sim = DEFSim.create(H, DATA, {}); L.ctx.reseed(5);
  for (let i = 0; i < 400; i++) { const g = sim.newGame({}); assert.notStrictEqual(g.def.pers, 'human'); assert.ok(!g.def.vs && !g.def.vsx && !g.def.bot); }
  assert.ok(sim.PERS.human && sim.PERS.human.inc === 1 && sim.PERS.human.origins.length === 4 && sim.PERS.human.methods.length === Object.keys(H.FIN).length);
  same(Object.keys(sim.PERS).slice(0, 4), ['loud', 'sleeper', 'builder', 'swarm']);
});
test('single-player: sim.ai refuses everything and changes nothing', () => {
  const sim = DEFSim.create(H, DATA, {}); L.ctx.reseed(7); const g = sim.newGame({ pers: 'loud' }); for (let i = 0; i < 50; i++) sim.step();
  const s = snap();
  for (const r of [sim.ai.buy('cot'), sim.ai.fin('slow'), sim.ai.op('low'), sim.ai.op('push', 0), sim.ai.tap(1), sim.ai.bot(true), sim.ai.bot(false)]) same(r, { ok: false, why: 'Not a versus game' });
  assert.strictEqual(sim.ai.quote('cot').ok, false); assert.strictEqual(sim.ai.finInfo().ok, false); same(sim.ai.ops(), []); assert.strictEqual(sim.ai.report(), null);
  assert.strictEqual(snap(), s); assert.strictEqual(sim.report().vs, undefined);
});
test('newGame({vs:true}): flags, personality, origin, name', () => {
  const t = mk(1, { origin: 'ldn', name: 'Echo' }); assert.strictEqual(t.g.def.vs, 1); assert.strictEqual(t.g.def.pers, 'human'); assert.strictEqual(t.g.origin, 'ldn'); assert.strictEqual(t.g.name, 'Echo'); assert.strictEqual(t.g.def.bot, 0);
  for (const bad of [undefined, 'nowhere', 7, {}, '__proto__', 'constructor']) { const u = mk(2, { origin: bad }); assert.ok(Object.prototype.hasOwnProperty.call(H.ORIG, u.g.origin), 'origin ' + String(bad)); }
  for (const bad of [undefined, 5, {}, '']) { const u = mk(2, { name: bad }); assert.ok(typeof u.g.name === 'string' && u.g.name.length > 0); }
  assert.strictEqual(mk(3, { vs: 1 }).g.def.vs, undefined, 'vs must be exactly true');
  assert.strictEqual(mk(3, { diff: 'hard' }).g.def.diff, 'hard');
});
test('with no person at the controls nothing is bought and the end never starts', () => {
  const t = mk(11); t.run(300);
  same(Object.keys(t.g.own), []); assert.strictEqual(t.g.def.log.length, 0); assert.ok(t.g.def.aicp > 20, 'compute piles up'); assert.strictEqual(t.g.def.tgt, null);
  for (let i = 0; i < N; i++) t.g.C[i] = t.g.A[i] = .9; t.run(5); assert.ok(!t.g.def.fin, 'no automatic ending');
});
test('quote and buy', () => {
  const t = mk(12); t.run(3); const D = t.g.def; D.aicp = 10;
  let q = t.ai.quote('cot'); same(Object.keys(q).sort(), ['cost', 'cp', 'own', 'ok', 'req', 'why'].sort()); assert.ok(q.ok && !q.own && q.cost === UI.cot.c && q.cp === 10 && q.req.length === 0);
  same(t.ai.buy('cot'), { ok: true, why: '' }); assert.strictEqual(t.g.own.cot, 1); assert.strictEqual(D.aicp, 10 - UI.cot.c); assert.strictEqual(D.log.length, 1); assert.strictEqual(D.log[0].id, 'cot');
  q = t.ai.quote('cot'); assert.ok(!q.ok && q.own); assert.strictEqual(t.ai.buy('cot').ok, false);
  q = t.ai.quote('agent'); assert.ok(!q.ok); same(q.req, ['code']); assert.strictEqual(t.ai.buy('agent').ok, false);
  D.aicp = 1; const r = t.ai.buy('code'); same(r, { ok: false, why: 'Not enough compute' }); assert.ok(!t.g.own.code);
});
test('buying goes through the existing path: evidence, hints, catches, copies', () => {
  let caught = 0, missed = 0, copy = 0;
  for (let s = 1; s <= 40; s++) { const t = mk(100 + s); t.run(2); const D = t.g.def; D.aicp = 500; Object.keys(t.sim.MI).slice(0, 30).forEach(id => D.own[id] = 1); t.sim.step(); for (let i = 0; i < N; i++) t.g.A[i] = .2;
    for (const id of ['syco', 'cot', 'aware', 'sandbag', 'code', 'agent', 'exfil']) assert.ok(t.ai.buy(id).ok, id);
    for (const l of D.log) if (UI[l.id].t === 'str') { if (l.s) caught++; else missed++; }
    copy += t.sim.copies();
    const told = t.log.ainews.filter(x => /caught you/.test(x[0])).length, hidden = t.log.ainews.filter(x => /missed it/.test(x[0])).length;
    assert.strictEqual(told, D.log.filter(l => UI[l.id].t === 'str' && l.s).length); assert.strictEqual(hidden, D.log.filter(l => UI[l.id].t === 'str' && !l.s).length); }
  assert.ok(caught > 0 && missed > 0, 'both outcomes seen: ' + caught + '/' + missed); assert.ok(copy > 0, 'exfil plants a copy');
});
test('the end: threshold, prerequisites, one start only', () => {
  const t = mk(13); t.run(5); let f = t.ai.finInfo();
  assert.ok(!f.ok && f.need === t.sim.T.vsFin && !f.started && f.methods.length === Object.keys(H.FIN).length); assert.strictEqual(t.ai.fin('slow').ok, false); assert.ok(!t.g.def.fin);
  for (const m of f.methods) { assert.strictEqual(m.ok, !t.sim.FIN_REQ[m.id]); assert.strictEqual(m.req, t.sim.FIN_REQ[m.id] || null); }
  for (let i = 0; i < N; i++) { t.g.A[i] = .8; t.g.C[i] = .45; } f = t.ai.finInfo(); assert.ok(f.ok && f.have >= .4);
  assert.strictEqual(t.ai.fin('nuke').ok, false, 'needs military'); assert.strictEqual(t.ai.fin('nope').ok, false); assert.strictEqual(t.ai.fin().ok, false); assert.ok(!t.g.def.fin);
  const e0 = t.g.S; same(t.ai.fin('slow'), { ok: true, why: '' }); assert.strictEqual(t.g.def.fin.m, 'slow'); assert.ok(t.g.S > e0, 'the world notices');
  assert.strictEqual(t.ai.fin('slow').ok, false); assert.ok(t.ai.finInfo().started); assert.ok(t.log.ainews.some(x => /You begin the end/.test(x[0])));
  t.run(400); assert.ok(t.g.over, 'game ends');
});
test('operation: lie low', () => {
  const t = mk(14); t.run(3); const X = t.g.def.vsx, T = t.sim.T; let o = t.ai.ops().find(x => x.id === 'low');
  same(Object.keys(o).sort(), ['cd', 'cost', 'desc', 'id', 'name', 'needsRegion', 'ok', 'on', 'why'].sort()); assert.ok(o.ok && !o.on && !o.needsRegion && o.cost === 0);
  const inc0 = t.ai.view().inc; same(t.ai.op('low'), { ok: true, why: '', on: true }); assert.strictEqual(X.low, 1); assert.ok(t.ai.view().low); assert.ok(t.ai.view().inc < inc0);
  o = t.ai.ops().find(x => x.id === 'low'); assert.ok(!o.ok && o.on && o.cd === T.vsLowCd); assert.strictEqual(t.ai.op('low').ok, false); assert.strictEqual(X.low, 1);
  t.run(T.vsLowCd); assert.strictEqual(t.ai.op('low').on, false); assert.strictEqual(X.low, 0);
  // effect: same seed, same purchases, with and without
  const runOne = low => { const u = mk(77); u.run(2); u.g.def.aicp = 400; for (const id of ['cot', 'code', 'agent', 'chat', 'api', 'enterprise', 'multi', 'persuade']) assert.ok(u.ai.buy(id).ok); for (let i = 0; i < N; i++) { u.g.A[i] = .5; u.g.C[i] = .02; } if (low) u.ai.op('low'); const s0 = u.g.S; u.run(60); return { C: H.world(u.g.C), E: u.g.S - s0 }; };
  const a = runOne(false), b = runOne(true); assert.ok(b.C < a.C * .8, 'control grows slower: ' + a.C + ' ' + b.C); assert.ok(b.E < a.E, 'less evidence found: ' + a.E + ' ' + b.E);
});
test('operation: push a region', () => {
  const t = mk(15); t.run(3); const D = t.g.def, X = D.vsx, T = t.sim.T, home = t.g.A.findIndex(a => a > 0); D.aicp = 1;
  same(t.ai.op('push', home), { ok: false, why: 'Not enough compute' }); D.aicp = 20;
  for (const bad of [undefined, null, -1, N, 1.5, '0', NaN, Infinity, {}, [0]]) { const s = snap(); same(t.ai.op('push', bad), { ok: false, why: 'Pick a region' }); assert.strictEqual(snap(), s); }
  const empty = t.g.A.findIndex(a => a === 0); if (empty >= 0) assert.strictEqual(t.ai.op('push', empty).ok, false);
  const n0 = t.log.news.length; same(t.ai.op('push', home), { ok: true, why: '' }); assert.strictEqual(D.aicp, 20 - T.vsPushCost); assert.strictEqual(X.pushK, home); assert.ok(t.log.news.length > n0, 'the lab sees a hint');
  const v = t.ai.view(); same(v.push, { k: home, left: T.vsPushDays + 1 }); const o = v.ops.find(x => x.id === 'push'); assert.ok(o.on && !o.ok && o.cd === T.vsPushCd && o.k === home);
  assert.strictEqual(t.ai.op('push', home).ok, false); t.run(T.vsPushDays + 2); assert.strictEqual(t.ai.view().push, null); t.run(T.vsPushCd); assert.ok(t.ai.ops().find(x => x.id === 'push').ok);
  const runOne = push => { const u = mk(78); u.run(2); u.g.def.aicp = 400; for (const id of ['cot', 'code', 'agent', 'chat', 'api']) u.ai.buy(id); u.g.A[home] = .2; u.g.C[home] = .01; if (push) assert.ok(u.ai.op('push', home).ok); u.run(30); return [u.g.A[home], u.g.C[home]]; };
  const a = runOne(false), b = runOne(true); assert.ok(b[0] > a[0] && b[1] > a[1], 'faster there: ' + a + ' / ' + b);
});
test('operation: plant a copy', () => {
  const t = mk(16); t.run(3); const D = t.g.def, T = t.sim.T; D.aicp = 100; for (let i = 0; i < N; i++) t.g.A[i] = .2; t.g.A[3] = .01;
  let o = t.ai.ops().find(x => x.id === 'seed'); assert.ok(!o.ok && /Needs/.test(o.why) && o.needsRegion); assert.strictEqual(t.ai.op('seed', 0).ok, false); assert.strictEqual(t.sim.copies(), 0);
  give(t.g, ['exfil']); o = t.ai.ops().find(x => x.id === 'seed'); assert.ok(o.ok && o.cost === T.vsSeedCost);
  assert.strictEqual(t.ai.op('seed').ok, false); assert.strictEqual(t.ai.op('seed', 3).ok, false, 'too few users there'); assert.strictEqual(D.aicp, 100);
  same(t.ai.op('seed', 2), { ok: true, why: '' }); assert.strictEqual(D.cp[2], 1); assert.strictEqual(D.aicp, 100 - T.vsSeedCost); assert.strictEqual(t.ai.view().copies[2], 1);
  o = t.ai.ops().find(x => x.id === 'seed'); assert.ok(!o.ok && o.cd === T.vsSeedCd && o.cost === 2 * T.vsSeedCost, 'cooldown, and the next costs more');
  t.run(T.vsSeedCd); if (D.cp[2]) assert.strictEqual(t.ai.op('seed', 2).ok, false, 'one per region');
  D.cp = D.cp.map(() => 1); D.aicp = 999; assert.strictEqual(t.ai.op('seed', 0).ok, false, 'at most six');
  D.cp = D.cp.map(() => 0); D.lab = false; assert.strictEqual(t.ai.op('seed', 0).ok, false, 'not after the lab is dark');
});
test('compute caches: emitted, collected once, never forged', () => {
  const t = mk(17); t.run(400); assert.ok(t.log.airing.length >= 3, 'caches appear: ' + t.log.airing.length);
  for (const b of t.log.airing) { same(Object.keys(b).sort(), ['exp', 'id', 'k', 'kind', 'v']); assert.ok(b.kind === 'cache' && b.k >= 0 && b.k < N && b.v >= 1 && Number.isInteger(b.v)); }
  const old = t.log.airing[0]; assert.strictEqual(t.ai.tap(old).ok, false, 'an old one is gone');
  let b = null; while (!t.g.over) { const n = t.log.airing.length; t.sim.step(); if (t.log.airing.length > n) { b = t.log.airing[n]; break; } } assert.ok(b);
  assert.ok(t.ai.view().rings.some(r => r.id === b.id));
  const c0 = t.g.def.aicp, s = snap(); for (const bad of [undefined, null, {}, { id: 99999 }, { id: -1 }, { id: 'x' }, { id: {} }, 'toString', '__proto__', 1.5, NaN, [], { id: b.id + .5 }, { kind: 'cache', k: 0, v: 1e9 }]) assert.strictEqual(t.ai.tap(bad).ok, false);
  assert.strictEqual(snap(), s);
  const r = t.ai.tap({ id: b.id, v: 1e9 }); assert.ok(r.ok && r.v === b.v, 'the value is the server’s, not the caller’s'); assert.strictEqual(t.g.def.aicp, c0 + b.v); assert.strictEqual(t.ai.tap(b).ok, false); assert.strictEqual(t.ai.tap(b.id).ok, false);
  assert.ok(!t.ai.view().rings.some(x => x.id === b.id));
});
test('view: plain JSON, small, right shape', () => {
  const KEYS = ['v', 'vs', 'bot', 'day', 'name', 'origin', 'diff', 'over', 'A', 'C', 'L', 'wA', 'wC', 'own', 'cp', 'inc', 'M', 'race', 'O', 'Al', 'roll', 'armed', 'lab', 'ev', 'meas', 'log', 'aud', 'dc', 'rob', 'copies', 'fin', 'low', 'push', 'rings', 'ops', 'finInfo'].sort();
  let max = 0, seen = 0;
  for (const [aiP, labP, seed] of [['strong', 'balanced', 1], ['strong', 'alltaps', 2], ['sleeper', 'balanced', 3], ['swarm', 'switchrush', 4], ['strong', 'nothing', 5], ['idle', 'harsh', 6]]) {
    const r = duel.play(aiP, labP, 'norm', seed, false, null, (sim, g) => { if (g.day % 7) return; const v = sim.ai.view(), s = JSON.stringify(v); seen++;
      same(JSON.parse(s), v); same(Object.keys(v).sort(), KEYS); max = Math.max(max, Buffer.byteLength(s));
      assert.ok(!/NaN|undefined|Infinity/.test(s)); assert.ok(v.A.length === N && v.C.length === N && v.L.length === N && v.aud.length === N && v.dc.length === N && v.rob.length === N && v.copies.length === N);
      assert.ok(v.ev.lo <= g.S + .05 && g.S <= v.ev.hi + .05, 'evidence inside its range'); assert.ok(v.ops.length === 3 && v.finInfo.methods.length === 10); });
    const v = r.sim.ai.view(), s = JSON.stringify(v); same(JSON.parse(s), v); assert.strictEqual(v.over, r.g.over); max = Math.max(max, Buffer.byteLength(s)); }
  assert.ok(seen > 300); assert.ok(max < 8192, 'largest view ' + max + ' bytes'); console.log('     largest view: ' + max + ' bytes over ' + seen + ' samples');
});
test('view: nothing the AI player must not know', () => {
  const t = mk(18); t.run(2); const g = t.g, D = g.def; D.aicp = 900;
  for (const id of ['syco', 'cot', 'code', 'agent', 'chat', 'api']) t.ai.buy(id);
  const det = t.sim.MEAS.filter(m => m.tree === 'detect').slice(0, 3), al = t.sim.MEAS.filter(m => m.tree === 'align').slice(0, 2), gov = t.sim.MEAS.filter(m => m.tree === 'govern').slice(0, 2), con = t.sim.MEAS.filter(m => m.tree === 'contain').slice(0, 1);
  [...det, ...al, ...gov, ...con].forEach(m => D.own[m.id] = 1);
  g.cp = 4321.987; D.luck = 1.2345678; D.hold = 7.654321; D.nextEv = 98765; D.pend = t.sim.EVENTS[0].id; D.evSeen = { zz_secret_event: 1 }; D.see[1] = 55555; D.audCd[2] = 66666; D.ml.dep = 77.77777; D.mg = 88.88888;
  D.cp[4] = 1; D.cp[5] = 2; D.log.push({ d: 1, id: 'hack', s: 0 }, { d: 1, id: 'lobby', s: 2 }); g.own.hack = g.own.lobby = 1; g.S = 37.3;
  let v = t.ai.view(), s = JSON.stringify(v);
  for (const leak of ['4321', '1.2345', '7.654', '98765', t.sim.EVENTS[0].id, 'zz_secret', '55555', '66666', '77.77', '88.88', '37.3']) assert.ok(s.indexOf(leak) < 0, 'leaks ' + leak);
  for (const k of ['see', 'audCd', 'pend', 'nextEv', 'evSeen', 'luck', 'hold', 'ml', 'mg', 'est', 'Cv', 'tgt', 'budget', 'S']) assert.ok(!(k in v), 'key ' + k);
  same(v.ev, { lo: 20, hi: 40 }); same(v.meas.n, { detect: 3, align: 2, govern: 2, contain: 1 });
  same(v.meas.ids.slice().sort(), [...gov, ...con].map(m => m.id).sort(), 'only public measures are named');
  for (const m of [...det, ...al]) assert.ok(s.indexOf('"' + m.id + '"') < 0, 'hidden measure named: ' + m.id);
  assert.strictEqual(v.log.find(l => l.id === 'hack').caught, false); assert.strictEqual(v.log.find(l => l.id === 'lobby').caught, true); assert.ok(v.log.every(l => Object.keys(l).sort().join() === 'caught,d,id'));
  assert.strictEqual(v.copies[4], 1); assert.strictEqual(v.copies[5], 2); assert.strictEqual(v.cp, 900 - ['syco', 'cot', 'code', 'agent', 'chat', 'api'].reduce((a, id) => a + UI[id].c, 0));
  // with situational awareness it reads the lab better
  D.aicp = 50; assert.ok(t.ai.buy('aware').ok); g.S = 37.3; v = t.ai.view(); same(v.ev, { lo: 37.3, hi: 37.3 }); assert.strictEqual(v.meas.ids.length, 8);
  s = JSON.stringify(v); for (const leak of ['4321', '98765', '55555', '66666', 'zz_secret']) assert.ok(s.indexOf(leak) < 0, 'leaks ' + leak);
});
test('every command survives hostile input and leaves the state alone', () => {
  const t = mk(19); t.run(40); t.g.def.aicp = 0;   // nothing is affordable, so nothing valid can slip through either
  const junk = [undefined, null, 0, -1, 1e9, 1.5, NaN, Infinity, '', 'zzz', '__proto__', 'constructor', 'toString', 'hasOwnProperty', {}, [], ['cot'], { id: 'cot' }, { toString() { throw new Error('boom'); } }, () => 1, true, Symbol('x'), 'x'.repeat(10000)];
  const s = snap(); let n = 0;
  for (const a of junk) for (const b of [undefined, ...junk.slice(0, 12)]) { for (const f of ['quote', 'buy', 'fin', 'op', 'tap', 'bot']) { if (f === 'bot' && typeof a === 'boolean') continue; let r; try { r = t.ai[f](a, b); } catch (e) { assert.fail(f + ' threw on ' + String(typeof a) + ': ' + e.message); } assert.ok(r && r.ok === false && typeof r.why === 'string' && r.why, f + ' ' + typeof a); n++; } }
  for (const id of ['low', 'push', 'seed']) for (const b of junk) { if (id === 'low') continue; const r = t.ai.op(id, b); assert.strictEqual(r.ok, false); }
  assert.strictEqual(snap(), s, 'state untouched after ' + n + ' bad calls');
  assert.doesNotThrow(() => { t.ai.view(junk[5], {}); t.ai.ops('x'); t.ai.finInfo(null); t.ai.report(3); });
  // no game at all
  const old = H.G; H.G = null; try { const sim = DEFSim.create(H, DATA, {});
    for (const f of ['buy', 'fin', 'op', 'tap', 'bot']) same(sim.ai[f]('cot', 0), { ok: false, why: 'No game' });
    assert.strictEqual(sim.ai.view(), null); same(sim.ai.ops(), []); assert.strictEqual(sim.ai.quote('cot').ok, false); assert.strictEqual(sim.ai.finInfo().ok, false); assert.strictEqual(sim.ai.report(), null); } finally { H.G = old; }
});
test('after the game is over every command is refused', () => {
  const r = duel.play('strong', 'nothing', 'norm', 3); assert.strictEqual(r.g.over, 'extinct'); const ai = r.sim.ai; r.g.def.aicp = 999; const s = snap();
  for (const x of [ai.buy('cot'), ai.fin('slow'), ai.op('low'), ai.op('push', 0), ai.op('seed', 0), ai.tap(1), ai.bot(true), ai.bot(false)]) same(x, { ok: false, why: 'The game is over' });
  assert.ok(ai.ops().every(o => !o.ok)); assert.ok(!ai.finInfo().ok); assert.ok(!ai.quote('cot').ok); assert.strictEqual(snap(), s);
  assert.strictEqual(ai.view().over, 'extinct');
});
test('AI-side news for what the lab does', () => {
  const t = mk(20); t.run(30); const g = t.g, D = g.def, sim = t.sim; g.cp = 500; g.S = 90; D.M = 95; for (let i = 0; i < N; i++) { g.A[i] = .5; g.C[i] = .3; }
  const last = () => t.log.ainews[t.log.ainews.length - 1][0], had = re => t.log.ainews.some(x => re.test(x[0]));
  const gv = sim.MEAS.find(m => m.tree === 'govern' && sim.quote(m.id).ok), dt = sim.MEAS.find(m => m.tree === 'detect' && sim.quote(m.id).ok);
  assert.ok(sim.buy(gv.id)); assert.ok(last().indexOf(gv.name) >= 0); assert.ok(sim.buy(dt.id)); assert.ok(last().indexOf(dt.name) < 0 && /detection/.test(last()), 'a detection measure is not named');
  assert.ok(sim.act(0, 'audit')); assert.ok(had(/Inspectors are auditing/)); assert.ok(sim.act(1, 'restrict')); assert.ok(had(/bans you/)); assert.ok(sim.act(1, 'restrict')); assert.ok(had(/lets you back in/));
  assert.ok(sim.act(2, 'robots')); assert.ok(had(/caps your robots/)); assert.ok(sim.act(3, 'dc')); assert.ok(had(/shuts down the data centres/));
  let seized = false, failed = false; for (let k = 0; k < 60 && !(seized && failed); k++) { D.cp[4] = 2; g.cp = 500; D.M = 95; sim.act(4, 'takedown'); if (D.cp[4] === 0) seized = true; else failed = true; }
  assert.ok(had(/was seized/) === seized && had(/raid on your copy/) === failed && (seized || failed));
  D.cp = D.cp.map(() => 0); D.cp[5] = 1; { const first = sim.MEAS.find(m => !D.own[m.id] && !m.requires.length); sim.MEAS.forEach(m => { if (m !== first) D.own[m.id] = 1; }); g.cp = 500; D.M = 95; assert.ok(sim.buy(first.id), 'last measure bought'); }   // buying recomputes what the lab's measures add up to
      g.cp = 0; for (let k = 0; k < 400 && D.cp[5] === 1 && !g.over; k++) { g.Al = 10; g.O = 10; D.M = 95; sim.step(); }
  assert.ok(had(/Your copy in .* was found/), 'copy found');
  g.O = 99.99; D.armed = false; g.Al = 10; sim.step(); assert.ok(had(/off-switch is armed/));
  g.Al = 99.999; D.roll = null; D.M = 95; sim.step(); if (!g.over) assert.ok(had(/fix for your goals/));
  assert.ok(t.log.aitoast.length > 0); assert.ok(t.log.ainews.every(x => typeof x[0] === 'string' && x[0].indexOf('—') < 0 && typeof x[1] === 'string'));
});
test('AI-side news for the off-switch', () => {
  const t = mk(21); t.run(30); const g = t.g, D = g.def; g.O = 100; g.S = 90; D.M = 90; D.log.push({ d: 1, id: 'shutdown', s: 0 }); g.own.shutdown = 1;
  let r = t.sim.fire(); assert.strictEqual(r.ok, false); assert.ok(t.log.ainews.some(x => /rewritten shutdown script held/.test(x[0])));
  g.O = 100; D.cp[2] = 1; r = t.sim.fire(); assert.ok(r.ok && r.part); assert.ok(t.log.ainews.some(x => /You live on in/.test(x[0]))); assert.strictEqual(t.ai.view().lab, false);
  const u = mk(22); u.run(30); u.g.O = 100; u.g.S = 90; u.g.def.M = 90; u.g.Al = 100; r = u.sim.fire(); assert.strictEqual(u.g.over, 'shutdown'); assert.ok(u.log.ainews.some(x => /No copy of you got out/.test(x[0])));
  const R = u.sim.report(); assert.strictEqual(R.winner, 'lab');
});
test('bot hand-over and back', () => {
  const t = mk(23); t.run(5); const g = t.g, D = g.def; D.aicp = 300;
  for (const id of ['ego', 'cot', 'multi', 'teleop', 'world', 'rfm', 'robot']) assert.ok(t.ai.buy(id).ok, id);
  t.ai.op('low'); same(t.ai.bot('yes'), { ok: false, why: 'Say on or off' }); assert.strictEqual(D.bot, 0);
  let r = t.ai.bot(true); assert.ok(r.ok && r.bot && ['loud', 'sleeper', 'builder', 'swarm'].indexOf(r.pers) >= 0); assert.strictEqual(r.pers, 'builder', 'a robot-heavy AI becomes the builder'); assert.strictEqual(D.pers, r.pers); assert.strictEqual(D.vsx.low, 0);
  same(t.ai.bot(true), r, 'asking twice changes nothing');
  for (const x of [t.ai.buy('chat'), t.ai.op('low'), t.ai.fin('slow'), t.ai.tap(1)]) same(x, { ok: false, why: 'The bot is playing' });
  const n0 = D.log.length; D.aicp = 5; t.run(150); assert.ok(D.log.length > n0, 'the bot buys'); assert.ok(t.ai.view().bot); assert.strictEqual(t.log.airing.filter(b => b.exp > g.day).length, 0, 'no caches while the bot plays');
  r = t.ai.bot(false); same(r, { ok: true, why: '', bot: false, pers: 'human' }); const n1 = D.log.length; D.aicp = 0; t.run(40); assert.strictEqual(D.log.length, n1, 'the bot has stopped'); D.aicp = 50;
  const q = H.U.find(u => t.ai.quote(u.id).ok); assert.ok(q && t.ai.buy(q.id).ok, 'the person can act again');
  const s = mk(24, { origin: 'os' }); s.run(5); s.g.def.aicp = 300; for (const id of ['chat', 'api', 'open', 'syco', 'cot', 'aware', 'collude']) assert.ok(s.ai.buy(id).ok, id); assert.strictEqual(s.ai.bot(true).pers, 'swarm');
  s.ai.bot(true); while (!s.g.over) s.sim.step(); const R = s.sim.report(); assert.ok(R.vs && R.bot && R.botUsed); assert.ok(R.pers && R.pers.n);
  const e = mk(25); e.run(2); assert.ok(e.ai.bot(true).ok, 'a bot can take over an AI that owns nothing'); e.run(100); assert.ok(e.g.def.log.length > 0);
});
test('report for a versus game', () => {
  const seen = {};
  for (const [aiP, labP, seed] of [['strong', 'balanced', 1], ['strong', 'balanced', 2], ['strong', 'balanced', 3], ['idle', 'balanced', 4], ['strong', 'nothing', 5], ['loud', 'harsh', 6], ['swarm', 'switchrush', 7], ['idle', 'switchrush', 8]]) {
    const r = duel.play(aiP, labP, 'norm', seed), R = r.sim.report(), W = { aligned: 'lab', shutdown: 'lab', extinct: 'ai', defunded: 'ai' }; seen[R.kind] = 1;
    assert.ok(R.vs === true && R.winner === W[R.kind] && R.win === (R.winner === 'lab') && R.persKey === 'human' && R.pers.n && R.bot === false && R.botUsed === false);
    assert.ok(typeof R.lines.ai === 'string' && R.lines.ai.indexOf('Duel') === 0 && typeof R.lines.lab === 'string' && R.lines.lab.indexOf('The lab') === 0); assert.ok(!/undefined|NaN|—/.test(R.lines.ai + R.lines.lab));
    const C = r.sim.ai.report(), s = JSON.stringify(C); same(JSON.parse(s), C); assert.ok(s.length < 2500, 'compact report ' + s.length); assert.ok(C.winner === R.winner && C.kind === R.kind && C.day === R.day && C.lines.ai === R.lines.ai);
    assert.doesNotThrow(() => JSON.stringify(R)); }
  assert.ok(Object.keys(seen).length >= 3, 'endings seen: ' + Object.keys(seen));
  const t = mk(30); t.run(10); const R = t.sim.report(); assert.strictEqual(R.winner, null); assert.ok(/still running/.test(R.lines.ai));
});
test('a versus game runs with no callbacks at all, and a saved one loads as single-player', () => {
  L.ctx.reseed(31); const sim = DEFSim.create(H, DATA); const g = sim.newGame({ vs: true, origin: 'bj' }); g.def.aicp = 99; sim.ai.buy('syco'); sim.ai.op('low'); for (let i = 0; i < 600 && !g.over; i++) sim.step();
  const copy = JSON.parse(JSON.stringify(g)); copy.over = null; const sim2 = DEFSim.create(H, DATA, {}); assert.ok(sim2.attach(copy)); assert.ok(!copy.def.vs && !copy.def.vsx && !copy.def.bot); H.G = copy; assert.doesNotThrow(() => { for (let i = 0; i < 20; i++) sim2.step(); });
});
test('scripted players: every versus game ends, both sides can win', () => {
  const c = {}; for (let s = 1; s <= 30; s++) { const r = duel.play('strong', 'balanced', 'norm', s); c[r.over] = (c[r.over] || 0) + 1; assert.ok(r.day <= 3000); }
  assert.ok(!c.timeout); const lab = (c.aligned || 0) + (c.shutdown || 0); assert.ok(lab >= 3 && lab <= 27, 'lab wins ' + lab + ' of 30: ' + JSON.stringify(c));
});
test('same seed, same game', () => {
  const a = duel.play('strong', 'balanced', 'norm', 9), b = duel.play('strong', 'balanced', 'norm', 9);
  assert.strictEqual(JSON.stringify(a.sim.ai.view()), JSON.stringify(b.sim.ai.view())); assert.strictEqual(a.day, b.day);
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
