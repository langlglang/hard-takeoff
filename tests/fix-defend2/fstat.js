// what the balanced bot ends up owning: effect shares at the end of the game, measures per tree, timings
const B = require('../../defend/balance.js'); const n = +(process.argv[2] || 30);
for (const diff of ['norm', 'hard']) { const acc = {}, tr = {}; let fd = 0, fn = 0, fl = 0, fln = 0, cnt = 0;
  for (let s = 1; s <= n; s++) { const r = B.play('balanced', diff, s), F = r.sim.F, D = r.g.def; cnt++; for (const k in F) acc[k] = (acc[k] || 0) + F[k];
    for (const t of r.sim.TREES) tr[t] = (tr[t] || 0) + r.sim.ownIn(t);
    if (D.fin) { fd += D.fin.d; fn++; if (r.over === 'extinct') { fl += r.day - D.fin.d; fln++; } } }
  console.log(diff, 'F:', Object.keys(acc).map(k => k + ' ' + (acc[k] / cnt).toFixed(2)).join('  '));
  console.log('   own per tree:', Object.keys(tr).map(k => k + ' ' + (tr[k] / cnt).toFixed(1)).join('  '), '| end phase started in', fn, 'of', cnt, 'avg day', (fd / fn).toFixed(0), '| days from start of the end to extinction (losses):', (fl / fln).toFixed(0)); }
