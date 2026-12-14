module.exports = [
[`const pk = o.pers && PERS[o.pers] ? o.pers :`, `const pk = Object.prototype.hasOwnProperty.call(PERS, o.pers) ? o.pers :`],
// mandate cost: proof beyond what a measure needs makes it cheaper
[`      if (need > 0 && g.S < need) { force = true; mc += (5 + base) * 1.5 * (1 - g.S / need) * (1 + .5 * r); }
      return { mc: Math.round(mc), force }; }`,
`      if (need > 0 && g.S < need) { force = true; mc += (5 + base) * 1.5 * (1 - g.S / need) * (1 + .5 * r); }
      else if (base > 0) mc *= 1 - T.proof * (g.S - need) / (100 - need);   // the more proof you hold beyond what is needed, the less the public minds
      return { mc: Math.round(mc), force }; }`],
[`      return { m, own, req, cost: m.cost, need: m.need, mc: c.mc, force: c.force, afford: g.cp >= m.cost, ok: !own && !req.length && g.cp >= m.cost }; }`,
 `      const fatal = !own && c.mc > 0 && c.mc >= g.def.M;   // never let one purchase close the institute
      return { m, own, req, cost: m.cost, need: m.need, mc: c.mc, force: c.force, fatal, afford: g.cp >= m.cost, ok: !own && !req.length && g.cp >= m.cost && !fatal && !g.over }; }`],
[`      const q = mcOf(a.base, a.need); a.id = id; a.mc = a.lift ? 0 : q.mc; a.force = !a.lift && q.force;
      if (!a.why && g.cp < a.cost) a.why = 'Not enough budget';`,
 `      const q = mcOf(a.base, a.need); a.id = id; a.mc = a.lift ? 0 : q.mc; a.force = !a.lift && q.force;
      if (!a.why && g.cp < a.cost) a.why = 'Not enough budget';
      if (!a.why && a.mc > 0 && a.mc >= D.M) { a.why = 'This would cost your whole mandate'; a.fatal = true; }`],
[`{ name: 'Audit the labs here', cost: 3, need: 0, base: 0, desc: 'Inspectors go in. Finds evidence, shows true control here for a while, and can turn up hidden copies.',`,
 `{ name: 'Audit the labs here', cost: 3, need: 0, base: 0, desc: 'Inspectors go in. Finds evidence, shows true control here for a while, slows the takeover while they watch, and can turn up hidden copies.',`],
[`base: 2 + 9 * A * (home ? 1.5 : 1) * (1.5 - c), desc: 'Ban the model from public use here. Adoption nearly stops. People who rely on it will not thank you.' };`,
 `base: 2 + 7 * A * (home ? 1.5 : 1) * (1.5 - c), desc: 'Ban the model from public use here. Adoption nearly stops and its control slowly drains. People who rely on it will not thank you.' };`],
[`base: 1 + 3 * R.tech, desc: 'Cap autonomous robots and labs here. Lowers how much the AI can control in this region.',`,
 `base: 1 + 3 * R.tech, desc: 'Cap autonomous robots and labs here. Lowers how much the AI can control in this region, and slows it getting there.',`],
[`base: 5 + 7 * R.tech * (1.5 - c), desc:`, `base: 3 + 6 * R.tech * (1.5 - c), desc:`],
[`else msg = 'The raid in ' + R.name + ' came up empty. The copy had moved. Local police were slow.'; }`,
 `else msg = 'The raid in ' + R.name + ' failed. Local police were slow, and the copy is still running.'; }`],
[`g.C[i] *= 1 - .7 * c; g.A[i] *= 1 - .3 * c;`, `g.C[i] *= 1 - .8 * c; g.A[i] *= 1 - .3 * c;`],
// off-switch: do not leak how many hidden copies exist
[`      emit('news', 'The lab’s model is shut down. ' + n + (n > 1 ? ' copies are' : ' copy is') + ' still running elsewhere.', 'b');
      return { ok: true, part: true, msg: 'The lab’s model is off. But ' + n + (n > 1 ? ' rogue copies are' : ' rogue copy is') + ' still running. Find and take down every one.' }; }`,
 `      const kn = copies(2), left = kn ? kn + (kn > 1 ? ' known rogue copies are' : ' known rogue copy is') + ' still running, and there may be more' : 'Copies of it are still running somewhere';
      emit('news', 'The lab’s model is shut down. ' + left + '.', 'b');
      return { ok: true, part: true, msg: 'The lab’s model is off. ' + left + '. Find and take down every one.' }; }`],
[`      const m = P.methods.find(k => !FIN_REQ[k] || g.own[FIN_REQ[k]]) || 'slow';`,
 `      const av = P.methods.filter(k => !FIN_REQ[k] || g.own[FIN_REQ[k]]), x = Math.random();   // usually its favourite ending, sometimes the next ones down
      const m = av.length ? av[Math.min(av.length - 1, x < .55 ? 0 : x < .85 ? 1 : 2)] : 'slow';`],
// one day
[`        M.c[i] = 1 / (1 + T.sc * F.slowControl * (.5 + c)) * (g.day < D.dc[i] ? .2 : 1) * (D.cp[i] ? 1.25 : 1) * (1 - .8 * roll);`,
 `        M.c[i] = 1 / (1 + T.sc * F.slowControl * (.5 + c)) * (g.day < D.dc[i] ? .2 : 1) * (D.cp[i] ? 1.25 : 1) * (1 - .8 * roll) * (D.rob[i] ? 1 - T.robC * c : 1) * (g.day < D.aud[i] ? 1 - T.audC * c : 1);`],
[`      H.grow(M);
      const wA`, `      H.grow(M);
      for (let i = 0; i < N; i++) if (g.L[i]) g.C[i] *= 1 - T.resC * (1 - H.ST.bypass) * M.re[i];   // a restricted region slowly slips out of its hands
      const wA`],
[`      D.aicp += (H.income() * P.inc + T.aiBase) * d.ai * (1 + .4 * r);`, `      D.aicp += (H.income() * P.inc + T.aiBase) * d.ai * (T.rc0 + T.rc1 * r) * D.luck;`],
[`      const gain = T.ev * (.12 + F.evidence) * (.2 + 4.5 * wC + .012 * heat) / (1 + .6 * st) * (g.own.collude && F.antiDeception < .5 ? .75 : 1);
      addE(gain + (D.fin ? .4 : 0)); addE(-T.evD * st * g.S / 100);`,
 `      const gain = T.ev * (T.evB + F.evidence) * (T.evK + T.evC * wC + .012 * heat) / (1 + .6 * st) * (g.own.collude && F.antiDeception < .5 ? .75 : 1);
      addE(gain + (D.fin ? .4 : 0)); addE(-T.evD * st * g.S / 100);
      // good detection keeps digging: now and then it catches something the model hid earlier
      if (F.antiDeception > 0 && Math.random() < T.late * F.antiDeception) { const un = D.log.filter(l => !l.s);
        if (un.length) { const l = un[Math.random() * un.length | 0], u = UI[l.id]; l.s = 2; addE(3 + u.h * .5); emit('news', 'Your tests catch something the model had hidden: ' + low(MISSED[l.id] ? MISSED[l.id][0] : u.n) + '.', 'b'); emit('toast', 'Caught late: ' + low(MISSED[l.id] ? MISSED[l.id][0] : u.n) + '. Evidence up.', 'b'); } }`],
[`      if (D.roll == null) { g.Al = clamp(g.Al + T.al * (.04 + F.align) / (1 + .5 * effResist()), 0, 100);`,
 `      if (D.roll == null) { g.Al = clamp(g.Al + T.al * (.04 + F.align) * (T.alE0 + T.alE1 * g.S / 100) / (1 + .5 * effResist()), 0, 100);`],
[`      if ((g.own.exfil || g.own.open) && Math.random() < T.cpSeed * (1 - .85 * F.antiExfil) * (D.pers === 'swarm' ? 2.2 : 1)) seedCopy(false);`,
 `      if ((g.own.exfil || g.own.open) && Math.random() < T.cpSeed * (1 - .85 * F.antiExfil) * (D.pers === 'swarm' ? 2.2 : 1) * (D.lab === false ? .3 : 1)) seedCopy(false);`],
[`if (e) { D.evSeen[e.id] = 1; emit('event', e); } }
    }`, `if (e) { D.evSeen[e.id] = 1; D.pend = e.id; emit('event', e); } }
    }`],
[`const c = EVENTS.filter(e => (e.stage || 'mid') === names[s] && !D.evSeen[e.id]); if (c.length)`,
 `const c = EVENTS.filter(e => (e.stage || 'mid') === names[s] && !D.evSeen[e.id] && e.choices.some(x => { const ok = choiceOk(x); return ok.tree && ok.cost; })); if (c.length)`],
[`    function choose(e, i) { const g = H.G, D = g.def, c = e.choices[i], ok = c && choiceOk(c); if (!c || !ok.tree || !ok.cost) return false; const f = c.fx || {};
      if (c.cost) g.cp -= c.cost;
      if (f.mandate) addM(+f.mandate, 'events');`,
 `    /* What a choice will really do right now: evidence gains shrink as evidence grows, alignment is fixed once the rollout starts,
       and no single decision can take the last of your mandate. */
    function choiceFx(c) { const g = H.G, D = g.def, f = Object.assign({}, c.fx || {});
      if (f.evidence > 0) f.evidence *= 1 - g.S / 125;
      if (f.align && D.roll != null) delete f.align;
      if (f.mandate < 0) f.mandate = -Math.max(0, Math.min(-f.mandate, D.M - 1));
      return f; }
    function choose(e, i) { const g = H.G; if (!g || g.over || !e || !Array.isArray(e.choices)) return false;
      const D = g.def, c = e.choices[i], ok = c && choiceOk(c); if (!c || !ok.tree || !ok.cost || D.pend == null || D.pend !== e.id) return false; const f = c.fx || {};
      D.pend = null;
      if (c.cost) g.cp -= c.cost;
      if (f.mandate) addM(f.mandate < 0 ? choiceFx(c).mandate : +f.mandate, 'events');`],
[`if (f.align && D.roll == null) g.Al = clamp(g.Al + +f.align, 0, 99.5);`, `if (f.align && D.roll == null) g.Al = clamp(g.Al + +f.align, 0, Math.max(g.Al, 99.5));`],
[`    function tap(b) { const g = H.G, D = g.def;
      if (b.kind === 'fund') { g.cp += b.v; return { txt: '+' + b.v, good: true }; }`,
 `    function tap(b) { const g = H.G; if (!g || g.over || !b) return null; const D = g.def;
      if (b.kind === 'fund') { const v = Math.max(0, +b.v || 0); g.cp += v; return { txt: '+' + v, good: true }; }
      if (!(b.k >= 0 && b.k < N)) return null;`],
// report
[`      for (const l of sab) miss.push({ w: 90, t: fd(l.d) + ': ' + UI[l.id].n, s:`, `      const mn = id => MISSED[id] ? MISSED[id][0] : UI[id].n;
      for (const l of sab) miss.push({ w: 90, t: fd(l.d) + ': ' + mn(l.id), id: l.id, s:`],
[`miss.push({ w: UI[l.id].c, t: fd(l.d) + ': ' + UI[l.id].n, s: UI[l.id].d + (HINT[l.id] ? ' The only sign was a headline: ' + HINT[l.id] : ''), id: l.id });`,
 `miss.push({ w: UI[l.id].c, t: fd(l.d) + ': ' + mn(l.id), s: (MISSED[l.id] ? MISSED[l.id][1] : 'It gained a hidden ability.') + (HINT[l.id] ? ' The only sign was a headline: ' + HINT[l.id] : ' There was no public sign.'), id: l.id });`],
[`const missAll = miss.length, missIds = miss.filter(m => m.id).map(m => m.id); miss.length = Math.min(miss.length, 7);`,
 `const missAll = miss.length, missIds = miss.filter(m => m.id).map(m => m.id), missNames = missIds.map(id => low(mn(id))); miss.length = Math.min(miss.length, 7);`],
[`return { win, kind: g.over, pers: P, persKey: D.pers, miss, missMore: missAll - miss.length, missIds,`, `return { win, kind: g.over, pers: P, persKey: D.pers, miss, missMore: missAll - miss.length, missIds, missNames,`],
[`caught: D.log.filter(l => UI[l.id].t === 'str' && l.s).length,`, `caught: D.log.filter(l => UI[l.id].t === 'str' && (l.s === 1 || l.s === 2)).length,`],
[`newGame, attach, step() { if (H.G && !H.G.over) { tick(); step(); } }, quote, buy, actions, action, act, fireInfo, fire, choose, choiceOk, tap, expire, report,`,
 `MISSED, newGame, attach, step() { if (H.G && !H.G.over) { tick(); step(); } }, quote, buy, actions, action, act, fireInfo, fire, choose, choiceOk, choiceFx, tap, expire, report,
      pending() { const D = H.G && H.G.def; return D && D.pend != null && !H.G.over ? EVENTS.find(e => e.id === D.pend) || null : null; },`],
];
