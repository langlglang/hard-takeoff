// Headless companion to the browser QA of Oversight. Read-only: loads the real game through defend/loadcore.js.
// 1) plays N seeded games with a random and a simple "buyer" player and rebuilds the end-screen share text
//    exactly as defend/defend.js showEnd() does, to find its length range (X limit: 280, a URL counts 23);
// 2) replays defend.js layout() to count prerequisite links that get no wire in the measures tree.
// Usage: node tests/browser-oversight/share-and-tree-checks.js [games=300]
const path = require('path');
const loadCore = require(path.join(__dirname, '..', '..', 'defend', 'loadcore.js'));
const L = loadCore(1), H = L.core; L.load('data.js'); L.load('sim.js');
const DEFSim = L.win.DEFSim, rnd = () => L.ctx.Math.random();
const N = +process.argv[2] || 300;
const pc = v => Math.round(v * 100) + '%';
function tweet(sim, g) {
  const R = sim.report(), win = R.win, kind = g.over, dur = H.dur(g.day), nm = g.name, P = R.pers;
  const missN = R.missIds.map(id => H.UI[id].n.toLowerCase());
  return (win ? 'I stopped a misaligned AI in ' + dur + ' on OVERSIGHT, the flipped mode of MISALIGNED. “' + nm + '” was ' + P.n.toLowerCase() + '; ' + (kind === 'aligned' ? 'we fixed its goals' : 'we shut it down') + '. I caught ' + R.caught + ' of its ' + R.hiddenN + ' hidden tricks.'
    : (kind === 'extinct' ? 'I ran AI safety on MISALIGNED and lost. “' + nm + '” ended humanity through ' + R.method + ' after ' + dur + '.' : 'I ran AI safety on MISALIGNED and got defunded after ' + dur + ', with “' + nm + '” controlling ' + pc(R.wC) + ' of the world.') +
      (missN.length ? ' What I missed: ' + missN.slice(0, 2).join(', ') + (missN.length > 2 ? ' and ' + (missN.length - 2) + ' more' : '') + '.' : '')) + ' ' + R.real + ' of the ' + R.mine.length + ' measures I used are real today. Can you do better?';
}
const res = { games: 0, kinds: {}, maxLen: 0, maxTweet: '', over280: 0, zeroOfZero: 0, oneOfOne: 0, errors: 0, noEnd: 0 };
const longestName = H.NAMES.slice().sort((a, b) => b.length - a.length)[0];
for (let s = 1; s <= N; s++) {
  L.ctx.reseed(s * 104729 + 7);
  let pending = null, ended = null;
  const sim = DEFSim.create(H, L.win.DEFDATA, { event: e => pending = e, end: k => ended = k });
  const diff = ['easy', 'norm', 'hard'][s % 3], buyer = s % 2 === 0;
  try {
    const g = sim.newGame({ diff, name: process.argv[3] === 'longname' && s % 5 === 0 ? 'ABCDEFGHIJKLMNOPQR' : undefined });   // 18 chars = the AI-mode name cap
    for (let d = 0; d < 6000 && !g.over; d++) {
      sim.step();
      if (pending) { const e = pending; pending = null; const ok = e.choices.map((c, i) => i).filter(i => { const o = sim.choiceOk(e.choices[i]); return o.tree && o.cost; }); if (!ok.length) { res.softlock = (res.softlock || 0) + 1; break; } sim.choose(e, ok[rnd() * ok.length | 0]); }
      if (g.over) break;
      if (buyer) { if (sim.fireInfo().ok) sim.fire(); const c = sim.MEAS.filter(m => { const q = sim.quote(m.id); return q.ok && !q.force; }); if (c.length) sim.buy(c[rnd() * c.length | 0].id);
        if (!g.over && d % 9 === 0) for (let i = 0; i < H.REG.length && !g.over; i++) { const a = sim.action(i, 'takedown'); if (a.ok && !a.force) sim.act(i, 'takedown'); } }
      if (rnd() < .05) g.cp += 1;   // some ring taps
    }
    if (!g.over) { res.noEnd++; continue; }
    res.games++; res.kinds[g.over] = (res.kinds[g.over] || 0) + 1;
    const t = tweet(sim, g), len = t.length + 1 + 23;   // text + space + t.co link
    if (/ 0 of the 0 measures/.test(t)) res.zeroOfZero++; if (/ 1 of the 1 measures/.test(t)) res.oneOfOne++;
    if (len > 280) res.over280++; if (len > res.maxLen) { res.maxLen = len; res.maxTweet = t; }
  } catch (e) { res.errors++; res.firstError = res.firstError || String(e && e.stack || e); }
}
console.log(JSON.stringify(res, null, 1));

/* ---- wires: same layout as defend.js layout(), then count links that are not drawn (only adjacent tiers get a wire) ---- */
{ const sim = DEFSim.create(H, L.win.DEFDATA, {}); sim.newGame({});
  const out = {};
  for (const t of sim.TREES) { const list = sim.MEAS.filter(m => m.tree === t), dp = {};
    const d = m => dp[m.id] != null ? dp[m.id] : (dp[m.id] = 1 + Math.max(-1, ...m.requires.filter(q => sim.MI[q].tree === t).map(q => d(sim.MI[q]))));
    list.forEach(d);
    for (let pass = 0; pass < 20; pass++) { let moved = false; const rows = []; list.forEach(m => (rows[dp[m.id]] = rows[dp[m.id]] || []).push(m));
      for (const row of rows) if (row && row.length > 3) { const x = row.slice().sort((a, b) => b.cost - a.cost)[0]; dp[x.id]++; moved = true; break; }
      if (!moved) break; let ch = true; while (ch) { ch = false; list.forEach(m => m.requires.forEach(q => { if (sim.MI[q].tree === t && dp[m.id] <= dp[q]) { dp[m.id] = dp[q] + 1; ch = true; } })); } }
    let links = 0, drawn = 0; const orphan = [];
    list.forEach(m => { let mine = 0; m.requires.forEach(q => { if (sim.MI[q].tree !== t) return; links++; if (dp[q] === dp[m.id] - 1) { drawn++; mine++; } }); if (m.requires.length && !mine) orphan.push(m.name); });
    out[t] = { links, drawn, hidden: links - drawn, lockedNodesWithNoWire: orphan, crossTreeReqs: list.reduce((n, m) => n + m.requires.filter(q => sim.MI[q].tree !== t).length, 0) }; }
  console.log(JSON.stringify(out, null, 1)); }
