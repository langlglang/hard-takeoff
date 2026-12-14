// Balance driver for the index.html fixer. Uses the balance tester's harness (tests/balance-ai/harness.js) unchanged.
// Usage: node bal.js [games=20] [policies=human,smart,tuned,reach,cheapest,random] [diffs=easy,norm,hard] [overrideJSON] [tap=.7]
// "human" is a sensible but imperfect player: the harness's meter-aware "smart" valuation, but it only opens the
// upgrade screen every 5 days, makes one purchase in four on impulse (a random affordable upgrade), taps 55% of rings,
// and answers one decision in four at random.
const path = require('path');
const T = require(path.join(__dirname, '..', 'balance-ai', 'harness.js'));
const a = process.argv.slice(2), n = +(a[0] || 20), pols = (a[1] || 'human,smart,tuned,reach,cheapest,random').split(','), diffs = (a[2] || 'easy,norm,hard').split(','), ov = a[3] ? JSON.parse(a[3]) : {}, tap = +(a[4] || .7);
const sm = T.smartP({});
const impulse = g => { const a = T.U.filter(u => !g.own[u.id] && T.reqOk(g, u) && g.cp >= u.c); if (a.length) T.HT.buy(a[T.rnd() * a.length | 0].id); };
T.POL.human = { tap: .55, buy: g => { if (g.day % 5 === 0) T.rnd() < .25 ? impulse(g) : sm.buy(g); }, ev: (g, e) => T.rnd() < .25 ? T.evPick(g, e, T.W_RANDOM) : T.evPick(g, e, T.W_SMART), fin: T.finFast };
const origs = ['sv', 'bj', 'ldn', 'os'];
if (a[3]) console.log('OVERRIDE ' + a[3]);
T.withOverride(ov, () => { for (const d of diffs) { console.log('== ' + d + ' (n=' + n + ' per origin)');
  for (const p of pols) { const P = T.POL[p], tot = { win: 0, lose: 0, aligned: 0, replaced: 0, timeout: 0 }, row = [], wd = [], fins = {};
    for (const o of origs) { const c = T.cell(p, o, d, n, { tap: P.tap == null ? tap : P.tap }); row.push(c.win); for (const k in c.c) tot[k] += c.c[k]; c.rs.forEach(r => { if (r.over === 'win') wd.push(r.day); if (r.fin) fins[r.fin] = (fins[r.fin] || 0) + 1; }); }
    console.log(p.padEnd(9), row.map(w => (Math.round(w * 100) + '%').padStart(5)).join(''), ' all ' + (Math.round(100 * tot.win / (n * 4)) + '%').padStart(4), ' winDay ' + String(T.median(wd) || '-').padStart(5), ' s/a/r ' + (tot.lose + '/' + tot.aligned + '/' + tot.replaced).padEnd(10), Object.keys(fins).sort((x, y) => fins[y] - fins[x]).slice(0, 5).map(k => k + ':' + fins[k]).join(' ')); } } });
