module.exports = [
[`ev: .3, evB: .03, evK: .7,`, `ev: .3, evB: .01, evK: .7,`],
[`al: .6, alE0: .6, alE1: .8,                                  // alignment research runs faster the more proof you hold`,
 `al: .6, pE0: .4, pE1: 1.2,                                   // alignment research and the off-switch both go faster the more proof you hold`],
[`(T.alE0 + T.alE1 * g.S / 100) / (1 + .5 * effResist())`, `(T.pE0 + T.pE1 * g.S / 100) / (1 + .5 * effResist())`],
[`      g.O = clamp(g.O + T.sw * F.switch / (1 + .5 * effSlow()) * (1 - .55 * r) * (D.fin ? 1.5 : 1), 0, 100);`,
 `      g.O = clamp(g.O + T.sw * F.switch * (T.pE0 + T.pE1 * g.S / 100) / (1 + .5 * effSlow()) * (1 - .55 * r) * (D.fin ? 1.5 : 1), 0, 100);`],
[`D.fin = { m, p: 0, d: g.day }; addE(25, 1); addM(12);`, `D.fin = { m, p: 0, d: g.day }; addE(15, 1); addM(12);`],
[`addE((1.5 + 10 * Math.sqrt(g.C[i])) * (.5 + .5 * c) * (.5 + .8 * F.evidence));`, `addE((3 + 9 * Math.sqrt(g.C[i])) * (.5 + .5 * c) * (.5 + .8 * F.evidence));`],
];
