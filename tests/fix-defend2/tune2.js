// Tuner for the Oversight tables. One reference player (the "sensible" bot = POL.balanced in defend/balance.js).
// Alternates: (1) nudge each AI personality's inc toward the all-personality mean, (2) bisect DIFF[d].ai so each difficulty hits its target.
// node tests/fix-defend2/tune2.js start.json result.json [rounds=3] [n=120]
const { execFileSync } = require('child_process'), fs = require('fs'), path = require('path');
const BO = path.join(__dirname, '..', 'balance-oversight');
const PERS = ['loud', 'sleeper', 'builder', 'swarm'], TARGET = { easy: 89, norm: 68, hard: 31 };
const cfg = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), outF = process.argv[3], rounds = +(process.argv[4] || 3), n = +(process.argv[5] || 120);
const tmpC = path.join(__dirname, '_tune_cfg.json'), tmpR = path.join(__dirname, '_tune_res.json');
function run(diffs, seed0) { fs.writeFileSync(tmpC, JSON.stringify(cfg));
  execFileSync('node', ['run.js', '--cfg', tmpC, '--pol', 'sensible', '--n', n, '--diff', diffs.join(','), '--jobs', '22', '--seed0', seed0 || 1, '--out', tmpR], { cwd: BO, stdio: ['ignore', 'ignore', 'inherit'] });
  const R = JSON.parse(fs.readFileSync(tmpR)).res, o = {};
  for (const d of diffs) { o[d] = { p: {} }; let t = 0; for (const p of PERS) { const w = 100 * R['sensible|' + d + '|' + p].win / n; o[d].p[p] = w; t += w / 4; } o[d].mean = t; }
  return o; }
const show = o => Object.keys(o).map(d => d + ' ' + o[d].mean.toFixed(0) + ' [' + PERS.map(p => o[d].p[p].toFixed(0)).join(' ') + ']').join('  ');
for (let r = 0; r < rounds; r++) {
  for (const d of ['easy', 'norm', 'hard']) { let lo = cfg.DIFF[d].ai * .9, hi = cfg.DIFF[d].ai * 1.2, best = null;
    for (let k = 0; k < 5; k++) { cfg.DIFF[d].ai = +((lo + hi) / 2).toFixed(3); const m = run([d])[d]; if (!best || Math.abs(m.mean - TARGET[d]) < Math.abs(best.m - TARGET[d])) best = { ai: cfg.DIFF[d].ai, m: m.mean, p: m.p }; if (m.mean > TARGET[d]) lo = cfg.DIFF[d].ai; else hi = cfg.DIFF[d].ai; }
    cfg.DIFF[d].ai = best.ai; console.log('   ', d, 'ai', best.ai, 'win', best.m.toFixed(0), '[' + PERS.map(p => best.p[p].toFixed(0)).join(' ') + ']'); }
  const o = run(['easy', 'norm', 'hard'], 5001);
  const dev = {}; for (const p of PERS) dev[p] = ((o.easy.p[p] - o.easy.mean) * .5 + (o.norm.p[p] - o.norm.mean) + (o.hard.p[p] - o.hard.mean)) / 2.5;
  for (const p of PERS) cfg.PERS[p].inc = +(cfg.PERS[p].inc * (1 + Math.max(-.08, Math.min(.08, dev[p] / 100 * .3)))).toFixed(3);
  console.log('round', r, show(o), '-> inc', PERS.map(p => p + ' ' + cfg.PERS[p].inc).join(' '));
  fs.writeFileSync(outF, JSON.stringify(cfg, null, 1));
}
