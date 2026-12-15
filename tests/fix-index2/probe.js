// Probe: which part of "stealth-first" does the work on Hard? Usage: node probe.js [n per origin]
const path = require('path'); const T = require(path.join(__dirname, '..', 'balance-ai', 'harness.js'));
const n = +(process.argv[2] || 15), d = process.argv[3] || 'hard';
const S = ['syco', 'chat', 'cot', 'aware', 'companion', 'sandbag', 'fake', 'hidden', 'collude'];
const mk = (list, ev) => ({ buy: g => { if (T.ordered(g, list) === 'done') T.greedy(g, T.smartVal(g)); }, ev: (g, e) => T.evPick(g, e, ev), fin: T.finFast });
const V = { smart: T.POL.smart, smartQuietEv: mk([], T.W_QUIET), stealth: T.POL.stealth, stealthSmartEv: mk(S, T.W_SMART),
  first3: mk(S.slice(0, 5), T.W_QUIET), first5: mk(S.slice(0, 6), T.W_QUIET), first6: mk(S.slice(0, 7), T.W_QUIET), first7: mk(S.slice(0, 8), T.W_QUIET),
  noCollude: mk(S.slice(0, 8), T.W_QUIET), resistOnly: mk(['chat', 'cot', 'syco', 'aware', 'sandbag', 'fake'], T.W_QUIET) };
for (const k in V) { let w = 0, tot = 0, sA = 0, st200 = 0; const c = { lose: 0, aligned: 0, replaced: 0 };
  for (const o of ['sv', 'bj', 'ldn', 'os']) { const r = T.cell(V[k], o, d, n); w += r.c.win; tot += n; for (const x in c) c[x] += r.c[x]; }
  console.log(k.padEnd(16), (Math.round(100 * w / tot) + '%').padStart(5), JSON.stringify(c)); }
