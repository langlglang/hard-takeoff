module.exports = [
[`- .22 * (D.race / 100) * R.tech + .1 * g.S / 100, .05, 1); }`, `- .22 * (D.race / 100) * R.tech + .25 * g.S / 100, .05, 1); }`],
[`cost: 9, need: 50, base: 3 + 6 * R.tech * (1.5 - c), desc:`, `cost: 8, need: 50, base: 3 + 4 * R.tech * (1.5 - c), desc:`],
[`g.C[i] *= 1 - .8 * c; g.A[i] *= 1 - .3 * c; D.aicp *= 1 - .25 * R.tech * c;`, `g.C[i] *= .5 - .4 * c; g.A[i] *= 1 - .3 * c; D.aicp *= 1 - .3 * R.tech; if (D.fin) D.fin.p *= 1 - .12 * R.tech;`],
[`(D.rob[i] ? 1 - T.robC * c : 1) * (g.day < D.aud[i]`, `(D.rob[i] ? 1 - T.robC * (.5 + .5 * c) : 1) * (g.day < D.aud[i]`],
[`M.ph[i] = (1 - .7 * F.antiPhysical) * (D.rob[i] ? 1 - .8 * c : 1); }`, `M.ph[i] = (1 - .7 * F.antiPhysical) * (D.rob[i] ? .6 - .5 * c : 1); }`],
[`        if (D.lab === false && u.t === 'cap') sc *= .2;`, `        if (D.lab === false && u.t === 'cap') sc *= .2;
        if (guard && guard[u.id]) sc *= 3;`],
[`function botPick() { const g = H.G, D = g.def, P = PERS[D.pers], want = {}; P.goal.forEach(id => UI[id] && anc(id, want));`,
 `function botPick() { const g = H.G, D = g.def, P = PERS[D.pers], want = {}; P.goal.forEach(id => UI[id] && anc(id, want));
      // it watches you too: once an off-switch is taking shape, it works on surviving one
      let guard = null; if (g.O >= 35 && D.lab !== false) { guard = {}; ['shutdown', 'exfil'].forEach(id => UI[id] && !g.own[id] && anc(id, guard)); }`],
[`addE(gain + (D.fin ? .4 : 0));`, `addE(gain + (D.fin ? .25 : 0));`],
];
