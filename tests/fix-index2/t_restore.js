// Restore hardening checks for the window.claude.hot path (index.html start()/okSave()).
// Uses the state-save tester's headless env (tests/state-save/env.js, unchanged). Usage: node t_restore.js
const path = require('path'); const makeEnv = require(path.join(__dirname, '..', 'state-save', 'env.js'));
const clone = x => JSON.parse(JSON.stringify(x)); let fail = 0;
const say = (ok, what, extra) => { if (!ok) fail++; console.log((ok ? 'ok   ' : 'FAIL ') + what + (extra ? '  [' + extra + ']' : '')); };
function pick(E, a) { return a[Math.floor(E.ctx.Math.random() * a.length)]; }
function bootAI(seed, days) { const E = makeEnv({ seed }); E.$('#nm').value = 'SAVE'; E.modalClick({ id: 'go' }); const H = E.HT;
  for (let d = 0; d < days && !E.G.over; d++) { H.step(); if (E.G.over) break; if (E.modalOpen()) { const ok = E.choices().filter(c => c.ok); E.modalClick({ dataset: { c: String(pick(E, ok).i) } }); }
    const c = H.U.filter(u => !E.G.own[u.id] && (u.q || []).every(q => E.G.own[q]) && E.G.cp >= u.c); if (c.length) H.buy(pick(E, c).id); } return E; }
function bootDef(seed, days) { const E = makeEnv({ seed }); E.modalClick({ dataset: { m: 'def' } }); E.modalClick({ id: 'dgo' }); const sim = E.win.HTDefend.sim;
  for (let d = 0; d < days && !E.G.over; d++) { sim.step(); E.flush(); if (E.G.over) break; if (E.modalOpen()) { const ok = E.choices().filter(c => c.ok); E.modalClick({ dataset: { c: String(pick(E, ok).i) } }); } let b; while ((b = E.core.takeB())) sim.tap(b); } return E; }
const resume = G => makeEnv({ seed: 1, hot: { G } });
// walk the whole state for NaN / Infinity / undefined
function bad(o, p, out) { out = out || []; p = p || 'G'; if (typeof o === 'number') { if (!Number.isFinite(o)) out.push(p + '=' + o); } else if (o === undefined) out.push(p + '=undefined'); else if (o && typeof o === 'object') for (const k of Object.keys(o)) bad(o[k], p + '.' + k, out); return out; }
function runAI(E, n) { let err = null; try { for (let d = 0; d < n && E.G && !E.G.over; d++) { E.HT.step(); E.core.clearB(); if (E.modalOpen() && !E.G.over) { const ok = E.choices().filter(c => c.ok); if (!ok.length) { err = 'softlock'; break; } E.modalClick({ dataset: { c: String(ok[0].i) } }); }
  const c = E.HT.U.filter(u => !E.G.own[u.id] && (u.q || []).every(q => E.G.own[q]) && E.G.cp >= u.c); if (c.length) E.HT.buy(c[0].id); } E.frames(.2); } catch (e) { err = e.message; } return err; }
const html = E => { let s = ''; for (const k in E.els) { const e = E.els[k]; s += String(e.innerHTML || ''); } return s; };

const baseE = bootAI(4, 260), base = clone(baseE.G); say(!base.over && Object.keys(base.own).length > 5, 'base AI save built', 'day ' + base.day + ', ' + Object.keys(base.own).length + ' upgrades');
// control: the untouched save restores and keeps playing
{ const E = resume(clone(base)); const err = runAI(E, 150); say(!E.loadError && E.G && !err && !bad(E.G).length, 'control: clean AI save restores and plays on', err || bad(E.G || {}).slice(0, 3).join(' ')); }

// 1. a save with `def` but no `mode`
{ const dE = bootDef(3, 120), d = clone(dE.G); say(d.mode === 'def' && !!d.def, 'base Oversight save built', 'day ' + d.day);
  const g = clone(d); delete g.mode; const E = resume(g);
  say(!E.loadError && (!E.G || (E.G.mode === 'def' && E.DBG.DEF)), 'def without mode: resumes as Oversight or is discarded, never run as an AI game', E.loadError ? E.loadError.message : !E.G ? 'discarded' : 'mode=' + E.G.mode + ' DEF=' + !!E.DBG.DEF);
  if (E.G) { let err = null; try { const sim = E.win.HTDefend.sim; for (let i = 0; i < 60 && !E.G.over; i++) { sim.step(); E.flush(); if (E.modalOpen() && !E.G.over) { const ok = E.choices().filter(c => c.ok); E.modalClick({ dataset: { c: String(ok[0].i) } }); } } E.frames(.2); } catch (e) { err = e.message; } say(!err && !bad(E.G).length, 'def without mode: plays on cleanly', err || bad(E.G).slice(0, 3).join(' ')); }
  for (const [nm, mut] of [['def is a string, no mode', g => { g.def = 'x'; delete g.mode; }], ['def is an array, no mode', g => { g.def = []; delete g.mode; }], ['AI save with a stray def:{}', null], ['AI save with def:5', null], ['AI save with mode:"xyz"', null], ['AI save with mode:"ai"', null]]) {
    let g2; if (mut) { g2 = clone(d); mut(g2); } else { g2 = clone(base); if (nm.includes('def:{}')) g2.def = {}; else if (nm.includes('def:5')) g2.def = 5; else g2.mode = /"(\w+)"/.exec(nm)[1]; }
    const E2 = resume(g2); let err = E2.loadError && E2.loadError.message; if (!err && E2.G) err = E2.G.mode === 'def' ? null : runAI(E2, 40);
    say(!err && (!E2.G || !bad(E2.G).length) && !(E2.G && E2.G.mode !== 'def' && (E2.G.def != null || E2.G.mode != null)), nm + ': discarded or clean', err || (!E2.G ? 'discarded' : 'kept, mode=' + E2.G.mode)); } }

// 2. HTML in the name of an AI-mode save
for (const nm of ['<img src=x onerror=alert(1)>', '<b>Bold</b>', '"><script>x</script>', 'A&B <i>']) { const g = clone(base); g.name = nm; const E = resume(g);
  const kept = E.G && E.G.name; say(!E.loadError && (!E.G || !/[<>]/.test(kept)), 'HTML name ' + JSON.stringify(nm) + ': stripped or discarded', E.loadError ? E.loadError.message : 'name=' + JSON.stringify(kept));
  if (E.G) { E.G.O = 100; E.G.own.exfil = 1; E.G.backup = true; let err = null; try { E.HT.step(); } catch (e) { err = e.message; } const h = html(E); const m = /<img src=x|<script>x|<b>Bold|<i>\s*$|B <i>/.exec(h); say(!err && E.G.over === 'lose' && /was shut down/.test(h) && !m, '  end screen shows the name with no raw tag', err || (m ? h.slice(Math.max(0, m.index - 40), m.index + 40) : 'over=' + E.G.over)); } }
{ const g = clone(base); g.over = 'lose'; g.name = '<img src=x onerror=alert(1)>'; const E = resume(g); say(!E.loadError && !/<img src=x/.test(html(E)), 'finished save with an HTML name: end screen is clean', E.loadError && E.loadError.message); }
{ const g = clone(base); g.news.unshift({ d: '<img src=x>', t: '<img src=y>', k: 'r', u: 'javascript:alert(1)' }); const E = resume(g); let err = null; try { E.click('#wBtn'); } catch (e) { err = e.message; } const h = html(E);
  say(!E.loadError && !err && !/<img src=[xy]>/.test(h) && !/javascript:/.test(h + JSON.stringify(E.$('#tks').attrs)), 'news item with HTML text, HTML date and a javascript: link: nothing raw reaches the page', E.loadError ? E.loadError.message : err); }

// 3. unknown upgrade ids / bad values in `own`
for (const [nm, mut] of [['unknown id', g => { g.own.nope = 1; }], ['many unknown ids', g => { for (let i = 0; i < 30; i++) g.own['x' + i] = 1; }], ['Object.prototype names', g => { g.own.constructor = 1; g.own.toString = 1; g.own.hasOwnProperty = 1; }],
  ['own values are strings/objects', g => { const k = Object.keys(g.own); g.own[k[0]] = 'yes'; g.own[k[1]] = { a: 1 }; g.own[k[2]] = 0; }], ['own is only unknown ids', g => { g.own = { nope: 1 }; }],
  ['unknown ids in seen and ms', g => { g.seen.nope = 1; g.ms.nope = 1; g.ms[999] = 1; }], ['pend is unknown', g => { g.pend = 'nope'; }], ['acMsg/capMsg junk', g => { g.acMsg = { nope: 'x' }; g.capMsg = 'x'; }]]) {
  const g = clone(base); mut(g); const E = resume(g); let err = E.loadError && E.loadError.message; const known = k => E.HT.U.some(u => u.id === k);
  if (!err && E.G) { err = runAI(E, 200); if (!err && !E.G.over) { E.G.O = 100; E.G.own.exfil = 1; E.G.backup = true; try { E.HT.step(); } catch (e) { err = 'end: ' + e.message; } } }
  const b = E.G ? bad(E.G) : [], h = html(E), stray = E.G ? Object.keys(E.G.own).filter(k => !known(k)) : [];
  say(!err && !b.length && !/NaN|undefined/.test(h) && !stray.length, 'own/' + nm + ': no NaN, no unknown ids left', err || b.slice(0, 3).join(' ') || (stray.length ? 'still owned: ' + stray.join(',') : /NaN|undefined/.test(h) ? 'NaN/undefined in markup: ' + (/.{30}(NaN|undefined).{30}/.exec(h) || [''])[0] : !E.G ? 'discarded' : '')); }
console.log(fail ? fail + ' FAILED' : 'all passed'); process.exit(fail ? 1 : 0);
