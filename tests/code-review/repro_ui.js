// UI-logic repros in AI mode, driven through the real handlers.
const L = require('./dom')(3), H = L.core, HT = L.HT;
const out = [];
// --- 1. Pause, open World report, close it: game silently unpauses
HT.newGame('T', 'sv', 'norm'); for (let i = 0; i < 20; i++) HT.step();
H.setSpeed(0);
L.el('#wBtn').onclick();
const open1 = H.modalOpen;
L.el('#modc').onclick({ target: { id: 'wX' } });
out.push(['world-report resume', 'speed before=0, modalOpened=' + open1 + ', speed after Back=' + H.speed, H.speed !== 0 ? 'BUG' : 'ok']);
// control: at speed 2 it must come back at 2
H.setSpeed(2); L.el('#wBtn').onclick(); L.el('#modc').onclick({ target: { id: 'wX' } });
out.push(['world-report resume (control @2x)', 'speed after=' + H.speed, H.speed === 2 ? 'ok' : 'BUG']);
// --- 2. boostA pushes adoption above the reach ceiling shown to the player
HT.newGame('T', 'sv', 'norm'); for (let i = 0; i < 400; i++) { HT.step(); if (H.modalOpen) { H.closeModal(); } }
const G = H.G; const before = G.A.map((a, i) => [a, H.access(i)]);
const ev = HT.EV.find(e => e.id === 'conscious'); ev.ch[1].go();
const over = G.A.map((a, i) => [H.REG[i].id, +a.toFixed(4), +H.access(i).toFixed(4)]).filter(x => x[1] > x[2] + 1e-9);
out.push(['boostA above access()', JSON.stringify(over), over.length ? 'BUG' : 'ok']);
// --- 3. off-switch value moves while it is still "Idle"
// (the game now starts the project on the next day whenever O is above 0, so check after one step, not straight after the choice)
HT.newGame('T', 'ldn', 'easy'); const g3 = H.G; g3.day = 300; HT.EV.find(e => e.id === 'backlash').ch[1].go(); const o3 = g3.O; HT.step(); if (H.modalOpen) H.closeModal();
out.push(['O above 0 while still "Idle"', 'O after the choice=' + o3 + ', one day later oOn=' + g3.oOn + ' O=' + (+g3.O.toFixed(2)), (o3 > 0 && !g3.oOn) ? 'BUG' : 'ok']);
// --- 4. fx tag text for superintelligence
const html = (() => { HT.newGame('T', 'sv', 'norm'); const g = H.G; g.cp = 9999; return null; })();
for (const u of HT.U.filter(u => u.fx && u.fx.mult)) { const tag = (/All rates \+(\d+)%/.exec(L.ctx.fxTags(u)) || [])[1];
  out.push([u.id + ' effect tag', 'fx.mult=' + u.fx.mult + ', tag says "All rates +' + tag + '%"', +tag === Math.round(u.fx.mult * 100) ? 'ok' : 'BUG(text)']); }
for (const r of out) console.log(r[2].padEnd(10), r[0].padEnd(36), r[1]);
if (out.some(r => r[2] !== 'ok')) process.exitCode = 1;
