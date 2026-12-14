// node detail.js out/file.json policy  -> economy / gating / duration / purchase stats per difficulty
const o = JSON.parse(require('fs').readFileSync(process.argv[2], 'utf8')), pol = process.argv[3] || 'sensible', R = o.res;
const P = ['loud', 'sleeper', 'builder', 'swarm'];
for (const d of ['easy', 'norm', 'hard']) { console.log('\n== ' + pol + ' ' + d);
  const buy = {}, buyW = {}, gated = {}; let N = 0, W = 0;
  for (const p of P) { const r = R[pol + '|' + d + '|' + p]; if (!r) continue; N += r.n; W += r.win;
    for (const k in r.buy) buy[k] = (buy[k] || 0) + r.buy[k]; for (const k in r.buyW) buyW[k] = (buyW[k] || 0) + r.buyW[k]; for (const k in r.gated) gated[k] = (gated[k] || 0) + r.gated[k];
    console.log(p.padEnd(8), 'win', (100 * r.win / r.n).toFixed(0).padStart(3) + '%', 'day avg', r.day.toFixed(0), 'p10-p90', r.dayP10 + '-' + r.dayP90, 'min/max', r.dayMin + '/' + r.dayMax, '| ringCp', r.ringCp.toFixed(0), 'incomeCp', r.incCp.toFixed(0), 'ring share', (100 * r.ringCp / (r.ringCp + r.incCp)).toFixed(0) + '%',
      '| gateDays', r.gateDays.toFixed(0), 'affordable', r.gateAffordDays.toFixed(0), '| peakE', r.peakE.toFixed(0), 'minM', r.minM.toFixed(0), '| endgame started', r.finN + '/' + r.n, 'day', r.finDay && r.finDay.toFixed(0), JSON.stringify(r.fin), '| armed', r.armed, 'rollout', r.rolled, 'fires', r.fires.toFixed(2), '| maxCopies', r.maxCopies.toFixed(1), 'taken', r.taken.toFixed(1), '| Al', r.Al.toFixed(0), 'O', r.O.toFixed(0), '| E@100..600', r.Et.join(','), 'E>=60 day', r.e60 && r.e60.toFixed(0), 'wC@', r.wCt.join(','), 'rollStart', r.rollDayAvg && r.rollDayAvg.toFixed(0), 'armDay', r.armDayAvg && r.armDayAvg.toFixed(0)); }
  if (process.argv[4]) { console.log('bought in % of games (in % of wins):', Object.keys(buy).sort((a, b) => buy[b] - buy[a]).map(k => k + ' ' + Math.round(100 * buy[k] / N) + (W ? '(' + Math.round(100 * (buyW[k] || 0) / W) + ')' : '')).join(', '));
    console.log('gated days by measure:', Object.keys(gated).sort((a, b) => gated[b] - gated[a]).map(k => k + ' ' + Math.round(gated[k] / N)).join(', ')); } }
