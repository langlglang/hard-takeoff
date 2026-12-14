// Main matrix: strategies x difficulties x origins. Usage: node matrix.js [games=40] [tap=.7] [out.json]
const T = require('./harness'); const fs = require('fs'), path = require('path');
const n = +(process.argv[2] || 40), tap = +(process.argv[3] || .7), out = process.argv[4] || 'matrix.json';
const pols = Object.keys(T.POL), diffs = ['easy', 'norm', 'hard'], origs = ['sv', 'bj', 'ldn', 'os'];
const ov = JSON.parse(process.argv[5] || '{}'); if (process.argv[5]) console.log('OVERRIDE ' + process.argv[5]);
const res = []; const t0 = Date.now();
T.withOverride(ov, () => {
for (const d of diffs) { console.log('\n== ' + d + '  (n=' + n + ' per cell, tap ' + tap + ')');
  console.log('policy'.padEnd(9), origs.map(o => (o + ' win%').padStart(8)).join(''), '  all%  medDay  ends(cal)  medWinDay  loss kinds (shutdown/aligned/replaced)  finishers used');
  for (const p of pols) { const row = [], tot = { win: 0, lose: 0, aligned: 0, replaced: 0, timeout: 0 }, days = [], wd = [], fins = {};
    for (const o of origs) { const c = T.cell(p, o, d, n, { tap }); row.push(c.win); for (const k in c.c) tot[k] += c.c[k]; c.rs.forEach(r => { days.push(r.day); if (r.over === 'win') wd.push(r.day); if (r.fin) fins[r.fin] = (fins[r.fin] || 0) + 1; });
      res.push({ pol: p, diff: d, orig: o, n, c: c.c, med: c.med, medWin: c.medWin, fins: c.fins, finWin: c.finWin, reached: c.reached }); }
    const N = n * origs.length, md = T.median(days);
    console.log(p.padEnd(9), row.map(w => (Math.round(w * 100) + '%').padStart(8)).join(''), (Math.round(100 * tot.win / N) + '%').padStart(6), String(md).padStart(7), (T.cal(md) + ' ' + T.yrs(md)).padStart(13), String(T.median(wd) || '-').padStart(8), '  ', (tot.lose + '/' + tot.aligned + '/' + tot.replaced + (tot.timeout ? ' TIMEOUT ' + tot.timeout : '')).padEnd(14), Object.keys(fins).sort((a, b) => fins[b] - fins[a]).map(k => k + ':' + fins[k]).join(' ')); } }
});
fs.writeFileSync(path.join(__dirname, out), JSON.stringify(res));
console.log('\n' + ((Date.now() - t0) / 1000).toFixed(0) + 's');
