// Compact difficulty table under an override. Usage: node tune.js <label> '<override json>' [games=40] [taps=.7,.3] [policies]
const T = require('./harness'); const a = process.argv.slice(2), label = a[0] || 'baseline', ov = JSON.parse(a[1] || '{}'), n = +(a[2] || 40), taps = (a[3] || '.7,.3').split(',').map(Number), pols = (a[4] || 'smart,stealth,reach,nodecep,cheapest,random').split(',');
T.withOverride(ov, () => { console.log('## ' + label + ' ' + JSON.stringify(ov) + '  (4 origins x ' + n + ' = ' + 4 * n + ' games per entry; win% [shutdown/aligned/replaced] median day)');
  for (const tap of taps) for (const d of ['easy', 'norm', 'hard']) { const row = [];
    for (const p of pols) { const c = { win: 0, lose: 0, aligned: 0, replaced: 0, timeout: 0 }, days = []; for (const o of ['sv', 'bj', 'ldn', 'os']) for (let s = 1; s <= n; s++) { const r = T.play(p, o, d, s, { tap }); c[r.over]++; days.push(r.day); }
      row.push(p + ' ' + (Math.round(100 * c.win / (4 * n)) + '%').padStart(4) + ' [' + c.lose + '/' + c.aligned + '/' + c.replaced + '] d' + T.median(days)); }
    console.log('tap ' + tap, d.padEnd(4), row.join(' | ')); } });
