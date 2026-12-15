// one-off: applies the first batch of rule edits to defend/sim.js (kept for the record; not re-runnable once applied)
const fs = require('fs'), p = require('path').join(__dirname, '..', '..', 'defend', 'sim.js');
let s = fs.readFileSync(p, 'utf8'); const crlf = s.includes('\r\n'); if (crlf) s = s.replace(/\r\n/g, '\n');
const rep = (a, b) => { if (s.split(a).length !== 2) throw new Error('target not unique/found: ' + a.slice(0, 60)); s = s.replace(a, () => b); };
rep("startCp: 6, inc: .265, ringP: 1 / 30,", "startCp: 6, inc: .265, incB: .8,                             // your budget per day, and how much budget measures add to it\n    ringP: 1 / 30, ring2: .3, ringL: 1,                          // funding rings: chance per day, chance of a +2, late-game extra\n    incE0: .4, incE1: 1.4, incM: .6, incX: .15, incS: 30, incA: 1, // incident rings: evidence, mandate if you called it, mandate lost if ignored, days the region stays in view\n    maxDay: 3000,                                                // nothing runs for ever: after this many days governments wind the institute up");
rep("aiBase: .13, fin: .8, finC: .7, finR: .4, finO: .25, cpSeed: .012,", "aiBase: .13, fin: .8, finC: .7, finP: .7, finX: 0, finR: .4, finO: .25, cpSeed: .012,   // the end is slowed by limits on control (finC), on machines (finP), on copying (finX), robot caps (finR) and the off-switch (finO)\n    rollX: 0, swSab: 40,                                         // rollX: tracked chips and secured weights help the fix reach every server; swSab: where a sabotaged off-switch falls back to");
rep("evSeen: {}, nextEv:", "see: REG.map(() => 0), evSeen: {}, nextEv:");
rep("D.cp = arr(D.cp, v => v === 1 || v === 2 ? v : 0);", "D.cp = arr(D.cp, v => v === 1 || v === 2 ? v : 0); D.see = arr(D.see, v => num(v, 0));");
rep("if (i != null && g.day < D.aud[i]) v = Math.max(v, .93); return v; }", "if (i != null && (g.day < D.aud[i] || g.day < D.see[i])) v = Math.max(v, .93); return v; }");
rep("if (sab) { sab.s = 3; g.O = 40;", "if (sab) { sab.s = 3; g.O = T.swSab;");
rep("D.roll += T.roll * (.4 + .6 * avgC) / (1 + .5 * copies());", "D.roll += T.roll * (.4 + .6 * avgC) * (1 + T.rollX * F.antiExfil) / (1 + .5 * copies());");
rep("/ (1 + T.finC * (F.slowControl + F.antiPhysical)) *", "/ (1 + T.finC * F.slowControl + T.finP * F.antiPhysical + T.finX * F.antiExfil) *");
rep("v: 1 + (Math.random() < .3 ? 1 : 0) + (g.day >= 500 ? 1 : 0) });", "v: 1 + (Math.random() < T.ring2 ? 1 : 0) + (g.day >= 500 ? T.ringL : 0) });");
rep("const e0 = g.S; addE(.4 + 1.4 * F.evidence); const gain = g.S - e0; D.inc.t++; D.aud[b.k] = Math.max(D.aud[b.k], g.day + 30);\n      if (g.S >= 25) { addM(.6);",
    "const e0 = g.S; addE(T.incE0 + T.incE1 * F.evidence); const gain = g.S - e0; D.inc.t++;\n      if (T.incA) D.aud[b.k] = Math.max(D.aud[b.k], g.day + T.incS); else D.see[b.k] = Math.max(D.see[b.k], g.day + T.incS);\n      if (g.S >= 25) { addM(T.incM);");
rep('addM(-.15, "missed")', "addM(-T.incX, 'missed')");
rep("(1 + .8 * F.budget); }", "(1 + T.incB * F.budget); }");
fs.writeFileSync(p, crlf ? s.replace(/\n/g, '\r\n') : s);
