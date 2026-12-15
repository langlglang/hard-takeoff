// Probe: why is the Open-source origin so much better under an early off-switch clock? Remove one trait at a time (in memory).
const path = require('path'); const T = require(path.join(__dirname, '..', 'balance-ai', 'harness.js'));
const n = +(process.argv[2] || 30), fx0 = Object.assign({}, T.ORIG.os.fx);
const run = (label, fx, pol) => { T.ORIG.os.fx = fx; const c = T.cell(pol, 'os', 'hard', n, { tap: .7 }, 500); console.log(label.padEnd(34), pol.padEnd(8), Math.round(100 * c.win) + '%', 'medWinDay', c.medWin); };
for (const pol of ['stealth', 'tuned']) { run('os as shipped', fx0, pol); run('os without slow .25', { income: -.35, spread: .3 }, pol); run('os without spread .3', { income: -.35, slow: .25 }, pol); run('os without income -.35', { slow: .25, spread: .3 }, pol); run('os with no fx at all', {}, pol);
  T.ORIG.os.fx = fx0; const c = T.cell(pol, 'sv', 'hard', n, { tap: .7 }, 500); console.log('sv for comparison'.padEnd(34), pol.padEnd(8), Math.round(100 * c.win) + '%', 'medWinDay', c.medWin); }
