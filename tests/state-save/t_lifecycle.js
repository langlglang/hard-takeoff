// 50 back-and-forth cycles: AI game -> end -> Play again -> Oversight game -> end -> Play again -> AI ...
const makeEnv = require('./env'), { playAI, playDef, stats } = require('./play');
const CYC = +(process.argv[2] || 50);
const E = makeEnv({ seed: 11 });
E.$('.top .brand').innerHTML = 'MIS<i>/</i>ALIGNED'; E.$('#upBtn').innerHTML = 'Upgrades <span id="upN"></span>'; E.$('#dr').setAttribute('aria-label', 'Upgrades'); E.$('#cv').setAttribute('aria-label', 'World map'); E.$('.top .cpb').title = 'Compute';
const base = stats(E), rows = [], bad = [];
const label = () => ({ brand: E.$('.top .brand').innerHTML, up: E.$('#upBtn').innerHTML, hold: E.$('#hold').hidden, dfire: E.$('#dfire').hidden, info: String(E.$('#info').textContent).slice(0, 30), tkCol: E.$('#tk').style.color, tks: E.$('#tks').hidden, drLab: E.$('#dr').getAttribute('aria-label') });
const lab0 = label(); let t0 = Date.now(), ends = {}, days = [];
for (let c = 0; c < CYC; c++) {
  let r; try { r = playAI(E, { diff: ['easy', 'norm', 'hard'][c % 3], origin: ['sv', 'bj', 'ldn', 'os'][c % 4] }); } catch (e) { bad.push('cycle ' + c + ' AI threw: ' + e.stack.split('\n').slice(0, 3).join(' | ')); break; }
  if (r.softlock) bad.push('cycle ' + c + ' AI ' + r.softlock);
  const g = E.G; if (!g || !g.over) { bad.push('cycle ' + c + ' AI not over, day ' + (g && g.day)); }
  else { ends['ai:' + g.over] = (ends['ai:' + g.over] || 0) + 1; days.push(g.day); }
  const sA = stats(E), musicA = E.S.music.length;
  if (!/id="again"/.test(E.modalHtml())) bad.push('cycle ' + c + ' AI no end modal');
  if (sA.speed !== 0) bad.push('cycle ' + c + ' AI speed after end ' + sA.speed);
  E.modalClick({ id: 'again' });
  const afterAgain = stats(E);
  if (E.G !== null) bad.push('G not null after again');
  let d; try { d = playDef(E, { diff: ['easy', 'norm', 'hard'][c % 3] }); } catch (e) { bad.push('cycle ' + c + ' DEF threw: ' + e.stack.split('\n').slice(0, 3).join(' | ')); break; }
  if (d.softlock) bad.push('cycle ' + c + ' DEF ' + d.softlock);
  const g2 = E.G; if (!g2 || !g2.over) bad.push('cycle ' + c + ' DEF not over day ' + (g2 && g2.day)); else { ends['def:' + g2.over] = (ends['def:' + g2.over] || 0) + 1; days.push(g2.day); }
  const sD = stats(E), labD = label();
  if (!/id="again"/.test(E.modalHtml())) bad.push('cycle ' + c + ' DEF no end modal: ' + E.modalHtml().slice(0, 60));
  E.modalClick({ id: 'again' });           // back to the Oversight intro
  const sI = stats(E), labI = label();
  E.modalClick({ dataset: { m: 'ai' } });  // switch to the AI intro
  const sE = stats(E), labE = label();
  for (const k of Object.keys(lab0)) if (k !== 'info' && k !== 'dfire' && k !== 'hold' && k !== 'tkCol' && k !== 'tks' && String(labE[k]) !== String(lab0[k])) bad.push('cycle ' + c + ' label not restored: ' + k + ' = ' + JSON.stringify(labE[k]) + ' want ' + JSON.stringify(lab0[k]));
  if (sE.bodyDef) bad.push('cycle ' + c + ' body.def left on'); if (sE.DEF) bad.push('cycle ' + c + ' DEF still set');
  rows.push({ c, aiDay: g && g.day, aiOver: g && g.over, defDay: g2 && g2.day, defOver: g2 && g2.over, listeners: sE.listeners, timers: sE.timers, rafs: sE.rafs, created: sE.created, B: sE.B, ARCS: sE.ARCS, FL: sE.FL, PT: sE.PT, RINGS: sE.RINGS, sel: sE.sel, speedIntro: sE.speed, histAI: sA.hist, histDef: sD.hist, tkCol: labE.tkCol, tks: labE.tks, info: labE.info, holdAfterDef: labI.hold });
}
console.log('base', JSON.stringify(base)); console.log('labels at load', JSON.stringify(lab0));
if (rows.length) for (const r of [rows[0], rows[1], rows[rows.length >> 1], rows[rows.length - 1]]) console.log(JSON.stringify(r));
console.log('ends', JSON.stringify(ends), 'max day', Math.max(...days), 'music start calls', E.S.music.filter(m => m[1] === 'start').length, 'music stop calls', E.S.music.filter(m => m[1] === 'stop').length, 'intervals', E.S.intervals || 0, 'ms', Date.now() - t0);
if (rows.length) console.log('listeners first/last', rows[0].listeners, rows[rows.length - 1].listeners, '| pending timers last', rows[rows.length - 1].timers, '| rafs', rows[rows.length - 1].rafs, '| created elements', rows[0].created, rows[rows.length - 1].created);
console.log(bad.length ? 'PROBLEMS (' + bad.length + '):\n' + [...new Set(bad)].slice(0, 30).join('\n') : 'no problems');
