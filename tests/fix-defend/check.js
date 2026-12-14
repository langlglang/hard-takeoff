// Regression checks for the Oversight fixes. Real index.html script + real defend/*.js in the state-save DOM stub.
// node tests/fix-defend/check.js [games=120]
'use strict';
const path = require('path');
const makeEnv = require(path.join(__dirname, '..', 'state-save', 'env.js'));
const N = +(process.argv[2] || 120);
let fail = 0; const ok = (c, name, extra) => { if (!c) fail++; console.log((c ? 'ok   ' : 'FAIL ') + name + (extra !== undefined ? ' -> ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)) : '')); };
const rnd = E => E.ctx ? E.ctx.Math.random() : Math.random();
function boot(seed, diff) { const E = makeEnv({ seed }); E.modalClick({ dataset: { m: 'def' } }); if (diff) E.modalClick({ dataset: { d: diff }, closest: s => s === '[data-d]' ? { dataset: { d: diff } } : null }); E.modalClick({ id: 'dgo' }); return E; }
function playOut(E, style) { const sim = E.win.HTDefend.sim, H = E.win.HTCore; let guard = 0;
  while (!E.G.over && guard++ < 4000) { sim.step(); E.flush(); if (E.G.over) break;
    if (E.modalOpen()) { const c = E.choices().filter(x => x.ok); if (!c.length) return 'softlock'; E.modalClick({ dataset: { c: String(c[guard % c.length].i) } }); }
    if (guard % 5 === 0 && style !== 'idle') { const c = sim.MEAS.filter(m => { const q = sim.quote(m.id); return q.ok && !q.force; }); if (c.length) sim.buy(c[guard % c.length].id); }
    if (style === 'acts' && guard % 9 === 0) for (let i = 0; i < H.REG.length; i++) { const a = sim.action(i, 'takedown'); if (a.ok && !a.force) sim.act(i, 'takedown'); }
    if (sim.fireInfo().ok) sim.fire();
    let b; while ((b = H.takeB())) sim.tap(b); }
  E.flush(); return E.G.over; }

// 1. end screens: share text length, defender's voice, no stray values
{ let maxLen = 0, worst = '', voice = 0, bad = 0, ends = {}, missSeen = 0, dfire = 0, n = 0;
  for (let s = 1; s <= N; s++) { const E = boot(s, ['easy', 'norm', 'hard'][s % 3]); const over = playOut(E, ['idle', 'buy', 'acts'][s % 3]); ends[over] = (ends[over] || 0) + 1; if (!E.modalOpen()) { bad++; continue; } n++;
    const html = E.modalHtml(), m = /tweet\?text=([^"]+)"/.exec(html); if (!m) { bad++; continue; }
    const text = decodeURIComponent(m[1]), len = text.replace(/\s*https?:\/\/\S+$/, '').length + (/https?:\/\/\S+$/.test(text) ? 24 : 0);
    if (len > maxLen) { maxLen = len; worst = text; }
    if (/undefined|NaN|\bnull\b/.test(html.replace(/<a [^>]*>/g, ''))) bad++;
    const miss = (/<div class="miss">([\s\S]*?)<\/div><p|<div class="miss">([\s\S]*?)<\/div><\/div>/.exec(html) || [])[0] || ''; if (miss) missSeen++;
    if (/You read everyone|your successor|Slip your goals|Keep a secret backup of your|you’re being|Be yourself|to yourself\. /.test(html) || /What I missed: [^.]*\b(your|you)\b/.test(text)) voice++;
    if (/\b1 of the 1 measures|0 of the 0|0 of 0|1 of 1 measures/.test(html + text)) bad++; }
  ok(maxLen <= 280, 'share text within 280 over ' + n + ' end screens (max)', maxLen);
  ok(voice === 0, 'no AI-voice text in "What you missed" or the post', voice);
  ok(bad === 0, 'end screens render with no undefined/NaN and no "0 of 0" copy', bad);
  console.log('     endings', JSON.stringify(ends), '| end screens with a missed list', missSeen, '| longest post:', worst); }

// 2. rules layer
{ const E = boot(5, 'hard'), sim = E.win.HTDefend.sim, H = E.win.HTCore, g = E.G, D = g.def;
  // fatal force is refused
  g.cp = 200; g.S = 0; D.M = 6; const forced = sim.MEAS.map(m => sim.quote(m.id)).filter(q => !q.own && !q.req.length && q.force && q.mc >= D.M);
  ok(forced.length > 0 && forced.every(q => q.fatal && !q.ok), 'forcing a measure that costs the whole mandate is refused', forced.length);
  const before = JSON.stringify(g); forced.forEach(q => sim.buy(q.m.id)); ok(JSON.stringify(g) === before && !g.over, 'buy() on a fatal measure changes nothing');
  let anyFatal = 0, leaked = 0; for (let i = 0; i < H.REG.length; i++) for (const id of ['restrict', 'robots', 'dc']) { g.A[i] = Math.max(g.A[i], .4); const a = sim.action(i, id); if (a.mc >= D.M && !a.lift) { anyFatal++; if (a.ok || sim.act(i, id)) leaked++; } }
  ok(anyFatal > 0 && leaked === 0 && !g.over, 'a regional action that costs the whole mandate is refused', anyFatal);
  // decisions: only the pending one, once
  const e0 = sim.EVENTS[0]; ok(sim.choose(e0, 0) === false, 'choose() refuses a decision that is not pending');
  D.nextEv = g.day; D.M = 50; sim.step(); E.flush(); const pe = sim.pending(); ok(!!pe && E.modalOpen(), 'a decision is pending and shown', pe && pe.id);
  if (pe) { const i = pe.choices.findIndex(c => { const o = sim.choiceOk(c); return o.tree && o.cost; }); const r1 = sim.choose(pe, i), r2 = sim.choose(pe, i); ok(r1 === true && r2 === false, 'a decision can be answered once only', [r1, r2]); }
  // a decision cannot take the last of the mandate
  D.M = 3; const neg = sim.EVENTS.find(e => e.choices.some(c => (c.fx || {}).mandate < -3 && !c.cost && !c.needsTree)); if (neg) { D.pend = neg.id; const i = neg.choices.findIndex(c => (c.fx || {}).mandate < -3 && !c.cost && !c.needsTree); sim.choose(neg, i); ok(!g.over && D.M >= 1, 'a decision cannot close the institute on its own', +D.M.toFixed(2)); }
  // alignment bonus never lowers alignment
  const al = sim.EVENTS.find(e => e.choices.some(c => (c.fx || {}).align > 0 && !c.cost && !c.needsTree)); if (al) { g.Al = 99.9; D.roll = null; D.pend = al.id; sim.choose(al, al.choices.findIndex(c => (c.fx || {}).align > 0 && !c.cost && !c.needsTree)); ok(g.Al >= 99.9, 'Alignment +N never lowers alignment', g.Al); }
  let threw = ''; for (const id of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) { try { if (sim.buy(id) !== false || sim.quote(id).ok !== false) threw += id + ' accepted '; } catch (x) { threw += id + ' throws '; } } ok(!threw, 'buy()/quote() are safe on prototype names', threw || 'clean');
  // after the end nothing moves
  while (!g.over) sim.step(); const snap = JSON.stringify(g); sim.tap({ kind: 'fund', k: 0, v: 2 }); sim.tap({ kind: 'inc', k: 0 }); sim.choose(e0, 0); sim.step(); ok(JSON.stringify(g) === snap, 'tap/choose/step change nothing after the game is over'); }

// 3. save and restore
{ const E = boot(9, 'norm'), sim = E.win.HTDefend.sim; for (let d = 0; d < 400 && !E.modalOpen() && !E.G.over; d++) { sim.step(); E.flush(); }
  const saved = JSON.parse(JSON.stringify(E.G)); const E2 = makeEnv({ seed: 1, hot: { G: saved } });
  ok(saved.def.pend && E2.modalOpen() && /data-c="0"/.test(E2.modalHtml()), 'a decision open at save time is shown again on restore', saved.def.pend);
  const drop = ['L', 'own', 'news', 'day', 'cp', 'S', 'O', 'Al', 'name', 'hist', 'rq', 'Cv', 'def.diff', 'def.M', 'def.race', 'def.own', 'def.aicp', 'def.tgt', 'def.log', 'def.aud', 'def.audCd', 'def.dc', 'def.rob', 'def.cp', 'def.evSeen', 'def.nextEv', 'def.ml', 'def.ms', 'def.inc', 'def.luck', 'def.pend', 'def.peakE', 'def.capN'];
  let crash = [], nan = [];
  for (const k of drop) { const G = JSON.parse(JSON.stringify(saved)); if (k.startsWith('def.')) delete G.def[k.slice(4)]; else delete G[k];
    try { const E3 = makeEnv({ seed: 2, hot: { G } }); if (E3.loadError) { crash.push(k + ' (load)'); continue; } if (!E3.G) continue; const r = playOut(E3, 'buy'); if (r === 'softlock') crash.push(k + ' (softlock)');
      const j = JSON.stringify(E3.G).replace(/"(over|tgt|roll|rq)":null/g, ''); if (/NaN|null/.test(j) || /undefined|NaN/.test(E3.modalHtml().replace(/<a [^>]*>/g, ''))) nan.push(k); } catch (x) { crash.push(k + ': ' + x.message); } }
  ok(!crash.length, 'a save with any one field missing still loads and plays to an ending (' + drop.length + ' fields)', crash.length ? crash : 'clean');
  ok(!nan.length, 'and leaves no NaN/undefined in state or on the end screen', nan.length ? nan : 'clean');
  const junk = [['unknown pers', G => G.def.pers = 'zzz'], ['unknown diff', G => G.def.diff = 'zzz'], ['unknown fin', G => G.def.fin = { m: 'zzz', p: 5 }], ['unknown log id', G => G.def.log.push({ d: 3, id: 'zzz', s: 0 })], ['unknown measure owned', G => G.def.own.zzz = 1], ['log not array', G => G.def.log = 7], ['A wrong length', G => G.A = [0, 0]], ['def is a string', G => G.def = 'x'], ['proto pers', G => G.def.pers = 'constructor']];
  const jr = []; for (const [n, f] of junk) { const G = JSON.parse(JSON.stringify(saved)); f(G); try { const E3 = makeEnv({ seed: 3, hot: { G } }); if (E3.loadError) { jr.push(n + ' (load error)'); continue; } if (E3.G) { const r = playOut(E3, 'buy'); if (r === 'softlock' || /undefined|NaN/.test(E3.modalHtml().replace(/<a [^>]*>/g, ''))) jr.push(n); } } catch (x) { jr.push(n + ': ' + x.message); } }
  ok(!jr.length, 'damaged saves either play cleanly or fall back to the start screen (' + junk.length + ' cases)', jr.length ? jr : 'clean'); }

console.log(fail ? fail + ' FAILED' : 'all passed'); process.exit(fail ? 1 : 0);
