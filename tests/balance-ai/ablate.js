// Ban one upgrade (and so everything behind it) or one whole tree, and see what it costs a reactive player.
// Usage: node ablate.js <diff> <tap> [games=40] [chunk i] [of k]
const T = require('./harness'); const a = process.argv.slice(2), d = a[0] || 'hard', tap = +(a[1] || .7), n = +(a[2] || 40), ci = +(a[3] || 0), ck = +(a[4] || 1);
const origs = ['sv', 'bj', 'ldn', 'os'];
const items = [['(none)', () => false], ['TREE cap', u => u.t === 'cap'], ['TREE dep', u => u.t === 'dep'], ['TREE phy', u => u.t === 'phy'], ['TREE str', u => u.t === 'str']].concat(T.U.map(u => [u.id, x => x.id === u.id]));
items.forEach((it, i) => { if (i % ck !== ci) return; const P = T.smartP({ ban: it[1] }); const c = { win: 0, lose: 0, aligned: 0, replaced: 0, timeout: 0 }, wd = [], dg = []; let N = 0;
  for (const o of origs) for (let s = 1; s <= n; s++) { const r = T.play(P, o, d, s, { tap }); c[r.over]++; N++; if (r.over === 'win') { wd.push(r.day); dg.push(Math.max(r.peak.peakO, r.peak.peakAl, r.peak.peakR)); } }
  const u = T.UI[it[0]];
  console.log(JSON.stringify({ ban: it[0], tree: u ? u.t : '', cost: u ? u.c : 0, d, tap, n: N, win: +(c.win / N).toFixed(3), lose: c.lose, aligned: c.aligned, replaced: c.replaced, medWin: T.median(wd), peakDanger: dg.length ? +(dg.reduce((x, y) => x + y, 0) / dg.length).toFixed(1) : null })); });
