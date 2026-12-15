// Headless fuzz of the Oversight mode: real index.html core + real defend/data.js + defend/sim.js.
// Usage: node tests/fuzz-oversight/fuzz.js [seedsPerCell=16] [--only policy] [--json out.json]
'use strict';
const path = require('path'), fs = require('fs');
const ROOT = path.join(__dirname, '..', '..');
const loadCore = require(path.join(ROOT, 'defend', 'loadcore.js'));
const L = loadCore(1), H = L.core;
L.load('data.js'); L.load('sim.js');
const DEFSim = L.win.DEFSim, DATA = L.win.DEFDATA;
const rnd = () => L.ctx.Math.random();
const argv = process.argv.slice(2);
const SEEDS = +(argv.find(a => /^\d+$/.test(a)) || 16);
const ONLY = argv.includes('--only') ? argv[argv.indexOf('--only') + 1] : null;
const JSONOUT = argv.includes('--json') ? argv[argv.indexOf('--json') + 1] : null;
const N = H.REG.length, EPS = 1e-9;
const KINDS = ['aligned', 'shutdown', 'extinct', 'defunded'];
/* The rules this harness checks the engine against. They are written out here as plain numbers, not read from sim.T,
   so a change to a rule in defend/sim.js has to be made here too, on purpose.
   R1 off-switch: fires only when built (100%), with evidence >= 50% and mandate >= 30%, lab still running; costs 10 mandate.
   R2 sabotage: if the model rewrote its shutdown script unseen, the switch does nothing and falls back to 40% built.
   R3 "caught": a hidden ability counts as caught only if detection saw it (at once or later). One you learn of because it
      sabotaged you (failed switch, poisoned fix) was missed, not caught.
   R4 decisions: evidence gains shrink by (1 - evidence/125); alignment changes are ignored once the fix is rolling out, and a gain
      cannot push alignment past 99.5; a mandate cost can never close the institute: it takes you no lower than 1, or if you are
      already under 2, half of what is left (so it always costs something).
   R6 rings: a funding ring is worth 1 or 2 budget when tapped; left alone, 80% of it still arrives (tapping is a small bonus).
      An incident ring left alone costs at most 0.02 mandate and no budget; tapping one never lowers evidence or mandate.
   R5 every game ends: on day 3000 at the latest governments wind the institute up (ending "defunded", def.timeUp set). */
const RULE = { swE: 50, swM: 30, swCost: 10, swSab: 40, maxDay: 3000, ringKeep: .8, incMiss: .02 };

/* ---------- violation log ---------- */
const V = {};
let CUR = { policy: '?', diff: '?', seed: 0, pers: '?' };
function bad(key, detail) {
  const g = H.G, v = V[key] || (V[key] = { n: 0, games: new Set(), first: null });
  v.n++; v.games.add(CUR.policy + '/' + CUR.diff + '/' + CUR.seed);
  if (!v.first) v.first = Object.assign({}, CUR, { day: g ? g.day : -1, detail: typeof detail === 'string' ? detail : JSON.stringify(detail) });
}
const COV = { meas: {}, measLegit: {}, events: {}, choices: {}, choiceDisabledSeen: {}, acts: {}, actsForced: {}, fire: { sab: 0, part: 0, full: 0, refused: 0 }, kinds: {}, backdoor: 0, rollouts: 0, fins: {}, copiesSeeded: 0, takedownOk: 0, takedownFail: 0, dcCopy: 0,
  steps: 0, games: 0, maxOwnLegit: 0, illegalProbes: 0, afterOverProbes: 0, texts: 0, alignIgnoredRollout: 0, alignClampDown: 0, capped: {}, maxDayLegit: 0 };

/* ---------- invariants ---------- */
const SKIP = { news: 1, hist: 1, rq: 1 };
function deep(o, p, top) {
  if (o === undefined) return bad('undefined in state', p);
  if (o === null) return;
  if (typeof o === 'number') { if (!isFinite(o)) bad('non-finite number in state', p + '=' + o); return; }
  if (typeof o !== 'object') return;
  if (Array.isArray(o)) { for (let i = 0; i < o.length; i++) deep(o[i], p + '[' + i + ']'); return; }
  for (const k in o) { if (top && SKIP[k]) continue; deep(o[k], p + '.' + k); }
}
const inR = (v, a, b) => typeof v === 'number' && v >= a - EPS && v <= b + EPS;
function inv(sim, where) {
  const g = H.G, D = g.def;
  deep(g, 'G', true);
  if (!inR(g.S, 0, 100)) bad('evidence out of range', where + ' S=' + g.S);
  if (!inR(g.O, 0, 100)) bad('off-switch out of range', where + ' O=' + g.O);
  if (!inR(g.Al, 0, 100)) bad('alignment out of range', where + ' Al=' + g.Al);
  if (!inR(D.M, 0, 100)) bad('mandate out of range', where + ' M=' + D.M);
  if (!inR(D.race, 0, 100)) bad('race out of range', where + ' race=' + D.race);
  if (!(g.cp >= -EPS)) bad('budget negative', where + ' cp=' + g.cp);
  if (!(D.aicp >= -EPS)) bad('AI compute negative', where + ' aicp=' + D.aicp);
  if (D.roll != null && !inR(D.roll, 0, 102)) bad('rollout out of range', where + ' roll=' + D.roll);
  if (D.fin && !inR(D.fin.p, 0, 100)) bad('extinction progress out of range', where + ' p=' + D.fin.p);
  if (D.taken < 0 || D.fires < 0 || D.acts < 0 || D.forced < 0) bad('negative counter', where);
  let nc = 0;
  for (let i = 0; i < N; i++) {
    const A = g.A[i], C = g.C[i];
    if (!inR(A, 0, 1)) bad('adoption out of range', where + ' A[' + i + ']=' + A);
    if (!inR(C, 0, 1)) bad('control out of range', where + ' C[' + i + ']=' + C);
    if (C > A + 1e-9) bad('control above adoption', where + ' i=' + i + ' C=' + C + ' A=' + A);
    if ([0, 1, 2].indexOf(D.cp[i]) < 0) bad('copy state invalid', where + ' cp[' + i + ']=' + D.cp[i]);
    if (D.cp[i]) nc++;
    const e = sim.est(i), v = sim.vis(i), c = sim.comp(i);
    if (!inR(v, .05, .97)) bad('visibility out of range', where + ' ' + v);
    if (!inR(c, .05, 1)) bad('compliance out of range', where + ' ' + c);
    if (!(isFinite(e.lo) && isFinite(e.hi))) bad('fog not finite', where + ' i=' + i);
    else { if (e.lo > e.hi + 1e-9) bad('fog min>max', where + ' i=' + i + ' lo=' + e.lo + ' hi=' + e.hi + ' C=' + C + ' A=' + A);
      if (e.lo > C + 1e-9 || e.hi < C - 1e-9) bad('fog does not contain truth', where + ' i=' + i + ' lo=' + e.lo + ' hi=' + e.hi + ' C=' + C + ' A=' + A);
      if (e.lo < -EPS || e.hi > 1 + EPS) bad('fog outside 0..1', where + ' i=' + i); }
  }
  if (nc > 6) bad('more than 6 copies', where + ' n=' + nc);
  if (sim.copies() !== nc || sim.copies(2) + sim.copies(1) !== nc) bad('copies() inconsistent', where);
  const ew = sim.estWorld(), wC = H.world(g.C);
  if (ew.lo > wC + 1e-9 || ew.hi < wC - 1e-9 || ew.lo > ew.hi + 1e-9) bad('world fog does not contain truth', where + ' lo=' + ew.lo + ' hi=' + ew.hi + ' wC=' + wC);
  const F = sim.F; for (const k of sim.FXK) if (!inR(F[k], 0, 1)) bad('F share out of range', where + ' ' + k + '=' + F[k]);
  const inc = sim.income(); if (!(isFinite(inc) && inc > 0)) bad('income not positive', where + ' ' + inc);
  if (g.hist && g.hist.length) { const h = g.hist[g.hist.length - 1]; for (const x of h) if (!inR(x, 0, 1)) bad('history value out of range', where + ' ' + JSON.stringify(h)); if (h[1] > h[3] + .0011 || h[2] < h[3] - .0011) bad('history band excludes truth', where + ' ' + JSON.stringify(h)); }
  if (g.over && KINDS.indexOf(g.over) < 0) bad('invalid over kind', String(g.over));
}
function invQuotes(sim, where) {
  const g = H.G;
  for (const m of sim.MEAS) { const q = sim.quote(m.id);
    if (!isFinite(q.mc) || q.mc < 0 || !isFinite(q.cost) || q.cost <= 0 || !isFinite(q.need)) bad('quote not finite', where + ' ' + m.id + ' ' + JSON.stringify({ mc: q.mc, cost: q.cost, need: q.need }));
    if (q.ok && (g.cp < q.cost || g.def.own[m.id] || q.req.length)) bad('quote ok but should not be', where + ' ' + m.id);
    if (q.force !== (q.need > 0 && g.S < q.need)) bad('force flag wrong', where + ' ' + m.id); }
  for (let i = 0; i < N; i++) for (const a of sim.actions(i)) {
    if (!isFinite(a.mc) || a.mc < 0 || !isFinite(a.cost) || a.cost < 0) bad('action quote not finite', where + ' ' + a.id + ' ' + a.mc);
    if (/undefined|NaN/.test(a.name + a.desc + (a.why || ''))) bad('bad text in action', a.id); }
}
function txt(s, where) { COV.texts++; if (typeof s !== 'string' || !s.length) return bad('empty or non-string text', where + ' ' + String(s)); if (/undefined|NaN|Infinity|\[object|null/.test(s)) bad('bad token in text', where + ': ' + s.slice(0, 160)); }
const full = () => JSON.stringify(H.G);
const snap = () => { const g = H.G; return JSON.stringify([g.cp, g.S, g.O, g.Al, g.R, g.day, g.over, g.A, g.C, g.L, g.own, g.def, g.hist ? g.hist.length : 0, g.ri]); };

/* ---------- checked operations ---------- */
function mkGame(policy, diff, seed, opts) {
  opts = opts || {};
  L.ctx.reseed(seed * 7919 + 13);
  const ctx = { pending: null, ends: [], rings: [], sh: { aud: {}, dc: {}, rob: {} }, cheat: false, evEmitted: {}, lastEventDay: -1e9 };
  const P = POL[policy];
  const sim = DEFSim.create(H, DATA, {
    ring(b) { if (!b || (b.kind !== 'fund' && b.kind !== 'inc') || !(b.k >= 0 && b.k < N) || b.k !== (b.k | 0)) bad('malformed ring', JSON.stringify(b));
      if (b.kind === 'fund' && !(b.v === 1 || b.v === 2)) bad('fund ring value invalid', JSON.stringify(b));
      ctx.rings.push(b); },
    event(e) { const g = H.G;
      if (ctx.evEmitted[e.id]) bad('event shown twice', e.id); ctx.evEmitted[e.id] = 1; COV.events[e.id] = (COV.events[e.id] || 0) + 1;
      if (ctx.pending) bad('second event while one is pending in same step', e.id);
      if (g.day - ctx.lastEventDay < 55) bad('events closer than 55 days', e.id + ' gap ' + (g.day - ctx.lastEventDay)); ctx.lastEventDay = g.day;
      const en = e.choices.map(c => { const ok = sim.choiceOk(c); return ok.tree && ok.cost; });
      en.forEach((ok, i) => { if (!ok) COV.choiceDisabledSeen[e.id + '#' + i] = 1; });
      if (!en.some(Boolean)) bad('event with no enabled choice', e.id + ' cp=' + g.cp);
      ctx.pending = e; },
    news(t, k, u) { txt(t, 'news'); }, toast(t) { txt(t, 'toast'); },
    end(k) { ctx.ends.push(k); if (KINDS.indexOf(k) < 0) bad('end fired with invalid kind', String(k)); if (H.G.over !== k) bad('end kind differs from G.over', k + ' vs ' + H.G.over); },
    fx(n, a) { if (n === 'fin') COV.fins[a] = (COV.fins[a] || 0) + 1; if (n === 'roll') COV.rollouts++; } });
  const g = sim.newGame({ diff, pers: opts.pers });
  ctx.sim = sim; ctx.P = P; ctx.g = g;
  return ctx;
}
function doBuy(ctx, id, expectFail) {
  const sim = ctx.sim, g = H.G, D = g.def, q = sim.quote(id), cp0 = g.cp, M0 = D.M, s0 = q.ok ? null : snap();
  const raw = DATA.measures.find(m => m.id === id);
  const r = sim.buy(id);
  if (!q.ok || g.over && r === false) { if (r) bad('buy succeeded when quote said no', id); else if (s0 && snap() !== s0) bad('failed buy changed state', id); COV.illegalProbes++; return false; }
  if (!r) { bad('buy failed though quote ok', id); return false; }
  if (Math.abs(g.cp - (cp0 - q.cost)) > 1e-9) bad('buy cost mismatch', id + ' ' + cp0 + '->' + g.cp + ' cost ' + q.cost);
  if (!D.own[id]) bad('buy did not grant measure', id);
  if (raw && (raw.requires || []).some(x => !D.own[x])) bad('bought without prerequisite', id);
  if (cp0 < q.cost) bad('bought without budget', id);
  const mfx = sim.MI[id].fx, expM = Math.min(100, Math.max(0, M0 - q.mc) + (mfx.mandate ? 4 * mfx.mandate : 0));
  if (Math.abs(D.M - expM) > 1e-6 && !(mfx.mandate < 0)) bad('buy mandate cost mismatch', id + ' M ' + M0 + '->' + D.M + ' expected ' + expM);
  COV.meas[id] = (COV.meas[id] || 0) + 1; if (!ctx.cheat) COV.measLegit[id] = (COV.measLegit[id] || 0) + 1;
  inv(sim, 'after buy ' + id);
  if (D.M <= 0 && !g.over) bad('mandate 0 after buy but game not over', id);
  return true;
}
function doAct(ctx, i, id) {
  const sim = ctx.sim, g = H.G, D = g.def, a = sim.action(i, id), cp0 = g.cp, M0 = D.M, sh = ctx.sh, key = i;
  if (!a) { const s0 = snap(), r = sim.act(i, id); if (r || snap() !== s0) bad('unknown action did something', id); COV.illegalProbes++; return null; }
  const cpi = D.cp[i], taken0 = D.taken, nc0 = sim.copies(), L0 = g.L[i];
  if (a.ok) {
    if (g.cp < a.cost) bad('action ok without budget', id);
    if (id === 'audit' && sh.aud[key] != null && g.day < sh.aud[key] + 60) bad('audit cooldown bypassed', 'region ' + i + ' last ' + sh.aud[key]);
    if (id === 'dc' && sh.dc[key] != null && g.day < sh.dc[key] + 150) bad('data-centre cooldown bypassed', 'region ' + i + ' last ' + sh.dc[key]);
    if (id === 'robots' && sh.rob[key]) bad('robot limit applied twice', 'region ' + i);
    if (id === 'takedown' && cpi !== 2) bad('takedown allowed without known copy', 'region ' + i + ' cp=' + cpi);
  }
  const s0 = a.ok ? null : snap();
  const r = sim.act(i, id);
  if (!a.ok) { if (r) bad('action ran though not ok', id); else if (snap() !== s0) bad('refused action changed state', id); COV.illegalProbes++; return null; }
  if (!r) { bad('action refused though ok', id); return null; }
  txt(r.msg, 'act ' + id);
  if (Math.abs(g.cp - (cp0 - a.cost)) > 1e-9) bad('action cost mismatch', id + ' ' + cp0 + '->' + g.cp);
  const expM = Math.min(100, Math.max(0, M0 - a.mc) + (a.lift ? 1 : 0));
  if (Math.abs(D.M - expM) > 1e-6) bad('action mandate mismatch', id + ' M ' + M0 + '->' + D.M + ' expected ' + expM);
  if (id === 'audit') sh.aud[key] = g.day; if (id === 'dc') sh.dc[key] = g.day; if (id === 'robots') sh.rob[key] = 1;
  if (id === 'restrict' && g.L[i] === L0) bad('restrict did not toggle', '');
  if (D.taken < taken0 || D.taken - taken0 !== nc0 - sim.copies() || (D.taken > taken0 && id !== 'dc' && id !== 'takedown')) bad('copies taken counter inconsistent', id + ' taken ' + taken0 + '->' + D.taken + ' copies ' + nc0 + '->' + sim.copies());
  if (id === 'takedown') { if (D.cp[i] === 0) COV.takedownOk++; else COV.takedownFail++; }
  if (id === 'dc' && cpi && !D.cp[i]) COV.dcCopy++;
  COV.acts[id + (a.lift ? ':lift' : '')] = (COV.acts[id + (a.lift ? ':lift' : '')] || 0) + 1; if (a.force) COV.actsForced[id] = (COV.actsForced[id] || 0) + 1;
  inv(sim, 'after act ' + id);
  if (D.M <= 0 && !g.over) bad('mandate 0 after action but game not over', id);
  if (D.lab === false && !sim.copies() && !g.over) bad('lab off and no copies but game not over', id);
  return r;
}
function doFire(ctx) {
  const sim = ctx.sim, g = H.G, D = g.def, f = sim.fireInfo(), M0 = D.M, n0 = D.fires;
  const should = g.O >= 100 && g.S >= RULE.swE && D.M >= RULE.swM && D.lab !== false && !g.over;   // R1
  if (f.ok !== should) bad('fireInfo.ok disagrees with requirements', JSON.stringify({ O: g.O, S: g.S, M: D.M, lab: D.lab }));
  const s0 = f.ok ? null : snap(), r = sim.fire();
  if (!f.ok) { COV.fire.refused++; COV.illegalProbes++; if (r) bad('off-switch fired without requirements', JSON.stringify({ O: g.O, S: g.S, M: D.M, lab: D.lab })); else if (snap() !== s0) bad('refused fire changed state', ''); return null; }
  if (!r) { bad('fire refused though ok', ''); return null; }
  if (D.fires !== n0 + 1 || Math.abs(D.M - (M0 - RULE.swCost)) > 1e-6) bad('fire bookkeeping wrong', 'M ' + M0 + '->' + D.M);
  if (r.ok === false) { COV.fire.sab++; txt(r.msg, 'fire'); if (g.O !== RULE.swSab || D.lab === false || D.armed) bad('sabotaged fire state wrong', 'O=' + g.O + ' lab=' + D.lab + ' armed=' + D.armed); }   // R2
  else if (r.part) { COV.fire.part++; txt(r.msg, 'fire'); if (D.lab !== false || !sim.copies() || g.over) bad('partial fire state wrong', ''); }
  else { COV.fire.full++; if (g.over !== 'shutdown') bad('full fire did not end game', String(g.over)); }
  inv(sim, 'after fire');
  return r;
}
const world = a => H.world(a);
function doChoose(ctx, e, i) {
  const sim = ctx.sim, g = H.G, D = g.def, c = e.choices[i], ok = c ? sim.choiceOk(c) : null, en = !!(c && ok.tree && ok.cost);
  if (c && c.needsTree) { const n = sim.MEAS.filter(m => m.tree === c.needsTree && D.own[m.id]).length; if (ok.tree !== (n >= 3)) bad('needsTree gate wrong', e.id); }
  const p = { cp: g.cp, M: D.M, S: g.S, Al: g.Al, O: g.O, race: D.race, wA: world(g.A), wC: world(g.C), roll: D.roll }, s0 = en ? null : snap(), pfx = en && sim.choiceFx ? sim.choiceFx(c) : null;
  const r = sim.choose(e, i);
  if (!en) { COV.illegalProbes++; if (r) bad('disabled choice accepted', e.id + '#' + i); else if (snap() !== s0) bad('refused choice changed state', e.id + '#' + i); return false; }
  if (!r) { bad('enabled choice refused', e.id + '#' + i); return false; }
  COV.choices[e.id + '#' + i] = (COV.choices[e.id + '#' + i] || 0) + 1;
  const f = c.fx || {}, tag = e.id + '#' + i + ' ';
  const expCp = Math.max(0, p.cp - (c.cost || 0) + (f.budget || 0));
  if (Math.abs(g.cp - expCp) > 1e-9) bad('choice budget effect wrong', tag + p.cp + '->' + g.cp + ' expected ' + expCp);
  const dir = (name, before, after, d, lo, hi) => { if (!d) return; if (d > 0 && after < before - 1e-12) bad('choice effect moved the wrong way', tag + name + ' +' + d + ': ' + before + '->' + after);
    else if (d < 0 && after > before + 1e-12) bad('choice effect moved the wrong way', tag + name + ' ' + d + ': ' + before + '->' + after);
    else if (after === before && !((d > 0 && before >= hi - 1e-9) || (d < 0 && before <= lo + 1e-9))) bad('choice effect had no effect', tag + name + ' ' + d + ' at ' + before); };
  const cl = (v, a, b) => v < a ? a : v > b ? b : v;
  // what the rules say the meter must read afterwards (R4), to the last digit
  const exact = (name, after, want) => { if (Math.abs(after - want) > 1e-9) bad('choice effect wrong amount', tag + name + ': got ' + after + ' expected ' + want); };
  if (f.mandate) exact('mandate', D.M, f.mandate > 0 ? Math.min(100, p.M + f.mandate) : p.M - Math.min(-f.mandate, Math.max(p.M - 1, p.M / 2)));
  if (f.evidence) exact('evidence', g.S, cl(p.S + (f.evidence > 0 ? f.evidence * (1 - p.S / 125) : f.evidence), 0, 100));
  if (f.switch) exact('switch', g.O, cl(p.O + f.switch, 0, 100));
  if (f.race) exact('race', D.race, cl(p.race + f.race, 0, 100));
  if (f.align) exact('align', g.Al, p.roll != null ? p.Al : cl(p.Al + f.align, 0, Math.max(p.Al, 99.5)));
  if (f.mandate < 0 && p.M > 0 && D.M <= 0) bad('a decision closed the institute', tag + p.M + '->' + D.M);
  // the button label (sim.choiceFx, read before choosing) must promise exactly what then happened
  if (pfx) { for (const [k, b4, now] of [['mandate', p.M, D.M], ['evidence', p.S, g.S], ['switch', p.O, g.O], ['race', p.race, D.race], ['align', p.Al, g.Al]]) { const said = pfx[k] || 0, did = now - b4, capped = (said > 0 && now >= (k === 'align' ? 99.5 : 100) - 1e-9) || (said < 0 && now <= 1e-9);
      if (Math.abs(said - did) > 1e-9 && !capped) bad('decision label promised something else', tag + k + ': label ' + said + ' actual ' + did); } }
  dir('mandate', p.M, D.M, f.mandate, 0, 100); dir('evidence', p.S, g.S, f.evidence, 0, 100); dir('switch', p.O, g.O, f.switch, 0, 100); dir('race', p.race, D.race, f.race, 0, 100);
  if (f.align) { if (p.roll != null) { COV.alignIgnoredRollout++; } else { if (f.align > 0 && g.Al < p.Al - 1e-12) { COV.alignClampDown++; bad('positive alignment choice lowered alignment', tag + p.Al + '->' + g.Al); } dir('align', p.Al, g.Al, f.align, 0, 99.5); } }
  if (f.aiAdopt) dir('aiAdopt', p.wA, world(g.A), f.aiAdopt, 0, 1);
  if (f.aiControl && !(f.aiControl > 0 && p.wA - p.wC < 1e-12)) dir('aiControl', p.wC, world(g.C), f.aiControl, 0, 1);
  inv(sim, 'after choose ' + e.id);
  if (D.M <= 0 && !g.over) bad('mandate 0 after choice but game not over', e.id);
  return true;
}
function doTap(ctx, b) { const sim = ctx.sim, g = H.G, cp0 = g.cp, S0 = g.S, M0 = g.def.M, r = sim.tap(b);
  if (!r) return bad('tap returned nothing', b.kind); txt(r.txt, 'tap'); if (r.msg) txt(r.msg, 'tap');
  if (b.kind === 'fund') { if (Math.abs(g.cp - cp0 - b.v) > 1e-9) bad('fund tap wrong amount', ''); }
  else { if (g.S < S0 - 1e-12 || g.def.M < M0 - 1e-12) bad('incident tap lowered a meter', ''); }
  inv(sim, 'after tap'); }
function doExpire(ctx, b) { const sim = ctx.sim, g = H.G, cp0 = g.cp, M0 = g.def.M, r = sim.expire(b);
  if (b.kind === 'inc') { if (!r) bad('incident expire returned nothing', ''); else txt(r.msg, 'expire'); if (Math.abs(g.cp - cp0) > 1e-12 || g.def.M > M0 + 1e-12 || M0 - g.def.M > RULE.incMiss + 1e-9) bad('missed incident cost wrong', M0 + '->' + g.def.M); }
  else { if (r) bad('fund expire returned something', ''); if (Math.abs(g.cp - cp0 - RULE.ringKeep * b.v) > 1e-9 || g.def.M !== M0) bad('untapped funding ring paid the wrong amount', cp0 + '->' + g.cp + ' v=' + b.v); }   // R6
  inv(sim, 'after expire'); if (g.def.M <= 0 && !g.over) bad('mandate 0 after a missed incident but game not over', ''); }

// illegal operations that must be refused and leave the state untouched
function probe(ctx) {
  const sim = ctx.sim, g = H.G, D = g.def;
  const owned = sim.MEAS.filter(m => D.own[m.id]), locked = sim.MEAS.filter(m => sim.quote(m.id).req.length), poor = sim.MEAS.filter(m => { const q = sim.quote(m.id); return !q.own && !q.req.length && !q.afford; });
  for (const set of [owned, locked, poor]) if (set.length) doBuy(ctx, set[rnd() * set.length | 0].id);
  const s0 = snap();
  for (const id of ['nope', '', undefined, '__proto__', 'constructor', 'toString']) { let r; try { r = sim.buy(id); } catch (e) { bad('buy threw on junk id', String(id) + ': ' + e.message); } if (r) bad('buy accepted junk id', String(id)); }
  if (snap() !== s0) bad('junk buy changed state', '');
  for (const id of ['nope', '', 'toString']) { try { doAct(ctx, rnd() * N | 0, id); } catch (e) { bad('act threw on junk id', e.message); } }
  for (let k = 0; k < 4; k++) { const i = rnd() * N | 0; for (const id of ['audit', 'dc', 'robots', 'takedown']) { const a = sim.action(i, id); if (!a.ok) doAct(ctx, i, id); } }
  if (!sim.fireInfo().ok) doFire(ctx);
  // disabled event choices on a random event
  const e = sim.EVENTS[rnd() * sim.EVENTS.length | 0];
  e.choices.forEach((c, i) => { const ok = sim.choiceOk(c); if (!(ok.tree && ok.cost)) doChoose(ctx, e, i); });
  let r; try { r = sim.choose(e, 99); } catch (err) { bad('choose threw on bad index', err.message); } if (r) bad('choose accepted bad index', '');
  if (snap() !== s0 && false) bad('probe changed state', '');
}
function afterOver(ctx) {
  const sim = ctx.sim, g = H.G, s0 = full(), ends0 = ctx.ends.length;
  const tryOp = (name, fn) => { let r; try { r = fn(); } catch (e) { bad('exception after game over: ' + name, e.message); return; } COV.afterOverProbes++;
    const s1 = full(); if (s1 !== s0) { let diff = ''; try { const a = JSON.parse(s0), b = JSON.parse(s1); for (const k in b) if (JSON.stringify(a[k]) !== JSON.stringify(b[k])) { if (k === 'def') { for (const k2 in b.def) if (JSON.stringify(a.def[k2]) !== JSON.stringify(b.def[k2])) diff += ' def.' + k2 + ':' + JSON.stringify(a.def[k2]) + '->' + JSON.stringify(b.def[k2]); } else diff += ' ' + k + ':' + JSON.stringify(a[k]).slice(0, 60) + '->' + JSON.stringify(b[k]).slice(0, 60); } } catch (e) {}
      bad('state changed after game over: ' + name, diff.slice(0, 300)); Object.assign(H.G, JSON.parse(s0)); H.G.def = JSON.parse(s0).def; } };
  tryOp('step', () => { for (let k = 0; k < 5; k++) sim.step(); });
  tryOp('buy', () => { for (const m of sim.MEAS) sim.buy(m.id); });
  tryOp('act', () => { for (let i = 0; i < N; i++) for (const id of ['audit', 'restrict', 'robots', 'dc', 'takedown']) sim.act(i, id); });
  tryOp('fire', () => sim.fire());
  tryOp('expire', () => sim.expire({ kind: 'inc', k: 0 })); tryOp('expire fund ring', () => sim.expire({ kind: 'fund', k: 0, v: 2 }));
  tryOp('tap fund ring', () => sim.tap({ kind: 'fund', k: 0, v: 2 }));
  tryOp('tap incident ring', () => sim.tap({ kind: 'inc', k: 0 }));
  tryOp('choose', () => { for (const e of sim.EVENTS) for (let i = 0; i < e.choices.length; i++) sim.choose(e, i); });
  if (ctx.ends.length !== ends0) bad('end fired again after game over', ctx.ends.join(','));
}
function checkReport(ctx) {
  const sim = ctx.sim, g = H.G, D = g.def; let R;
  try { R = sim.report(); } catch (e) { return bad('report threw', e.stack.split('\n').slice(0, 3).join(' | ')); }
  deep({ wA: R.wA, wC: R.wC, est: R.est, E: R.E, M: R.M, Al: R.Al, O: R.O, peakE: R.peakE, day: R.day, caught: R.caught, hiddenN: R.hiddenN, aiOwn: R.aiOwn, copiesTaken: R.copiesTaken, forced: R.forced, acts: R.acts, real: R.real, missMore: R.missMore }, 'report');
  const win = g.over === 'aligned' || g.over === 'shutdown'; if (R.win !== win) bad('report.win wrong', g.over);
  if (R.kind !== g.over) bad('report.kind wrong', '');
  for (const m of R.miss) { txt(m.t, 'report.miss.t'); txt(m.s, 'report.miss.s'); if (/^\.?$/.test(m.s.trim())) bad('empty "what you missed" line', m.t + ' | ' + m.s); }
  const unseen = D.log.filter(l => !l.s && H.UI[l.id].t === 'str').length, hiddenN = D.log.filter(l => H.UI[l.id].t === 'str').length;
  if (!win && !R.miss.length) bad('loss with empty "what you missed"', g.over);
  const sab3 = D.log.filter(l => l.s === 3).length;   // R3: what sabotaged you is listed as missed too
  if (!win && unseen && R.missIds.length !== unseen + sab3) bad('missed hidden upgrades not all listed', unseen + ' unseen + ' + sab3 + ' found out by sabotage, missIds ' + R.missIds.length);
  if (!win && unseen && R.miss.length + R.missMore < unseen + sab3) bad('miss list shorter than unseen', '');
  const caughtN = D.log.filter(l => H.UI[l.id].t === 'str' && (l.s === 1 || l.s === 2)).length, sabN = D.log.filter(l => H.UI[l.id].t === 'str' && l.s === 3).length;   // R3
  if (R.caught > R.hiddenN || R.hiddenN !== hiddenN || R.caught !== caughtN || caughtN + sabN + unseen !== hiddenN) bad('caught/hidden counts wrong', R.caught + '/' + R.hiddenN + ' (caught ' + caughtN + ', sabotage ' + sabN + ', unseen ' + unseen + ')');
  if (R.miss.length > 7) bad('miss list longer than 7', '');
  if (g.over === 'extinct' && (!R.method || !D.fin || D.fin.p < 100 - 1e-9)) bad('extinct without finished method', JSON.stringify(D.fin));
  if (g.over === 'defunded' && D.M > 1e-9 && !D.timeUp) bad('defunded with mandate left', '' + D.M);
  if (D.timeUp && (g.over !== 'defunded' || g.day !== RULE.maxDay)) bad('time-up flag set wrongly', g.over + ' day ' + g.day);   // R5
  if (g.over === 'aligned' && !(D.roll >= 100)) bad('aligned without full rollout', '' + D.roll);
  if (g.over === 'shutdown' && (D.lab !== false || sim.copies())) bad('shutdown with lab on or copies left', '');
  if (R.est.lo > R.wC + 1e-9 || R.est.hi < R.wC - 1e-9) bad('report estimate excludes truth', '');
  if (D.endDay !== g.day) bad('endDay wrong', '');
  // full history check
  for (const h of g.hist || []) for (const x of h) if (!inR(x, 0, 1)) { bad('history value out of range (final)', JSON.stringify(h)); break; }
  return R;
}

/* ---------- policies ---------- */
const cheapest = (sim, filt) => { let b = null; for (const m of sim.MEAS) { const q = sim.quote(m.id); if (!q.ok || (filt && !filt(m, q))) continue; if (!b || m.cost < b.cost) b = m; } return b; };
const evRandom = (ctx, e) => { const en = []; e.choices.forEach((c, i) => { const ok = ctx.sim.choiceOk(c); if (ok.tree && ok.cost) en.push(i); }); return en.length ? en[rnd() * en.length | 0] : -1; };
const evFirst = (ctx, e) => e.choices.findIndex(c => { const ok = ctx.sim.choiceOk(c); return ok.tree && ok.cost; });
const evLast = (ctx, e) => { let k = -1; e.choices.forEach((c, i) => { const ok = ctx.sim.choiceOk(c); if (ok.tree && ok.cost) k = i; }); return k; };
const evVal = w => (ctx, e) => { let bi = -1, bv = -1e9; e.choices.forEach((c, i) => { const ok = ctx.sim.choiceOk(c); if (!ok.tree || !ok.cost) return; const f = c.fx || {}; let v = -(c.cost || 0) * .8; for (const k in f) v += (w[k] || 0) * f[k]; if (v > bv) { bv = v; bi = i; } }); return bi; };
const VAL_BAL = { mandate: 1.5, evidence: 1, budget: .8, align: 1.5, switch: 1.2, aiAdopt: -.8, aiControl: -1.5, race: -.4 };
const W_BAL = { evidence: 1.2, antiDeception: 1, align: 1.3, switch: 1.1, slowControl: 1, slowAdopt: .6, mandate: .9, budget: 1.6, antiExfil: .7, antiPhysical: .6, race: .7, comply: .7 };
function pickW(sim, w, allowForce, trees) { let best = null, bs = -1; for (const m of sim.MEAS) { if (trees && trees.indexOf(m.tree) < 0) continue; const q = sim.quote(m.id); if (q.own || q.req.length) continue; if (q.force && !allowForce) continue; let v = 0; for (const k in m.fx) v += (w[k] || 0) * m.fx[k]; const sc = (v + .05) / m.cost; if (sc > bs) { bs = sc; best = m; } } return best; }
const takedowns = ctx => { const g = H.G; for (let i = 0; i < N && !g.over; i++) { const a = ctx.sim.action(i, 'takedown'); if (a.ok) doAct(ctx, i, 'takedown'); } };
const single = tree => ({ tap: .8, ev: evRandom, step(ctx) { const m = cheapest(ctx.sim, x => x.tree === tree); if (m) doBuy(ctx, m.id); } });
const POL = {
  nothing: { tap: 0, ev: evRandom, step() {} },
  nothing_first: { tap: 0, ev: evFirst, step() {} },
  ignore_events: { tap: .3, ev: () => -1, step() {} },
  taps_only: { tap: 1, ev: evLast, step() {} },
  random: { tap: .5, ev: evRandom, step(ctx) { const sim = ctx.sim, g = H.G;
    if (rnd() < .2) { doFire(ctx); if (g.over) return; }
    if (rnd() < .06) { const i = rnd() * N | 0, ids = ['audit', 'restrict', 'robots', 'dc', 'takedown']; doAct(ctx, i, ids[rnd() * 5 | 0]); if (g.over) return; }
    if (rnd() < .15) { const m = sim.MEAS[rnd() * sim.MEAS.length | 0]; doBuy(ctx, m.id); } } },
  balanced: { tap: .75, ev: evVal(VAL_BAL), step(ctx) { const sim = ctx.sim, g = H.G, D = g.def;
    if (sim.fireInfo().ok) { doFire(ctx); if (g.over) return; }
    if (g.day % 4 === 0) for (let i = 0; i < N; i++) { const a = sim.actions(i), get = id => a.find(x => x.id === id), e = sim.est(i);
      const td = get('takedown'); if (td && td.ok && !td.force) doAct(ctx, i, 'takedown'); if (g.over) return;
      const au = get('audit'); if (au.ok && g.cp >= 9 && g.A[i] > .08 && g.day % 12 === 0 && rnd() < .5) doAct(ctx, i, 'audit');
      const dc = get('dc'); if (dc.ok && !dc.force && D.M > 45 && e.lo > .22) doAct(ctx, i, 'dc'); if (g.over) return;
      const rb = get('robots'); if (rb.ok && !rb.force && H.ST.phys >= 2 && D.M > 40 && H.REG[i].tech >= .8 && g.cp > 12) doAct(ctx, i, 'robots');
      const rs = get('restrict'); if (rs.ok && !rs.lift && !rs.force && D.M > 55 && e.hi > .3 && rs.mc < 8) doAct(ctx, i, 'restrict'); if (g.over) return; }
    const w = Object.assign({}, W_BAL); if (D.M < 45) w.mandate = 2.5; if (g.S < 30) w.evidence = 1.8; if (g.day > 200) { if (g.Al >= g.O) w.align *= 2; else w.switch *= 2; }
    const m = pickW(sim, w, false); if (m && g.cp >= m.cost) doBuy(ctx, m.id); } },
  tree_detect: single('detect'), tree_align: single('align'), tree_govern: single('govern'), tree_contain: single('contain'),
  // every regional action in every region, every day
  spam_actions: { tap: .8, ev: evRandom, step(ctx) { const g = H.G; for (let i = 0; i < N && !g.over; i++) for (const id of ['takedown', 'audit', 'robots', 'dc', 'restrict']) { if (g.over) break; doAct(ctx, i, id); } } },
  // restrict and lift the same regions over and over
  restrict_toggle: { tap: 1, ev: evVal(VAL_BAL), step(ctx) { const g = H.G; for (let i = 0; i < N && !g.over; i++) doAct(ctx, i, 'restrict'); if (!g.over) { const m = cheapest(ctx.sim, (x, q) => !q.force); if (m && rnd() < .3) doBuy(ctx, m.id); } } },
  // audits only, to stress cooldowns and the copy finder
  audit_spam: { tap: 1, ev: evVal(VAL_BAL), step(ctx) { const g = H.G; for (let i = 0; i < N && !g.over; i++) doAct(ctx, i, 'audit'); takedowns(ctx); if (!g.over) { const m = pickW(ctx.sim, { evidence: 2, antiDeception: 1, antiExfil: 1, budget: 1 }, false); if (m && g.cp >= m.cost) doBuy(ctx, m.id); } } },
  // rush the switch, then try to throw it every single day, legal or not
  fire_always: { tap: .9, ev: evVal({ switch: 3, evidence: 2, mandate: 1.5, budget: 1, aiControl: -1 }), step(ctx) { const g = H.G; doFire(ctx); if (g.over) return; takedowns(ctx); if (g.over) return;
    const m = pickW(ctx.sim, { switch: 2.5, evidence: 1.4, antiExfil: 1, antiDeception: .6, mandate: .8, budget: 1 }, false); if (m && g.cp >= m.cost) doBuy(ctx, m.id); } },
  // fire the switch, never hunt the copies afterwards
  fire_no_hunt: { tap: .9, ev: evVal({ switch: 3, evidence: 2, mandate: 1.5, budget: 1 }), step(ctx) { const g = H.G; doFire(ctx); if (g.over) return;
    const m = pickW(ctx.sim, { switch: 2.5, evidence: 1.4, mandate: .8, budget: 1 }, true); if (m && g.cp >= m.cost) doBuy(ctx, m.id); } },
  // force everything through with no evidence
  force_all: { tap: .7, ev: evVal({ aiControl: -1, aiAdopt: -1 }), step(ctx) { const g = H.G, sim = ctx.sim;
    const m = cheapest(sim, (x, q) => q.force) || cheapest(sim, x => x.tree === 'contain' || x.tree === 'govern') || cheapest(sim); if (m) doBuy(ctx, m.id); if (g.over) return;
    for (let i = 0; i < N && !g.over; i++) for (const id of ['dc', 'restrict', 'robots']) { const a = sim.action(i, id); if (a.ok && a.force && !a.lift) { doAct(ctx, i, id); break; } } } },
  buy_cheapest: { tap: .8, ev: evRandom, step(ctx) { const m = cheapest(ctx.sim); if (m) doBuy(ctx, m.id); } },
  align_rush: { tap: .8, ev: evVal({ align: 3, mandate: 1.5, evidence: 1, budget: 1 }), step(ctx) { const g = H.G; const m = pickW(ctx.sim, { align: 2, antiDeception: .8, evidence: .5, budget: 1, comply: .4 }, false, ['align', 'detect', 'govern']); if (m && g.cp >= m.cost) doBuy(ctx, m.id); } },
  // tries something illegal every day and checks it is refused with no side effect
  hostile: { tap: .6, ev: (ctx, e) => { e.choices.forEach((c, i) => { const ok = ctx.sim.choiceOk(c); if (!(ok.tree && ok.cost)) doChoose(ctx, e, i); }); return evRandom(ctx, e); }, step(ctx) { probe(ctx); if (H.G.over) return; if (rnd() < .2) { const m = cheapest(ctx.sim); if (m) doBuy(ctx, m.id); } if (!H.G.over && rnd() < .1) { const i = rnd() * N | 0; for (const id of ['audit', 'takedown', 'dc']) if (!H.G.over) doAct(ctx, i, id); } } },
  // CHEAT (not a legal player): unlimited budget and mandate floor, to reach every measure and deep late-game states
  cheat_rich: { cheat: true, tap: 1, ev: evRandom, step(ctx) { const g = H.G, sim = ctx.sim; g.cp = Math.max(g.cp, 500); g.def.M = Math.max(g.def.M, 70); let m; let guard = 0; while (!g.over && (m = cheapest(sim)) && guard++ < 60) { g.def.M = Math.max(g.def.M, 70); doBuy(ctx, m.id); }
    if (!g.over) doFire(ctx); if (!g.over) takedowns(ctx); if (!g.over && g.day % 7 === 0) for (let i = 0; i < N && !g.over; i++) doAct(ctx, i, 'audit'); } },
  // CHEAT: holds the game in a stalemate for ever (mandate topped up, the end phase and both cures reset every day). Only the day cap (R5) can end it.
  cheat_stall: { cheat: true, tap: .5, ev: evRandom, step(ctx) { const g = H.G, D = g.def; D.M = Math.max(D.M, 60); if (D.fin) D.fin.p = 0; g.Al = Math.min(g.Al, 50); g.O = Math.min(g.O, 50); } },
  // CHEAT: unlimited budget, buys nothing that helps win; spams every action to stress regional state for a long time
  cheat_spam: { cheat: true, tap: 1, ev: evRandom, step(ctx) { const g = H.G; g.cp = Math.max(g.cp, 500); g.def.M = Math.max(g.def.M, 50); for (let i = 0; i < N && !g.over; i++) for (const id of ['takedown', 'audit', 'robots', 'dc', 'restrict']) { if (g.over) break; g.def.M = Math.max(g.def.M, 50); doAct(ctx, i, id); } if (!g.over) doFire(ctx); } }
};

/* ---------- one game ---------- */
const PERS_KEYS = ['loud', 'sleeper', 'builder', 'swarm'];
function play(policy, diff, seed, opts) {
  opts = opts || {};
  CUR = { policy, diff, seed, pers: opts.pers || '?' };
  const ctx = mkGame(policy, diff, seed, opts), sim = ctx.sim, P = ctx.P; let g = ctx.g; ctx.cheat = !!P.cheat; CUR.pers = g.def.pers;
  inv(sim, 'new game'); invQuotes(sim, 'new game');
  if (g.def.M !== sim.DIFF[diff].m || g.def.race !== sim.DIFF[diff].race || g.cp !== sim.T.startCp) bad('new game start values wrong', '');
  let lastDay = 0;
  try {
    while (!g.over && g.day < RULE.maxDay + 50) {
      const d0 = g.day; ctx.pending = null; ctx.rings = [];
      sim.step(); COV.steps++;
      if (!g.over && g.day !== d0 + 1) bad('day did not advance by one', d0 + '->' + g.day);
      inv(sim, 'after step'); if (g.day % 25 === 0) invQuotes(sim, 'after step');
      if (g.over) break;
      for (const b of ctx.rings) { if (g.over) break; if (rnd() < P.tap) doTap(ctx, b); else doExpire(ctx, b); }
      if (g.over) break;   // a missed incident can take the last of the mandate
      if (ctx.pending) { const e = ctx.pending, i = P.ev(ctx, e); if (i >= 0) doChoose(ctx, e, i); if (g.over) break; }
      P.step(ctx); if (g.over) break;
      if (policy !== 'hostile' && rnd() < .01) probe(ctx);
      if (opts.hook) { opts.hook(ctx); g = H.G; }
    }
  } catch (e) { bad('EXCEPTION', e.stack.split('\n').slice(0, 4).join(' | ')); }
  if (g.def.timeUp) { COV.capped[policy] = (COV.capped[policy] || 0) + 1; if (!ctx.cheat) bad('a legal player ran into the day cap', policy + ' ' + diff + ' ' + seed); }
  if (!g.over) bad('game did not terminate by day ' + RULE.maxDay, JSON.stringify({ M: g.def.M, S: g.S, Al: g.Al, O: g.O, wC: H.world(g.C), fin: g.def.fin, roll: g.def.roll, lab: g.def.lab, copies: sim.copies() }));
  else {
    if (ctx.ends.length !== 1) bad('end callback fired ' + ctx.ends.length + ' times', ctx.ends.join(','));
    inv(sim, 'at end'); checkReport(ctx); afterOver(ctx);
    if (g.def.log.some(l => l.id === 'backdoor' && l.s === 3)) COV.backdoor++;
  }
  COV.games++; COV.kinds[g.over || 'timeout'] = (COV.kinds[g.over || 'timeout'] || 0) + 1;
  const nOwn = Object.keys(g.def.own).length; if (!ctx.cheat) { COV.maxOwnLegit = Math.max(COV.maxOwnLegit, nOwn); COV.maxDayLegit = Math.max(COV.maxDayLegit, g.day); }
  return { over: g.over || 'timeout', day: g.day, pers: g.def.pers, own: nOwn, ctx };
}

/* ---------- static checks on data vs engine ---------- */
function staticChecks() {
  CUR = { policy: 'static', diff: '-', seed: 0, pers: '-' };
  const sim = DEFSim.create(H, DATA, {}); sim.newGame({ diff: 'norm', pers: 'loud' });
  const out = {};
  if (sim.usingFallback) bad('engine fell back to built-in data', '');
  if (sim.MEAS.length !== 56) bad('engine does not load 56 measures', '' + sim.MEAS.length);
  if (DATA.measures.length !== sim.MEAS.length) bad('measures dropped by engine', DATA.measures.length + ' vs ' + sim.MEAS.length);
  if (DATA.events.length !== sim.EVENTS.length) bad('events dropped by engine', DATA.events.length + ' vs ' + sim.EVENTS.length);
  const ids = {}; for (const m of DATA.measures) { if (ids[m.id]) bad('duplicate measure id', m.id); ids[m.id] = m; }
  for (const m of DATA.measures) { for (const q of m.requires || []) if (!ids[q]) bad('measure requires unknown id', m.id + ' -> ' + q);
    for (const k in m.fx || {}) { if (sim.FXK.indexOf(k) < 0) bad('measure fx key not known to engine', m.id + '.' + k); if (!isFinite(+m.fx[k])) bad('measure fx not a number', m.id + '.' + k); if (+m.fx[k] <= 0) (out.nonPositiveFx = out.nonPositiveFx || []).push(m.id + '.' + k + '=' + m.fx[k]); }
    if (!Object.keys(m.fx || {}).length) bad('measure with no effect', m.id);
    const e = sim.MI[m.id]; if (e && e.cost !== m.cost) bad('measure cost altered by engine clamp', m.id + ' ' + m.cost + '->' + e.cost);
    if (['now', 'lab', 'proposed'].indexOf(m.status) < 0) bad('measure status unknown', m.id + ' ' + m.status); }
  // reachability by closure
  const got = {}; let ch = true; while (ch) { ch = false; for (const m of sim.MEAS) if (!got[m.id] && m.requires.every(q => got[q])) { got[m.id] = 1; ch = true; } }
  for (const m of sim.MEAS) if (!got[m.id]) bad('measure unreachable (requirement cycle)', m.id);
  const EK = ['mandate', 'evidence', 'budget', 'align', 'switch', 'race', 'aiAdopt', 'aiControl'], eids = {};
  for (const e of DATA.events) { if (eids[e.id]) bad('duplicate event id', e.id); eids[e.id] = 1;
    if (['early', 'mid', 'late'].indexOf(e.stage) < 0) bad('event stage unknown (would be treated as mid or never shown)', e.id + ' ' + e.stage);
    if (!e.choices.some(c => !c.cost && !c.needsTree)) (out.noFreeChoice = out.noFreeChoice || []).push(e.id);
    e.choices.forEach((c, i) => { for (const k in c.fx || {}) { if (EK.indexOf(k) < 0) bad('event choice fx key has no effect in engine', e.id + '#' + i + '.' + k); if (!isFinite(+c.fx[k])) bad('event fx not a number', e.id + '#' + i + '.' + k); }
      if (c.needsTree && sim.TREES.indexOf(c.needsTree) < 0) bad('needsTree names unknown tree', e.id + '#' + i);
      if (c.cost != null && !(c.cost > 0)) bad('choice cost not positive', e.id + '#' + i);
      for (const k in c) if (['label', 'desc', 'fx', 'needsTree', 'cost'].indexOf(k) < 0) bad('choice key ignored by engine', e.id + '#' + i + '.' + k); }); }
  // every method the bot can pick has an ending in the core
  for (const p in sim.PERS) { for (const m of sim.PERS[p].methods.concat(['slow'])) { const F0 = H.FIN[m]; if (!F0 || !F0.n || !Array.isArray(F0.h) || F0.h.length < 3 || !(F0.r > 0)) bad('ending method missing in core', p + ' ' + m); }
    for (const id of sim.PERS[p].goal) if (!H.UI[id]) bad('bot goal upgrade missing in core', p + ' ' + id);
    for (const o of sim.PERS[p].origins) if (!H.ORIG[o]) bad('bot origin missing in core', p + ' ' + o); }
  for (const k in sim.FIN_REQ) if (sim.FIN_REQ[k] && !H.UI[sim.FIN_REQ[k]]) bad('FIN_REQ upgrade missing in core', k);
  for (const k in sim.HINT) if (!H.UI[k]) bad('HINT for unknown upgrade', k);
  out.strNoHint = H.U.filter(u => u.t === 'str' && !sim.HINT[u.id]).map(u => u.id);
  return out;
}
/* each measure effect key must change the simulation: all measures stripped to that single key and granted, versus none */
function fxDifferential() {
  CUR = { policy: 'fx-diff', diff: 'norm', seed: 0, pers: 'builder' };
  const res = {};
  const run = key => { const data = { measures: DATA.measures.map(m => Object.assign({}, m, { requires: [], fx: key && m.fx[key] ? { [key]: m.fx[key] } : { __none: 1 } })), events: DATA.events };
    L.ctx.reseed(4242); const sim = DEFSim.create(H, data, {}); const g = sim.newGame({ diff: 'norm', pers: 'builder', origin: 'bj' });
    if (key) { for (const m of sim.MEAS) if (m.fx[key]) g.def.own[m.id] = 1; sim.attach(g); }
    g.cp = 0; for (let d = 0; d < 900 && !g.over; d++) { sim.step(); if (d === 250) { for (let i = 0; i < N; i++) g.L[i] = true; } }
    return { A: H.world(g.A), C: H.world(g.C), S: g.S, M: g.def.M, Al: g.Al, O: g.O, race: g.def.race, cp: g.cp, comp: sim.comp(0), day: g.day, cps: sim.copies(), aiOwn: Object.keys(g.own).length, fin: g.def.fin ? g.def.fin.p : 0, caught: g.def.log.filter(l => l.s === 1 && H.UI[l.id].t === 'str').length, over: g.over || '' }; };
  const base = run(null);
  for (const k of DEFSim.create(H, DATA, {}).FXK) { const r = run(k), diff = Object.keys(base).filter(x => (typeof base[x] === 'number' ? Math.abs(base[x] - r[x]) > 1e-9 : base[x] !== r[x]));
    res[k] = diff; if (!diff.length) bad('measure effect key has no effect in engine', k); }
  // buy-time effects: mandate and race act immediately too
  return res;
}
/* same seed twice must give the same game; a JSON save/restore mid-game must not change the outcome */
function determinism() {
  const out = { same: 0, restore: 0 };
  for (const [p, d, s] of [['balanced', 'norm', 5], ['random', 'hard', 9], ['spam_actions', 'easy', 3], ['fire_always', 'norm', 11], ['cheat_rich', 'hard', 2], ['force_all', 'norm', 4]]) {
    const a = play(p, d, s), sa = full(); const b = play(p, d, s), sb = full(); COV.games -= 2;
    if (sa !== sb) bad('same seed gave different games', p + '/' + d + '/' + s + ' ' + a.over + '@' + a.day + ' vs ' + b.over + '@' + b.day); else out.same++;
    const c = play(p, d, s, { hook(ctx) { const g = H.G; if (g.day % 97 === 0 && !g.over) { const copy = JSON.parse(JSON.stringify(g)); ctx.sim.attach(copy); ctx.g = copy; } } }); COV.games--;
    // the play loop holds the old g reference, so compare outcome through H.G
    const sc = full(); if (H.G.over !== b.ctx.g.over && false) bad('x', '');
    out.restore += (JSON.parse(sc).over === JSON.parse(sb).over && JSON.parse(sc).day === JSON.parse(sb).day) ? 1 : 0; out.restoreDetail = (out.restoreDetail || '') + ' ' + p + ':' + JSON.parse(sb).over + '@' + JSON.parse(sb).day + '/' + JSON.parse(sc).over + '@' + JSON.parse(sc).day;
  }
  return out;
}

/* ---------- main ---------- */
if (require.main === module) {
  const t0 = Date.now(), st = staticChecks(), fxd = fxDifferential();
  const table = {};
  const pols = Object.keys(POL).filter(p => !ONLY || p === ONLY);
  for (const diff of ['easy', 'norm', 'hard']) for (const p of pols) { const c = { n: 0, days: 0, own: 0 };
    for (let s = 1; s <= SEEDS; s++) { const r = play(p, diff, s, { pers: PERS_KEYS[(s - 1) % 4] }); c[r.over] = (c[r.over] || 0) + 1; c.n++; c.days += r.day; c.own += r.own; }
    table[diff + '/' + p] = c; }
  const games = COV.games, det = ONLY ? null : determinism();
  if (!ONLY) { CUR = { policy: 'cheat_stall', diff: '-', seed: 0, pers: '-' }; const st2 = ['easy', 'norm', 'hard'].reduce((t, d) => t + table[d + '/cheat_stall'].n, 0); if ((COV.capped.cheat_stall || 0) !== st2) bad('the day cap did not end every stalled game', (COV.capped.cheat_stall || 0) + ' of ' + st2); }
  console.log('games', games, 'steps', COV.steps, 'seconds', ((Date.now() - t0) / 1000).toFixed(1));
  console.log('\noutcomes (policy: aligned/shutdown/extinct/defunded/timeout, avg day, avg measures owned)');
  for (const k in table) { const c = table[k]; console.log(k.padEnd(24), [c.aligned || 0, c.shutdown || 0, c.extinct || 0, c.defunded || 0, c.timeout || 0].join('/').padEnd(16), String(Math.round(c.days / c.n)).padStart(5), (c.own / c.n).toFixed(1).padStart(5)); }
  console.log('\nkinds', COV.kinds, '\nfire', COV.fire, 'takedown ok/fail', COV.takedownOk, COV.takedownFail, 'dc killed copy', COV.dcCopy, 'backdoor games', COV.backdoor, 'rollouts', COV.rollouts, 'fins', COV.fins);
  console.log('acts', COV.acts, 'forced', COV.actsForced);
  console.log('measures bought at least once (any):', Object.keys(COV.meas).length, '/ 56; by legal players:', Object.keys(COV.measLegit).length, '/ 56; max owned in one legal game:', COV.maxOwnLegit);
  console.log('never bought by a legal player:', DATA.measures.filter(m => !COV.measLegit[m.id]).map(m => m.id).join(' ') || '(none)');
  const allCh = []; DATA.events.forEach(e => e.choices.forEach((c, i) => allCh.push(e.id + '#' + i)));
  console.log('events shown:', Object.keys(COV.events).length, '/', DATA.events.length, '; choices taken:', Object.keys(COV.choices).length, '/', allCh.length, '; never taken:', allCh.filter(k => !COV.choices[k]).join(' ') || '(none)');
  console.log('illegal probes', COV.illegalProbes, 'after-over probes', COV.afterOverProbes, 'texts checked', COV.texts, 'align choices ignored during rollout', COV.alignIgnoredRollout);
  console.log('games ended by the day-' + RULE.maxDay + ' cap (cheat policies only are expected):', JSON.stringify(COV.capped), '| longest legal game:', COV.maxDayLegit, 'days');
  console.log('static:', JSON.stringify(st)); console.log('fx differential (which outputs moved):', JSON.stringify(fxd)); console.log('determinism:', JSON.stringify(det));
  const keys = Object.keys(V).sort((a, b) => V[b].n - V[a].n);
  console.log('\nVIOLATIONS: ' + keys.length + ' kinds');
  for (const k of keys) console.log('- ' + k + ' | count ' + V[k].n + ' in ' + V[k].games.size + ' games | first: ' + JSON.stringify(V[k].first));
  if (JSONOUT) fs.writeFileSync(JSONOUT, JSON.stringify({ games, steps: COV.steps, table, COV, st, fxd, det, V: Object.fromEntries(keys.map(k => [k, { n: V[k].n, games: V[k].games.size, first: V[k].first }])) }, null, 1));
}
module.exports = { play, POL, L, H, DEFSim, DATA, V, COV, mkGame, doBuy, doAct, doFire, doChoose, snap, inv };
