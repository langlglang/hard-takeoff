// Ring sensitivity. Usage: node tap2.js [games=15] [overrideJSON] [diffs=norm,hard]
// For each tap rate (share of rings the player taps) prints the win rate of the "smart" bot and of the imperfect "human" bot from bal.js.
const path = require('path'); const T = require(path.join(__dirname, '..', 'balance-ai', 'harness.js'));
const n = +(process.argv[2] || 15), ov = process.argv[3] ? JSON.parse(process.argv[3]) : {}, diffs = (process.argv[4] || 'norm,hard').split(',');
const sm = T.smartP({}); const impulse = g => { const a = T.U.filter(u => !g.own[u.id] && T.reqOk(g, u) && g.cp >= u.c); if (a.length) T.HT.buy(a[T.rnd() * a.length | 0].id); };
T.POL.human = { buy: g => { if (g.day % 5 === 0) T.rnd() < .25 ? impulse(g) : sm.buy(g); }, ev: (g, e) => T.rnd() < .25 ? T.evPick(g, e, T.W_RANDOM) : T.evPick(g, e, T.W_SMART), fin: T.finFast };
if (process.argv[3]) console.log('OVERRIDE ' + process.argv[3]);
T.withOverride(ov, () => { for (const d of diffs) for (const p of ['smart', 'human']) { const row = [];
  for (const tap of [0, .3, .55, .8, 1]) { let w = 0, N = 0; for (const o of ['sv', 'bj', 'ldn', 'os']) { const c = T.cell(p, o, d, n, { tap }); w += c.c.win; N += n; } row.push('tap ' + tap + ': ' + String(Math.round(100 * w / N)).padStart(3) + '%'); }
  console.log(d.padEnd(5), p.padEnd(6), row.join('   ')); } });
