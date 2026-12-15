// one-off: what the meters look like when each event fires (human-like and smart players, all origins, norm+hard)
const path = require('path'); const T = require(path.join(__dirname, '..', 'balance-ai', 'harness.js'));
const acc = {}; const q = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor((s.length - 1) * p)]; };
const EV = T.EV; const w0 = EV.map(e => e.w);
EV.forEach((e, k) => { e.w = () => { const r = w0[k](); if (r && !T.H.G.seen[e.id]) { const g = T.H.G; (acc[e.id] = acc[e.id] || []).push({ day: g.day, S: g.S, O: g.O, Al: g.Al || 0, R: g.R || 0, cp: g.cp, A: T.world(g.A), C: T.world(g.C), rsi: g.own.rsi ? 1 : 0, L: g.L.filter(x => x).length }); } return r; }; });
for (const p of ['smart', 'stealth', 'random', 'cheapest']) for (const o of ['sv', 'bj', 'ldn', 'os']) for (const d of ['easy', 'norm', 'hard']) for (let s = 1; s <= 4; s++) T.play(p, o, d, s, {});
for (const id in acc) { const a = acc[id]; console.log(id.padEnd(9), 'n=' + String(a.length).padEnd(4), ['day', 'S', 'O', 'Al', 'R', 'cp', 'A', 'C', 'rsi', 'L'].map(k => k + ' ' + [.1, .5, .9].map(p => { const v = q(a.map(x => x[k]), p); return v < 1 && v > 0 ? v.toFixed(2) : Math.round(v); }).join('/')).join('  ')); }
