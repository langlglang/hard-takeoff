module.exports = [
[`{ name: 'Audit the labs here', cost: 3, need: 0,`, `{ name: 'Audit the labs here', cost: 2, need: 0,`],
[`if (id === 'audit') { D.audCd[i] = g.day + 60; D.aud[i] = g.day + 90;`, `if (id === 'audit') { D.audCd[i] = g.day + 90; D.aud[i] = g.day + 90;`],
[`proof: .6, audC: .3, robC: .35, resC: .004,`, `proof: .6, audC: .4, robC: .35, resC: .006, cpF: .12,`],
[`mDep: .06, mLob: .065, mPers: .008, mReg: .035, mEv: .03, mRes: .014,`, `mDep: .06, mLob: .065, mPers: .008, mReg: .035, mEv: .03, mRes: .008,`],
[`base: 2 + 7 * A * (home ? 1.5 : 1) * (1.5 - c), desc: 'Ban the model`, `base: 1 + 5 * A * (home ? 1.5 : 1) * (1.5 - c), desc: 'Ban the model`],
[`        M.a[i] = 1 / (1 + T.sa * F.slowAdopt * (.5 + c));`, `        M.a[i] = 1 / (1 + T.sa * F.slowAdopt * (.5 + c)) * (g.L[i] ? .6 : 1);`],
[`(1 - .8 * roll) * (D.rob[i] ?`, `(1 - .8 * roll) * (g.L[i] ? .5 : 1) * (D.rob[i] ?`],
[`if (g.L[i]) g.C[i] *= 1 - T.resC * (1 - H.ST.bypass) * M.re[i];`, `if (g.L[i]) g.C[i] *= 1 - T.resC * (1 - .7 * H.ST.bypass) * (.5 + .5 * M.re[i]);`],
[`(1 - T.finR * rs / rt) * (1 - T.finO * g.O / 100) *`, `(1 - T.finR * rs / rt) * (1 - T.finO * g.O / 100) * (1 + T.cpF * copies()) *`],
[`aiBase: .13, fin: .7, finC: 1, finR: .4, finO: .35, cpSeed: .012,`, `aiBase: .13, fin: .8, finC: .7, finR: .4, finO: .35, cpSeed: .012,`],
[`      D.aicp += (H.income() * P.inc + T.aiBase) * d.ai * (T.rc0 + T.rc1 * r) * D.luck;`, `      D.aicp += (H.income() * P.inc + T.aiBase) * d.ai * (T.rc0 + T.rc1 * r) * D.luck * (1 + .06 * copies());`],
];
