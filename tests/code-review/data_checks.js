const L = require('./dom')(1), H = L.core, HT = L.HT;
L.load('defend/data.js'); L.load('defend/sim.js');
const D = L.win.DEFDATA, REAL = H.REAL;
const badDate = REAL.filter(r => !/^\d{4}-\d{2}$/.test(r.date)); console.log('REAL entries', REAL.length, 'bad date format', badDate.length, badDate.slice(0, 3).map(r => r.date));
const plan = H.realPlan(); console.log('realPlan len', plan.length, 'NaN days', plan.filter(p => !(p[0] >= 1)).length, 'last day', plan[plan.length - 1][0], 'PRESENT', H.PRESENT, 'after PRESENT', plan.filter(p => p[0] > H.PRESENT).length);
// events with no always-available choice
const noFree = D.events.filter(e => !e.choices.some(c => !c.needsTree && !c.cost)); console.log('DEF events', D.events.length, 'without a free choice', noFree.map(e => e.id));
const aiNoFree = HT.EV.filter(e => !e.ch.some(c => !c.q && !c.c)); console.log('AI events', HT.EV.length, 'without a free choice', aiNoFree.map(e => e.id));
// requirement cycles / unknown ids in measures
const MI = {}; D.measures.forEach(m => MI[m.id] = m); let cyc = 0, unk = 0;
const seen = {}; const dfs = (id, st) => { if (st.includes(id)) { cyc++; return; } if (seen[id]) return; (MI[id].requires || []).forEach(q => MI[q] ? dfs(q, st.concat(id)) : unk++); seen[id] = 1; };
D.measures.forEach(m => dfs(m.id, [])); console.log('measures', D.measures.length, 'cycles', cyc, 'unknown reqs', unk);
// AI upgrade graph
const UI = H.UI; let ub = 0; HT.U.forEach(u => (u.q || []).forEach(q => { if (!UI[q]) ub++; })); console.log('U', HT.U.length, 'unknown reqs', ub, 'missing icons', HT.U.filter(u => !H.ICON[u.id]).map(u => u.id));
// event choices referencing unknown upgrades; FIN_REQ
console.log('EV q unknown', HT.EV.flatMap(e => e.ch).filter(c => c.q && !UI[c.q]).map(c => c.q));
const sim = L.win.DEFSim.create(H, D, {}); console.log('fallback used', sim.usingFallback, 'FIN_REQ unknown', Object.values(sim.FIN_REQ).filter(q => q && !UI[q]), 'PERS goals unknown', Object.values(sim.PERS).flatMap(p => p.goal).filter(q => !UI[q]), 'methods unknown', Object.values(sim.PERS).flatMap(p => p.methods).filter(q => !H.FIN[q]));
console.log('HINT missing for str upgrades', HT.U.filter(u => u.t === 'str' && !sim.HINT[u.id]).map(u => u.id));
// fmtD calendar check
console.log('fmtD(0)', H.fmtD(0), 'fmtD(PRESENT)', H.fmtD(H.PRESENT), 'dur(121)', H.dur(121), 'dur(122)', H.dur(122), 'dur(0)', H.dur(0), 'dur(10)', H.dur(10));
for (let d = 0; d < 3000; d++) { const s = H.dur(d); if (/12 months|NaN|undefined/.test(s) || s === '') { console.log('dur odd', d, JSON.stringify(s)); break; } }
{ const fails = [];
  if (badDate.length) fails.push('bad REAL dates'); if (plan.some(p => !(p[0] >= 1)) || plan.some(p => p[0] > H.PRESENT)) fails.push('realPlan day out of 1..PRESENT');
  if (noFree.length || aiNoFree.length) fails.push('event without a free choice'); if (cyc || unk || ub) fails.push('requirement cycle or unknown id');
  if (HT.U.some(u => !H.ICON[u.id])) fails.push('missing icon'); if (HT.EV.flatMap(e => e.ch).some(c => c.q && !UI[c.q])) fails.push('event needs unknown upgrade');
  if (sim.usingFallback) fails.push('Oversight is running on fallback data'); if (Object.values(sim.FIN_REQ).some(q => q && !UI[q]) || Object.values(sim.PERS).flatMap(p => p.goal).some(q => !UI[q]) || Object.values(sim.PERS).flatMap(p => p.methods).some(q => !H.FIN[q])) fails.push('Oversight references unknown ids');
  if (HT.U.some(u => u.t === 'str' && !sim.HINT[u.id])) fails.push('missing HINT');
  for (let d = 0; d < 3000; d++) { const s = H.dur(d); if (/12 months|NaN|undefined/.test(s) || s === '') { fails.push('dur(' + d + ') reads ' + JSON.stringify(s)); break; } }
  console.log(fails.length ? 'FAIL data_checks: ' + fails.join('; ') : 'PASS data_checks'); if (fails.length) process.exitCode = 1; }
