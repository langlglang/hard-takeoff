// The only save/resume path in the code: window.claude.hot.snapshot(()=>({G})) + start(hot.data)  (index.html:942-954).
// localStorage holds one key only, 'ht-mute'.
const makeEnv = require('./env'), { tick, pickR } = require('./play');
const out = [], P = (...a) => out.push(a.join(' '));
const clone = x => JSON.parse(JSON.stringify(x));
function bootAI(seed, days, o) { const E = makeEnv({ seed }); E.$('#nm').value = 'SAVE'; if (o && o.origin) E.modalClick({ dataset: { o: o.origin } }); E.modalClick({ id: 'go' }); const H = E.HT;
  for (let d = 0; d < days && !E.G.over; d++) { H.step(); if (E.G.over) break; if (E.modalOpen()) { if (o && o.stopAtEvent && (!o.stopAtEvent.length || E.G.seen[o.stopAtEvent])) return E; const ok = E.choices().filter(c => c.ok); E.modalClick({ dataset: { c: String(pickR(E, ok).i) } }); }
    const c = H.U.filter(u => !E.G.own[u.id] && (u.q || []).every(q => E.G.own[q]) && E.G.cp >= u.c); if (c.length) H.buy(pickR(E, c).id); }
  return E; }
function bootDef(seed, days, o) { const E = makeEnv({ seed }); E.modalClick({ dataset: { m: 'def' } }); E.modalClick({ id: 'dgo' }); const sim = E.win.HTDefend.sim;
  for (let d = 0; d < days && !E.G.over; d++) { sim.step(); E.flush(); if (E.G.over) break; if (E.modalOpen()) { if (o && o.stopAtEvent) return E; const ok = E.choices().filter(c => c.ok); E.modalClick({ dataset: { c: String(pickR(E, ok).i) } }); }
    if (d % 7 === 0) { const c = sim.MEAS.filter(m => { const q = sim.quote(m.id); return q.ok && !q.force; }); if (c.length) sim.buy(pickR(E, c).id); } let b; while ((b = E.core.takeB())) sim.tap(b); }
  return E; }
// continue a game N days with a fixed bot, return final JSON
function contAI(E, n, seed) { E.reseed(seed); E.core.clearB(); const H = E.HT; let err = null, d = 0;
  try { for (; d < n && !E.G.over; d++) { H.step(); E.core.clearB(); if (E.modalOpen() && !E.G.over) { const ok = E.choices().filter(c => c.ok); if (!ok.length) { err = 'softlock'; break; } E.modalClick({ dataset: { c: String(ok[0].i) } }); } } E.DBG.frame(E.S.now += 16); } catch (e) { err = e.message + ' @ ' + (e.stack.split('\n')[1] || '').trim(); }
  return { err, d, over: E.G && E.G.over, json: E.G ? JSON.stringify(E.G) : 'null' }; }
function contDef(E, n, seed) { E.reseed(seed); E.core.clearB(); const sim = E.win.HTDefend.sim; let err = null, d = 0;
  try { for (; d < n && E.G && !E.G.over; d++) { sim.step(); E.core.clearB(); E.flush(); if (E.G.over) break; if (E.modalOpen()) { const ok = E.choices().filter(c => c.ok); if (!ok.length) { err = 'softlock'; break; } E.modalClick({ dataset: { c: String(ok[0].i) } }); } } E.flush(); E.DBG.frame(E.S.now += 16); if (E.G && E.G.over) sim.report(); } catch (e) { err = e.message + ' @ ' + (e.stack.split('\n')[1] || '').trim(); }
  return { err, d, over: E.G && E.G.over, json: E.G ? JSON.stringify(E.G) : 'null' }; }
const resume = (G, o) => makeEnv(Object.assign({ seed: 1, hot: { G } }, o || {}));
const nanScan = j => /null|NaN/.test(j.replace(/"over":null|"tgt":null|"roll":null|"u":""/g, ''));

// ---------- A. JSON round trip: does a restored game continue exactly like the original? ----------
for (const [mode, boot, cont] of [['AI', bootAI, contAI], ['DEF', bootDef, contDef]]) { let same = 0, n = 0, firstDiff = '';
  for (let seed = 1; seed <= 20; seed++) { const E = boot(seed, 150 + seed * 20); if (E.G.over) continue; n++;
    const saved = clone(E.G); const lossy = JSON.stringify(saved) !== JSON.stringify(E.G);
    const a = cont(E, 300, 777 + seed); const E2 = resume(saved); if (E2.loadError) { firstDiff = firstDiff || 'load error ' + E2.loadError.message; continue; }
    const b = cont(E2, 300, 777 + seed);
    if (a.json === b.json && !a.err && !b.err) same++; else if (!firstDiff) { const A = JSON.parse(a.json), B = JSON.parse(b.json); const ks = Object.keys(A).filter(k => JSON.stringify(A[k]) !== JSON.stringify(B[k]));
      firstDiff = 'seed ' + seed + ' err ' + a.err + '/' + b.err + ' differing keys: ' + ks.join(',') + (A.def ? ' def:' + Object.keys(A.def).filter(k => JSON.stringify(A.def[k]) !== JSON.stringify((B.def || {})[k])).join(',') : '') + ' lossyJSON=' + lossy; } }
  P('A', mode, 'round-trip identical continuation:', same + '/' + n, firstDiff); }

// ---------- B. saves with one field missing (older/truncated save) ----------
for (const [mode, boot, cont] of [['AI', bootAI, contAI], ['DEF', bootDef, contDef]]) {
  const E = boot(4, 260); const base = clone(E.G); const keys = Object.keys(base).map(k => [k]).concat(base.def ? Object.keys(base.def).map(k => ['def', k]) : []);
  const res = { ok: [], loadCrash: [], runCrash: [], nan: [], intro: [] };
  for (const path of keys) { const g = clone(base); if (path.length === 1) delete g[path[0]]; else delete g.def[path[1]]; const name = path.join('.');
    const E2 = resume(g); if (E2.loadError) { res.loadCrash.push(name + ' [' + E2.loadError.message.slice(0, 60) + ']'); continue; }
    if (!E2.G) { res.intro.push(name); continue; }
    const r = cont(E2, 1500, 5); if (r.err) { res.runCrash.push(name + ' [day+' + r.d + ' ' + r.err.slice(0, 70) + ']'); continue; }
    // end screen text
    const html = E2.modalHtml(); if (nanScan(r.json) || /NaN|undefined/.test(html.replace(/<a [^>]*>/g, ''))) res.nan.push(name + (/(NaN|undefined)[^<]{0,20}/.exec(html.replace(/<a [^>]*>/g, '')) || [''])[0].slice(0, 30)); else res.ok.push(name); }
  P('B', mode, 'fields:', keys.length, '| fine:', res.ok.length, '| falls back to intro:', res.intro.join(',') || '-');
  P('B', mode, 'PAGE DEAD AT LOAD (start() throws):', res.loadCrash.length, res.loadCrash.join('; '));
  P('B', mode, 'crash while playing:', res.runCrash.length, res.runCrash.join('; '));
  P('B', mode, 'NaN/undefined in state or end screen:', res.nan.length, res.nan.join('; ')); }

// ---------- C. corrupted payloads ----------
{ const E = bootAI(4, 260), g = clone(E.G), D = bootDef(4, 260), gd = clone(D.G);
  const cases = { 'hot=null': null, 'hot={}': {}, 'G=null': { G: null }, 'G="str"': { G: 'x' }, 'G=5': { G: 5 }, 'G=[]': { G: [] }, 'G={}': { G: {} }, 'G={mode:def}': { G: { mode: 'def' } }, 'G={mode:def,def:{}}': { G: { mode: 'def', def: {} } },
    'truncated A (3 regions)': { G: Object.assign(clone(g), { A: g.A.slice(0, 3), C: g.C.slice(0, 3) }) }, 'NaN cp/S': { G: Object.assign(clone(g), { cp: null, S: null }) }, 'unknown origin': { G: Object.assign(clone(g), { origin: 'mars' }) },
    'unknown diff': { G: Object.assign(clone(g), { diff: 'insane' }) }, 'unknown upgrade owned': { G: Object.assign(clone(g), { own: Object.assign({ zzz: 1 }, g.own) }) }, 'over=bogus': { G: Object.assign(clone(g), { over: 'bogus' }) },
    'fin.m unknown': { G: Object.assign(clone(g), { fin: { m: 'zzz', p: 10 } }) }, 'news entries not objects': { G: Object.assign(clone(g), { news: ['a', null] }) }, 'name is html': { G: Object.assign(clone(g), { name: '<img src=x onerror=alert(1)>' }) },
    'AI save tagged mode:def': { G: Object.assign(clone(g), { mode: 'def' }) }, 'DEF save without mode': { G: (() => { const x = clone(gd); delete x.mode; return x; })() }, 'DEF unknown pers': { G: Object.assign(clone(gd), { def: Object.assign(clone(gd.def), { pers: 'zzz' }) }) },
    'DEF unknown measure owned': { G: Object.assign(clone(gd), { def: Object.assign(clone(gd.def), { own: { zzz: 1 } }) }) }, 'DEF log unknown id': { G: Object.assign(clone(gd), { def: Object.assign(clone(gd.def), { log: [{ d: 1, id: 'zzz', s: 0 }] }) }) } };
  for (const k in cases) { const E2 = makeEnv({ seed: 1, hot: cases[k] }); let r = '';
    if (E2.loadError) r = 'PAGE DEAD AT LOAD: ' + E2.loadError.message.slice(0, 70) + ' | frame loop started: ' + (E2.S.rafs.length > 0);
    else if (!E2.G) r = 'intro shown (ok)';
    else { const isDef = !!E2.DBG.DEF; const c = (isDef ? contDef : contAI)(E2, 1500, 5); r = (isDef ? 'resumed as Oversight' : 'resumed as AI') + (c.err ? ' then CRASH day+' + c.d + ': ' + c.err.slice(0, 80) : ' ran to ' + c.over + (nanScan(c.json) ? ' with NaN/null in state' : '')) + (/onerror/.test(E2.$('#mName').innerHTML + E2.modalHtml()) ? ' | RAW HTML NAME IN MARKUP' : ''); }
    P('C', k.padEnd(28), r); } }

// ---------- D. snapshot while a decision is open ----------
{ const E = bootAI(9, 3000, { stopAtEvent: 'endgame' }); P('D AI endgame event open at day', E.G.day, 'modal', E.modalOpen(), 'seen.endgame', E.G.seen.endgame, 'fin', JSON.stringify(E.G.fin));
  const E2 = resume(clone(E.G)); P('D AI after restore: modal open', E2.modalOpen(), '| seen.endgame', E2.G.seen.endgame, '| fin', JSON.stringify(E2.G.fin), '| speed', E2.DBG.speed);
  const r = contAI(E2, 4000, 3); P('D AI restored game ends:', r.over, 'after +' + r.d, 'days, fin', JSON.stringify(E2.G.fin), '(a win needs G.fin)');
  let wins = 0, n = 0; for (let s = 1; s <= 30; s++) { const X = bootAI(s, 3000, { stopAtEvent: 'endgame' }); if (!X.modalOpen() || X.G.over) continue; n++; const Y = resume(clone(X.G)); const q = contAI(Y, 4000, s); if (q.over === 'win') wins++; }
  P('D AI over', n, 'seeds restored with the endgame decision open: wins possible afterwards =', wins); }
{ const E = bootDef(9, 3000, { stopAtEvent: true }); const ids = Object.keys(E.G.def.evSeen); P('D DEF event open at day', E.G.day, 'modal', E.modalOpen(), 'evSeen', ids.length);
  const E2 = resume(clone(E.G)); P('D DEF after restore: modal open', E2.modalOpen(), '| evSeen', Object.keys(E2.G.def.evSeen).length, '(decision silently skipped, no choice applied)'); }

// ---------- E. restored game: music / mode / over ----------
{ const E = bootAI(4, 200); const E2 = resume(clone(E.G)); P('E AI restore: music calls', JSON.stringify(E2.S.music.map(m => m[1])), '| modal', E2.modalOpen(), '| speed', E2.DBG.speed);
  const D = bootDef(4, 200); const D2 = resume(clone(D.G)); P('E DEF restore: music calls', JSON.stringify(D2.S.music.map(m => m[1]).filter((v, i, a) => a.indexOf(v) === i)), '| body.def', D2.$('body').classList.contains('def'), '| DEF on', !!D2.DBG.DEF, '| modal', D2.modalOpen());
  const D3 = resume(clone(D.G), { defend: false }); P('E DEF save, Oversight scripts missing: G', D3.G, 'modal intro', /ALIGNED/.test(D3.modalHtml()), 'loadError', D3.loadError && D3.loadError.message);
  const O = bootAI(4, 5000); const O2 = resume(clone(O.G)); P('E AI finished game restore: over', O2.G.over, '| end screen', /id="again"/.test(O2.modalHtml()), '| cinema calls', O2.S.cinema.length, '| speed', O2.DBG.speed);
  const F = bootDef(4, 6000); const F2 = resume(clone(F.G)); F2.flush(); P('E DEF finished game restore: over', F2.G && F2.G.over, '| end screen', /id="again"/.test(F2.modalHtml()), '| cinema calls', F2.S.cinema.length);
  P('E snapshot hook registered', typeof E2.S.snapshot, '| snapshot keys', Object.keys(E2.S.snapshot()).join(','), '| localStorage ops in a whole session:', [...new Set(E.S.lsOps)].join(' ; ')); }
console.log(out.join('\n'));
