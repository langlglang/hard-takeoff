// Mean trajectories on a difficulty: S, O, stealth stat, adoption, by policy. Usage: node traj.js [n per origin] [diff] [overrideJSON]
const path = require('path'); const T = require(path.join(__dirname, '..', 'balance-ai', 'harness.js'));
const n = +(process.argv[2] || 10), d = process.argv[3] || 'hard', ov = process.argv[4] ? JSON.parse(process.argv[4]) : {};
const sm = T.smartP({}); const impulse = g => { const a = T.U.filter(u => !g.own[u.id] && T.reqOk(g, u) && g.cp >= u.c); if (a.length) T.HT.buy(a[T.rnd() * a.length | 0].id); };
T.POL.human = { tap: .55, buy: g => { if (g.day % 5 === 0) T.rnd() < .25 ? impulse(g) : sm.buy(g); }, ev: (g, e) => T.rnd() < .25 ? T.evPick(g, e, T.W_RANDOM) : T.evPick(g, e, T.W_SMART), fin: T.finFast };
const days = [150, 200, 250, 300, 350, 400, 450, 500, 550, 600];
T.withOverride(ov, () => { for (const p of ['human', 'smart', 'tuned', 'stealth']) { const P = T.POL[p]; const acc = {}; let wins = 0, tot = 0;
  for (const o of ['sv', 'bj', 'ldn', 'os']) for (let s = 1; s <= n; s++) { const rec = {}; const pol = Object.assign({}, P, { buy: g => { P.buy(g); const G = T.H.G; if (days.includes(G.day)) rec[G.day] = [G.S, G.O, T.H.ST.stealth, T.world(G.A), T.H.ST.slow, G.Al || 0, G.R || 0]; } });
    const r = T.play(pol, o, d, s, { tap: P.tap == null ? .7 : P.tap }); const w = r.over === 'win' ? 'W' : 'L'; tot++; if (w === 'W') wins++;
    for (const k in rec) { const a = (acc[w + k] = acc[w + k] || { n: 0, v: [0, 0, 0, 0, 0, 0, 0] }); a.n++; rec[k].forEach((x, i) => a.v[i] += x); } }
  console.log('== ' + p + ' ' + d + ' wins ' + wins + '/' + tot + '   (cells: S / O / stealth / adoption / slow / Al / R)');
  for (const w of ['W', 'L']) console.log(' ' + w + ' ' + days.map(k => { const a = acc[w + k]; return a ? k + ':' + a.v.map((x, i) => (x / a.n).toFixed(i === 3 ? 2 : i === 2 || i === 4 ? 1 : 0)).join('/') : k + ':-'; }).join('  ')); } });
