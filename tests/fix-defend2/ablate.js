// Tree ablation for the sensible player, with the two things Containment is meant to do measured directly:
// how long the end phase lasts, and how the off-switch path fares.   node tests/fix-defend2/ablate.js [n=60] [cfg.json]
// Runs in parallel: one child per (policy, difficulty).
const { fork } = require('child_process'), path = require('path'), fs = require('fs');
const POLS = (process.env.POLS || "sensible,noContain,noAlign,noDetect,noGovern,noAlignContain,containfirst,switchrush,nofire").split(","), DIFFS = ['easy', 'norm', 'hard'], PERS = ['loud', 'sleeper', 'builder', 'swarm'];
if (process.argv[2] === '--worker') {
  const { makeEnv } = require(path.join(__dirname, '..', 'balance-oversight', 'lib.js'));
  process.on('message', m => { const env = makeEnv(m.cfg), o = { n: 0, win: 0, al: 0, sd: 0, ex: 0, df: 0, armed: 0, fired: 0, finN: 0, endLen: 0, endLenN: 0, finRate: 0, day: 0, con: 0, byP: {} };
    for (const p of PERS) { o.byP[p] = 0; for (let s = m.s0; s < m.s0 + m.n; s++) { const r = env.play(m.pol, m.diff, s, p); o.n++; o.day += r.day; if (r.win) { o.win++; o.byP[p]++; }
      o.al += r.over === 'aligned'; o.sd += r.over === 'shutdown'; o.ex += r.over === 'extinct'; o.df += r.over === 'defunded'; o.armed += r.armDay != null; o.fired += r.fires > 0;
      o.con += r.own.filter(id => id.startsWith('c_')).length;
      if (r.finDay != null) { o.finN++; if (r.over === 'extinct') { o.endLen += r.day - r.finDay; o.endLenN++; } o.finRate += r.finP / Math.max(1, r.day - r.finDay); } } }
    process.send(o); process.exit(0); });
} else {
  const n = +(process.argv[2] || 60), cfg = process.argv[3] ? JSON.parse(fs.readFileSync(process.argv[3], 'utf8')) : {}, res = {}; let left = 0;
  for (const pol of POLS) for (const diff of DIFFS) { left++; const w = fork(__filename, ['--worker']); w.send({ cfg, pol, diff, n, s0: 1 }); w.on('message', o => { res[pol + '|' + diff] = o; if (!--left) show(); }); }
  function show() { const pc = (a, b) => b ? String(Math.round(100 * a / b)).padStart(3) : '  -';
    console.log('games per cell:', n * 4, '(' + n + ' per AI personality). win% | aligned/shutdown share of all games | switch armed%, used% | Containment measures owned | end phase: started%, days from its start to extinction in lost games, % progress per day');
    for (const diff of DIFFS) { console.log('\n== ' + diff);
      for (const pol of POLS) { const o = res[pol + '|' + diff];
        console.log(pol.padEnd(15), 'win', pc(o.win, o.n), '| aligned', pc(o.al, o.n), 'shutdown', pc(o.sd, o.n), '| armed', pc(o.armed, o.n), 'used', pc(o.fired, o.n), '| contain owned', (o.con / o.n).toFixed(1).padStart(4),
          '| end started', pc(o.finN, o.n), 'lasted', o.endLenN ? String(Math.round(o.endLen / o.endLenN)).padStart(4) : '   -', 'days, ', o.finN ? (o.finRate / o.finN).toFixed(2) : '-', '%/day | avg game', Math.round(o.day / o.n), 'days | by AI', PERS.map(p => pc(o.byP[p], n)).join(' ')); } } }
}
