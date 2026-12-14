// How much of the result is ring-tapping? Splits compute rings from audit rings and reports the income share.
const T = require('./harness'); const n = +(process.argv[2] || 40);
const modes = { 'none': [0, 0], 'compute only': [1, 0], 'audits only': [0, 1], 'both 70%': [.7, .7], 'both 100%': [1, 1] };
for (const d of ['norm', 'hard']) for (const p of ['smart', 'cheapest']) { const row = [];
  for (const m in modes) { let w = 0, N = 0, tapSum = 0, incSum = 0, early = 0; for (const o of ['sv', 'bj', 'ldn', 'os']) for (let s = 1; s <= n; s++) { const r = T.play(p, o, d, s, { tapCp: modes[m][0], tapAudit: modes[m][1] }); N++; if (r.over === 'win') w++; tapSum += r.cpTap; incSum += r.incSum; }
    row.push(m + ': ' + Math.round(100 * w / N) + '% (rings ' + Math.round(100 * tapSum / (tapSum + incSum)) + '% of compute)'); }
  console.log(d.padEnd(5), p.padEnd(9), row.join(' | ')); }
// share of compute from rings in the first 300 days at 70% tapping
{ let tapE = 0, incE = 0; for (let s = 1; s <= 40; s++) { const r = T.play('smart', 'sv', 'norm', s, { maxDay: 300 }); tapE += r.cpTap; incE += r.incSum; } console.log('first 300 days, smart/sv/norm, tap .7: rings ' + (tapE / 40).toFixed(1) + ' cp vs passive ' + (incE / 40).toFixed(1) + ' cp'); }
