// Which answer do the scripted players give to each event, and how do games go? Usage: [HT_INDEX=file] node picks.js [policy=human] [diff=norm] [games per origin=25]
const path = require('path'), fs = require('fs');
const lcPath = require.resolve(path.join(__dirname, '..', '..', 'defend', 'loadcore.js'));
if (process.env.HT_INDEX) { const real = fs.readFileSync(lcPath, 'utf8').replace("fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')", "globalThis.__HT_SRC()"); if (!real.includes('__HT_SRC')) throw new Error('loadcore changed');
  globalThis.__HT_SRC = () => fs.readFileSync(path.resolve(process.env.HT_INDEX), 'utf8'); const m = new module.constructor(lcPath, module); m.filename = lcPath; m.paths = module.paths; m._compile(real, lcPath); m.loaded = true; require.cache[lcPath] = m; }
const T = require(path.join(__dirname, '..', 'balance-ai', 'harness.js'));
const sm = T.smartP({}), impulse = g => { const a = T.U.filter(u => !g.own[u.id] && T.reqOk(g, u) && g.cp >= u.c); if (a.length) T.HT.buy(a[T.rnd() * a.length | 0].id); };
T.POL.human = { tap: .55, buy: g => { if (g.day % 5 === 0) T.rnd() < .25 ? impulse(g) : sm.buy(g); }, ev: (g, e) => T.rnd() < .25 ? T.evPick(g, e, T.W_RANDOM) : T.evPick(g, e, T.W_SMART), fin: T.finFast };
const sum = {}, KS = ['S', 'O', 'Al', 'R', 'cp', 'slow', 'C', 'A']; const cl = v => Math.max(0, Math.min(100, v)); let pend = null; const meas = g => ({ S: cl(g.S), O: cl(g.O), Al: cl(g.Al || 0), R: cl(g.R || 0), cp: Math.max(0, g.cp), slow: Math.max(g.slowUntil || 0, g.day) , C: T.world(g.C) * 100, A: T.world(g.A) * 100 });
for (const e of T.EV) if (e.id !== 'endgame') e.ch.forEach(c => { const go = c.go; c.go = () => { pend = meas(T.H.G); go(); }; c.go.toString = () => go.toString(); });
const pol = process.argv[2] || 'human', diff = process.argv[3] || 'norm', n = +(process.argv[4] || 25), P = T.POL[pol], cnt = {}; let win = 0, tot = 0;
for (const o of ['sv', 'bj', 'ldn', 'os']) for (let s = 1; s <= n; s++) { const r = T.play(pol, o, diff, s, { tap: P.tap == null ? .7 : P.tap, evLog: (id, i) => { if (i >= 0 && pend) { const a = meas(T.H.G), t = sum[id] = sum[id] || {}; for (const k of KS) t[k] = (t[k] || 0) + a[k] - pend[k]; } (cnt[id] = cnt[id] || {})[i] = (cnt[id][i] || 0) + 1; } }); tot++; if (r.over === 'win') win++; }
const tt = {}; for (const id in sum) for (const k of KS) tt[k] = (tt[k] || 0) + sum[id][k] / tot; console.log('event effects per game: ' + KS.map(k => k + ' ' + tt[k].toFixed(1)).join('  '));
for (const id in sum) console.log('  ' + id.padEnd(10) + KS.map(k => (k + ' ' + (sum[id][k] / tot).toFixed(1)).padEnd(11)).join(''));
console.log(pol, diff, 'win', Math.round(100 * win / tot) + '%', 'of', tot);
for (const e of T.EV) { if (!cnt[e.id]) continue; const c = cnt[e.id], t = Object.values(c).reduce((a, b) => a + b, 0); console.log(e.id.padEnd(10), e.ch.map((x, i) => String(Math.round(100 * (c[i] || 0) / t)).padStart(3) + '% ' + x.t.slice(0, 22).padEnd(22)).join(' | ') + (c[-1] ? ' | none ' + c[-1] : '')); }
