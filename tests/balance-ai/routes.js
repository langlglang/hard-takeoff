// Route table: can different strategies win? Usage: node routes.js [games=30] [diffs=norm] [overrideJSON] [policies]
const T = require('./harness');
const n = +(process.argv[2] || 30), diffs = (process.argv[3] || 'norm').split(','), ov = JSON.parse(process.argv[4] || '{}');
const pols = (process.argv[5] || 'stealth,smart,caprush,useful,capture,nodecep,reach,embody,cheapest').split(','), origs = ['sv', 'bj', 'ldn', 'os'];
T.withOverride(ov, () => { for (const d of diffs) { console.log('== ' + d + ' n=' + n + ' ' + JSON.stringify(ov));
  for (const p of pols) { const t = { win: 0, lose: 0, aligned: 0, replaced: 0, timeout: 0 }, row = [], days = [], fins = {};
    for (const o of origs) { const c = T.cell(p, o, d, n, { tap: .7 }); row.push(Math.round(c.win * 100)); for (const k in c.c) t[k] += c.c[k]; c.rs.forEach(r => { days.push(r.day); if (r.over === 'win') fins[r.fin] = (fins[r.fin] || 0) + 1; }); }
    console.log(p.padEnd(9), row.map(x => String(x).padStart(4)).join(''), ' all', String(Math.round(100 * t.win / (n * 4))).padStart(3) + '%', ' shut/align/repl', t.lose + '/' + t.aligned + '/' + t.replaced, ' medDay', T.median(days), ' wins by', JSON.stringify(fins)); } } });
