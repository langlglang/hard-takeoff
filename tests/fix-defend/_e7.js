module.exports = [
[`        D.fin.p = Math.min(100, p0 + T.fin * Math.sqrt(F0.r) * (.5 + .5 * wC) / (1 + .5 * (F.slowControl + F.antiPhysical)) * (D.lab === false ? .7 : 1) * (1 - .7 * roll));`,
 `        // containment buys time: limits on control and on machines, robot caps in the tech hubs and a half-built off-switch all slow the end
        let rs = 0, rt = 0; for (let i = 0; i < N; i++) { const w = REG[i].pop * REG[i].tech; rt += w; if (D.rob[i]) rs += w; }
        D.fin.p = Math.min(100, p0 + T.fin * Math.sqrt(F0.r) * (.5 + .5 * wC) / (1 + T.finC * (F.slowControl + F.antiPhysical)) * (1 - T.finR * rs / rt) * (1 - T.finO * g.O / 100) * (D.lab === false ? .7 : 1) * (1 - .7 * roll));`],
[`aiBase: .13, fin: .7, cpSeed: .012,`, `aiBase: .13, fin: .7, finC: 1, finR: .4, finO: .35, cpSeed: .012,`],
];
