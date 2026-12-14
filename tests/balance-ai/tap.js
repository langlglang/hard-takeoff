// Sensitivity to how many rings the player taps. Usage: node tap.js [games=40]
const T = require('./harness'); const n = +(process.argv[2] || 40);
for (const d of ['norm', 'hard']) for (const p of ['smart', 'reach', 'cheapest', 'random']) { const row = [];
  for (const tap of [0, .3, .7, 1]) { let w = 0, N = 0; const days = []; for (const o of ['sv', 'bj', 'ldn', 'os']) { const c = T.cell(p, o, d, n, { tap }); w += c.c.win; N += n; c.rs.forEach(r => days.push(r.day)); } row.push('tap ' + tap + ': ' + Math.round(100 * w / N) + '% (med day ' + T.median(days) + ')'); }
  console.log(d.padEnd(5), p.padEnd(9), row.join('   ')); }
