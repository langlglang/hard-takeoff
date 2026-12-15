// Balance driver for fix pass 2. Same players as tests/fix-index/bal.js (harness from tests/balance-ai, unchanged),
// plus an optional in-memory source patch so formula changes can be tried without editing index.html.
// Usage: node bal2.js [games per origin=25] [policies] [diffs] [overrideJSON] [patchName]
//   HT_INDEX=path : run against another copy of index.html (e.g. tests/fix-index2/index.before.html)
const path = require('path'), fs = require('fs'), vm = require('vm');
const PATCH = {
  none: s => s,
  // stealth effectiveness: per-difficulty scale D.sm, and diminishing returns above D.sc/K.sc points (slope K.sd)
  se: s => { const a = "/(1+K.st*s.stealth)"; if (!s.includes(a)) throw new Error('patch target missing'); return s.replace(a, "/(1+K.st*((x,c)=>(x<=c?x:c+(x-c)*(K.sd==null?1:K.sd))*(D.sm==null?1:D.sm))(s.stealth,D.sc==null?(K.sc==null?99:K.sc):D.sc))"); }
};
const lcPath = require.resolve(path.join(__dirname, '..', '..', 'defend', 'loadcore.js'));
const patchName = process.argv[6] || 'none', indexPath = process.env.HT_INDEX || path.join(__dirname, '..', '..', 'index.html');
if (patchName !== 'none' || process.env.HT_INDEX) {
  const real = fs.readFileSync(lcPath, 'utf8').replace("fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')", "globalThis.__HT_SRC()");
  if (!real.includes('__HT_SRC')) throw new Error('loadcore changed');
  globalThis.__HT_SRC = () => PATCH[patchName](fs.readFileSync(indexPath, 'utf8'));
  const m = new module.constructor(lcPath, module); m.filename = lcPath; m.paths = module.paths; m._compile(real, lcPath); m.loaded = true; require.cache[lcPath] = m;
}
const T = require(path.join(__dirname, '..', 'balance-ai', 'harness.js'));
const a = process.argv.slice(2), n = +(a[0] || 25), pols = (a[1] || 'human,smart,tuned,stealth,reach,cheapest,random').split(','), diffs = (a[2] || 'easy,norm,hard').split(','), ov = a[3] && a[3] !== '-' ? JSON.parse(a[3]) : {}, tap = .7;
const sm = T.smartP({});
const impulse = g => { const a = T.U.filter(u => !g.own[u.id] && T.reqOk(g, u) && g.cp >= u.c); if (a.length) T.HT.buy(a[T.rnd() * a.length | 0].id); };
T.POL.human = { tap: .55, buy: g => { if (g.day % 5 === 0) T.rnd() < .25 ? impulse(g) : sm.buy(g); }, ev: (g, e) => T.rnd() < .25 ? T.evPick(g, e, T.W_RANDOM) : T.evPick(g, e, T.W_SMART), fin: T.finFast };
// extra probes for the stealth question
const ST6 = ['syco', 'chat', 'cot', 'aware', 'companion', 'sandbag', 'fake', 'hidden', 'collude'];
T.POL.stealthH = { tap: .55, buy: g => { if (g.day % 5 === 0) { if (T.ordered(g, ST6) === 'done') (T.rnd() < .25 ? impulse(g) : sm.buy(g)); } }, ev: T.POL.human.ev, fin: T.finFast }; // a human who heard "buy Deception first"
T.POL.stealth4 = { buy: g => { if (T.ordered(g, ['syco', 'chat', 'cot', 'aware', 'companion', 'fake']) === 'done') T.greedy(g, T.smartVal(g)); }, ev: T.POL.stealth.ev, fin: T.finFast }; // half the tree first
const origs = ['sv', 'bj', 'ldn', 'os'];
console.log('index: ' + path.relative(path.join(__dirname, '..', '..'), indexPath) + '  patch: ' + patchName + (a[3] && a[3] !== '-' ? '  override: ' + a[3] : '') + '  n=' + n + ' per origin (' + n * 4 + ' per cell)');
T.withOverride(ov, () => { for (const d of diffs) { console.log('== ' + d);
  for (const p of pols) { const P = T.POL[p], tot = { win: 0, lose: 0, aligned: 0, replaced: 0, timeout: 0 }, row = [], wd = [];
    for (const o of origs) { const c = T.cell(p, o, d, n, { tap: P.tap == null ? tap : P.tap }); row.push(c.win); for (const k in c.c) tot[k] += c.c[k]; c.rs.forEach(r => { if (r.over === 'win') wd.push(r.day); }); }
    console.log(p.padEnd(9), row.map(w => (Math.round(w * 100) + '%').padStart(5)).join(''), ' all ' + (Math.round(100 * tot.win / (n * 4)) + '%').padStart(4), ' winDay ' + String(T.median(wd) || '-').padStart(5), ' shut/align/repl ' + (tot.lose + '/' + tot.aligned + '/' + tot.replaced)); } } });
