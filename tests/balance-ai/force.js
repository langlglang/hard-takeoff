// Per-upgrade value on a non-saturated setting (hard, tap .3: the reactive player wins about 60%).
// ban: the upgrade (and everything behind it) can never be bought. push: the player is strongly pushed to buy it as soon as it can.
// Usage: node force.js <diff> <tap> [games=60] [chunk i] [of k]
const T = require('./harness'); const a = process.argv.slice(2), d = a[0] || 'hard', tap = +(a[1] || .3), n = +(a[2] || 60), ci = +(a[3] || 0), ck = +(a[4] || 1);
function run(P) { const c = { win: 0, lose: 0, aligned: 0, replaced: 0, timeout: 0 }; let N = 0, had = 0; const wd = [];
  return id => { for (const o of ['sv', 'bj', 'ldn', 'os']) for (let s = 1; s <= n; s++) { const r = T.play(P, o, d, s, { tap }); c[r.over]++; N++; if (id && (r.ownAtFin || r.own).includes(id)) had++; if (r.over === 'win') wd.push(r.day); }
    return { win: +(c.win / N).toFixed(3), l: c.lose + '/' + c.aligned + '/' + c.replaced, had: +(had / N).toFixed(2), medWin: T.median(wd), N }; }; }
[null].concat(T.U).forEach((u, i) => { if (i % ck !== ci) return;
  if (!u) return console.log(JSON.stringify({ id: '(base)', base: run(T.smartP({}))(null) }));
  console.log(JSON.stringify({ id: u.id, t: u.t, c: u.c, base: run(T.smartP({}))(u.id), ban: run(T.smartP({ ban: x => x.id === u.id }))(u.id), push: run(T.smartP({ want: { [u.id]: 80 } }))(u.id) })); });
