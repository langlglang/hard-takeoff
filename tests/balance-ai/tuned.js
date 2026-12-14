// The search-tuned strategy on every cell, at three ring-tapping rates. Usage: node tuned.js [games=40] [override json]
const T = require('./harness'); const n = +(process.argv[2] || 40), ov = JSON.parse(process.argv[3] || '{}');
T.withOverride(ov, () => { console.log('tuned strategy, n=' + n + ' per cell ' + JSON.stringify(ov));
for (const tap of [.7, .3, 0]) for (const d of ['easy', 'norm', 'hard']) { const row = []; const c = { win: 0, lose: 0, aligned: 0, replaced: 0, timeout: 0 }, days = [], fins = {};
  for (const o of ['sv', 'bj', 'ldn', 'os']) { const x = T.cell('tuned', o, d, n, { tap }); row.push(o + ' ' + Math.round(100 * x.win) + '%'); for (const k in c) c[k] += x.c[k]; x.rs.forEach(r => { days.push(r.day); if (r.fin) fins[r.fin] = (fins[r.fin] || 0) + 1; }); }
  console.log('tap ' + tap, d.padEnd(4), row.join(' '), '| all ' + Math.round(100 * c.win / (4 * n)) + '% [' + c.lose + '/' + c.aligned + '/' + c.replaced + '] med day ' + T.median(days) + ' (' + T.cal(T.median(days)) + ')', JSON.stringify(fins)); } });
