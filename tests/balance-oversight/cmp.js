// node cmp.js "pol1,pol2" file1 file2 ... -> compact clock comparison per difficulty x AI type
const fs = require('fs'); const pols = process.argv[2].split(','); const A = {};
for (const f of process.argv.slice(3)) Object.assign(A, JSON.parse(fs.readFileSync(f)).res);
for (const d of ['easy', 'norm', 'hard']) for (const p of ['loud', 'sleeper', 'builder', 'swarm']) { console.log('--', d, p);
  for (const pol of pols) { const r = A[pol + '|' + d + '|' + p]; if (!r || !r.Et) continue;
    console.log(pol.padEnd(13), 'win', String(Math.round(100 * r.win / r.n)).padStart(3), 'endgame start', r.finDay && r.finDay.toFixed(0), '(' + r.finN + '/' + r.n + ')', 'rollout start', r.rollDayAvg && r.rollDayAvg.toFixed(0), 'armed', r.armed, 'end', r.day.toFixed(0), '| E@100..600', r.Et.join(','), '| wC@', r.wCt.join(','), '| own', r.nOwn.toFixed(0), 'ringCp', r.ringCp.toFixed(0), 'incCp', r.incCp.toFixed(0), 'minM', r.minM.toFixed(0), 'copies', r.maxCopies.toFixed(1)); } }
