// Automatic tuner. Panel of three plausible humans (sensible, tdonly, casual). Alternates:
//   1) nudge each personality's inc so its panel win rate moves toward the all-personality mean (norm+hard),
//   2) bisect DIFF[d].ai for each difficulty so the panel mean hits the target.
// node tuner.js cfg/start.json cfg/result.json [rounds=5] [n=60]
const { execFileSync } = require('child_process'), fs = require('fs');
const PANEL = (process.env.PANEL || 'sensible,tdonly,casual').split(','), PERS = ['loud', 'sleeper', 'builder', 'swarm'], TARGET = { easy: 87, norm: 65, hard: 30 };
const cfg = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), outF = process.argv[3], rounds = +(process.argv[4] || 5), n = +(process.argv[5] || 60);
const BASE = { loud: 1, sleeper: 1.08, builder: 1.32, swarm: .9 }, AI0 = { easy: .82, norm: .92, hard: 1.03 };
cfg.PERS = cfg.PERS || {}; cfg.DIFF = cfg.DIFF || {};
for (const p of PERS) { cfg.PERS[p] = cfg.PERS[p] || {}; if (cfg.PERS[p].inc == null) cfg.PERS[p].inc = BASE[p]; }
for (const d in AI0) { cfg.DIFF[d] = cfg.DIFF[d] || {}; if (cfg.DIFF[d].ai == null) cfg.DIFF[d].ai = AI0[d]; }
function run(diffs) { fs.writeFileSync('out/_tune_cfg.json', JSON.stringify(cfg));
  execFileSync('node', ['run.js', '--cfg', 'out/_tune_cfg.json', '--pol', PANEL.join(','), '--n', n, '--diff', diffs.join(','), '--jobs', '22', '--out', 'out/_tune_res.json'], { stdio: ['ignore', 'ignore', 'inherit'] });
  const R = JSON.parse(fs.readFileSync('out/_tune_res.json')).res, o = {};
  for (const d of diffs) { o[d] = { p: {} }; let t = 0; for (const p of PERS) { let w = 0; for (const pol of PANEL) w += 100 * R[pol + '|' + d + '|' + p].win / n / PANEL.length; o[d].p[p] = w; t += w / 4; } o[d].mean = t; }
  return o; }
const show = o => Object.keys(o).map(d => d + ' ' + o[d].mean.toFixed(0) + ' [' + PERS.map(p => o[d].p[p].toFixed(0)).join(' ') + ']').join('  ');
for (let r = 0; r < rounds; r++) {
  let o = run(['norm', 'hard']);
  const dev = {}; for (const p of PERS) dev[p] = ((o.norm.p[p] - o.norm.mean) + (o.hard.p[p] - o.hard.mean)) / 2;
  for (const p of PERS) cfg.PERS[p].inc = +(cfg.PERS[p].inc * (1 + Math.max(-.08, Math.min(.08, dev[p] / 100 * .35)))).toFixed(3);
  console.log('round', r, show(o), '-> inc', PERS.map(p => p + ' ' + cfg.PERS[p].inc).join(' '));
  for (const d of ['easy', 'norm', 'hard']) { let lo = cfg.DIFF[d].ai * .85, hi = cfg.DIFF[d].ai * 1.3, best = null;
    for (let k = 0; k < 6; k++) { cfg.DIFF[d].ai = +((lo + hi) / 2).toFixed(3); const m = run([d])[d]; if (!best || Math.abs(m.mean - TARGET[d]) < Math.abs(best.m - TARGET[d])) best = { ai: cfg.DIFF[d].ai, m: m.mean, p: m.p }; if (m.mean > TARGET[d]) lo = cfg.DIFF[d].ai; else hi = cfg.DIFF[d].ai; }
    cfg.DIFF[d].ai = best.ai; console.log('   ', d, 'ai', best.ai, 'panel', best.m.toFixed(0), '[' + PERS.map(p => best.p[p].toFixed(0)).join(' ') + ']'); }
  fs.writeFileSync(outF, JSON.stringify(cfg, null, 1));
}
