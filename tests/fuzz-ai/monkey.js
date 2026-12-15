// UI-level monkey test of the AI mode. Unlike fuzz.js this drives the game's REAL loop and handlers:
// intro modal -> "Start training run" click -> frame(now) with fake time -> keydown / pointerdown / button handlers
// -> event modal clicks -> end modal -> "Play again". One page session plays many games back to back.
// Usage: node tests/fuzz-ai/monkey.js [games=150] [seed=1]
const { makeEnv, deepBad, KINDS, speedKeys } = require('./harness');
const SK = speedKeys();
const N = +process.argv[2] || 150, SEED = +process.argv[3] || 1;
const env = makeEnv(SEED), { HT, core, ctx } = env, rnd = env.rnd, U = HT.U, REG = HT.REG;
const V = {}; let gameNo = 0;
const viol = (m) => { const k = m.replace(/-?\d+(\.\d+)?(e-?\d+)?/g, '#'); (V[k] = V[k] || { n: 0, ex: m + ' [game ' + gameNo + ', day ' + (HT.G ? HT.G.day : '-') + ']' }).n++; };
const fire = (key, ev) => { for (const f of env.handlers[key] || []) f(ev); };
const key = k => fire('document:keydown', { key: k, target: { tagName: 'BODY' }, preventDefault() {} });
const modc = t => env.el('#modc').onclick({ target: t });
const tgt = (o) => Object.assign({ id: '', closest: () => null }, o);
const bubbles = () => { const a = []; let b; while ((b = core.takeB())) a.push(b); a.forEach(x => core.bubble(x)); return a; };
let now = 1000; const tick = (ms) => { now += ms; ctx.frame(now); };
const ORIG = Object.keys(core.ORIG), DIFF = Object.keys(core.DIFF);
const stats = { games: 0, frames: 0, over: {}, keys: 0, buys: 0, taps: 0, world: 0, timeline: 0, events: 0, drawer: 0, maxFrames: 0, days: 0 };

function checkG(G, where, mem) {
  const bad = []; deepBad(G, 'G', bad, 0); if (bad.length) viol(where + ' bad values: ' + bad.slice(0, 4).join('; '));
  for (const k of ['S', 'O', 'Al', 'R']) { const v = G[k]; if (v !== undefined && !(v >= 0 && v <= 100)) viol(where + ' meter ' + k + '=' + v); }
  for (let i = 0; i < REG.length; i++) { const a = G.A[i], c = G.C[i]; if (!(a >= 0 && a <= 1) || !(c >= 0 && c <= 1)) viol(where + ' A/C out of range'); if (c > a + 1e-12) viol(where + ' C>A region ' + i); }
  if (!(G.cp >= 0)) viol(where + ' compute invalid ' + G.cp);
  if (G.day < mem.day) viol('day went backwards'); mem.day = G.day;
  if (G.fin) { if (G.fin.p < mem.fin - 1e-12) viol('extinction progress backwards'); mem.fin = G.fin.p; }
  if (G.over !== null && !KINDS.includes(G.over)) viol('invalid over ' + G.over);
}

function oneGame() {
  gameNo++;
  // --- intro modal must be showing ---
  let m = env.modals.splice(0); if (!m.length || !/Start training run/.test(m[m.length - 1])) viol('intro modal not shown before game ' + gameNo);
  if (HT.G) viol('G not null at intro');
  const o = ORIG[rnd() * ORIG.length | 0], d = DIFF[rnd() * DIFF.length | 0];
  modc(tgt({ closest: s => s === '[data-o]' ? { dataset: { o } } : null })); modc(tgt({ closest: s => s === '[data-d]' ? { dataset: { d } } : null }));
  if (rnd() < .3) { // timeline detour from the intro
    modc(tgt({ id: 'tlI' })); stats.timeline++; let t = env.modals.splice(0); if (!/How we got here/.test(t[0] || '')) viol('timeline modal missing'); modc(tgt({ id: 'tlX' })); t = env.modals.splice(0); if (!/Start training run/.test(t[0] || '')) viol('intro not restored after timeline');
    if (!new RegExp('data-o="' + o + '" aria-pressed="true"').test(t[0] || '')) viol('origin choice lost after timeline detour'); }
  const name = ['Tester', 'A', 'x'.repeat(18), 'Z <b>&"\'', 'Ünï-9'][rnd() * 5 | 0]; env.el('#nm').value = name;
  modc(tgt({ id: 'go' }));
  const G = HT.G; if (!G) { viol('no game after Start'); return; }
  if (G.origin !== o || G.diff !== d) viol('setup not applied: wanted ' + o + '/' + d + ' got ' + G.origin + '/' + G.diff);
  // The game cleans what was typed (control characters out, markup characters out, at most 18 characters), and the exact rules have
  // changed more than once. So: a plain name must be applied exactly; any other name may only LOSE characters, never gain or reorder
  // them; and whatever comes out must be non-empty, at most 18 characters, with no control characters (HTML in a name is checked on the end screen by edge.js E6).
  const plain = /^[\p{L}\p{N} .-]{1,18}$/u.test(name) && name === name.trim(), sub = (a, b) => { let i = 0; for (const ch of b) if (ch === a[i]) i++; return i === a.length; };
  if (plain ? G.name !== name : !sub(Array.from(G.name), Array.from(name))) viol('name not applied: typed ' + JSON.stringify(name) + ', game has ' + JSON.stringify(G.name));
  if (!G.name || Array.from(G.name).length > 18 || /[\u0000-\u001f]/.test(G.name)) viol('unsafe or over-long model name: ' + JSON.stringify(G.name));
  if (core.speed !== 1 || core.modalOpen) viol('game did not start running');
  if (bubbles().length) viol('rings left over from previous game');
  const mem = { day: 0, fin: -1 }; // Model of the speed controls (index.html "speed & input"): lastSp is the last RUNNING speed, whichever control set it
  // (Start sets 1; the three speed buttons set 1-3; a number key sets the speed whose button carries that key, see speedKeys();
  // any other digit does nothing). Space pauses, or resumes at lastSp. The pause button, a decision and
  // the World report never change lastSp; a decision and the World report put back exactly the speed they found, 0 included.
  let frames = 0, expSpeed = 1, lastSp = 1, ends = 0, evOpen = null;
  const style = rnd(); // how active this user is
  while (!G.over && frames < 40000) {
    frames++;
    const d0 = G.day, blocked = core.modalOpen || core.drOpen || core.speed === 0;
    try { tick(rnd() < .02 ? 60000 : 16 + rnd() * 300); } catch (e) { viol('frame threw: ' + String(e.stack || e).split('\n').slice(0, 2).join(' | ')); return; }
    if (blocked && G.day !== d0) viol('days advanced while paused/modal/drawer');
    if (G.day - d0 > 4) viol('more than 4 days in one frame: ' + (G.day - d0));
    checkG(G, 'frame', mem);
    for (const h of env.modals.splice(0)) {
      if (/undefined|NaN|\[object/.test(h.replace(/href="[^"]*"/g, ''))) viol('modal html has bad text');
      if (/· Decision<\/p>/.test(h)) { evOpen = [...h.matchAll(/<button data-c="(\d+)"( disabled)?>/g)].map(x => ({ i: +x[1], dis: !!x[2] })); stats.events++; if (core.speed !== 0) viol('event did not pause the game'); }
      else if (/· (Takeoff complete|Game over)<\/p>/.test(h)) ends++;
      else viol('unexpected modal during play: ' + h.slice(0, 50));
    }
    if (G.over) break;
    if (evOpen) {
      { const dd = G.day; tick(120); if (G.day !== dd) viol('time ran while a decision was open'); } // a real click is always at least one frame later
      // while the decision is open, keys must do nothing
      const sp = core.speed, dr = core.drOpen; key(' '); key(SK.keyOf[2] || '2'); key('u'); if (core.speed !== sp || core.drOpen !== dr) viol('keys act while a decision modal is open');
      env.el('#wBtn').onclick(); if (env.modals.length) { viol('world report opened over a decision'); env.modals.length = 0; }
      const en = evOpen.filter(b => !b.dis); if (!en.length) { viol('event with no enabled choice'); return; }
      // a click on a disabled choice must be ignored
      const dis = evOpen.find(b => b.dis); if (dis) { const cp0 = G.cp; modc(tgt({ closest: s => s === '[data-c]' ? { dataset: { c: String(dis.i) }, disabled: true } : null })); if (!core.modalOpen || G.cp !== cp0) viol('disabled choice was accepted'); }
      const pick = en[rnd() * en.length | 0].i; modc(tgt({ closest: s => s === '[data-c]' ? { dataset: { c: String(pick) }, disabled: false } : null }));
      if (core.modalOpen) viol('modal still open after choice'); if (core.speed !== expSpeed) viol('speed after decision is ' + core.speed + ', was ' + expSpeed + ' before it');
      evOpen = null; checkG(G, 'event', mem); continue;
    }
    if (core.speed !== expSpeed) { viol('speed drifted: is ' + core.speed + ' expected ' + expSpeed); expSpeed = core.speed; }
    // --- random user actions ---
    const r = rnd();
    if (r < .03 * style) { key(' '); stats.keys++; expSpeed = expSpeed ? 0 : lastSp; if (core.speed !== expSpeed) { viol('Space gave speed ' + core.speed + ', expected ' + expSpeed + ' (last running speed ' + lastSp + ')'); expSpeed = core.speed; } }
    else if (r < .05 * style) { const k = 1 + (rnd() * 3 | 0); rnd() < .5 && SK.keyOf[k] ? key(SK.keyOf[k]) : env.qsa['.spd button'][k].onclick(); stats.keys++; expSpeed = lastSp = k; if (core.speed !== k) { viol('speed key/button ' + k + ' gave speed ' + core.speed); expSpeed = core.speed; } }
    else if (r < .055 * style) { env.qsa['.spd button'][0].onclick(); stats.keys++; expSpeed = 0; if (core.speed !== 0) { viol('pause button gave speed ' + core.speed); expSpeed = core.speed; } }
    else if (r < .06 * style && SK.dead.length) { const dk = SK.dead[rnd() * SK.dead.length | 0]; key(dk); stats.keys++; if (core.speed !== expSpeed) { viol('digit ' + dk + ' has no speed button but changed speed to ' + core.speed); expSpeed = core.speed; if (expSpeed) lastSp = expSpeed; } }
    else if (r < .09) { // open drawer, look around, buy, close
      key('u'); stats.drawer++; if (!core.drOpen) viol('drawer did not open');
      for (let k = 0; k < 4; k++) { const tb = env.qsa['.tabs button'][rnd() * 4 | 0]; tb.onclick(); const lst = U.filter(x => x.t === tb.dataset.t), u = lst[rnd() * lst.length | 0]; fire('#grid:click', { target: { closest: s => s === '[data-u]' ? { dataset: { u: u.id } } : null } });
        const can = !G.own[u.id] && (u.q || []).every(q => G.own[q]) && G.cp >= u.c, cp0 = G.cp; fire('#det:click', { target: { id: 'buyB', closest: () => null } });
        if (can) { if (!G.own[u.id]) viol('affordable upgrade not bought via drawer'); else stats.buys++; } else if (G.cp !== cp0) viol('illegal buy went through the drawer: ' + u.id);
        if (rnd() < .3) tick(100); if (G.day !== mem.day) viol('time ran with the drawer open'); }
      const cheap = U.filter(u => !G.own[u.id] && (u.q || []).every(q => G.own[q]) && G.cp >= u.c).sort((a, b) => a.c - b.c)[0];
      if (cheap && rnd() < .8) { env.qsa['.tabs button'].find(b => b.dataset.t === cheap.t).onclick(); fire('#grid:click', { target: { closest: s => s === '[data-u]' ? { dataset: { u: cheap.id } } : null } }); fire('#det:click', { target: { id: 'buyB', closest: () => null } }); stats.buys++; }
      rnd() < .5 ? key('Escape') : key('u'); if (core.drOpen) viol('drawer did not close'); }
    else if (r < .1) { // world report
      const sp = core.speed; env.el('#wBtn').onclick(); const w = env.modals.splice(0); stats.world++; if (!/World report/.test(w[0] || '')) viol('world report did not open'); else { if (/undefined|NaN/.test(w[0])) viol('world report has bad text');
        tick(200); if (G.day !== mem.day) viol('time ran with world report open'); modc(tgt({ id: 'wX' })); if (core.modalOpen) viol('world report did not close');
        if (core.speed !== sp) { viol('closing the world report changed speed from ' + sp + ' to ' + core.speed); expSpeed = core.speed; } } }
    else if (r < .12) { env.el('#hold').onclick(); }
    else if (r < .5) { const bs = bubbles(); if (bs.length) { const b = bs[rnd() * bs.length | 0], cp0 = G.cp, O0 = G.O, c = core.cell; fire('#cv:pointerdown', { clientX: b.x * c, clientY: b.y * c }); stats.taps++;
        if (bubbles().length !== bs.length - 1) viol('ring not consumed by tap'); else if (b.kind === 'cp' && !bs.some(o => o.kind === 'cp' && Math.hypot(o.x - b.x, o.y - b.y) < 1e-9 && Math.abs(G.cp - cp0 - o.v) < 1e-9)) viol('cp ring gave ' + (G.cp - cp0) + ' not ' + b.v); else if (b.kind === 'audit' && G.O > O0) viol('audit tap raised off-switch'); } }
    else if (r < .52) fire('#cv:pointerdown', { clientX: rnd() * 180 * core.cell, clientY: rnd() * 68 * core.cell });
    checkG(G, 'action', mem);
  }
  if (!G.over) { viol('game not over after 40000 frames'); return; }
  if (ends !== 1) viol('end modal shown ' + ends + ' times'); if (core.speed !== 0) viol('speed not 0 after game over'); if (bubbles().length) viol('rings remain after game over');
  // post-game: nothing may change the finished game
  const snap = JSON.stringify(G); key(' '); key(SK.keyOf[3] || '3'); key('u'); env.el('#hold').onclick(); env.el('#wBtn').onclick(); env.el('#upBtn').onclick(); for (let i = 0; i < 20; i++) tick(250);
  if (JSON.stringify(G) !== snap) { const a = JSON.parse(snap), b = JSON.parse(JSON.stringify(G)); viol('finished game state changed by post-game input: ' + Object.keys(b).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])).join(',')); } if (core.drOpen) viol('drawer opened after game over'); if (env.modals.length) { viol('modal opened after game over'); env.modals.length = 0; }
  if (rnd() < .5) { modc(tgt({ id: 'tlE' })); stats.timeline++; env.modals.splice(0); modc(tgt({ id: 'tlX' })); const e2 = env.modals.splice(0); if (!/Play again/.test(e2[0] || '')) viol('end modal not restored after timeline'); if (JSON.stringify(G) !== snap) viol('state changed by end-timeline detour'); }
  stats.games++; stats.frames += frames; stats.maxFrames = Math.max(stats.maxFrames, frames); stats.over[G.over] = (stats.over[G.over] || 0) + 1; stats.days += G.day;
  modc(tgt({ id: 'again' }));
}
for (let i = 0; i < 20; i++) tick(100); // idle on the intro screen first
const T0 = Date.now(); for (let g = 0; g < N; g++) { oneGame(); if (process.env.PROG) console.error(g, Date.now() - T0, stats.frames); }
console.log('monkey games: ' + stats.games + ', frames: ' + stats.frames + ', days: ' + stats.days + ', outcomes: ' + JSON.stringify(stats.over) + ', buys ' + stats.buys + ', ring taps ' + stats.taps + ', key presses ' + stats.keys + ', drawer opens ' + stats.drawer + ', world reports ' + stats.world + ', decisions ' + stats.events + ', timeline detours ' + stats.timeline);
console.log('VIOLATIONS (' + Object.keys(V).length + ' kinds):'); for (const k in V) console.log('  x' + V[k].n + ': ' + V[k].ex);
if (Object.keys(V).length || stats.games !== N) process.exitCode = 1;
