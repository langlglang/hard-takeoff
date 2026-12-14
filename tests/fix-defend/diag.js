// Diagnostics on top of tests/balance-oversight/lib.js: evidence over time, gate days, how games are won.
// node tests/fix-defend/diag.js pol1,pol2 [diff=norm,hard] [n=40] [cfg.json]
const path = require('path'), fs = require('fs');
const { makeEnv } = require(path.join(__dirname, '..', 'balance-oversight', 'lib.js'));
const a = process.argv.slice(2), pols = (a[0] || 'sensible').split(','), diffs = (a[1] || 'norm,hard').split(','), n = +(a[2] || 40);
const env = makeEnv(a[3] ? JSON.parse(fs.readFileSync(a[3], 'utf8')) : {});
const avg = (rs, f) => { const v = rs.map(f).filter(x => x != null); return v.length ? (v.reduce((s, x) => s + x, 0) / v.length) : NaN; };
for (const diff of diffs) for (const pol of pols) { const rs = [];
  for (const p of ['loud', 'sleeper', 'builder', 'swarm']) for (let s = 1; s <= n; s++) rs.push(env.play(pol, diff, 2000 + s, p));
  const c = {}; rs.forEach(r => c[r.over] = (c[r.over] || 0) + 1);
  console.log(diff.padEnd(5), pol.padEnd(12), 'win', (100 * rs.filter(r => r.win).length / rs.length).toFixed(0).padStart(3), JSON.stringify(c),
    '| E@100..600', [100, 200, 300, 400, 500, 600].map(d => avg(rs, r => r.Et[d]).toFixed(0)).join(' '), 'peak', avg(rs, r => r.peakE).toFixed(0),
    '| wC@', [200, 400, 600].map(d => avg(rs, r => r.wCt[d]).toFixed(2)).join(' '),
    '| finDay', avg(rs, r => r.finDay).toFixed(0), 'roll', avg(rs, r => r.rollDay).toFixed(0), 'arm', avg(rs, r => r.armDay).toFixed(0), '(' + rs.filter(r => r.armDay != null).length + ')',
    '| gate', avg(rs, r => r.gateDays).toFixed(0), 'afford', avg(rs, r => r.gateAffordDays).toFixed(0), '| inc', avg(rs, r => r.incCp).toFixed(0), 'ring', avg(rs, r => r.ringCp).toFixed(0), '| day', avg(rs, r => r.day).toFixed(0), 'minM', avg(rs, r => r.minM).toFixed(0)); }
