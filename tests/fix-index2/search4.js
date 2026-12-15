// Search 4 / validator: any Hard-only knob set, on the current index.html, with per-origin results.
// Knobs (all DIFF.hard): o, oDay, ob, os, l, r, lock + experimental ones added by an in-memory patch:
//   oa, oc : off-switch pace added per unit of world adoption / world control (inside the o multiplier and the slow divisor);
//   sl : how much of the slow stat counts against the off-switch (1 = all of it);
//   o0 : the off-switch starts this far built when the project launches;
//   sc, sd : stealth above sc points counts at rate sd in the heat formula (diminishing returns);  of : flat daily off-switch term.
// Usage: node search4.js <n per origin> <seed0> '<json knobs>' [policies]
const path = require('path'), fs = require('fs');
const lcPath = require.resolve(path.join(__dirname, '..', '..', 'defend', 'loadcore.js'));
const real = fs.readFileSync(lcPath, 'utf8').replace("fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')", "globalThis.__HT_SRC()");
globalThis.__HT_SRC = () => { let s = fs.readFileSync(process.env.HT_INDEX || path.join(__dirname, '..', '..', 'index.html'), 'utf8');
  const a = "if(G.oOn)G.O=clamp(G.O+D.o*(", b = "/(1+K.st*s.stealth)"; if (!s.includes(a) || !s.includes(b)) throw new Error('patch target missing');
  s = s.replace("(D.ob||K.ob)+", "(D.ob||K.ob)+(D.oa||0)*wA+(D.oc||0)*wC+"); if (!s.includes("D.oa")) throw new Error("oa patch");
  { const c = "*Math.pow(G.S/100,K.oe))/(1+s.slow)"; if (!s.includes(c)) throw new Error("sl patch"); s = s.replace(c, "*Math.pow(G.S/100,K.oe))/(1+s.slow*(D.sl==null?1:D.sl))"); }
  { const c = "G.oOn=true;news("; if (!s.includes(c)) throw new Error("o0 patch"); s = s.replace(c, "G.oOn=true;G.O=Math.max(G.O,D.o0||0);news("); }
  return s.replace(a, "if(G.oOn)G.O=clamp(G.O+(D.of||0)+D.o*(").replace(b, "/(1+K.st*((x,c)=>x<=c?x:c+(x-c)*(D.sd==null?1:D.sd))(s.stealth,D.sc==null?99:D.sc))"); };
const m = new module.constructor(lcPath, module); m.filename = lcPath; m.paths = module.paths; m._compile(real, lcPath); m.loaded = true; require.cache[lcPath] = m;
const T = require(path.join(__dirname, '..', 'balance-ai', 'harness.js'));
const sm = T.smartP({}); const impulse = g => { const a = T.U.filter(u => !g.own[u.id] && T.reqOk(g, u) && g.cp >= u.c); if (a.length) T.HT.buy(a[T.rnd() * a.length | 0].id); };
T.POL.human = { tap: .55, buy: g => { if (g.day % 5 === 0) T.rnd() < .25 ? impulse(g) : sm.buy(g); }, ev: (g, e) => T.rnd() < .25 ? T.evPick(g, e, T.W_RANDOM) : T.evPick(g, e, T.W_SMART), fin: T.finFast };
const n = +(process.argv[2] || 25), seed0 = +(process.argv[3] || 500), k = JSON.parse(process.argv[4] || '{}'), pols = (process.argv[5] || 'stealth,human,smart,tuned,reach').split(',');
const res = {}, by = {};
T.withOverride({ DIFF: { hard: k } }, () => { for (const p of pols) { let w = 0; by[p] = []; for (const o of ['sv', 'bj', 'ldn', 'os']) { const c = T.cell(p, o, 'hard', n, { tap: T.POL[p].tap == null ? .7 : T.POL[p].tap }, seed0).c.win; w += c; by[p].push(Math.round(100 * c / n)); } res[p] = Math.round(100 * w / (4 * n)); } });
console.log(JSON.stringify({ res, k, by: Object.fromEntries(pols.map(p => [p, by[p].join('/')])) }));
