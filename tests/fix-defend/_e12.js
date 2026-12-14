module.exports = [
[`proof: .6, audC: .4, robC: .35, resC: .006, cpF: .12,`, `proof: .6, audC: .4, robC: .35, resC: .006, cpF: .12, hid: .07, hidI: .04,   // hid: each hidden ability you have not caught speeds the takeover`],
[`      const r = D.race / 100, roll = D.roll == null ? 0 : D.roll / 100, M = { re: [], a: [], c: [], ph: [] };`,
 `      const r = D.race / 100, roll = D.roll == null ? 0 : D.roll / 100, M = { re: [], a: [], c: [], ph: [] };
      let nUn = 0; for (const l of D.log) if (!l.s) nUn++;   // what you have not caught, you cannot counter`],
[`(1 - .8 * roll) * (g.L[i] ? .5 : 1) * (D.rob[i] ?`, `(1 - .8 * roll) * (1 + T.hid * nUn) * (g.L[i] ? .5 : 1) * (D.rob[i] ?`],
[`* D.luck * (1 + .06 * copies());`, `* D.luck * (1 + .06 * copies()) * (1 + T.hidI * nUn);`],
];
