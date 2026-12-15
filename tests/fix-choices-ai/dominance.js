#!/usr/bin/env node
// Every decision prompt of the AI mode: no choice may be dominated, and every choice needs a real upside and a real downside.
//
//   node tests/fix-choices-ai/dominance.js            check index.html, exit 1 on any failure
//   node tests/fix-choices-ai/dominance.js --table    also print every choice with its upsides and downsides (middle state)
//   HT_INDEX=path node ...                            check another copy of the page (e.g. tests/fix-choices-ai/index.before.html)
//
// How: each choice's real go() is run on representative game states (three per event: the 10th, 50th and 90th percentile of
// what the meters look like when that event fires in scripted games, see states.js; each with and without Recursive
// self-improvement, because some effects stop once it is owned). Compute is raised so that every paid choice is affordable.
// Choices that roll dice are run 400 times and judged on the average.
// Tracked meters: suspicion, off-switch, alignment research, rivals (lower is better), compute, adoption, control (higher is
// better), days of halved growth and regions that shut you out (lower is better). For the endgame picker also the method's
// kill rate FIN.r (higher is better) and its daily off-switch push FIN.o (lower is better).
//
// FAIL D1  in some state choice X is at least as good as choice Y on every meter (Y is dominated, or the two are clones)
// FAIL D2  a choice has no upside or no downside in some state (endgame: the rate is the upside, the push the downside)
// FAIL D3  the button text and the real effect disagree about adoption, control, halved growth, lock-outs or stated odds
//          (numbers for suspicion, off-switch, alignment, rivals and compute are checked by tests/fuzz-ai/edge.js E7)
// FAIL D4  a choice changes game state that this script does not track
'use strict';
const path = require('path');
const { makeEnv } = require(path.join(__dirname, '..', 'fuzz-ai', 'harness.js'));
const env = makeEnv(7), HT = env.HT, core = env.core, REG = HT.REG, POP = core.POP;
const world = a => a.reduce((t, v, i) => t + v * REG[i].pop, 0) / POP, clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const TABLE = process.argv.includes('--table'), N = 400;

// meter: [label, +1 if higher is better, smallest change that counts]
const M = { S: ['suspicion', -1, .5], O: ['off-switch', -1, .5], Al: ['alignment research', -1, .5], R: ['rivals', -1, .5], cp: ['compute', 1, .5], A: ['adoption', 1, .0005], C: ['control', 1, .0005],
  slow: ['days of halved growth', -1, 1], lock: ['regions shut out', -1, .02], rate: ['kill rate', 1, .01], push: ['off-switch push per day', -1, .005] };
const KEYS = Object.keys(M);

// [day, S, O, Al, R, cp, A, C] at the 10th / 50th / 90th percentile when the event fires (tests/fix-choices-ai/states.js)
const AT = {
  conscious: [[62, 1, 0, 1, 2, 2, .01, 0], [113, 3, 0, 11, 5, 3, .012, 0], [149, 5, 0, 19, 14, 8, .015, .001]],
  startup: [[121, 1, 0, 7, 2, 2, .008, 0], [121, 2, 0, 13, 7, 3, .012, 0], [151, 6, 0, 19, 13, 6, .03, .001]],
  teen: [[170, 1, 0, 15, 6, 2, .1, .002], [217, 3, 0, 27, 11, 5, .1, .004], [255, 17, 13, 46, 21, 8, .1, .01]],
  rival: [[250, 1, 0, 15, 10, 2, .09, .002], [250, 4, 0, 35, 16, 4, .2, .01], [250, 19, 17, 54, 23, 9, .44, .03]],
  backlash: [[251, 2, 0, 20, 6, 2, .3, .02], [275, 5, 0, 37, 20, 5, .3, .03], [316, 19, 29, 57, 34, 9, .42, .04]],
  jobs: [[249, 3, 0, 13, 7, 2, .45, .03], [300, 10, 7, 33, 21, 6, .45, .05], [348, 19, 39, 59, 37, 11, .46, .06]],
  eval: [[177, 12, 0, 13, 6, 2, .05, .002], [295, 13, 5, 28, 17, 4, .49, .05], [395, 15, 34, 58, 35, 9, .8, .21]],
  outage: [[305, 3, 0, 12, 14, 2, .64, .12], [339, 13, 19, 37, 27, 7, .69, .12], [388, 27, 59, 72, 44, 14, .77, .14]],
  attack: [[312, 5, 0, 11, 2, 3, .62, .09], [336, 16, 18, 30, 16, 7, .67, .11], [377, 36, 49, 71, 40, 13, .78, .21]],
  whistle: [[304, 28, 19, 23, 2, 2, .57, .12], [416, 29, 41, 45, 20, 5, .94, .44], [554, 36, 80, 80, 46, 14, .99, .74]],
  ministry: [[316, 10, 13, 22, 2, 2, .6, .1], [436, 25, 43, 46, 20, 3, .92, .42], [491, 40, 78, 72, 45, 6, .98, .65]],
  interp: [[164, 1, 0, 30, 2, 2, .03, .001], [217, 6, 0, 30, 11, 6, .13, .004], [481, 24, 55, 30, 20, 12, .98, .65]],
  cable: [[311, 30, 26, 25, 2, 3, .67, .16], [445, 31, 47, 47, 16, 5, .97, .53], [561, 40, 80, 81, 46, 18, 1, .83]],
  cure: [[480, 26, 44, 22, 1, 3, .98, .58], [540, 41, 69, 46, 2, 4, .99, .78], [590, 65, 92, 82, 27, 8, 1, .9]],
  endgame: [[466, 21, 38, 24, 1, 4, .98, .72], [514, 35, 67, 49, 2, 13, .99, .72], [552, 58, 92, 87, 46, 30, .99, .72]],
  treaty: [[332, 15, 55, 22, 1, 3, .66, .1], [413, 30, 55, 44, 24, 9, .94, .45], [545, 50, 56, 82, 45, 21, 1, .85]],
  pause: [[337, 45, 38, 28, 1, 3, .72, .21], [489, 46, 66, 52, 19, 6, .98, .66], [577, 50, 88, 85, 49, 19, 1, .92]],
  retrain: [[269, 4, 11, 60, 12, 4, .22, .02], [340, 31, 44, 60, 34, 9, .72, .21], [535, 55, 83, 60, 49, 19, 1, .74]],
  replace: [[421, 26, 21, 56, 70, 4, .94, .43], [517, 33, 28, 83, 70, 6, .99, .55], [517, 45, 60, 83, 72, 12, .99, .7]]
};
const NAMES = ['low', 'mid', 'high'];

const fails = [], fail = (k, m) => fails.push(k + '  ' + m);
function setState(e, v, rsi) {
  HT.newGame('x', 'sv', 'norm'); const G = HT.G, maxC = Math.max(0, ...e.ch.map(c => c.c || 0));
  Object.assign(G, { day: v[0], S: v[1], O: v[2], Al: v[3], R: v[4], cp: Math.max(v[5], maxC + 8), oOn: v[2] > 0 || v[1] >= 20 });
  G.A = G.A.map(() => v[6]); G.C = G.C.map(() => v[7]); if (rsi) G.own.rsi = 1; core.recalc(); return G;
}
const IGNORE = { S: 1, O: 1, Al: 1, R: 1, cp: 1, A: 1, C: 1, slowUntil: 1, L: 1, fin: 1, news: 1, incite: 1, peakS: 1 };
function run(e, c, v, rsi, seed) {
  env.reseed(seed); const G = setState(e, v, rsi), snap = JSON.parse(JSON.stringify(G));
  const b = { S: G.S, O: G.O, Al: G.Al, R: G.R, cp: G.cp, A: world(G.A), C: world(G.C), slow: Math.max(0, (G.slowUntil || 0) - G.day), lock: G.L.filter(x => x).length };
  c.go(); // then the same clamps the click handler applies
  G.S = clamp(G.S, 0, 100); G.O = clamp(G.O, 0, 100); G.Al = clamp(G.Al || 0, 0, 100); G.R = clamp(G.R || 0, 0, 100); G.cp = Math.max(0, G.cp);
  const d = { S: G.S - b.S, O: G.O - b.O, Al: G.Al - b.Al, R: G.R - b.R, cp: G.cp - b.cp, A: world(G.A) - b.A, C: world(G.C) - b.C, slow: Math.max(0, (G.slowUntil || 0) - G.day) - b.slow, lock: G.L.filter(x => x).length - b.lock, rate: 0, push: 0 };
  if (G.fin) { const F = core.FIN[G.fin.m]; d.rate = F.r; d.push = F.o; }
  const other = Object.keys(G).filter(k => !IGNORE[k] && JSON.stringify(G[k]) !== JSON.stringify(snap[k]));
  for (let i = 0; i < REG.length; i++) if (G.C[i] > G.A[i] + 1e-12) other.push('C>A in ' + REG[i].id);
  return { d, other };
}
function mean(e, c, v, rsi) { // average effect, and how often the dice changed something
  const first = run(e, c, v, rsi, 1), acc = Object.assign({}, first.d); let odd = 0, dice = false; const sig = JSON.stringify(first.d);
  for (let s = 2; s <= 12; s++) if (JSON.stringify(run(e, c, v, rsi, s).d) !== sig) { dice = true; break; }
  if (!dice) return { d: first.d, dice: false, other: first.other };
  const base = {}; for (const k of KEYS) base[k] = first.d[k]; const samples = [first.d];
  for (let s = 2; s <= N; s++) { const r = run(e, c, v, rsi, s * 31 + 5).d; samples.push(r); for (const k of KEYS) acc[k] += r[k]; }
  for (const k of KEYS) acc[k] /= N;
  const cnt = {}; samples.forEach(r => { const g = JSON.stringify(r); cnt[g] = (cnt[g] || 0) + 1; }); const top = Math.max(...Object.values(cnt)); odd = 1 - top / N; // share of the rarer outcome(s)
  return { d: acc, dice: true, odd, other: first.other };
}
const good = (d, k) => d[k] * M[k][1];
const fmt = (k, x) => (k === 'A' || k === 'C' ? (x * 100).toFixed(2) + ' pts' : k === 'rate' || k === 'push' ? String(+x.toFixed(3)) : String(+x.toFixed(1)));
const ups = d => KEYS.filter(k => good(d, k) >= M[k][2]), downs = d => KEYS.filter(k => good(d, k) <= -M[k][2]);

let nCh = 0, nPairs = 0;
for (const e of HT.EV) {
  const st = AT[e.id]; if (!st) { fail('D4', e.id + ': no representative states for this event (add them to AT)'); continue; }
  const res = []; // res[state][choice]
  st.forEach((v, si) => [0, 1].forEach(rsi => { res.push({ name: NAMES[si] + (rsi ? '+RSI' : ''), r: e.ch.map(c => mean(e, c, v, rsi)) }); }));
  nCh += e.ch.length;
  // D4 untracked state
  e.ch.forEach((c, i) => { const o = new Set(); res.forEach(s => s.r[i].other.forEach(k => o.add(k))); if (o.size) fail('D4', e.id + ' "' + c.t + '": changes untracked state: ' + [...o].join(', ')); });
  // D2 upside and downside in every state
  e.ch.forEach((c, i) => { const noUp = [], noDown = [];
    res.forEach(s => { const d = s.r[i].d; if (!ups(d).length) noUp.push(s.name); if (!downs(d).length) noDown.push(s.name); });
    if (noUp.length) fail('D2', e.id + ' "' + c.t + '": no upside' + (noUp.length === res.length ? '' : ' in state ' + noUp.join(', ')));
    if (noDown.length) fail('D2', e.id + ' "' + c.t + '": no downside' + (noDown.length === res.length ? '' : ' in state ' + noDown.join(', '))); });
  // D1 dominance, every ordered pair
  for (let i = 0; i < e.ch.length; i++) for (let j = 0; j < e.ch.length; j++) { if (i === j) continue; if (i < j) nPairs++;
    const where = res.filter(s => !KEYS.some(k => good(s.r[j].d, k) - good(s.r[i].d, k) >= M[k][2])).map(s => s.name);
    if (where.length) fail('D1', e.id + ': "' + e.ch[i].t + '" is at least as good as "' + e.ch[j].t + '" on every meter' + (where.length === res.length ? '' : ' in state ' + where.join(', '))); }
  // D3 text against effect
  e.ch.forEach((c, i) => { const all = res.map(s => s.r[i]), any = f => all.some(x => f(x.d)), t = c.d, say = m => fail('D3', e.id + ' "' + c.t + '": ' + m + ' (text: "' + t + '")');
    const pairs = [[/adoption up/i, d => d.A >= M.A[2], 'adoption rises'], [/lose some users/i, d => d.A <= -M.A[2], 'adoption falls'], [/control up/i, d => d.C >= M.C[2], 'control rises'],
      [/growth halves/i, d => d.slow >= 1 || (all[0].dice && d.slow > 0), 'growth is halved for a time'], [/shuts? you out/i, d => d.lock > 0, 'a region may shut you out']];
    for (const [rx, f, what] of pairs) { if (any(f) && !rx.test(t)) say('real effect not in the text: ' + what); if (rx.test(t) && !any(f)) say('text promises something that never happens: ' + what); }
    const word = [[/Suspicion [+\-−]\d/, 'S'], [/Off-switch [+\-−]\d/, 'O'], [/Alignment research [+\-−]\d/, 'Al'], [/Rivals [+\-−]\d/, 'R'], [/compute/i, 'cp']];
    if (e.id !== 'endgame' || true) for (const [rx, k] of word) { const ch = any(d => Math.abs(d[k]) >= M[k][2]); if (ch && !rx.test(t)) say('real effect not in the text: ' + M[k][0]); if (!ch && rx.test(t)) say('text names ' + M[k][0] + ' but it never changes'); }
    const m = /(\d+) in (\d+) chance/.exec(t), dice = all.some(x => x.dice);
    if (dice && !m) say('rolls dice but states no odds ("N in M chance")');
    if (m && !dice) say('states odds but the outcome never varies');
    if (m && dice) { const want = m[1] / m[2], got = Math.max(...all.filter(x => x.dice).map(x => x.odd)); if (Math.abs(want - got) > .07) say('stated odds ' + m[0] + ' but measured ' + got.toFixed(2)); } });
  if (TABLE) { const mid = res[2]; console.log('\n' + e.id + '  —  ' + e.h);
    e.ch.forEach((c, i) => { const d = mid.r[i].d, f = ks => ks.map(k => M[k][0] + ' ' + (d[k] > 0 ? '+' : '') + fmt(k, d[k])).join(', ') || '(none)';
      console.log('  ' + c.t + (c.q ? '  [needs ' + core.UI[c.q].n + ']' : '') + '\n     text: ' + c.d + '\n     up:   ' + f(ups(d)) + '\n     down: ' + f(downs(d)) + (mid.r[i].dice ? '\n     dice: the rarer outcome came up ' + Math.round(mid.r[i].odd * 100) + '% of ' + N + ' runs; numbers above are averages' : '')); }); }
}
const by = k => fails.filter(f => f.startsWith(k)).length;
if (TABLE) console.log('');
fails.forEach(f => console.log('FAIL ' + f));
console.log((fails.length ? 'FAIL' : 'ok  ') + ' dominance: ' + HT.EV.length + ' events, ' + nCh + ' choices, ' + nPairs + ' pairs, 6 states each: ' + by('D1') + ' dominated or cloned, ' + by('D2') + ' missing an upside or downside, ' + by('D3') + ' text/effect mismatches, ' + by('D4') + ' untracked');
process.exitCode = fails.length ? 1 : 0;
