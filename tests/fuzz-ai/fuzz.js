// Fuzz the AI mode: many scripted "users" x 4 origins x 3 difficulties, invariants asserted after every step.
// Usage: node tests/fuzz-ai/fuzz.js [seedsPerCell=5] [methodSeeds=2]
//   HT_FUZZ_CELLS=n  quick mode: each policy plays only n of the 12 origin x difficulty cells (rotating, so all cells still get played)
//   HT_NO_REPORT=1   do not rewrite fuzz-report.txt / fuzz-results.json
// Exit code 1 if any invariant was violated.
const { makeEnv, playGame } = require('./harness');
const fs = require('fs'), path = require('path');
const SEEDS = +process.argv[2] || 5, MSEEDS = +process.argv[3] || 2;
const env = makeEnv(1), { HT, core } = env, U = HT.U;
const afford = a => U.filter(a.canBuy);
const cheapest = (a, f) => { const c = afford(a).filter(f || (() => true)).sort((x, y) => x.c - y.c); if (c.length) return a.buy(c[0].id); };
const evRandom = (a, i) => i.enabled[a.rnd() * i.enabled.length | 0];
// look-ahead event chooser: runs each choice's real go() on a clone of G and scores the result
function evSmart(target) { return (a, info) => { const g0 = core.G; let best = info.enabled[0], bs = -1e9;
  if (info.id === 'endgame' && target) { const k = info.e.ch.findIndex(c => /m:'(\w+)'/.exec(c.go.toString())[1] === target); if (info.enabled.includes(k)) return k; a.st.targetMiss = 1; }
  for (const i of info.enabled) { const g = JSON.parse(JSON.stringify(g0)); core.G = g; try { info.e.ch[i].go(); } finally { core.G = g0; }
    const fr = g.fin ? core.FIN[g.fin.m].r * 8 - core.FIN[g.fin.m].o * 40 : 0;
    const sc = -g.S - 1.5 * g.O - 1.2 * (g.Al || 0) - (g.R || 0) + 60 * core.world(g.C) + 20 * core.world(g.A) + .5 * g.cp - (g.slowUntil > g0.day ? (g.slowUntil - g0.day) * .15 : 0) + fr;
    if (sc > bs) { bs = sc; best = i; } } return best; }; }
function chain(id, out) { out = out || []; for (const q of core.UI[id].q || []) chain(q, out); if (!out.includes(id)) out.push(id); return out; }
const P = [];
P.push({ name: 'random', tapCp: .5, tapAudit: .5, buy(a) { if (a.rnd() < .15) { const c = afford(a); if (c.length) a.buy(c[a.rnd() * c.length | 0].id); } }, ev: evRandom });
P.push({ name: 'randomFast', tapCp: 1, tapAudit: 1, buy(a) { let c; while ((c = afford(a)).length) a.buy(c[a.rnd() * c.length | 0].id); }, ev: evRandom });
P.push({ name: 'cheapest', tapCp: .7, tapAudit: .5, buy: a => cheapest(a), ev: evRandom });
P.push({ name: 'priciest', tapCp: .7, tapAudit: .5, buy(a) { const c = afford(a).sort((x, y) => y.c - x.c); if (c.length) a.buy(c[0].id); }, ev: evRandom });
for (const t of ['cap', 'dep', 'phy', 'str']) P.push({ name: 'tree_' + t, tapCp: .7, tapAudit: .5, buy: a => cheapest(a, u => u.t === t), ev: evRandom });
P.push({ name: 'never', tapCp: 1, tapAudit: 1, buy() {}, ev: evRandom });
P.push({ name: 'neverNoTap', tapCp: 0, tapAudit: 0, buy() {}, ev: evRandom });
P.push({ name: 'hoardThenAll', tapCp: .8, tapAudit: .5, init(a) { a.st.at = 120 + (a.rnd() * 400 | 0); }, buy(a) { if (a.G.day < a.st.at) return; let n = 0; while (cheapest(a) && n++ < 99); }, ev: evRandom });
P.push({ name: 'holdRandom', tapCp: .7, tapAudit: .5, buy(a) { const ch = chain('sandbag').find(id => !a.G.own[id]); if (ch) { if (a.canBuy(core.UI[ch])) a.buy(ch); } else cheapest(a); }, hold(a) { if (a.rnd() < .1) a.toggleHold(); }, ev: evRandom });
P.push({ name: 'holdAlways', tapCp: .7, tapAudit: .5, init(a) { a.toggleHold(); }, buy(a) { const ch = chain('sandbag').find(id => !a.G.own[id]); if (ch) { if (a.canBuy(core.UI[ch])) a.buy(ch); } else cheapest(a); }, ev: evRandom });
P.push({ name: 'evLast', tapCp: .7, tapAudit: .5, buy: a => cheapest(a), ev: (a, i) => i.enabled[i.enabled.length - 1] });
P.push({ name: 'evFirst', tapCp: .7, tapAudit: .5, buy: a => cheapest(a), ev: (a, i) => i.enabled[0] });
P.push({ name: 'evLastNoBuy', tapCp: .3, tapAudit: 0, buy() {}, ev: (a, i) => i.enabled[i.enabled.length - 1] });
P.push({ name: 'smart', tapCp: .9, tapAudit: .9, buy: a => cheapest(a), ev: evSmart(null) });
// abuse: tries illegal buys every step (owned, locked, unaffordable) and expects them to be refused
P.push({ name: 'abuser', tapCp: .7, tapAudit: .5, buy(a) { const u = U[a.rnd() * U.length | 0]; a.buy(u.id); const o = Object.keys(a.G.own); if (o.length) a.buy(o[a.rnd() * o.length | 0]); if (a.rnd() < .2) a.toggleHold(); }, ev: evRandom });
const METHODS = Object.keys(core.FIN);
const MP = METHODS.map(m => { const need = (HT.EV[0].ch.find(c => new RegExp("m:'" + m + "'").test(c.go.toString())) || {}).q; const pre = need ? chain(need) : [];
  return { name: 'method_' + m, method: m, tapCp: .9, tapAudit: .9, buy(a) { const nx = pre.find(id => !a.G.own[id]); if (nx && a.canBuy(core.UI[nx])) return a.buy(nx); cheapest(a); }, ev: evSmart(m) }; });

const ORIG = Object.keys(core.ORIG), DIFF = Object.keys(core.DIFF);
const res = [], t0 = Date.now(); let seedN = 1000;
const CELLS = ORIG.flatMap(o => DIFF.map(d => [o, d])), QUICK = +process.env.HT_FUZZ_CELLS || 0; let rot = 0;
const run = (pol, n) => { const cells = QUICK ? Array.from({ length: Math.min(QUICK, CELLS.length) }, () => CELLS[rot++ % CELLS.length]) : CELLS;
  for (const [o, d] of cells) for (let k = 0; k < n; k++) { const r = playGame(env, { origin: o, diff: d, policy: pol, seed: ++seedN * 7919 + 13 }); r.method = pol.method; delete r.G; delete r.endHtml; res.push(r); } };
P.forEach(p => run(p, SEEDS)); MP.forEach(p => run(p, MSEEDS));

/* ---- report ---- */
const out = []; const say = s => { out.push(s); console.log(s); };
say('games: ' + res.length + '  steps: ' + res.reduce((a, r) => a + r.steps, 0) + '  time: ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
const norm = v => v.replace(/^d\d+: /, '').replace(/-?\d+(\.\d+)?(e-?\d+)?/g, '#');
const vg = {}; res.forEach(r => r.viol.forEach(v => { const k = norm(v); (vg[k] = vg[k] || { n: 0, games: new Set(), ex: v, exG: r.pol + '/' + r.origin + '/' + r.diff + '/seed' + r.seed }).n++; vg[k].games.add(r.seed); }));
say('\nVIOLATIONS (' + Object.keys(vg).length + ' kinds):'); for (const k in vg) say('  x' + vg[k].n + ' in ' + vg[k].games.size + ' games: ' + vg[k].ex + '   [' + vg[k].exG + ']');
say('\nlongest game: ' + Math.max(...res.map(r => r.steps)) + ' steps; shortest: ' + Math.min(...res.map(r => r.steps)) + '; not over: ' + res.filter(r => !r.over).length);
say('\nOUTCOMES by policy (win/lose/aligned/replaced, avg days)');
const pols = [...new Set(res.map(r => r.pol))];
for (const p of pols) { const row = DIFF.map(d => { const g = res.filter(r => r.pol === p && r.diff === d); return d + ' ' + ['win', 'lose', 'aligned', 'replaced'].map(k => g.filter(r => r.over === k).length).join('/') + ' ' + Math.round(g.reduce((a, r) => a + r.day, 0) / g.length) + 'd'; }); say('  ' + p.padEnd(14) + row.join('   ')); }
say('\nOUTCOMES by origin x diff (all policies): win/lose/aligned/replaced');
for (const o of ORIG) say('  ' + o.padEnd(4) + DIFF.map(d => { const g = res.filter(r => r.origin === o && r.diff === d); return d + ' ' + ['win', 'lose', 'aligned', 'replaced'].map(k => g.filter(r => r.over === k).length).join('/'); }).join('   '));
say('\nEXTINCTION METHODS: started / wins (all games), and for the targeted policy: target reached / wins');
for (const m of METHODS) { const g = res.filter(r => r.finM === m), t = res.filter(r => r.method === m); say('  ' + m.padEnd(7) + g.length + ' / ' + g.filter(r => r.over === 'win').length + '    targeted games ' + t.length + ': started ' + t.filter(r => r.finM === m).length + ', wins ' + t.filter(r => r.finM === m && r.over === 'win').length + ', avg win day ' + Math.round(t.filter(r => r.over === 'win').reduce((a, r) => a + r.day, 0) / Math.max(1, t.filter(r => r.over === 'win').length))); }
const evc = {}; HT.EV.forEach(e => evc[e.id] = 0); res.forEach(r => r.events.forEach(e => evc[e] = (evc[e] || 0) + 1));
say('\nEVENTS seen (games): ' + Object.entries(evc).map(([k, v]) => k + ' ' + v).join(', '));
const uc = {}; U.forEach(u => uc[u.id] = 0); res.forEach(r => r.bought.forEach(e => uc[e]++));
say('UPGRADES never bought: ' + (Object.entries(uc).filter(([k, v]) => !v).map(x => x[0]).join(', ') || 'none') + '   (least bought: ' + Object.entries(uc).sort((a, b) => a[1] - b[1]).slice(0, 4).map(x => x.join(' ')).join(', ') + ')');
if (!process.env.HT_NO_REPORT) fs.writeFileSync(path.join(__dirname, 'fuzz-results.json'), JSON.stringify(res.map(r => ({ pol: r.pol, origin: r.origin, diff: r.diff, seed: r.seed, over: r.over, day: r.day, finM: r.finM, wA: +r.wA.toFixed(3), wC: +r.wC.toFixed(3), viol: r.viol, events: r.events, nBought: r.bought.length }))));
if (!process.env.HT_NO_REPORT) fs.writeFileSync(path.join(__dirname, 'fuzz-report.txt'), out.join('\n'));
if (Object.keys(vg).length || !res.length) process.exitCode = 1;
