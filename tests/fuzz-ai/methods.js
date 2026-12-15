// Every extinction method, every origin x difficulty: a player who saves for the method's prerequisite chain,
// then picks that method at the "Finish it" decision. Usage: node tests/fuzz-ai/methods.js [seeds=2]
// HT_FUZZ_CELLS=n: each method plays only n of the 12 origin x difficulty cells (rotating). HT_NO_REPORT=1: do not rewrite methods-report.txt.
// Exit code 1 on any invariant violation, or if a method can never be started.
const { makeEnv, playGame } = require('./harness');
const env = makeEnv(1), { HT, core } = env, U = HT.U, SEEDS = +process.argv[2] || 2;
function chain(id, out) { out = out || []; for (const q of core.UI[id].q || []) chain(q, out); if (!out.includes(id)) out.push(id); return out; }
const BASE = ['chat', 'cot', 'syco', 'phone', 'api'];
let seedN = 77000, total = 0, viol = [], lines = [], rot = 0; const never = [];
const CELLS = Object.keys(core.ORIG).flatMap(o => Object.keys(core.DIFF).map(d => [o, d])), QUICK = +process.env.HT_FUZZ_CELLS || 0;
for (const m of Object.keys(core.FIN)) {
  const k = HT.EV[0].ch.findIndex(c => new RegExp("m:'" + m + "'").test(c.go.toString())), need = HT.EV[0].ch[k].q, pre = BASE.concat(need ? chain(need) : []).filter((x, i, a) => a.indexOf(x) === i);
  const pol = { name: 'strict_' + m, tapCp: .9, tapAudit: .9,
    buy(a) { const nx = pre.find(id => !a.G.own[id]); if (nx) { if (a.canBuy(core.UI[nx])) a.buy(nx); return; } const c = U.filter(a.canBuy).sort((x, y) => x.c - y.c); if (c.length) a.buy(c[0].id); },
    ev(a, info) { if (info.id === 'endgame') return info.enabled.includes(k) ? k : info.enabled[info.enabled.length - 1]; const g0 = core.G; let best = info.enabled[0], bs = -1e9;
      for (const i of info.enabled) { const g = JSON.parse(JSON.stringify(g0)); core.G = g; try { info.e.ch[i].go(); } finally { core.G = g0; } const sc = -g.S - 1.5 * g.O - 1.2 * (g.Al || 0) - (g.R || 0) + 60 * core.world(g.C) + 20 * core.world(g.A) + .5 * g.cp - (g.slowUntil > g0.day ? (g.slowUntil - g0.day) * .15 : 0); if (sc > bs) { bs = sc; best = i; } } return best; } };
  const rs = []; for (const [o, d] of (QUICK ? Array.from({ length: Math.min(QUICK, CELLS.length) }, () => CELLS[rot++ % CELLS.length]) : CELLS)) for (let s = 0; s < SEEDS; s++) { const r = playGame(env, { origin: o, diff: d, policy: pol, seed: ++seedN * 31 + 7 }); rs.push(r); total++; r.viol.forEach(v => viol.push(pol.name + '/' + o + '/' + d + ': ' + v)); }
  const st = rs.filter(r => r.finM === m), w = st.filter(r => r.over === 'win'), finLen = w.map(r => r.day - r.G.hist.length * 0); // days
  const durs = w.map(r => { let d = 0; return r.day; });
  if (!st.length) never.push(m);
  lines.push(m.padEnd(7) + ' needs ' + String(need || '-').padEnd(9) + ' games ' + rs.length + '  method started ' + st.length + '  wins ' + w.length + '  other endings ' + JSON.stringify(rs.filter(r => r.over !== 'win').reduce((a, r) => (a[r.over] = (a[r.over] || 0) + 1, a), {})) + '  avg win day ' + Math.round(w.reduce((a, r) => a + r.day, 0) / Math.max(1, w.length)) + '  max O at win ' + Math.round(Math.max(0, ...w.map(r => r.O))));
}
console.log('games ' + total + ', violations ' + viol.length); viol.slice(0, 20).forEach(v => console.log('  ' + v)); lines.forEach(l => console.log(l));
if (never.length) console.log('methods never started: ' + never.join(', '));
if (viol.length || (never.length && !QUICK)) process.exitCode = 1;   // in quick mode too few games are played to expect every method to start
if (!process.env.HT_NO_REPORT) require('fs').writeFileSync(require('path').join(__dirname, 'methods-report.txt'), 'games ' + total + ', violations ' + viol.length + '\n' + viol.join('\n') + '\n' + lines.join('\n'));
