// Ban-one-upgrade test for the tuned strategy on a non-saturated setting. Usage: node ablate2.js <diff> <tap> [games=60] [i] [k] [override json]
const T = require('./harness'); const a = process.argv.slice(2), d = a[0] || 'hard', tap = +(a[1] || 0), n = +(a[2] || 60), ci = +(a[3] || 0), ck = +(a[4] || 1), ov = JSON.parse(a[5] || '{}');
T.withOverride(ov, () => [null].concat(T.U).forEach((u, i) => { if (i % ck !== ci) return; const P = T.tunedP(u ? { ban: x => x.id === u.id } : {}); const c = { win: 0, lose: 0, aligned: 0, replaced: 0, timeout: 0 }; let N = 0, had = 0; const wd = [];
  const P0 = T.tunedP();
  for (const o of ['sv', 'bj', 'ldn', 'os']) for (let s = 1; s <= n; s++) { const r = T.play(P, o, d, s, { tap }); c[r.over]++; N++; if (r.over === 'win') wd.push(r.day); if (u) { const r0 = T.play(P0, o, d, s, { tap }); if ((r0.ownAtFin || r0.own).includes(u.id)) had++; } }
  console.log(JSON.stringify({ id: u ? u.id : '(base)', t: u ? u.t : '', c: u ? u.c : 0, win: +(c.win / N).toFixed(3), l: c.lose + '/' + c.aligned + '/' + c.replaced, medWin: T.median(wd), ownedByBase: +(had / N).toFixed(2), N })); }));
