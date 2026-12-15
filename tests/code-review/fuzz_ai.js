// Random-player fuzz of the AI mode through the real step(), buy() and event handlers, with invariant checks.
const N = +(process.argv[2] || 300);
const L = require('./dom')(1), H = L.core, HT = L.HT;
const bad = {}, note = (k, d) => { (bad[k] = bad[k] || { n: 0, ex: d }).n++; };
const ends = {}; let days = 0, maxDay = 0, evs = 0, stuckEv = 0, aboveAcc = 0, capBreak = 0, idleO = 0, steps = 0;
const fin = v => typeof v === 'number' && isFinite(v);
function check(G, where) {
  for (const k of ['S', 'O', 'Al', 'R', 'cp', 'day']) if (!fin(G[k])) note('nonfinite ' + k, where + ' day ' + G.day + ' =' + G[k]);
  if (G.S < 0 || G.S > 100) note('S range', where + ' ' + G.S); if (G.O < 0 || G.O > 100) note('O range', where + ' ' + G.O);
  if (G.Al < 0 || G.Al > 100) note('Al range', where + ' ' + G.Al); if (G.R < 0 || G.R > 100) note('R range', where + ' ' + G.R);
  if (G.cp < -1e-9) note('cp negative', where + ' ' + G.cp);
  G.A.forEach((a, i) => { if (!fin(a) || a < 0 || a > 1) note('A range', where + ' ' + a); if (!fin(G.C[i]) || G.C[i] < 0 || G.C[i] > 1) note('C range', where + ' ' + G.C[i]);
    if (G.C[i] > a + 1e-9) note('C > A', where + ' reg ' + i + ' C=' + G.C[i] + ' A=' + a); });
  if (G.fin && (!fin(G.fin.p) || G.fin.p < 0 || G.fin.p > 100)) note('fin.p', where + ' ' + G.fin.p);
}
for (let g = 1; g <= N; g++) {
  L.ctx.reseed(g * 7919 + 13); const r = L.rnd;
  const o = ['sv', 'bj', 'ldn', 'os'][g % 4], d = ['easy', 'norm', 'hard'][g % 3], style = g % 5; // 0 idle, 1 random, 2 greedy cheap, 3 cap rush, 4 hold+random
  HT.newGame('F' + g, o, d); const G = H.G; let pendingClosed = 0;
  while (!G.over && G.day < 20000) {
    HT.step(); steps++;
    if (H.modalOpen && !G.over) { evs++;
      const html = String(L.el('#modc').innerHTML), btn = [...html.matchAll(/<button data-c="(\d+)"( disabled)?>/g)].filter(m => !m[2]).map(m => +m[1]);
      if (!btn.length) { stuckEv++; note('event with no enabled choice', html.slice(0, 120)); H.closeModal(); }
      else { const c = btn[r() * btn.length | 0]; L.el('#modc').onclick({ target: { closest: s => s === '[data-c]' ? { dataset: { c: String(c) }, disabled: false } : null } });
        if (H.modalOpen) note('modal still open after choice', ''); check(G, 'after event'); } }
    if (G.over) break;
    check(G, 'after step');
    if (!G.oOn && G.O > 0) idleO++;
    G.A.forEach((a, i) => { if (a > H.access(i) + 1e-6) aboveAcc++; });
    if (style === 4 && G.own.sandbag && !G.hold) G.hold = true;
    if (style && r() < (style === 1 ? .15 : .5)) { let c = HT.U.filter(u => !G.own[u.id] && (u.q || []).every(q => G.own[q]) && G.cp >= u.c);
      if (style === 3) c = c.filter(u => u.t === 'cap').concat(c).slice(0, 1); if (style === 2) c.sort((a, b) => a.c - b.c);
      if (c.length) { const u = style === 1 || style === 4 ? c[r() * c.length | 0] : c[0]; if (!HT.buy(u.id)) note('buy refused', u.id); check(G, 'after buy'); } }
    if (r() < .1) G.cp += 1; // ring taps
  }
  ends[G.over || 'TIMEOUT'] = (ends[G.over || 'TIMEOUT'] || 0) + 1; days += G.day; maxDay = Math.max(maxDay, G.day);
  if (H.modalOpen) H.closeModal();
}
console.log('games', N, 'steps', steps, 'events resolved', evs, 'ends', JSON.stringify(ends), 'avg day', Math.round(days / N), 'max day', maxDay);
console.log('region-days with A above access():', aboveAcc, '| days with O>0 while off-switch idle:', idleO);
console.log('invariant violations:', Object.keys(bad).length ? JSON.stringify(bad, null, 1) : 'none');
if (Object.keys(bad).length || ends.TIMEOUT || stuckEv || aboveAcc) process.exitCode = 1;
