// scratch: why does t_resume's AI round trip differ in "own"?
const makeEnv = require('../state-save/env'), { pickR } = require('../state-save/play');
const clone = x => JSON.parse(JSON.stringify(x));
const E = makeEnv({ seed: 1 }); E.$('#nm').value = 'SAVE'; E.modalClick({ id: 'go' }); const H = E.HT;
for (let d = 0; d < 170 && !E.G.over; d++) { H.step(); if (E.modalOpen()) { const ok = E.choices().filter(c => c.ok); E.modalClick({ dataset: { c: String(pickR(E, ok).i) } }); }
  const c = H.U.filter(u => !E.G.own[u.id] && (u.q || []).every(q => E.G.own[q]) && E.G.cp >= u.c); if (c.length) H.buy(pickR(E, c).id); }
const saved = clone(E.G); const E2 = makeEnv({ seed: 1, hot: { G: saved } });
console.log('own before save   :', JSON.stringify(saved.own).slice(0, 160));
console.log('own right after restore:', JSON.stringify(E2.G.own).slice(0, 160));
console.log('same object content:', JSON.stringify(saved.own) === JSON.stringify(E2.G.own), '| keys', Object.keys(saved.own).length, Object.keys(E2.G.own).length);
