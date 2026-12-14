// How the off-switch path plays out: fires, sabotage, copies. node tests/fix-defend/diag2.js pols diff n
const path = require('path');
const { makeEnv } = require(path.join(__dirname, '..', 'balance-oversight', 'lib.js'));
const a = process.argv.slice(2), pols = (a[0] || 'sensible').split(','), diffs = (a[1] || 'hard').split(','), n = +(a[2] || 30), env = makeEnv({});
for (const diff of diffs) for (const pol of pols) { let fires = 0, sab = 0, own = 0, seen = 0, games = 0, sd = 0, armed = 0, fday = 0, fn = 0, exAfter = 0;
  for (const p of ['loud', 'sleeper', 'builder', 'swarm']) for (let s = 1; s <= n; s++) { const r = env.play(pol, diff, 3000 + s, p), g = env.H.G, D = g.def; games++;
    fires += D.fires; const l = D.log.find(x => x.id === 'shutdown'); if (l) { own++; if (l.s === 1 || l.s === 2) seen++; if (l.s === 3) sab++; } if (r.over === 'shutdown') sd++; if (r.armDay != null) armed++;
    if (D.lab === false && r.over === 'extinct') exAfter++; }
  console.log(diff, pol.padEnd(12), 'games', games, 'armed', armed, 'fires', fires, 'AI had shutdown-resist', own, 'caught', seen, 'sabotaged', sab, 'shutdown wins', sd, 'extinct after lab off', exAfter); }
