// Regression checks for five defects from tests/reports/code-review.md. Each prints what it saw and ok/FAIL; exit code 1 on any FAIL.
let FAILS = 0; const V = c => { if (!c) FAILS++; return c ? 'ok  ' : 'FAIL'; };
const load = require('./dom2');
// 1. intro -> "How we got here" -> Back: typed model name is discarded
{ const L = load(11), H = L.core; H.intro(); const h0 = String(L.el('#modc').innerHTML), n0 = h0.match(/id="nm"[^>]*value="([^"]*)"/)[1];
  L.el('#nm').value = 'MyOwnName';   // what the player typed (the real input lives inside #modc and is destroyed with it)
  L.el('#modc').onclick({ target: { id: 'tlI', closest: () => null } });
  const tl = String(L.el('#modc').innerHTML).includes('How we got here');
  L.el('#modc').onclick({ target: { id: 'tlX', closest: () => null } });
  const h1 = String(L.el('#modc').innerHTML), n1 = h1.match(/id="nm"[^>]*value="([^"]*)"/)[1];
  console.log(V(tl && h1.includes('MyOwnName') && n1 === 'MyOwnName'), '1. name field: suggested', n0, '| timeline shown', tl, '| after Back the form is rebuilt with value', n1, '| contains typed name:', h1.includes('MyOwnName')); }
// 2. Superintelligence detail panel tag
{ const L = load(11), H = L.core; L.HT.newGame('T', 'sv', 'norm'); H.openDr(); L.listeners['#grid:click'][0]({ target: { closest: () => ({ dataset: { u: 'super' } }) } });
  const det = String(L.el('#det').innerHTML), su = L.HT.U.find(u => u.id === 'super'); console.log(V(det.includes('All rates +' + Math.round(su.fx.mult * 100) + '%')), '2. super panel:', det.match(/<p>([^<]*)<\/p>/)[1].slice(-40), '| tags:', (det.match(/<span>\+ All rates[^<]*<\/span>/) || [''])[0]); H.closeDr(); }
// 3. Oversight report counts successful sabotage as "caught"
{ const L = load(11, { defend: true }), H = L.core, sim = L.DEF.sim; const g = sim.newGame({ diff: 'norm', pers: 'sleeper' });
  g.def.log.push({ d: 10, id: 'shutdown', s: 3 }, { d: 20, id: 'backdoor', s: 3 }, { d: 30, id: 'syco', s: 0 }); g.over = 'extinct';
  const r = sim.report(); console.log(V(r.caught === 0 && r.hiddenN === 3), '3. log: 2 undetected sabotages (s=3) + 1 never seen ->', 'caught', r.caught, 'of', r.hiddenN, '| miss list:', r.miss.map(m => m.t).join(' / ')); }
// 4. Real-world headline scheduled after the "present day" announcement
{ const L = load(11), H = L.core; let late = 0, n = 0; for (let s = 1; s <= 50; s++) { L.ctx.reseed(s); const p = H.realPlan(); n++; if (p.some(x => x[0] > H.PRESENT)) late++; }
  const p = H.realPlan().filter(x => x[0] > H.PRESENT); console.log(V(late === 0), '4. realPlan: seeds with a real headline after day PRESENT=' + H.PRESENT + ':', late, 'of', n, '| e.g. day', p[0] && p[0][0], p[0] && H.REAL[p[0][1]].date); }
// 5. event/buy while a modal is open: the top bar is not disabled
{ const L = load(4), H = L.core; L.HT.newGame('T', 'sv', 'norm'); H.setSpeed(1); let f = 0; while (!H.modalOpen && f++ < 5000) L.frame(250);
  const day = H.G.day; L.el('#upBtn').onclick(); console.log(V(H.modalOpen && !H.drOpen), '5. event modal open on day', day, '-> #upBtn handler opens drawer underneath:', H.drOpen, '| modal still open:', H.modalOpen); }
if (FAILS) process.exitCode = 1;
