module.exports = [
[`    const ownIn = t => MEAS.filter(m => m.tree === t && H.G.def.own[m.id]).length;`,
 `    const ownIn = t => MEAS.filter(m => m.tree === t && H.G.def.own[m.id]).length;
    const NDET = Math.max(1, MEAS.filter(m => m.tree === 'detect').length), detShare = () => ownIn('detect') / NDET;   // inspectors are only as good as their tools`],
[`addE((3 + 9 * Math.sqrt(g.C[i])) * (.5 + .5 * c) * (.25 + 1.5 * F.evidence) / (1 + .25 * effStealth()));`, `const dt = detShare(); addE((3 + 9 * Math.sqrt(g.C[i])) * (.5 + .5 * c) * (.3 + 1.4 * dt) / (1 + .25 * effStealth()));`],
[`if (D.cp[i] === 1 && Math.random() < .25 + .6 * c) {`, `if (D.cp[i] === 1 && Math.random() < (.25 + .6 * c) * (.4 + .6 * dt)) {`],
[`if (un.length && Math.random() < .2 + .5 * F.antiDeception) {`, `if (un.length && Math.random() < .05 + .65 * dt) {`],
[`slows the takeover while they watch, and can turn up hidden copies.',`, `slows the takeover while they watch, and can turn up hidden copies. The more Detection you have, the more they find.',`],
[`sw: .5, roll: 1.1,`, `sw: .42, roll: 1.1,`],
[`finC: .7, finR: .4, finO: .35,`, `finC: .7, finR: .4, finO: .25,`],
];
