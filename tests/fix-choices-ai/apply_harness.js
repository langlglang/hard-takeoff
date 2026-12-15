// Edits to tests/balance-ai/harness.js: scripted players now see lock-outs, and judge a choice that rolls dice on its average.
const fs = require('fs'), path = require('path'), f = path.join(__dirname, '..', 'balance-ai', 'harness.js'); let s = fs.readFileSync(f, 'utf8');
const rep = (a, b) => { if (s.split(a).length !== 2) throw new Error('target not found exactly once: ' + a.slice(0, 70)); s = s.replace(a, () => b); };
rep("function evDeltas(g, c) {\n  const snap", "function evDeltas1(g, c) {\n  const snap");
rep("slow: g.slowUntil };", "slow: g.slowUntil, lock: g.L.filter(x => x).length };");
rep("slow: Math.max(0, G2.slowUntil - G2.day) - Math.max(0, b.slow - G2.day) };", "slow: Math.max(0, G2.slowUntil - G2.day) - Math.max(0, b.slow - G2.day), lock: G2.L.filter(x => x).length - b.lock };");
rep("function evPick(g, e, w) {", "// a choice that rolls dice (its text states the odds) is judged on the average of 8 rolls\nfunction evDeltas(g, c) {\n  if (!/Math\\.random/.test(c.go.toString())) return evDeltas1(g, c);\n  const n = 8, a = evDeltas1(g, c); for (let i = 1; i < n; i++) { const d = evDeltas1(H.G, c); for (const k in a) a[k] += d[k]; } for (const k in a) a[k] /= n; return a;\n}\nfunction evPick(g, e, w) {");
rep("+ 80 * d.C - .08 * d.slow * (world(g.A) < .8 ? 1 : .5);", "+ 80 * d.C - .08 * d.slow * (world(g.A) < .8 ? 1 : .5) - 6 * (d.lock || 0) * (world(g.A) < .8 ? 1 : .5);");
rep("+ 10 * d.A + 20 * d.C - .05 * d.slow;", "+ 10 * d.A + 20 * d.C - .05 * d.slow - 4 * (d.lock || 0);");
rep("+ 80 * d.A + 150 * d.C - .1 * d.slow;", "+ 80 * d.A + 150 * d.C - .1 * d.slow - 3 * (d.lock || 0);");
fs.writeFileSync(f, s); console.log('applied');
