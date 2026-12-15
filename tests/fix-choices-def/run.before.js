// tests/balance-oversight/run.js, but with the rules, data and scripted player as they were before the choice rework (sim.before.js, data.before.js, lib.before.js).
process.env.SIMJS = require('path').join(__dirname, 'sim.before.js');
// Parallel runner. node run.js --cfg cfg/base.json --pol sensible,taps0 --n 60 [--diff easy,norm,hard] [--pers loud,...] [--out out/x.json] [--jobs 16]
// Seeds 1..n are the same for every cell, so policies and configs are compared on identical random streams.
const { fork } = require('child_process'), fs = require('fs'), path = require('path'), os = require('os');
const { makeEnv } = require('./lib.before.shim');
const DIFFS = ['easy', 'norm', 'hard'], PERSK = ['loud', 'sleeper', 'builder', 'swarm'];
function agg(rs) { const n = rs.length, c = {}, sum = k => rs.reduce((t, r) => t + (r[k] || 0), 0), wins = rs.filter(r => r.win), days = rs.map(r => r.day).sort((a, b) => a - b);
  rs.forEach(r => c[r.over] = (c[r.over] || 0) + 1);
  const acts = {}; rs.forEach(r => { for (const k in r.acts) acts[k] = (acts[k] || 0) + r.acts[k]; });
  const buy = {}, buyW = {}; rs.forEach(r => r.own.forEach(id => { buy[id] = (buy[id] || 0) + 1; if (r.win) buyW[id] = (buyW[id] || 0) + 1; }));
  const gated = {}; rs.forEach(r => { for (const k in r.gated) gated[k] = (gated[k] || 0) + r.gated[k]; });
  const fin = {}; rs.forEach(r => { if (r.finM) fin[r.finM] = (fin[r.finM] || 0) + 1; });
  const finDays = rs.filter(r => r.finDay != null).map(r => r.finDay);
  return { n, win: wins.length, c, day: sum('day') / n, dayMed: days[n >> 1], dayMin: days[0], dayMax: days[n - 1], dayP10: days[Math.floor(n * .1)], dayP90: days[Math.floor(n * .9)],
    winDay: wins.length ? wins.reduce((t, r) => t + r.day, 0) / wins.length : null, nOwn: sum('nOwn') / n, forced: sum('forced') / n, fires: sum('fires') / n, acts, buy, buyW,
    ringCp: sum('ringCp') / n, incCp: sum('incCp') / n, gateDays: sum('gateDays') / n, gateAffordDays: sum('gateAffordDays') / n, gated, peakE: sum('peakE') / n, minM: sum('minM') / n,
    maxCopies: sum('maxCopies') / n, taken: sum('taken') / n, fin, finN: finDays.length, finDay: finDays.length ? finDays.reduce((a, b) => a + b, 0) / finDays.length : null,
    Et: [100,200,300,400,500,600].map(d => { const v = rs.filter(r => r.Et[d] != null); return v.length ? +(v.reduce((t, r) => t + r.Et[d], 0) / v.length).toFixed(0) : null; }), wCt: [100,200,300,400,500,600].map(d => { const v = rs.filter(r => r.wCt[d] != null); return v.length ? +(v.reduce((t, r) => t + r.wCt[d], 0) / v.length).toFixed(2) : null; }), e60: (v => v.length ? v.reduce((t, r) => t + r.e60, 0) / v.length : null)(rs.filter(r => r.e60 != null)), rollDayAvg: (v => v.length ? v.reduce((t, r) => t + r.rollDay, 0) / v.length : null)(rs.filter(r => r.rollDay != null)), armDayAvg: (v => v.length ? v.reduce((t, r) => t + r.armDay, 0) / v.length : null)(rs.filter(r => r.armDay != null)), armed: rs.filter(r => r.armDay != null).length, rolled: rs.filter(r => r.rollDay != null).length, Al: sum('Al') / n, O: sum('O') / n, aiOwn: sum('aiOwn') / n, timeout: c.timeout || 0 }; }

if (process.argv[2] === '--worker') {
  let env = null;
  process.on('message', m => { if (m.cfg) { env = makeEnv(m.cfg); return; } if (m.quit) process.exit(0);
    const rs = []; for (let s = m.s0; s < m.s0 + m.n; s++) rs.push(env.play(m.pol, m.diff, s, m.pers));
    process.send({ key: m.key, a: agg(rs) }); });
} else {
  const a = process.argv.slice(2), arg = (k, d) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : d; };
  const cfgFile = arg('cfg'), cfg = cfgFile ? JSON.parse(fs.readFileSync(cfgFile, 'utf8')) : {};
  const pols = arg('pol', 'sensible').split(','), n = +arg('n', 60), s0 = +arg('seed0', 1), diffs = arg('diff', DIFFS.join(',')).split(','), pers = arg('pers', PERSK.join(',')).split(',');
  const jobs = Math.min(+arg('jobs', 14), os.cpus().length), out = arg('out');
  const tasks = []; for (const pol of pols) for (const diff of diffs) for (const p of pers) tasks.push({ key: pol + '|' + diff + '|' + p, pol, diff, pers: p, n, s0 });
  const res = {}; let done = 0, live = 0; const t0 = Date.now();
  const finish = () => { const o = { cfg, n, res }; if (out) fs.writeFileSync(out, JSON.stringify(o));
    // table
    const pc = (w, t) => String(Math.round(100 * w / t)).padStart(3);
    console.log('cfg', cfgFile || '(shipped game)', '| games per cell', n, '| total', tasks.length * n, '| ' + ((Date.now() - t0) / 1000).toFixed(0) + 's');
    for (const diff of diffs) { console.log('\n== ' + diff + '   win% by AI type [' + pers.join(' ') + '] | all | spread | aligned/shutdown/extinct/defunded | avg day (med) | own | forced | acts');
      for (const pol of pols) { let w = 0, t = 0, al = 0, sd = 0, ex = 0, df = 0, day = 0, med = 0, own = 0, fo = 0, to = 0; const cells = [], ac = {};
        for (const p of pers) { const r = res[pol + '|' + diff + '|' + p]; cells.push(100 * r.win / r.n); w += r.win; t += r.n; al += r.c.aligned || 0; sd += r.c.shutdown || 0; ex += r.c.extinct || 0; df += r.c.defunded || 0; day += r.day; med += r.dayMed; own += r.nOwn; fo += r.forced; to += r.timeout; for (const k in r.acts) ac[k] = (ac[k] || 0) + r.acts[k] / r.n / pers.length; }
        console.log(pol.padEnd(14), cells.map(c => String(Math.round(c)).padStart(3)).join(' '), '|', pc(w, t), '|', String(Math.round(Math.max(...cells) - Math.min(...cells))).padStart(3), '|', [al, sd, ex, df].map(v => pc(v, t)).join('/'), '|', String(Math.round(day / pers.length)).padStart(4), '(' + Math.round(med / pers.length) + ')', '|', (own / pers.length).toFixed(1).padStart(4), '|', (fo / pers.length).toFixed(1), '|', Object.keys(ac).map(k => k.slice(0, 3) + ' ' + ac[k].toFixed(1)).join(' '), to ? 'TIMEOUT ' + to : ''); } }
    process.exit(0); };
  let ti = 0;
  for (let j = 0; j < jobs; j++) { const w = fork(__filename, ['--worker']); w.send({ cfg }); live++;
    const next = () => { if (ti < tasks.length) w.send(tasks[ti++]); else { w.send({ quit: 1 }); } };
    w.on('message', m => { res[m.key] = m.a; done++; if (done === tasks.length) finish(); else next(); }); next(); }
}
