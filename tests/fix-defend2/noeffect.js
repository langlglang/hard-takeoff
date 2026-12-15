// Which decisions trip the fuzz check "choice effect had no effect", and in what state? Replays fuzz games and logs every case in full.
const path = require('path');
const F = require(path.join(__dirname, '..', 'fuzz-oversight', 'fuzz.js'));
const H = F.H, hist = {}, ex = {};
const seeds = +(process.argv[2] || 12);
const PERS = ['loud', 'sleeper', 'builder', 'swarm'];
// wrap sim.choose through the DEFSim.create used by the harness
const create0 = F.DEFSim.create;
F.DEFSim.create = function (h, data, out) { const sim = create0(h, data, out), ch0 = sim.choose;
  sim.choose = function (e, i) { const g = H.G, D = g.def, c = e.choices[i], b = { M: D.M, S: g.S, O: g.O, race: D.race, Al: g.Al, wA: H.world(g.A), wC: H.world(g.C), roll: D.roll };
    const r = ch0.call(sim, e, i); if (!r || !c) return r; const f = c.fx || {}, a = { M: D.M, S: g.S, O: g.O, race: D.race, Al: g.Al, wA: H.world(g.A), wC: H.world(g.C) };
    for (const [k, n] of [['mandate', 'M'], ['evidence', 'S'], ['switch', 'O'], ['race', 'race'], ['align', 'Al'], ['aiAdopt', 'wA'], ['aiControl', 'wC']]) if (f[k] && a[n] === b[n]) {
      const why = k === 'mandate' ? (f[k] < 0 ? (b.M <= 1 ? 'mandate<=1 (floor rule)' : 'mandate>1 ???') : (b.M >= 100 ? 'at 100' : '???'))
        : k === 'align' ? (b.roll != null ? 'rollout started (rule)' : f[k] > 0 && b.Al >= 99.5 ? 'at the 99.5 ceiling' : f[k] < 0 && b.Al <= 0 ? 'at 0' : '???')
        : k === 'evidence' ? (f[k] > 0 ? (b.S >= 100 ? 'at 100' : '???') : (b.S <= 0 ? 'at 0' : '???'))
        : k === 'switch' ? (f[k] > 0 ? (b.O >= 100 ? 'at 100' : '???') : (b.O <= 0 ? 'at 0' : '???'))
        : k === 'race' ? (f[k] > 0 ? (b.race >= 100 ? 'at 100' : '???') : (b.race <= 0 ? 'at 0' : '???'))
        : k === 'aiAdopt' ? (f[k] > 0 ? (b.wA >= 1 ? 'at 100%' : '???') : (b.wA <= 0 ? 'at 0' : '???'))
        : (f[k] > 0 ? (b.wA - b.wC < 1e-12 ? 'control already equals adoption' : '???') : (b.wC <= 0 ? 'control is 0' : '???'));
      const key = k + (f[k] > 0 ? ' +' : ' -') + ' | ' + why; hist[key] = (hist[key] || 0) + 1; if (!ex[key]) ex[key] = e.id + '#' + i + ' ' + JSON.stringify(b); }
    return r; };
  return sim; };
for (const diff of ['easy', 'norm', 'hard']) for (const p of Object.keys(F.POL)) for (let s = 1; s <= seeds; s++) F.play(p, diff, s, { pers: PERS[(s - 1) % 4] });
console.log('decisions with a stated effect that left its meter unchanged, by cause:'); for (const k of Object.keys(hist).sort()) console.log(String(hist[k]).padStart(6), k, '  e.g.', ex[k]);
const v = F.V['choice effect had no effect']; console.log('harness violation count:', v ? v.n + ' in ' + v.games.size + ' games' : 0);
