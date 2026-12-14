module.exports = [
[`startCp: 6, inc: .25, ringP: 1 / 22,`, `startCp: 6, inc: .265, ringP: 1 / 30,`],
[`rc0: .76, rc1: .8, luck: .12,`, `rc0: .76, rc1: .8, luck: .25,`],
[`v: 1 + (Math.random() < .3 ? 1 : 0) + Math.floor(g.day / 400) });`, `v: 1 + (Math.random() < .3 ? 1 : 0) + (g.day >= 500 ? 1 : 0) });`],
[`const e0 = g.S; addE(.6 + 2 * F.evidence); const gain = g.S - e0;`, `const e0 = g.S; addE(.4 + 1.4 * F.evidence); const gain = g.S - e0;`],
[`if (g.S >= 25) { addM(1.2); return`, `if (g.S >= 25) { addM(.6); return`],
[`      D.lab = false; D.aicp *= .3;`, `      // a model that has not been taught to accept shutdown fights it: the less aligned it is, the more copies slip out as the power goes
      for (let k = g.own.exfil || g.own.open ? 3 : 1; k > 0; k--) if (Math.random() < (1 - g.Al / 100) * (1 - .7 * F.antiExfil)) seedCopy(false);
      D.lab = false; D.aicp *= .3;`],
];
