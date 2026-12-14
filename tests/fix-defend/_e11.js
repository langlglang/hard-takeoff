module.exports = [
// audits need detection tools to turn up much, and a stealthy model gives inspectors less
[`addE((3 + 9 * Math.sqrt(g.C[i])) * (.5 + .5 * c) * (.5 + .8 * F.evidence));`, `addE((3 + 9 * Math.sqrt(g.C[i])) * (.5 + .5 * c) * (.25 + 1.5 * F.evidence) / (1 + .25 * effStealth()));`],
[`/ (1 + .6 * st) * (g.own.collude && F.antiDeception < .5 ? .75 : 1);`, `/ (1 + st) * (g.own.collude && F.antiDeception < .5 ? .75 : 1);`],
[`        if (guard && guard[u.id]) sc *= 3;`, `        if (guard && guard[u.id]) sc *= 5;`],
// once the switch is nearly built, a model that can copy itself does so faster
[`(D.pers === 'swarm' ? 2.2 : 1) * (D.lab === false ? .3 : 1)) seedCopy(false);`, `(D.pers === 'swarm' ? 2.2 : 1) * (D.lab === false ? .3 : g.O >= 60 ? 3 : 1)) seedCopy(false);`],
[`Math.random() < (.002 + .012 * F.evidence + .012 * F.antiExfil) * (D.lab === false ? 4 : 1))`, `Math.random() < (.001 + .02 * F.evidence + .008 * F.antiExfil) * (D.lab === false ? 4 : 1))`],
];
