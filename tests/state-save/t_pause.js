// pause / speed state across modal, drawer, events, game over; mute persistence
const makeEnv = require('./env'), { tick } = require('./play');
const out = []; const T = (name, got, want) => out.push((JSON.stringify(got) === JSON.stringify(want) ? 'ok   ' : 'FAIL ') + name + ' -> ' + JSON.stringify(got) + (JSON.stringify(got) === JSON.stringify(want) ? '' : ' (want ' + JSON.stringify(want) + ')'));
function ai(seed) { const E = makeEnv({ seed }); E.$('#nm').value = 'P'; E.modalClick({ id: 'go' }); return E; }
function def(seed) { const E = makeEnv({ seed }); E.modalClick({ dataset: { m: 'def' } }); E.modalClick({ id: 'dgo' }); return E; }
const lastPaused = E => { const m = E.S.music.filter(x => x[1] === 'setPaused'); return m.length ? m[m.length - 1][2] : null; };

// --- AI mode ---
{ const E = ai(1); tick(E, 8);
  E.key(' '); T('AI space pauses', E.DBG.speed, 0);
  const d0 = E.G.day; tick(E, 8); T('AI paused: no days pass', E.G.day - d0, 0);
  E.click('#wBtn'); T('AI world report opens', E.modalOpen(), true);
  E.modalClick({ id: 'wX' }); T('AI paused -> world report -> close: still paused', E.DBG.speed, 0);
  const d1 = E.G.day; tick(E, 8); T('AI days passed after closing report while "paused"', E.G.day - d1, 0); }
{ const E = ai(1); tick(E, 4); E.spd[3].onclick(); E.click('#wBtn'); E.modalClick({ id: 'wX' }); T('AI speed 3 -> report -> close keeps 3', E.DBG.speed, 3); }
{ const E = ai(1); tick(E, 4); E.spd[2].onclick(); E.key('u'); T('AI drawer open', E.core.drOpen, true); const d = E.G.day; tick(E, 8); T('AI drawer open: no days pass', E.G.day - d, 0); T('AI drawer open: speed kept', E.DBG.speed, 2);
  T('AI drawer open: music told paused?', lastPaused(E), true);
  E.key('Escape'); T('AI drawer closed', E.core.drOpen, false); T('AI speed after drawer', E.DBG.speed, 2); }
{ // pause, open drawer, event cannot fire; pause then an event at speed 0 cannot happen; check event keeps pre-event speed
  const E = ai(5); E.spd[2].onclick(); let n = 0; while (!E.modalOpen() && n++ < 4000) tick(E);
  T('AI event opened at speed 2', [E.modalOpen(), E.choices().length > 0, E.DBG.speed], [true, true, 0]);
  E.key(' '); T('AI space ignored during event', E.DBG.speed, 0);
  E.spd[1].onclick(); const d = E.G.day; tick(E, 8); T('AI speed button pressed behind event modal: days pass?', E.G.day - d, 0);
  const c = E.choices().find(x => x.ok); E.modalClick({ dataset: { c: String(c.i) } }); T('AI after event speed restored to pre-event 2', E.DBG.speed, 2); }
{ // game over then actions
  const E = ai(2); tick(E, 4); const G = E.G; E.DBG.end('lose'); T('AI over', [G.over, E.DBG.speed, E.modalOpen()], ['lose', 0, true]);
  const snap = JSON.stringify(G); E.key(' '); E.key('u'); E.key('3'); E.click('#hold'); E.click('#wBtn'); E.click('#upBtn'); tick(E, 8);
  T('AI over: keys/buttons change nothing', JSON.stringify(G) === snap && E.DBG.speed === 0 && !E.core.drOpen, true);
  E.spd[3].onclick(); tick(E, 8); T('AI over: speed button (reachable by Tab behind the modal) -> speed', E.DBG.speed, 0); T('AI over: music un-paused by that', lastPaused(E), true);
  T('AI over: state still frozen', JSON.stringify(G) === snap, true);
  const cp = G.cp; G.cp = 999; T('AI over: __HT.buy refused', E.HT.buy('cot'), false); G.cp = cp;
  const d = G.day; E.HT.step(); T('AI over: __HT.step advances day', G.day - d, 0);
  E.modalClick({ id: 'tlE' }); T('AI over: timeline opens', /How we got here/.test(E.modalHtml()), true); E.modalClick({ id: 'tlX' }); T('AI over: back to end screen', /id="again"/.test(E.modalHtml()), true);
  T('AI over: end fx not replayed (cinema calls)', E.S.cinema.filter(c => c[1] === 'lose').length, 1); }
// --- Oversight ---
{ const E = def(1); tick(E, 8); E.key(' '); T('DEF space pauses', E.DBG.speed, 0);
  E.click('#wBtn'); T('DEF world report opens', E.modalOpen(), true); E.modalClick({ id: 'wX' }); T('DEF paused -> report -> close: still paused', E.DBG.speed, 0);
  E.core.sel = 0; E.fire('#info', 'click', E.ev({ id: 'iAct' })); E.modalClick({ id: 'rX' }); T('DEF paused -> region sheet -> close: still paused', E.DBG.speed, 0); }
{ const E = def(1); tick(E, 4); E.spd[3].onclick(); E.click('#wBtn'); E.modalClick({ dataset: { r: '2' } }); E.modalClick({ id: 'rX' }); T('DEF 3 -> report -> region -> close keeps 3', E.DBG.speed, 3); }
{ const E = def(3); E.spd[2].onclick(); let n = 0; while (!E.modalOpen() && n++ < 4000) tick(E);
  T('DEF event opened at speed 2', [E.modalOpen(), E.choices().length > 0, E.DBG.speed], [true, true, 0]);
  E.spd[1].onclick(); const d = E.G.day; tick(E, 8); T('DEF speed button behind event modal: days pass', E.G.day - d, 0);
  const c = E.choices().find(x => x.ok); E.modalClick({ dataset: { c: String(c.i) } }); T('DEF after event (speed button pressed behind modal) speed', E.DBG.speed, 2); }
{ // DEF: game over then actions
  const E = def(4); tick(E, 8); const G = E.G, sim = E.win.HTDefend.sim; G.def.fin = { m: 'nano', p: 99.999 }; E.spd[1].onclick(); tick(E, 4); E.flush();
  T('DEF over', [G.over, E.DBG.speed, /id="again"/.test(E.modalHtml())], ['extinct', 0, true]);
  G.cp = 500; G.S = 100; G.def.M = 100;
  let snap = JSON.stringify(G); E.key('f'); E.key(' '); E.key('u'); E.click('#wBtn'); E.click('#upBtn'); E.click('#dfire'); sim.step();
  T('DEF over: keys/buttons/step change nothing', JSON.stringify(G) === snap, true);
  T('DEF over: sim.buy refused', sim.buy(sim.MEAS[0].id), false); T('DEF over: sim.act refused', sim.act(0, 'audit'), null); T('DEF over: sim.fire refused', sim.fire(), null);
  snap = JSON.stringify(G); sim.tap({ kind: 'fund', k: 0, v: 5 }); T('DEF over: sim.tap refused (state unchanged)', JSON.stringify(G) === snap, true);
  snap = JSON.stringify(G); const e = sim.EVENTS.find(x => x.choices.some(c => !c.needsTree)); sim.choose(e, e.choices.findIndex(c => !c.needsTree)); T('DEF over: sim.choose refused (state unchanged)', JSON.stringify(G) === snap, true);
  E.modalClick({ id: 'tlE' }); E.modalClick({ id: 'tlX' }); T('DEF over: timeline and back', /id="again"/.test(E.modalHtml()), true);
  T('DEF over: end cinema once', E.S.cinema.filter(c => c[0] === 'DEFCinema' && c[1] !== 'boot').length, 1); }
{ // DEF: end raised twice in one tick? and end during open region sheet
  const E = def(6); tick(E, 8); const G = E.G; G.def.M = .5; G.cp = 99; E.core.sel = 0; E.fire('#info', 'click', E.ev({ id: 'iAct' }));
  const sim = E.win.HTDefend.sim; const a = sim.actions(0).filter(x => x.ok && x.mc > .5)[0];
  if (a) { E.modalClick({ dataset: { a: a.id } }); T('DEF defunded from region sheet: over set, sheet still open until timer', [G.over, E.modalOpen()], ['defunded', true]); E.flush(); T('DEF end screen shown after timer', /id="again"/.test(E.modalHtml()), true); T('DEF timers left', E.S.timers.length <= 3, true); } else out.push('skip  no mandate-costing action'); }
// --- mute ---
for (const ls of ['ok', 'throw', 'quota', 'absent']) { const E = makeEnv({ seed: 1, ls }); if (E.loadError) { out.push('FAIL load with ls=' + ls + ': ' + E.loadError.message); continue; }
  E.click('#mute'); const muted = E.DBG.SFX.isMuted(); E.$('#nm').value = 'P'; E.modalClick({ id: 'go' });
  const mm = E.S.music.filter(x => x[1] === 'setMuted'); T('mute ls=' + ls + ': button says muted, music muted after Start', [muted, mm[mm.length - 1][2]], [true, true]);
  if (ls === 'ok') { const E2 = makeEnv({ seed: 1, lsInit: E.store }); T('mute persists over reload (aria-pressed, key)', [E2.$('#mute').getAttribute('aria-pressed'), E.store['ht-mute']], ['true', '1']);
    E2.modalClick({ dataset: { m: 'def' } }); E2.modalClick({ id: 'dgo' }); const m2 = E2.S.music.filter(x => x[1] === 'setMuted'); T('mute applied to music in Oversight after reload', m2[m2.length - 1][2], true); } }
{ const E = makeEnv({ seed: 1, lsInit: { 'ht-mute': 'garbage' } }); T('mute key garbage -> unmuted, no crash', [!!E.loadError, E.DBG.SFX.isMuted()], [false, false]); }
console.log(out.join('\n')); console.log(out.filter(x => x.startsWith('FAIL')).length + ' FAIL of ' + out.length);
