// Dominance check for Oversight decisions: is any choice an obvious right (or wrong) answer?
//   node tests/fix-choices-def/dominance.js [--events file.json] [--sim file.js] [-v]
// Default: the shipped defend/data.js and defend/sim.js, plus the built-in fallback decisions in sim.js.
// --events reads a research-format JSON instead (used for the "before" run); --sim runs an older copy of the rules.
//
// Method. Real index.html core + real sim.js (via defend/loadcore.js). A set of representative game states is built by
// running games with the sensible scripted player and then setting the player's meters to typical, low-mandate, broke, high-evidence, behind and end-phase values, plus the values as played.
// Every choice of every decision is applied to every state with sim.choose(), and eight meters are read before and after:
//   budget, mandate, evidence, alignment, off-switch (higher is better), race, world AI adoption, world AI control (lower is better).
// It FAILS (exit 1) if, in any state:
//   A. a choice makes no meter better, or makes no meter worse (budget spent counts as worse);
//   B. for some pair, one choice is at least as good as the other on every meter (the other is dominated);
// and, from the written numbers:
//   C. a choice's tags (what the player is shown) have no green tag or no red tag;
//   D. one choice is the best pick under every one of the player-priority profiles below, or a choice is at least 3 win-rate
//      points behind the best pick under all of them (trade-offs of unequal size: an obvious answer even though nothing is strictly dominated);
//   E. a decision has no choice that is always available (no cost, no tree needed).
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), ROOT = path.join(__dirname, '..', '..');
const args = process.argv.slice(2), arg = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : null; }, VERB = args.includes('-v');
if (arg('sim')) process.env.SIMJS = path.resolve(arg('sim'));
const env = require(path.join(ROOT, 'tests', 'balance-oversight', 'lib.js')).makeEnv({}), L = env.L, H = env.H;   // real core + data.js + sim.js, and the sensible scripted player
const DEFSim = L.win.DEFSim, DATA = Object.assign({}, env.DATA), rnd = () => L.ctx.Math.random();
if (arg('events')) DATA.events = JSON.parse(fs.readFileSync(path.resolve(arg('events')), 'utf8'));
const SETS = [['shipped decisions' + (arg('events') ? ' (' + arg('events') + ')' : ''), DATA.events], ['built-in fallback decisions (sim.js)', DEFSim.FALLBACK.events]];
const world = a => H.world(a);

/* ---- meters ---- */
const METERS = [
  { k: 'budget', read: g => g.cp, up: 1, eps: .5 }, { k: 'mandate', read: g => g.def.M, up: 1, eps: .5 }, { k: 'evidence', read: g => g.S, up: 1, eps: .5 },
  { k: 'alignment', read: g => g.Al, up: 1, eps: .5 }, { k: 'off-switch', read: g => g.O, up: 1, eps: .5 }, { k: 'race', read: g => g.def.race, up: -1, eps: .5 },
  { k: 'AI adoption', read: g => world(g.A), up: -1, rel: .005 }, { k: 'AI control', read: g => world(g.C), up: -1, rel: .005 }];
// +1 a is better than b on this meter, -1 worse, 0 no real difference
function cmp(m, a, b, base) { const d = (a - b) * m.up, eps = m.eps != null ? m.eps : Math.max(1e-5, m.rel * base); return d > eps ? 1 : d < -eps ? -1 : 0; }

/* ---- representative states ---- */
// Base games: the sensible scripted player (tests/balance-oversight/lib.js) against each AI personality, with no decisions
// offered, saved at days that fall in each decision stage. Then the player's own meters are set to each profile.
const DAYS = { early: [60, 130, 200, 260], mid: [300, 350, 420], late: [470, 540, 610, 680] };
const PROFILES = [   // what the player's own meters look like
  { n: 'as played' },   // the game's own values: early on there is almost no alignment, off-switch or AI control to lose; late on evidence is near 100 and the fix may be rolling out
  { n: 'typical', M: 50, S: 40, O: 40, Al: 40, cp: 60, race: 55 },
  { n: 'low mandate', M: 6, S: 35, O: 30, Al: 35, cp: 40, race: 60 },
  { n: 'broke', M: 45, S: 30, O: 25, Al: 30, cp: 3, race: 55 },
  { n: 'high evidence', M: 60, S: 85, O: 60, Al: 70, cp: 80, race: 45 },
  { n: 'behind', M: 30, S: 12, O: 5, Al: 8, cp: 25, race: 75 },
  { n: 'end phase', M: 35, S: 70, O: 75, Al: 85, cp: 50, race: 30, fin: 45 }];
function buildStates(data) { const out = [], own = {}; let k = 0, sim;
  for (const pers of ['loud', 'sleeper', 'builder', 'swarm']) { L.ctx.reseed(4001 + 17 * k++);
    const st = { fires: 0, acts: {}, buys: [], forcedBuys: 0, gateDays: 0, gateAffordDays: 0, gated: {} }, P = env.POL.sensible;
    sim = DEFSim.create(H, data, { ring(b) { if (rnd() < .75) sim.tap(b); else sim.expire(b); } });
    const g = sim.newGame({ diff: 'norm', pers }); g.def.nextEv = 1e9;
    if (!k || !Object.keys(own).length) for (const t of sim.TREES) sim.MEAS.filter(m => m.tree === t).slice(0, 3).forEach(m => own[m.id] = 1);   // three measures per tree: every gated choice is open
    for (let d = 1; d <= 700 && !g.over; d++) { sim.step(); if (g.over) break; P.step(sim, g, st); if (g.over) break;
      for (const stage of Object.keys(DAYS)) if (DAYS[stage].includes(d)) for (const pr of PROFILES) {
        if (pr.fin && stage !== 'late') continue;
        const s = JSON.parse(JSON.stringify(g)); Object.assign(s.def.own, own);
        if (pr.M != null) { s.def.roll = null; s.def.M = pr.M; s.S = pr.S; s.O = pr.O; s.Al = pr.Al; s.cp = pr.cp; s.def.race = pr.race; if (pr.fin) s.def.fin = { m: 'slow', p: pr.fin, d: s.day }; else delete s.def.fin; }
        else s.cp = Math.max(s.cp, 12);   // as played, but able to pay: the scripted player spends every coin at once, a person holds some back
        out.push({ stage, tag: pers + ' day ' + d + ', ' + pr.n, prof: pr.n, wA: H.world(s.A), wC: H.world(s.C), json: JSON.stringify(s) }); } } }
  return { sim: DEFSim.create(H, data, {}), states: out }; }

/* ---- player-priority profiles for check D ----
   Base weights are the measured worth of one written point, in percentage points of win rate, by stage (rework.js WV, from
   marginal.js). A profile is a kind of moment: what the player is short of, which multiplies the weight of that meter. */
const { WV } = require('./rework.js');
const PRI = { 'even': {}, 'low mandate': { mandate: 2.5 }, 'low budget': { budget: 2.5 }, 'needs proof': { evidence: 2 }, 'chasing a cure': { align: 2, switch: 2 }, 'AI near the end': { aiControl: 2, aiAdopt: 2 }, 'hot race': { race: 3 } };
const val = (c, stage, pri) => { const w = WV[stage] || WV.mid, f = c.fx || {}, m = k => PRI[pri][k] || 1; let v = -(c.cost || 0) * w.budget[1] * m('budget'); for (const k in f) if (w[k]) v += f[k] * w[k][f[k] > 0 ? 0 : 1] * m(k); return v; };
const BEHIND = 3;   // a choice this many win-rate points behind the best pick under every profile is an obvious wrong answer
const GOODUP = { mandate: 1, evidence: 1, budget: 1, align: 1, switch: 1, aiAdopt: -1, aiControl: -1, race: -1 };

/* ---- run ---- */
let fails = 0, warns = 0; const lines = [];
const fail = s => { fails++; lines.push('FAIL ' + s); }, warn = s => { warns++; lines.push('warn ' + s); };
const stats = { events: 0, choices: 0, pairs: 0, applied: 0, domPairs: 0, noUp: 0, noDown: 0, obvious: 0 };
for (const [setName, events] of SETS) {
  lines.push('== ' + setName + ': ' + events.length + ' decisions');
  const { sim, states } = buildStates({ measures: DATA.measures, events });
  lines.push('   test states: ' + states.length + '; world adoption ' + Math.min(...states.map(x => x.wA)).toFixed(2) + ' to ' + Math.max(...states.map(x => x.wA)).toFixed(2) + ', world control ' + Math.min(...states.map(x => x.wC)).toFixed(3) + ' to ' + Math.max(...states.map(x => x.wC)).toFixed(3));
  for (const e of events) { stats.events++; const n = e.choices.length, tag = e.id;
    const noUp = e.choices.map(() => []), noDown = e.choices.map(() => []), dom = {}; let used = 0;
    if (!e.choices.some(c => !c.cost && !c.needsTree)) fail(tag + ': no choice is always available');
    // C. what the player is shown
    e.choices.forEach((c, i) => { stats.choices++; const f = c.fx || {}; let g = 0, b = c.cost ? 1 : 0; for (const k in f) { if (!(k in GOODUP)) continue; if (f[k] * GOODUP[k] > 0) g++; else if (f[k]) b++; }
      if (!g) fail(tag + '#' + i + ' "' + c.label + '": no green tag (nothing it improves is shown)'); if (!b) fail(tag + '#' + i + ' "' + c.label + '": no red tag (no cost is shown)'); });
    // A, B. in the simulation
    for (const S of states) { if (S.stage !== (e.stage || 'mid')) continue; used++;
      const res = e.choices.map((c, i) => { const g = JSON.parse(S.json); if (!sim.attach(g)) throw new Error('attach failed'); g.def.pend = e.id;
        const ok = sim.choiceOk(c); if (!ok.tree || !ok.cost) return null; const b = METERS.map(m => m.read(g)); if (!sim.choose(e, i)) throw new Error('choose refused ' + tag + '#' + i);
        stats.applied++; return { b, a: METERS.map(m => m.read(g)) }; });
      res.forEach((r, i) => { if (!r) return; const s = METERS.map((m, k) => cmp(m, r.a[k], r.b[k], r.b[k]));
        if (!s.includes(1)) noUp[i].push(S.tag); if (!s.includes(-1)) noDown[i].push(S.tag); });
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { if (i === j || !res[i] || !res[j]) continue;
        const s = METERS.map((m, k) => cmp(m, res[i].a[k], res[j].a[k], res[i].b[k]));
        if (!s.includes(-1)) (dom[i + '>' + j] = dom[i + '>' + j] || []).push(S.tag + (s.includes(1) ? '' : ' (identical)')); } }
    stats.pairs += n * (n - 1) / 2;
    if (!used) fail(tag + ': no test state for stage ' + e.stage);
    e.choices.forEach((c, i) => {
      if (noUp[i].length) { stats.noUp++; fail(tag + '#' + i + ' "' + c.label + '": no upside in ' + noUp[i].length + '/' + used + ' states, e.g. ' + noUp[i][0]); }
      if (noDown[i].length) { stats.noDown++; fail(tag + '#' + i + ' "' + c.label + '": no downside in ' + noDown[i].length + '/' + used + ' states, e.g. ' + noDown[i][0]); } });
    for (const k in dom) { stats.domPairs++; const [i, j] = k.split('>'); fail(tag + ': "' + e.choices[i].label + '" is at least as good as "' + e.choices[j].label + '" on every meter in ' + dom[k].length + '/' + used + ' states, e.g. ' + dom[k][0]); }
    // D. similar size
    const best = {}, rows = []; let worstGap = e.choices.map(() => Infinity);
    for (const p in PRI) { const v = e.choices.map(c => val(c, e.stage, p)), mx = Math.max(...v); best[p] = v.indexOf(mx); v.forEach((x, i) => { worstGap[i] = Math.min(worstGap[i], mx - x); }); rows.push(p + ': ' + v.map(x => x.toFixed(1)).join(' / ')); }
    const winners = new Set(Object.values(best));
    if (winners.size === 1) { stats.obvious++; fail(tag + ': "' + e.choices[[...winners][0]].label + '" is the best pick under every priority profile (' + rows.join('; ') + ')'); }
    e.choices.forEach((c, i) => { if (worstGap[i] > BEHIND) fail(tag + '#' + i + ' "' + c.label + '": at least ' + BEHIND + ' win-rate points behind the best pick under every profile (closest: ' + worstGap[i].toFixed(1) + ' behind)');
      else if (!winners.has(i)) warn(tag + '#' + i + ' "' + c.label + '": never the top pick under a profile (closest: ' + worstGap[i].toFixed(1) + ' behind)'); });
    if (VERB) lines.push('ok   ' + tag + ' (' + used + ' states) best by profile: ' + Object.keys(best).map(p => p + '=' + best[p]).join(', '));
  }
}
console.log(lines.join('\n'));
console.log('\ndecisions ' + stats.events + ', choices ' + stats.choices + ', pairs ' + stats.pairs + ', choice applications ' + stats.applied);
console.log('dominated pairs: ' + stats.domPairs + ' | choices with no upside somewhere: ' + stats.noUp + ' | with no downside somewhere: ' + stats.noDown + ' | decisions with one obvious answer: ' + stats.obvious);
console.log(fails + ' failures, ' + warns + ' warnings');
process.exit(fails ? 1 : 0);
