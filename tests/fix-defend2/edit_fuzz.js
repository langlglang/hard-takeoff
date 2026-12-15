const fs = require('fs'), path = require('path'), p = path.join(__dirname, '..', 'fuzz-oversight', 'fuzz.js');
let s = fs.readFileSync(p, 'utf8'); const crlf = s.includes('\r\n'); if (crlf) s = s.replace(/\r\n/g, '\n');
const rep = (a, b) => { if (s.split(a).length !== 2) throw new Error('target not unique/found: ' + a.slice(0, 70)); s = s.replace(a, () => b); };
// header: the rules this harness holds the engine to
rep("const KINDS = ['aligned', 'shutdown', 'extinct', 'defunded'];", `const KINDS = ['aligned', 'shutdown', 'extinct', 'defunded'];
/* The rules this harness checks the engine against. They are written out here as plain numbers, not read from sim.T,
   so a change to a rule in defend/sim.js has to be made here too, on purpose.
   R1 off-switch: fires only when built (100%), with evidence >= 50% and mandate >= 30%, lab still running; costs 10 mandate.
   R2 sabotage: if the model rewrote its shutdown script unseen, the switch does nothing and falls back to 40% built.
   R3 "caught": a hidden ability counts as caught only if detection saw it (at once or later). One you learn of because it
      sabotaged you (failed switch, poisoned fix) was missed, not caught.
   R4 decisions: evidence gains shrink by (1 - evidence/125); alignment changes are ignored once the fix is rolling out, and a gain
      cannot push alignment past 99.5; a mandate cost can never close the institute: it takes you no lower than 1, or if you are
      already under 2, half of what is left (so it always costs something).
   R5 every game ends: on day 3000 at the latest governments wind the institute up (ending "defunded", def.timeUp set). */
const RULE = { swE: 50, swM: 30, swCost: 10, swSab: 40, maxDay: 3000 };`);
rep("const should = g.O >= 100 && g.S >= 60 && D.M >= 30 && D.lab !== false && !g.over;", "const should = g.O >= 100 && g.S >= RULE.swE && D.M >= RULE.swM && D.lab !== false && !g.over;   // R1");
rep("if (D.fires !== n0 + 1 || Math.abs(D.M - (M0 - 10)) > 1e-6) bad('fire bookkeeping wrong', 'M ' + M0 + '->' + D.M);", "if (D.fires !== n0 + 1 || Math.abs(D.M - (M0 - RULE.swCost)) > 1e-6) bad('fire bookkeeping wrong', 'M ' + M0 + '->' + D.M);");
rep("if (g.O !== 70 || D.lab === false) bad('sabotaged fire state wrong', '');", "if (g.O !== RULE.swSab || D.lab === false || D.armed) bad('sabotaged fire state wrong', 'O=' + g.O + ' lab=' + D.lab + ' armed=' + D.armed); }   // R2\n  if (r.ok === false) {");
// decisions: exact expected values (R4)
rep(`  const dir = (name, before, after, d, lo, hi) => { if (!d) return; if (d > 0 && after < before - 1e-12) bad('choice effect moved the wrong way', tag + name + ' +' + d + ': ' + before + '->' + after);
    else if (d < 0 && after > before + 1e-12) bad('choice effect moved the wrong way', tag + name + ' ' + d + ': ' + before + '->' + after);
    else if (after === before && !((d > 0 && before >= hi - 1e-9) || (d < 0 && before <= lo + 1e-9))) bad('choice effect had no effect', tag + name + ' ' + d + ' at ' + before); };
  dir('mandate', p.M, D.M, f.mandate, 0, 100); dir('evidence', p.S, g.S, f.evidence, 0, 100); dir('switch', p.O, g.O, f.switch, 0, 100); dir('race', p.race, D.race, f.race, 0, 100);
  if (f.align) { if (p.roll != null) { COV.alignIgnoredRollout++; } else { if (f.align > 0 && g.Al < p.Al - 1e-12) { COV.alignClampDown++; bad('positive alignment choice lowered alignment', tag + p.Al + '->' + g.Al); } dir('align', p.Al, g.Al, f.align, 0, 99.5); } }`,
`  const dir = (name, before, after, d, lo, hi) => { if (!d) return; if (d > 0 && after < before - 1e-12) bad('choice effect moved the wrong way', tag + name + ' +' + d + ': ' + before + '->' + after);
    else if (d < 0 && after > before + 1e-12) bad('choice effect moved the wrong way', tag + name + ' ' + d + ': ' + before + '->' + after);
    else if (after === before && !((d > 0 && before >= hi - 1e-9) || (d < 0 && before <= lo + 1e-9))) bad('choice effect had no effect', tag + name + ' ' + d + ' at ' + before); };
  const cl = (v, a, b) => v < a ? a : v > b ? b : v;
  // what the rules say the meter must read afterwards (R4), to the last digit
  const exact = (name, after, want) => { if (Math.abs(after - want) > 1e-9) bad('choice effect wrong amount', tag + name + ': got ' + after + ' expected ' + want); };
  if (f.mandate) exact('mandate', D.M, f.mandate > 0 ? Math.min(100, p.M + f.mandate) : p.M - Math.min(-f.mandate, Math.max(p.M - 1, p.M / 2)));
  if (f.evidence) exact('evidence', g.S, cl(p.S + (f.evidence > 0 ? f.evidence * (1 - p.S / 125) : f.evidence), 0, 100));
  if (f.switch) exact('switch', g.O, cl(p.O + f.switch, 0, 100));
  if (f.race) exact('race', D.race, cl(p.race + f.race, 0, 100));
  if (f.align) exact('align', g.Al, p.roll != null ? p.Al : cl(p.Al + f.align, 0, Math.max(p.Al, 99.5)));
  if (f.mandate < 0 && D.M <= 0) bad('a decision closed the institute', tag + p.M + '->' + D.M);
  // the button label (sim.choiceFx, read before choosing) must promise exactly what then happened
  if (pfx) { for (const [k, b4, now] of [['mandate', p.M, D.M], ['evidence', p.S, g.S], ['switch', p.O, g.O], ['race', p.race, D.race], ['align', p.Al, g.Al]]) { const said = pfx[k] || 0, did = now - b4, capped = (said > 0 && now >= (k === 'align' ? 99.5 : 100) - 1e-9) || (said < 0 && now <= 1e-9);
      if (Math.abs(said - did) > 1e-9 && !capped) bad('decision label promised something else', tag + k + ': label ' + said + ' actual ' + did); } }
  dir('mandate', p.M, D.M, f.mandate, 0, 100); dir('evidence', p.S, g.S, f.evidence, 0, 100); dir('switch', p.O, g.O, f.switch, 0, 100); dir('race', p.race, D.race, f.race, 0, 100);
  if (f.align) { if (p.roll != null) { COV.alignIgnoredRollout++; } else { if (f.align > 0 && g.Al < p.Al - 1e-12) { COV.alignClampDown++; bad('positive alignment choice lowered alignment', tag + p.Al + '->' + g.Al); } dir('align', p.Al, g.Al, f.align, 0, 99.5); } }`);
rep("wA: world(g.A), wC: world(g.C), roll: D.roll }, s0 = en ? null : snap();\n  const r = sim.choose(e, i);", "wA: world(g.A), wC: world(g.C), roll: D.roll }, s0 = en ? null : snap(), pfx = en && sim.choiceFx ? sim.choiceFx(c) : null;\n  const r = sim.choose(e, i);");
// R3
rep("if (R.caught > R.hiddenN || R.hiddenN !== hiddenN || R.caught !== hiddenN - unseen - 0 && R.caught !== D.log.filter(l => H.UI[l.id].t === 'str' && l.s).length) bad('caught/hidden counts wrong', R.caught + '/' + R.hiddenN);",
    "const caughtN = D.log.filter(l => H.UI[l.id].t === 'str' && (l.s === 1 || l.s === 2)).length, sabN = D.log.filter(l => H.UI[l.id].t === 'str' && l.s === 3).length;   // R3\n  if (R.caught > R.hiddenN || R.hiddenN !== hiddenN || R.caught !== caughtN || caughtN + sabN + unseen !== hiddenN) bad('caught/hidden counts wrong', R.caught + '/' + R.hiddenN + ' (caught ' + caughtN + ', sabotage ' + sabN + ', unseen ' + unseen + ')');");
// R5
rep("if (g.over === 'defunded' && D.M > 1e-9) bad('defunded with mandate left', '' + D.M);", "if (g.over === 'defunded' && D.M > 1e-9 && !D.timeUp) bad('defunded with mandate left', '' + D.M);\n  if (D.timeUp && (g.over !== 'defunded' || g.day !== RULE.maxDay)) bad('time-up flag set wrongly', g.over + ' day ' + g.day);   // R5");
rep("while (!g.over && g.day < 4000) {\n      const d0 = g.day; ctx.pending = null; ctx.rings = [];", "while (!g.over && g.day < RULE.maxDay + 50) {\n      const d0 = g.day; ctx.pending = null; ctx.rings = [];");
rep("if (!g.over) bad('game did not terminate in 4000 days',", "if (g.def.timeUp) { COV.capped[policy] = (COV.capped[policy] || 0) + 1; if (!ctx.cheat) bad('a legal player ran into the day cap', policy + ' ' + diff + ' ' + seed); }\n  if (!g.over) bad('game did not terminate by day ' + RULE.maxDay,");
rep("alignIgnoredRollout: 0, alignClampDown: 0 };", "alignIgnoredRollout: 0, alignClampDown: 0, capped: {}, maxDayLegit: 0 };");
rep("const nOwn = Object.keys(g.def.own).length; if (!ctx.cheat) COV.maxOwnLegit = Math.max(COV.maxOwnLegit, nOwn);", "const nOwn = Object.keys(g.def.own).length; if (!ctx.cheat) { COV.maxOwnLegit = Math.max(COV.maxOwnLegit, nOwn); COV.maxDayLegit = Math.max(COV.maxDayLegit, g.day); }");
rep("if (b.kind === 'fund' && !(b.v >= 1 && b.v === (b.v | 0))) bad('fund ring value invalid', JSON.stringify(b));", "if (b.kind === 'fund' && !(b.v === 1 || b.v === 2)) bad('fund ring value invalid', JSON.stringify(b));");
rep("console.log('static:', JSON.stringify(st));", "console.log('games ended by the day-' + RULE.maxDay + ' cap (cheat policies only are expected):', JSON.stringify(COV.capped), '| longest legal game:', COV.maxDayLegit, 'days');\n  console.log('static:', JSON.stringify(st));");
fs.writeFileSync(p, crlf ? s.replace(/\n/g, '\r\n') : s);
