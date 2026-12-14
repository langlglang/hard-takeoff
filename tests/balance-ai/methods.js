// Extinction methods. Usage: node methods.js <policy> <mode: force|legit> [games=40] [diffs=easy,norm,hard] [override.json]
// force: at the endgame the named method is used even if its upgrade is missing (same game up to that day for every method, so only the method differs).
// legit: the player wants the method's upgrade, buys it through the tree, and may only pick the method if it owns the upgrade.
const T = require('./harness'); const fs = require('fs'), path = require('path');
const a = process.argv.slice(2), pol = a[0] || 'smart', mode = a[1] || 'force', n = +(a[2] || 40), diffs = (a[3] || 'easy,norm,hard').split(','), ov = a[4] ? JSON.parse(fs.readFileSync(a[4], 'utf8')) : {};
const origs = ['sv', 'bj', 'ldn', 'os'], meths = Object.keys(T.FIN);
const MID = ['chat', 'cot', 'api', 'phone', 'multi', 'startups', 'companion', 'enterprise', 'code', 'finance', 'dc'];
function policy(m) { if (mode === 'force') return pol;
  const q = T.FINQ[m].q, want = q ? { [q]: 60 } : {};
  if (pol === 'smart') return T.smartP({ want });
  if (pol === 'smartlate') return T.smartP({ wantLate: want });
  if (pol === 'tunedlate') return T.smartP(Object.assign({}, T.TUNED, { wantLate: want }));
  if (pol === 'reach') return { buy: g => { if (T.ordered(g, MID) === 'done') T.greedy(g, T.smartVal(g, { want })); }, ev: (g, e) => T.evPick(g, e, T.W_GREEDY), fin: T.finFast };
  throw new Error('legit supports smart|reach'); }
const res = [];
T.withOverride(ov, () => {
  for (const d of diffs) { console.log('\n== ' + pol + ' / ' + mode + ' / ' + d + '  (n=' + n + ' per cell)' + (a[4] ? '  OVERRIDE ' + JSON.stringify(ov) : ''));
    console.log('method'.padEnd(8), 'r'.padStart(5), 'o'.padStart(5), origs.map(o => (o + '%').padStart(6)).join(''), '  all%  reached  win|reached  finishDays(med)  O gained in finish(med)  endDay(med)  losses after trigger s/a/r' + (mode === 'legit' ? '  usedMethod%' : ''));
    for (const m of meths) { const row = []; let W = 0, R = 0, WR = 0, N = 0, used = 0; const fd = [], og = [], ed = [], lk = { lose: 0, aligned: 0, replaced: 0 };
      for (const o of origs) { let w = 0; for (let s = 1; s <= n; s++) { let O0 = null; const opt = mode === 'force' ? { force: m } : { legit: m };
          const r = T.play(policy(m), o, d, s, opt); N++; ed.push(r.day); const ok = r.fin === m; if (r.fin) { R++; if (ok) used++; }
          if (r.over === 'win') { w++; W++; if (r.fin) WR++; if (ok) fd.push(r.day - r.finDay); } else if (r.fin) lk[r.over]++;
          res.push({ pol, mode, d, o, m, s, over: r.over, day: r.day, fin: r.fin, finDay: r.finDay, O: r.O, S: r.S }); }
        row.push(w / n); }
      console.log(m.padEnd(8), String(T.FIN[m].r).padStart(5), String(T.FIN[m].o).padStart(5), row.map(w => (Math.round(w * 100) + '%').padStart(6)).join(''), (Math.round(100 * W / N) + '%').padStart(6), (Math.round(100 * R / N) + '%').padStart(8), (R ? Math.round(100 * WR / R) + '%' : '-').padStart(11), String(T.median(fd)).padStart(12), ''.padStart(18), String(T.median(ed)).padStart(12), '    ', lk.lose + '/' + lk.aligned + '/' + lk.replaced, mode === 'legit' ? '   ' + (R ? Math.round(100 * used / R) + '%' : '-') : ''); } } });
fs.writeFileSync(path.join(__dirname, 'methods-' + pol + '-' + mode + (a[4] ? '-' + path.basename(a[4], '.json') : '') + '.json'), JSON.stringify(res));
