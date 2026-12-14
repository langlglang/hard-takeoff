// Which upgrades does the tuned (100%-winning) strategy never own when the endgame starts / at the end?
const T = require('./harness'); const atFin = {}, atEnd = {}; let N = 0, W = 0;
for (const d of ['easy', 'norm', 'hard']) for (const o of ['sv', 'bj', 'ldn', 'os']) for (let s = 1; s <= 40; s++) { const r = T.play('tuned', o, d, s, {}); N++; if (r.over === 'win') W++; (r.ownAtFin || []).forEach(id => atFin[id] = (atFin[id] || 0) + 1); r.own.forEach(id => atEnd[id] = (atEnd[id] || 0) + 1); }
console.log('games', N, 'wins', W);
const rows = T.U.map(u => [u.id, u.t, u.c, (atFin[u.id] || 0) / N, (atEnd[u.id] || 0) / N]).sort((a, b) => a[3] - b[3]);
rows.forEach(r => console.log(r[0].padEnd(11), r[1], String(r[2]).padStart(3), 'owned at endgame start ' + (100 * r[3]).toFixed(0).padStart(3) + '%', ' at game end ' + (100 * r[4]).toFixed(0).padStart(3) + '%'));
const never = rows.filter(r => r[3] === 0); console.log('never owned before the endgame: ' + never.length + ' upgrades, ' + never.reduce((t, r) => t + r[2], 0) + ' compute of ' + T.U.reduce((t, u) => t + u.c, 0) + ' total: ' + never.map(r => r[0]).join(', '));
