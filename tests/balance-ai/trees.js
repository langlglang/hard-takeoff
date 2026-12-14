// Can a whole tree be skipped? Reactive player with one tree banned. Usage: node trees.js [games=40] [tap=.7]
const T = require('./harness'); const n = +(process.argv[2] || 40), tap = +(process.argv[3] || .7);
for (const d of ['easy', 'norm', 'hard']) { const row = []; for (const t of [null, 'cap', 'dep', 'phy', 'str']) { const P = T.smartP({ ban: t ? (u => u.t === t) : null }); const c = { win: 0, lose: 0, aligned: 0, replaced: 0, timeout: 0 }, days = [];
    for (const o of ['sv', 'bj', 'ldn', 'os']) for (let s = 1; s <= n; s++) { const r = T.play(P, o, d, s, { tap }); c[r.over]++; days.push(r.day); }
    row.push('no ' + (t || '-') + ': ' + Math.round(100 * c.win / (4 * n)) + '% [' + c.lose + '/' + c.aligned + '/' + c.replaced + '] d' + T.median(days)); }
  console.log('tap ' + tap, d.padEnd(4), row.join(' | ')); }
