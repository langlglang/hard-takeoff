// Versus match logic: two VSMatch objects joined by an in-memory net, the real rules loaded through defend/loadcore.js,
// a fake clock so whole games run at once. Plain node, no framework.
//
//   node tests/versus/match.test.js            exit code 1 if anything fails
//   node tests/versus/match.test.js --verbose  also print every passing check
//   VS_SEED=7 node tests/versus/match.test.js  another seed for the rules' random numbers
'use strict';
const B = require('../../defend/balance.js');          // loads index.html's rules, defend/data.js and defend/sim.js
const { POL, L, H, DEFSim } = B;
const VSMatch = require('../../versus/match.js');
const VERBOSE = process.argv.includes('--verbose');
const K = VSMatch.K, U = H.U, UI = H.UI, N = H.REG.length;

let passed = 0, failed = 0, section = '';
function ok(cond, name, extra) {
  if (cond) { passed++; if (VERBOSE) console.log('  ok   ' + name); }
  else { failed++; console.log('  FAIL [' + section + '] ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); }
}
const eq = (a, b, name) => ok(a === b, name, { got: a, want: b });
function sec(s) { section = s; console.log('== ' + s); }

/* ---- fake clock ---- */
function Clock() {
  let t = 100000, seq = 0; const q = [];
  return { now: () => t,
    timers: { set(fn, ms) { const id = ++seq; q.push({ id, at: t + Math.max(0, ms || 0), fn }); return id; }, clear(id) { const i = q.findIndex(x => x.id === id); if (i >= 0) q.splice(i, 1); } },
    advance(ms) { const end = t + ms;
      for (;;) { let b = null; for (const x of q) if (x.at <= end && (!b || x.at < b.at || (x.at === b.at && x.id < b.id))) b = x;
        if (!b) break; q.splice(q.indexOf(b), 1); t = Math.max(t, b.at); b.fn(); }
      t = end; } };
}
/* ---- fake net: two sessions with the interface of versus/net.js (section B of the contract) ---- */
function Pair(clock, lat) {
  lat = lat || 10;
  const mk = creator => { const Ls = {};
    const s = { state: 'waiting', rtt: 2 * lat, isCreator: creator, q: [], log: [], lose: 0, other: null,
      on(e, f) { (Ls[e] = Ls[e] || []).push(f); }, off(e, f) { if (Ls[e]) Ls[e] = Ls[e].filter(x => x !== f); },
      emit(e, a) { for (const f of (Ls[e] || []).slice()) f(a); },
      listeners() { let n = 0; for (const k in Ls) n += Ls[k].length; return n; },
      send(type, data) { if (s.state === 'closed') return; const m = JSON.stringify({ type, data }); s.log.push(JSON.parse(m));
        if (s.state !== 'linked') { s.q.push(m); if (s.q.length > 200) s.q.shift(); return; } s.wire(m); },
      wire(m) { if (s.lose > 0) { s.lose--; return; } clock.timers.set(() => { const o = s.other; if (o.state === 'linked' && s.state === 'linked') o.emit('msg', JSON.parse(m)); }, lat); },
      raw(msg) { s.wire(JSON.stringify(msg === undefined ? null : msg)); },          // anything at all, as a hostile page would send it
      close(reason) { if (s.state === 'closed') return; s.state = 'closed'; s.emit('close', { reason: reason || 'closed' }); const o = s.other;
        clock.timers.set(() => { if (o.state !== 'closed') { o.state = 'closed'; o.emit('close', { reason: 'peer' }); } }, lat); } };
    return s; };
  const a = mk(true), b = mk(false); a.other = b; b.other = a;
  return { a, b,
    link() { a.state = b.state = 'linked'; for (const s of [a, b]) { const q = s.q; s.q = []; q.forEach(m => s.wire(m)); s.emit('peer', {}); } },
    drop() { for (const s of [a, b]) if (s.state === 'linked') { s.state = 'dropped'; s.emit('drop', {}); } },
    back() { for (const s of [a, b]) if (s.state === 'dropped') s.state = 'linked';
      for (const s of [a, b]) { const q = s.q; s.q = []; q.forEach(m => s.wire(m)); s.emit('back', {}); } },
    quietBack() { for (const s of [a, b]) if (s.state === 'dropped') s.state = 'linked'; } };   // the link works again but nobody was told yet
}
const settle = async () => { for (let i = 0; i < 6; i++) await null; };
const makeSim = out => DEFSim.create(H, L.win.DEFDATA, out);
const rnd = () => L.ctx.Math.random();
const G = () => H.G;

/* ---- scripted players ---- */
function labScript(match, o) {   // the "balanced" lab from defend/balance.js, driven by match events
  const S = { answers: true, day: -1, chosen: 0, rings: 0, on: true, events: [] };
  match.on('ring', b => { if (S.on && match.sim) { S.rings++; if (rnd() < .75) match.sim.tap(b); else match.sim.expire(b); } });
  match.on('event', e => { S.events.push(e); });
  S.beat = () => { const sim = match.sim, g = G(); if (!S.on || !sim || !g || g.over) return;
    if (match.state.phase === 'deciding' && S.answers) { const e = sim.pending(); if (e) { const i = POL.balanced.ev(sim, e); if (i >= 0 && match.choose(i)) S.chosen++; } return; }
    if (match.state.phase !== 'play' || g.day === S.day) return; S.day = g.day; POL.balanced.step(sim, g); };
  return S;
}
function aiScript(match) {       // buys the cheapest thing it can, pushes a region now and then, starts the end as soon as it may
  const S = { busy: false, bought: 0, refused: 0, results: [], taps: 0, tapOk: 0, ops: 0, fin: null, on: true, views: 0 };
  const go = (t, a, then) => { S.busy = true; match.cmd(t, a).then(r => { S.busy = false; S.results.push({ t, a, r }); then && then(r); }); };
  match.on('ring', r => { if (S.on && match.state.role === 'ai') { S.taps++; match.cmd('tap', { rid: r.rid }).then(x => { if (x.ok) S.tapOk++; }); } });
  match.on('view', v => { S.views++; if (!S.on || match.state.role !== 'ai' || S.busy || match.state.phase !== 'play' || v.over) return;
    if (v.finInfo && v.finInfo.ok && !v.fin) { const m = v.finInfo.methods.filter(x => x.ok).sort((p, q) => q.speed - p.speed)[0]; if (m) return go('fin', { m: m.id }, r => { if (r.ok) S.fin = m.id; }); }
    const push = (v.ops || []).find(x => x.id === 'push');
    if (push && push.ok && v.cp >= push.cost + 10 && v.day % 7 === 0) { let k = 0; for (let i = 0; i < N; i++) if (v.A[i] > v.A[k]) k = i; return go('op', { id: 'push', r: k }, r => { if (r.ok) S.ops++; }); }
    const open = U.filter(u => !v.own[u.id] && (u.q || []).every(q => v.own[q])).sort((p, q) => p.c - q.c);
    if (open.length && v.cp >= open[0].c) go('buy', { id: open[0].id }, r => { if (r.ok) S.bought++; else S.refused++; }); });
  return S;
}

async function main() {
  const SEED = +process.env.VS_SEED || 20261215; L.ctx.reseed(SEED);
  const probe = makeSim({});
  const REAL = !!(probe.ai && typeof probe.ai.view === 'function' && typeof probe.ai.buy === 'function');
  console.log('rules: defend/sim.js through defend/loadcore.js, sim.ai ' + (REAL ? 'present (the real thing)' : 'MISSING'));
  if (!REAL) { console.log('FAIL: sim.ai is not in defend/sim.js, the match cannot be tested against the rules'); process.exit(1); }

  const clock = new Clock(), net = Pair(clock);
  const mkMatch = (s, extra) => VSMatch.create(Object.assign({ net: s, core: H, makeSim, now: clock.now, timers: clock.timers, random: rnd }, extra || {}));
  const A = mkMatch(net.a, { autoPump: false });   // creator; hosts game 1 with a hand-driven pump
  let Bm = mkMatch(net.b);                         // joiner; hosts game 2 with the automatic pump
  const all = [A, Bm];
  const ev = { A: {}, B: {} }, cnt = (side, k) => (ev[side][k] || []).length;
  const tap = (m, side) => ['lobby', 'phase', 'view', 'news', 'toast', 'ring', 'event', 'fx', 'emote', 'end', 'net', 'error'].forEach(k => m.on(k, x => (ev[side][k] = ev[side][k] || []).push(x)));
  tap(A, 'A'); tap(Bm, 'B');
  let host = A, labS = null;
  /* run the fake clock; the host of game 1 is pumped by hand, as its page timer would */
  const run = async (ms, step) => { for (let t = 0; t < ms; t += step || 250) { clock.advance(step || 250); if (host === A) A.pump(); if (labS) labS.beat(); await settle(); } };
  const runUntil = async (pred, maxMs) => { let t = 0; while (!pred() && t < maxMs) { await run(250); t += 250; } return pred(); };

  /* ------------------------------------------------------------ lobby */
  sec('lobby');
  eq(A.state.phase, 'lobby', 'starts in the lobby'); eq(A.state.role, 'lab', 'creator defaults to lab'); eq(Bm.state.role, 'ai', 'joiner defaults to AI');
  eq(A.state.them.here, false, 'nobody there before the link');
  A.ready(true); await run(250); eq(A.state.phase, 'lobby', 'no countdown while alone');
  A.ready(false);
  net.link(); await run(250);
  ok(A.state.them.here && Bm.state.them.here, 'both see the other after the link');
  A.setName('  Ada <script>alert(1)</script> Lovelace  '); Bm.setName('Bo\u0000b\n\n'); await run(250);
  eq(A.state.me.name, 'Ada scriptalert1', 'name cleaned and cut to 16'); eq(Bm.state.them.name, 'Ada scriptalert1', 'other side sees the cleaned name'); eq(A.state.them.name, 'Bob', 'control characters removed');
  ok(VSMatch.cleanName('x'.repeat(99)).length === 16 && VSMatch.cleanName(42) === '' && VSMatch.cleanName('Zoë O\'Neil-李') === 'Zoë O\'Neil-李', 'cleanName');
  eq(Bm.setSetting('pace', 'fast'), false, 'joiner cannot change settings'); eq(Bm.setRole('lab'), false, 'joiner cannot set roles');
  eq(A.setSetting('pace', 'warp'), false, 'unknown pace refused'); eq(A.setSetting('speed', 'fast'), false, 'unknown setting refused');
  ok(A.setSetting('pace', 'slow') && A.setSetting('diff', 'hard'), 'creator sets pace and difficulty'); await run(250);
  ok(Bm.state.settings.pace === 'slow' && Bm.state.settings.diff === 'hard', 'joiner sees the settings', Bm.state.settings);
  A.setSetting('pace', 'std'); A.setSetting('diff', 'norm'); await run(250);
  eq(A.aiSetup({ name: 'X', origin: 'sv' }), false, 'the lab cannot set up the AI');
  eq(Bm.aiSetup({ name: 'HAL', origin: 'moon' }), false, 'unknown origin refused');
  ok(Bm.aiSetup({ name: 'HAL 9000 <b>', origin: 'ldn' }), 'AI player names the model and picks an origin'); await run(250);
  ok(A.state.ai.name === 'HAL 9000 b' && A.state.ai.origin === 'ldn', 'lab sees the AI setup', A.state.ai);
  // swap on request
  eq(A.askSwap(), false, 'creator cannot ask for a swap'); ok(Bm.askSwap(), 'joiner asks to swap'); await run(250);
  eq(A.state.swapAsked, true, 'creator sees the request'); A.answerSwap(false); await run(250);
  ok(!A.state.swapAsked && !Bm.state.swapPending && A.state.role === 'lab', 'creator says no');
  Bm.askSwap(); Bm.ready(true); await run(250); A.answerSwap(true); await run(250);
  ok(A.state.role === 'ai' && A.state.them.role === 'lab' && Bm.state.role === 'lab' && Bm.state.them.role === 'ai', 'creator says yes: roles swapped on both sides');
  ok(!Bm.state.me.ready && !A.state.them.ready, 'a role change takes back "ready"'); eq(A.state.ai.name, '', 'AI setup cleared by the swap');
  let r0 = 0; const A2 = { r: () => r0 }, pr = Pair(clock), Mr = VSMatch.create({ net: pr.a, core: H, makeSim, now: clock.now, timers: clock.timers, random: () => A2.r() });
  r0 = .9; Mr.setRole('random'); const first = Mr.state.role; r0 = .1; Mr.setRole('random'); ok(first === 'lab' && Mr.state.role === 'ai', 'setRole("random") uses the injected random'); Mr.destroy();
  // creator = AI, joiner = lab: the joiner hosts. Play a countdown, cancel it, then put the roles back.
  A.ready(true); Bm.ready(true); await run(250);
  ok(A.state.phase === 'countdown' && Bm.state.phase === 'countdown', 'both ready: countdown (started by the joiner, who is the lab)', [A.state.phase, Bm.state.phase]);
  ok(Bm.left() > 2000 && Bm.left() <= 3000 && A.left() > 2000, 'countdown time left is known on both sides');
  A.ready(false); await run(250);
  ok(A.state.phase === 'lobby' && Bm.state.phase === 'lobby', 'un-ready cancels the countdown on both sides');
  A.ready(true); await run(500); eq(Bm.state.phase, 'countdown', 'ready again: countdown again');
  A.setRole('lab'); await run(250);
  ok(A.state.phase === 'lobby' && Bm.state.phase === 'lobby' && A.state.role === 'lab' && Bm.state.role === 'ai', 'creator changes roles during the countdown: back to the lobby');
  await run(4000); ok(A.sim === null && Bm.sim === null && A.state.phase === 'lobby', 'a cancelled countdown starts nothing');
  Bm.aiSetup({ name: 'HAL', origin: 'ldn' }); Bm.ready(true); A.ready(true); await run(500);
  eq(A.state.phase, 'countdown', 'countdown (creator is the lab)'); await run(2000); eq(A.state.phase, 'countdown', 'still counting after 2.5 s');
  await run(750);
  ok(A.state.phase === 'play' && Bm.state.phase === 'play', 'play after 3 s', [A.state.phase, Bm.state.phase]);
  ok(A.sim && !Bm.sim, 'only the lab side has a sim'); ok(G().def.vs === 1 && G().def.pers === 'human', 'a versus game: nobody plays the AI but the AI player');
  ok(G().name === 'HAL' && G().origin === 'ldn', 'the game uses the AI player\'s name and origin', [G().name, G().origin]);
  ok(Bm.view && Bm.view.name === 'HAL' && A.view === null, 'AI side has a view, lab side reads the sim');
  ok(A.state.game === 1 && Bm.state.game === 1, 'game number 1');
  eq(A.stats.bad + Bm.stats.bad, 0, 'an honest lobby produces no bad messages');

  /* ------------------------------------------------------------ clock and view */
  sec('clock and sync');
  let d0 = G().day, v0 = cnt('B', 'view');
  await run(5000); clock.advance(20); await settle();
  ok(G().day - d0 >= 5 && G().day - d0 <= 7, 'std pace: about 1.2 days a second', G().day - d0);
  ok(cnt('B', 'view') - v0 <= 26 && cnt('B', 'view') - v0 >= 5, 'views: at most 5 a second', cnt('B', 'view') - v0);
  eq(Bm.view.day, G().day, 'the AI side has the latest day'); eq(Bm.state.day, G().day, 'state.day follows');
  ok(JSON.stringify(Bm.view).indexOf('"budget"') < 0, 'the view does not carry the lab budget by name');
  d0 = G().day; clock.advance(60000); A.pump(); eq(G().day - d0, K.maxSteps, 'after a stalled tab one pump steps at most 10 days');
  A.pump(); eq(G().day - d0, 20, 'the next pump catches up 10 more'); A.pump(); ok(G().day - d0 <= 21, 'a backlog over 20 days is dropped', G().day - d0);
  await run(250);

  /* ------------------------------------------------------------ pause */
  sec('pause');
  eq(A.resume(), false, 'nothing to resume');
  ok(Bm.pause(), 'AI asks for a pause'); await run(250);
  ok(A.state.phase === 'paused' && Bm.state.phase === 'paused' && A.state.pause.by === 'ai' && Bm.state.pause.by === 'ai', 'both paused, by the AI');
  ok(A.state.pauses.ai === 1 && Bm.state.pauses.ai === 1 && Bm.state.pauses.lab === 2, 'one pause used');
  d0 = G().day; await run(10000); eq(G().day, d0, 'the clock stands still');
  ok(Math.abs(Bm.left() - A.left()) < 600 && A.left() > 33000 && A.left() < 36000, 'both know the time left', [A.left(), Bm.left()]);
  eq(A.resume(), false, 'the lab cannot end the AI\'s pause'); await run(250); eq(A.state.phase, 'paused', 'still paused');
  let c0 = (await Bm.cmd('buy', { id: U[0].id })); ok(!c0.ok && c0.why === 'phase', 'no commands while paused', c0);
  const lateP = A.stats.late, badP = A.stats.bad; net.b.send('cmd', { id: 1, t: 'buy', a: { id: U[0].id } }); await run(250);
  ok(A.stats.late === lateP + 1 && A.stats.bad === badP && !G().own[U[0].id] && net.a.log.slice(-1)[0].data.why === 'phase', 'a command that crosses with a pause is refused, not applied, not counted as bad', net.a.log.slice(-1)[0]);
  ok(Bm.resume(), 'the AI ends its own pause'); await run(250); ok(A.state.phase === 'play' && Bm.state.phase === 'play', 'playing again');
  d0 = G().day; await run(2000); ok(G().day > d0 && G().day - d0 <= 4, 'paused time is not caught up', G().day - d0);
  ok(A.pause(), 'the lab pauses'); await run(250); eq(Bm.state.pause && Bm.state.pause.by, 'lab', 'AI sees who paused');
  eq(Bm.resume(), false, 'the AI cannot end the lab\'s pause');
  await run(44000); eq(A.state.phase, 'paused', 'still paused at 44 s'); await run(1250);
  ok(A.state.phase === 'play' && Bm.state.phase === 'play', 'a pause ends by itself after 45 s');
  Bm.pause(); await run(250); Bm.resume(); await run(250);
  ok(Bm.state.pauses.ai === 0 && Bm.pause() === false, 'two pauses each, no more');
  const b0 = A.stats.bad; net.b.raw({ type: 'pause', data: { on: true } }); await run(250);
  ok(A.state.phase === 'play' && A.stats.bad === b0 + 1, 'a third pause sent anyway is ignored and counted');

  /* ------------------------------------------------------------ emotes */
  sec('emotes');
  ok(VSMatch.EMOTES.ai.length === 8 && VSMatch.EMOTES.lab.length === 8, 'eight lines per role');
  ok(Bm.emote(3), 'AI sends an emote'); eq(Bm.emote(4), false, 'second one within 3 s refused'); await run(250);
  const em = (ev.A.emote || []).slice(-1)[0];
  ok(em && em.from === 'ai' && em.id === 3 && em.text === VSMatch.EMOTES.ai[3] && em.mine === false, 'lab receives it with the fixed text', em);
  ok(A.emote(0), 'lab answers'); await run(250); eq((ev.B.emote || []).filter(x => !x.mine).slice(-1)[0].text, VSMatch.EMOTES.lab[0], 'AI receives the lab line');
  eq(Bm.emote(8), false, 'unknown emote refused'); eq(Bm.emote('1'), false, 'non-number refused');
  await run(3000); ok(Bm.emote(7), 'allowed again after 3 s'); await run(250);

  /* ------------------------------------------------------------ decisions */
  sec('decisions');
  labS = labScript(A); labS.answers = false;
  const aiS = aiScript(Bm);
  ok(await runUntil(() => A.state.phase === 'deciding', 120000), 'the sim raises a decision'); await run(250);
  const e1 = A.sim.pending(), aiEv = (ev.B.event || []).slice(-1)[0];
  ok(e1 && A.state.decision.title === e1.title && labS.events.slice(-1)[0] === e1, 'lab gets the whole decision');
  ok(Bm.state.phase === 'deciding' && aiEv && aiEv.title === e1.title && Object.keys(aiEv).sort().join() === 'left,title', 'the AI player learns the title and the time left, nothing else', aiEv);
  ok(Bm.left() > 28000 && Bm.left() <= 30000, 'AI side knows the seconds left', Bm.left());
  d0 = G().day; await run(29000); ok(G().day === d0 && A.state.phase === 'deciding', 'the clock stops for 30 s');
  await run(1250);
  ok(A.state.phase === 'play' && Bm.state.phase === 'play' && !A.sim.pending(), 'time-out: a choice is taken and play resumes');
  const lc = A.state.lastChoice;
  ok(lc && lc.auto === true && lc.id === e1.id && lc.index >= 0 && lc.index < e1.choices.length, 'the choice was an allowed one, picked at random', lc);
  ok((ev.A.toast || []).some(t => /Time ran out/.test(t.text)), 'the lab is told what was chosen');
  // the lab answers through the sim directly (as the Oversight screen does): the next pump notices
  ok(await runUntil(() => A.state.phase === 'deciding', 150000), 'a second decision');
  const e2 = A.sim.pending(); ok(A.sim.choose(e2, POL.balanced.ev(A.sim, e2)), 'lab answers straight through sim.choose');
  await run(500); ok(A.state.phase === 'play' && Bm.state.phase === 'play', 'the match sees it and restarts the clock');
  // and through match.choose
  ok(await runUntil(() => A.state.phase === 'deciding', 150000), 'a third decision');
  eq(A.choose(99), false, 'an impossible choice is refused'); eq(A.state.phase, 'deciding', 'still deciding');
  const e3 = A.sim.pending(); ok(A.choose(POL.balanced.ev(A.sim, e3)) && A.state.phase === 'play' && A.state.lastChoice.auto === false, 'match.choose answers and resumes at once');
  await run(250); eq(Bm.state.phase, 'play', 'AI side resumes');
  labS.answers = true;

  /* ------------------------------------------------------------ commands */
  sec('commands');
  ok(await runUntil(() => aiS.bought >= 2, 600000), 'the scripted AI player buys upgrades through the command channel', aiS.results.slice(-3));
  await run(500); const lastBuy = aiS.results.filter(x => x.t === 'buy' && x.r.ok).slice(-1)[0]; clock.advance(250); await settle();
  ok(G().own[lastBuy.a.id] === 1 && Bm.view.own[lastBuy.a.id] === 1, 'a bought upgrade is in the real game and in the next view');
  aiS.on = false; await run(500);
  let r = await Bm.cmd('buy', {}); ok(!r.ok && r.why === 'bad', 'malformed command refused locally', r);
  r = await Bm.cmd('fly', { id: 'x' }); ok(!r.ok && r.why === 'bad', 'unknown command type refused locally');
  let p = Bm.cmd('buy', { id: 'no_such_upgrade' }), bad0 = A.stats.bad; await run(250); r = await p;
  ok(!r.ok && r.why === 'bad' && A.stats.bad === bad0 + 1, 'unknown upgrade id: refused by the lab side and counted', r);
  const owned = Object.keys(G().own)[0]; p = Bm.cmd('buy', { id: owned }); await run(250); r = await p;
  ok(!r.ok && r.why && r.why !== 'bad', 'a rule refusal comes back with the sim\'s reason', r);
  p = Bm.cmd('op', { id: 'push', r: 999 }); bad0 = A.stats.bad; await run(250); r = await p; ok(!r.ok && r.why === 'bad' && A.stats.bad === bad0 + 1, 'region out of range refused');
  p = Bm.cmd('tap', { rid: 123456 }); await run(250); r = await p; ok(!r.ok && r.why === 'gone', 'tapping a ring that never existed', r);
  // a reply that never comes
  net.b.lose = 1; p = Bm.cmd('buy', { id: owned }); await run(4750); let done = false; p.then(() => { done = true; }); await settle(); eq(done, false, 'no reply yet at 4.75 s');
  await run(500); r = await p; ok(!r.ok && r.why === 'timeout', 'no reply in 5 s resolves {ok:false, why:"timeout"}', r);
  // duplicates
  const okCmd = net.b.log.filter(m => m.type === 'cmd' && m.data.t === 'buy' && m.data.a.id === lastBuy.a.id)[0];
  const cp0 = G().def.aicp, n0 = G().def.log.length, dup0 = A.stats.dup; let late0 = Bm.stats.late; bad0 = A.stats.bad;
  net.b.raw(okCmd); net.b.raw(okCmd); await run(250);
  ok(A.stats.dup === dup0 + 2 && G().def.log.length === n0 && G().def.aicp >= cp0 && A.stats.bad === bad0, 'a repeated command id is not applied twice', [A.stats.dup - dup0, G().def.log.length - n0]);
  eq(Bm.stats.late, late0 + 2, 'its repeated replies are dropped by the AI side');
  // rings
  const ring0 = cnt('B', 'ring'), tap0 = aiS.tapOk; aiS.on = true;
  ok(await runUntil(() => aiS.tapOk > tap0, 900000) && cnt('B', 'ring') > ring0, 'an AI ring arrives and is collected through the lab', [aiS.taps, aiS.tapOk]);
  const lastRing = (ev.B.ring || []).slice(-1)[0]; ok(lastRing && lastRing.rid > 0 && lastRing.kind === 'cache' && lastRing.k >= 0 && lastRing.k < N && lastRing.v > 0, 'ring payload', lastRing);
  ok(cnt('B', 'news') > 0, 'the AI player gets its own news'); ok(cnt('A', 'news') > 0, 'the lab gets the sim\'s news');
  ok((ev.B.news || []).every(n => typeof n.text === 'string' && n.url === ''), 'AI news is text only');

  /* ------------------------------------------------------------ drop and return */
  sec('drop and return');
  await runUntil(() => A.state.phase === 'play', 60000);
  aiS.on = false; await run(500);
  p = Bm.cmd('buy', { id: owned });                 // sent, then the link dies before it arrives
  net.drop(); await settle();
  ok(A.state.phase === 'dropped' && Bm.state.phase === 'dropped', 'both sides: dropped'); eq(A.state.drop.prev, 'play', 'remembers the phase');
  d0 = G().day; await run(20000); eq(G().day, d0, 'the clock stops while the link is down');
  eq(A.botTakeover(), false, 'no bot takeover before 60 s'); ok(A.left() > 39000 && A.left() < 41000, 'time until the bot may take over', A.left());
  r = await Bm.cmd('buy', { id: owned }); eq(r.why, 'phase', 'no new commands while dropped');
  done = false; p.then(() => { done = true; }); await settle(); eq(done, false, 'the command in flight is still waiting (its 5 s only runs while linked)');
  const vN = cnt('B', 'view'); net.back(); await run(250);
  ok(A.state.phase === 'play' && Bm.state.phase === 'play' && A.state.canBot === false, 'link back: both playing again', [A.state.phase, Bm.state.phase]);
  r = await p; ok(!r.ok && r.why !== 'timeout' && r.why !== 'phase', 'the unanswered command was sent again and answered', r);
  ok(cnt('B', 'view') > vN && Bm.view.day >= G().day - 1, 'the latest view is resent');
  d0 = G().day; await run(3000); ok(G().day > d0, 'the clock runs again');
  // dropped while paused: the pause keeps its remaining time
  A.pause(); await run(10000); net.drop(); await run(20000); net.back(); await run(250);
  ok(A.state.phase === 'paused' && Bm.state.phase === 'paused' && A.left() > 34000 && A.left() < 35500 && Bm.left() > 34000, 'a pause survives a drop with its time left', [A.state.phase, A.left(), Bm.left()]);
  A.resume(); await run(250);
  // a message arrives before the net says "back"
  net.drop(); await run(1000); net.quietBack(); net.b.send('emote', { id: 1 }); await run(250);
  ok(A.state.phase === 'play' && Bm.state.phase === 'play', 'a message that gets through counts as the link being back', [A.state.phase, Bm.state.phase]);
  // only one side noticed the drop
  net.b.state = 'dropped'; net.b.emit('drop', {}); eq(Bm.state.phase, 'dropped', 'AI side alone sees a drop'); net.b.state = 'linked'; net.b.emit('back', {}); await run(250);
  ok(A.state.phase === 'play' && Bm.state.phase === 'play', 'it is synced again when its link returns');
  eq(A.stats.bad, bad0, 'none of this counted as bad messages on the lab side', A.stats.lastBad);

  /* ------------------------------------------------------------ hostile messages */
  sec('hostile messages');
  const snap = () => JSON.stringify([G().own, G().def.own, G().def.fin || null, G().over || null, A.state.phase, A.state.role, A.state.pauses]);
  aiS.on = false; await run(500);
  const toLab = [
    null, 7, 'cmd', [], { type: 5, data: {} }, { type: 'cmd' }, { type: 'cmd', data: null }, { type: 'cmd', data: [1, 2] },
    { type: '__proto__', data: {} }, { type: 'constructor', data: {} }, { type: 'toString', data: {} }, { type: 'nonsense', data: {} },
    { type: 'cmd', data: { id: 'x', t: 'buy', a: { id: owned } } }, { type: 'cmd', data: { id: -4, t: 'buy', a: {} } }, { type: 'cmd', data: { id: 1.5, t: 'buy', a: {} } },
    { type: 'cmd', data: { id: 900001, t: 'buy', a: { id: '__proto__' } } }, { type: 'cmd', data: { id: 900002, t: 'buy', a: { id: { toString: 1 } } } },
    { type: 'cmd', data: { id: 900003, t: 'buy', a: null } }, { type: 'cmd', data: { id: 900004, t: 'win', a: {} } },
    { type: 'cmd', data: { id: 900005, t: 'fin', a: { m: 'constructor' } } }, { type: 'cmd', data: { id: 900006, t: 'fin', a: { m: 'x'.repeat(5000) } } },
    { type: 'cmd', data: { id: 900007, t: 'op', a: { id: 'push', r: -1 } } }, { type: 'cmd', data: { id: 900008, t: 'op', a: { id: 'push', r: 1.5 } } },
    { type: 'cmd', data: { id: 900009, t: 'op', a: { id: 'push', r: '2' } } }, { type: 'cmd', data: { id: 900010, t: 'op', a: { id: 'nuke_lab' } } },
    { type: 'cmd', data: { id: 900011, t: 'tap', a: { rid: 0 } } }, { type: 'cmd', data: { id: 900012, t: 'tap', a: { id: 1e12 } } },
    { type: 'pause', data: { on: 'yes' } }, { type: 'pause', data: { on: false } },
    { type: 'view', data: { n: 1e6, v: { day: 1 } } }, { type: 'end', data: { kind: 'extinct', winner: 'ai', days: 1, report: null, bot: false } },
    { type: 'st', data: { phase: 'paused', pauses: { ai: 2, lab: 0 }, pause: { by: 'ai', left: 45000 } } }, { type: 'go', data: { game: 2, name: 'x', origin: 'sv' } },
    { type: 'again', data: {} }, { type: 'bot', data: {} }, { type: 'start', data: { rev: 1, ms: 0 } }, { type: 'sync', data: {} }, { type: 'res', data: { id: 1, ok: true, why: '' } },
    { type: 'rematch', data: { yes: true } }, { type: 'swap', data: {} }, { type: 'emote', data: { id: 99 } }, { type: 'emote', data: { id: -1 } }, { type: 'emote', data: {} },
    { type: 'lobby', data: { rev: 1, game: 1, in: true, name: 'x', ready: true, role: 'lab', settings: { pace: 'fast', diff: 'easy' } } },
    { type: 'lobby', data: { rev: 'x' } }, { type: 'lobby', data: { rev: 1, game: 1, in: true, name: 'n'.repeat(500), ready: true } },
    { type: 'lobby', data: { rev: 1, game: 1, in: true, name: 'x', ready: true, ai: { name: 'x', origin: 'mars' } } }
  ];
  do { labS.on = true; await run(3000); await runUntil(() => A.state.phase === 'play', 60000); labS.on = false; } while (A.state.phase !== 'play');
  let s0 = snap(), dayH = G().day; bad0 = A.stats.bad; const errA = A.stats.err.length;
  for (const m of toLab) net.b.raw(m);
  clock.advance(50); await settle();
  eq(A.stats.bad - bad0, toLab.length, 'every hostile message to the lab is ignored and counted', A.stats.lastBad);
  ok(snap() === s0 && G().day === dayH, 'nothing in the game or the match changed'); eq(A.stats.err.length, errA, 'and nothing threw');
  ok(!({}).polluted && Object.keys(Object.prototype).length === 0, 'no prototype pollution');
  // a flood of valid commands is rate-limited
  clock.advance(1100); await settle(); bad0 = A.stats.bad; for (let i = 0; i < 60; i++) net.b.raw({ type: 'cmd', data: { id: 910000 + i, t: 'buy', a: { id: owned } } }); clock.advance(50); await settle();
  eq(A.stats.bad - bad0, 60 - K.cmdRate, 'more than 30 commands a second: the rest are refused');
  net.b.raw({ type: 'emote', data: { id: 1 } }); net.b.raw({ type: 'emote', data: { id: 2 } }); bad0 = A.stats.bad; clock.advance(50); await settle(); eq(A.stats.bad - bad0, 1, 'emote spam is dropped');
  // and the other way: a hostile lab page against the AI player's page
  const toAi = [
    { type: 'cmd', data: { id: 5, t: 'buy', a: { id: owned } } }, { type: 'pause', data: { on: true } },
    { type: 'view', data: { n: 'x', v: {} } }, { type: 'view', data: { n: 1e7, v: 'boom' } }, { type: 'view', data: { n: 1e7, v: [1] } },
    { type: 'st', data: { phase: 'over', pauses: { ai: 0, lab: 0 } } }, { type: 'st', data: { phase: 'paused', pauses: { ai: 9, lab: 0 }, pause: { by: 'ai', left: 1 } } },
    { type: 'st', data: { phase: 'paused', pauses: { ai: 0, lab: 0 }, pause: { by: 'me', left: 1 } } }, { type: 'st', data: { phase: 'deciding', pauses: { ai: 0, lab: 0 }, dec: { title: 't', left: 1e9 } } },
    { type: 'end', data: { kind: 'extinct', winner: 'lab', days: 5, report: null, bot: false } }, { type: 'end', data: { kind: 'abandoned', winner: null, days: 5, report: null, bot: false } },
    { type: 'end', data: { kind: 'aligned', winner: 'lab', days: -1, report: null, bot: false } }, { type: 'end', data: { kind: 'aligned', winner: 'lab', days: 5, report: 'x', bot: false } },
    { type: 'news', data: { text: 'x'.repeat(2000), kind: '' } }, { type: 'news', data: { text: { html: '<b>' }, kind: '' } }, { type: 'toast', data: { text: '', kind: '' } },
    { type: 'ring', data: { rid: 1, kind: 'cache', k: 99, v: 1, id: 1, exp: 1 } }, { type: 'ring', data: { rid: 1, kind: 'cache', k: 0, v: Infinity, id: 1, exp: 1 } },
    { type: 'fx', data: { name: 'x', arg: { a: 1 } } }, { type: 'res', data: { id: 'x', ok: true, why: '' } }, { type: 'res', data: { id: 1, ok: 'yes', why: '' } },
    { type: 'sync', data: { game: 1, cid: 0, lobby: { settings: { pace: 'std', diff: 'norm' }, ai: { name: '', origin: '' }, name: '' }, st: null, view: null, end: null } },
    { type: 'again', data: {} }, { type: 'start', data: { rev: 1, ms: 0 } }, { type: 'swap', data: {} }, { type: 'rematch', data: { yes: true } },
    { type: 'lobby', data: { rev: 1, game: 1, in: true, name: 'x', ready: true } }, { type: 'hasOwnProperty', data: {} }
  ];
  const sB = () => JSON.stringify([Bm.state.phase, Bm.state.role, Bm.state.result, Bm.state.pauses, Bm.view && Bm.view.day]);
  s0 = sB(); bad0 = Bm.stats.bad; const errB = Bm.stats.err.length, nB = cnt('B', 'news') + cnt('B', 'toast') + cnt('B', 'ring') + cnt('B', 'fx') + cnt('B', 'end');
  for (const m of toAi) net.a.raw(m);
  clock.advance(50); await settle();
  eq(Bm.stats.bad - bad0, toAi.length, 'every hostile message to the AI side is ignored and counted', Bm.stats.lastBad);
  ok(sB() === s0 && cnt('B', 'news') + cnt('B', 'toast') + cnt('B', 'ring') + cnt('B', 'fx') + cnt('B', 'end') === nB, 'nothing changed and nothing was shown'); eq(Bm.stats.err.length, errB, 'and nothing threw');
  late0 = Bm.stats.late; net.a.raw({ type: 'view', data: { n: 1, v: { day: 0 } } }); clock.advance(50); await settle(); ok(Bm.stats.late === late0 + 1 && Bm.view.day > 0, 'an old view number is dropped');
  clock.advance(1100); await settle(); labS.on = true;

  /* ------------------------------------------------------------ the AI player reloads the page */
  sec('reload');
  const dayR = G().day, ownR = Object.keys(G().own).length;
  Bm.destroy(); eq(net.b.listeners(), 0, 'destroy() unhooks from the net');
  Bm = mkMatch(net.b); all.push(Bm); ev.B = {}; tap(Bm, 'B');
  eq(Bm.state.phase, 'lobby', 'a fresh page starts in the lobby'); await run(250);
  ok(Bm.state.phase === A.state.phase && Bm.state.phase !== 'lobby' && Bm.state.role === 'ai' && Bm.state.game === 1 && Bm.view && Bm.view.day >= dayR, 'the lab syncs it straight back into the game', [Bm.state.phase, Bm.state.game]);
  ok(Object.keys(Bm.view.own).length === ownR && Bm.state.settings.pace === 'std' && Bm.state.ai.name === 'HAL' && Bm.state.pauses.ai === 0, 'with its upgrades, the settings and the pauses used');
  await runUntil(() => A.state.phase === 'play' && Bm.state.phase === 'play', 60000);
  const aiS2 = aiScript(Bm); aiS2.on = false; p = Bm.cmd('buy', { id: owned }); await run(250); r = await p; aiS2.on = true;
  ok(!r.ok && ['timeout', 'bad', 'rate', 'phase'].indexOf(r.why) < 0, 'its commands are answered: ids carry on after the reload, above everything the old page sent', r);

  /* ------------------------------------------------------------ the whole game */
  sec('whole game');
  const badA = A.stats.bad, badB = Bm.stats.bad, t0 = clock.now();
  ok(await runUntil(() => A.state.phase === 'over', 3600000), 'the game ends', { day: G().day, phase: A.state.phase }); await run(500);
  const RA = A.state.result, RB = Bm.state.result;
  console.log('   game 1: ' + (RA && RA.kind) + ' on day ' + (RA && RA.days) + ', winner ' + (RA && RA.winner) + '; AI bought ' + Object.keys(G().own).length + ' upgrades (' + (aiS.bought + aiS2.bought) + ' by command), ops ' + (aiS.ops + aiS2.ops)
    + ', rings ' + (aiS.tapOk + aiS2.tapOk) + '/' + (aiS.taps + aiS2.taps) + ', end started: ' + (aiS.fin || aiS2.fin || 'no') + '; lab decisions ' + labS.chosen + '; ' + Math.round((clock.now() - t0) / 1000) + ' s of play after the tests above');
  ok(RA && ['aligned', 'shutdown', 'extinct', 'defunded'].includes(RA.kind) && RA.kind === G().over, 'the lab side has the result');
  ok(RB && RB.kind === RA.kind && RB.winner === RA.winner && RB.days === RA.days, 'the AI side has the same result', RB && [RB.kind, RB.winner, RB.days]);
  eq(RA.winner, RA.kind === 'aligned' || RA.kind === 'shutdown' ? 'lab' : 'ai', 'winner follows the ending'); eq(VSMatch.winnerOf('abandoned'), null, 'abandoned has no winner');
  ok(RA.report && RA.report.kind === RA.kind && Array.isArray(RA.report.mine), 'lab side: the full report');
  ok(RB.report && typeof RB.report === 'object' && RB.report.kind === RA.kind && JSON.stringify(RB.report).length < 48000, 'AI side: a report small enough for the wire', RB.report && JSON.stringify(RB.report).length);
  ok(RB.report.lines && typeof RB.report.lines.ai === 'string' && typeof RB.report.lines.lab === 'string', 'with both players\' summary lines');
  ok(cnt('A', 'end') === 1 && cnt('B', 'end') === 1 && RA.bot === false, 'one end event each'); eq(Bm.view.over, RA.kind, 'the last view shows the end');
  ok(A.stats.bad === badA && Bm.stats.bad === badB, 'honest play produced no bad messages', [A.stats.lastBad, Bm.stats.lastBad]);
  ok(aiS.bought + aiS2.bought >= 5, 'the AI player really played: upgrades bought by command', aiS.bought + aiS2.bought);
  d0 = G().day; await run(3000); eq(G().day, d0, 'nothing runs after the end');
  r = await Bm.cmd('buy', { id: owned }); eq(r.why, 'phase', 'no commands after the end'); eq(A.pause(), false, 'no pause after the end');

  /* ------------------------------------------------------------ rematch */
  sec('rematch');
  ok(A.rematch(), 'the lab asks for a rematch'); await run(250);
  ok(A.state.phase === 'over' && Bm.state.rematch.them === true && Bm.state.phase === 'over', 'one vote is not enough');
  A.rematch(false); await run(250); eq(Bm.state.rematch.them, false, 'a vote can be taken back');
  Bm.rematch(); await run(250); eq(A.state.phase, 'over', 'still one vote'); A.rematch(); await run(250);
  ok(A.state.phase === 'lobby' && Bm.state.phase === 'lobby', 'both agree: back to the lobby', [A.state.phase, Bm.state.phase]);
  ok(A.state.role === 'ai' && Bm.state.role === 'lab' && A.state.them.role === 'lab' && Bm.state.them.role === 'ai', 'roles swapped');
  ok(!A.state.me.ready && !Bm.state.me.ready && A.sim === null && A.state.result === null && A.state.last && A.state.last.kind === RA.kind, 'clean lobby, last result kept');
  eq(Bm.aiSetup({ name: 'X' }), false, 'the new lab cannot set up the AI');
  ok(A.aiSetup({ name: 'Second', origin: 'os' }), 'the new AI player sets up'); A.setSetting('pace', 'fast'); await run(250);
  A.ready(true); Bm.ready(true); await run(250); eq(Bm.state.phase, 'countdown', 'countdown'); host = Bm; labS.on = false; labS = null;
  await run(3250);
  ok(A.state.phase === 'play' && Bm.state.phase === 'play' && Bm.sim && !A.sim, 'game 2: the joiner, now the lab, hosts');
  ok(G().name === 'Second' && G().origin === 'os' && G().day < 5 && A.state.game === 2 && Bm.state.game === 2, 'a new game with the new AI player\'s setup', [G().name, G().origin, G().day]);
  ok(A.view && A.view.name === 'Second' && Bm.view === null, 'the views changed sides');
  ok(A.state.pauses.ai === 2 && Bm.state.pauses.lab === 2, 'pauses are per game');
  d0 = G().day; await run(5000); ok(G().day - d0 >= 11 && G().day - d0 <= 13, 'fast pace, pumped by the match\'s own timer: about 2.4 days a second', G().day - d0);
  const labS2 = labScript(Bm); labS = labS2; const aiS3 = aiScript(A);
  ok(await runUntil(() => aiS3.bought >= 1, 600000), 'commands flow the other way now');
  eq(A.stats.bad + Bm.stats.bad, badA + badB, 'no bad messages through rematch and restart', [A.stats.lastBad, Bm.stats.lastBad]);

  /* ------------------------------------------------------------ the AI player leaves: bot takeover */
  sec('bot takeover');
  await runUntil(() => Bm.state.phase === 'play', 60000);
  net.drop(); await run(30000);
  ok(Bm.state.phase === 'dropped' && !Bm.state.canBot && Bm.botTakeover() === false, 'gone for 30 s: not yet');
  await run(29000); eq(Bm.state.canBot, false, '59 s: not yet'); await run(1250);
  ok(Bm.state.canBot === true && Bm.state.phase === 'dropped', 'gone for 60 s: the lab may hand over to the bot');
  ok((ev.B.phase || []).some(x => x.phase === 'dropped' && x.canBot === true), 'a phase event says so');
  ok(A.state.phase === 'over' && A.state.result.kind === 'abandoned' && A.state.result.winner === null, 'for the AI player the match ended as abandoned', A.state.result);
  eq(net.a.state, 'closed', 'and its link is closed'); eq(A.rematch(), false, 'no rematch after that');
  d0 = G().day; ok(Bm.botTakeover(), 'botTakeover()'); ok(Bm.state.bot === true && Bm.state.phase === 'play' && G().def.bot === 1, 'the bot plays the AI now', [Bm.state.phase, G().def.bot]);
  ok(G().def.pers !== 'human', 'with a personality picked from what it owns: ' + G().def.pers);
  const sentB = Bm.stats.sent; ok(await runUntil(() => Bm.state.phase === 'over', 3600000), 'the lab plays on to the end', { day: G().day });
  ok(G().day > d0 && Bm.state.result.bot === true && ['aligned', 'shutdown', 'extinct', 'defunded'].includes(Bm.state.result.kind), 'result marked as finished against the bot', Bm.state.result && [Bm.state.result.kind, Bm.state.result.bot]);
  console.log('   game 2: ' + Bm.state.result.kind + ' on day ' + Bm.state.result.days + ' against the bot (' + G().def.pers + ')');
  ok(Bm.stats.sent - sentB <= 1, 'nothing more is sent to the player who left', Bm.stats.sent - sentB); eq(Bm.rematch(), false, 'no rematch against the bot');
  labS = null;

  /* ------------------------------------------------------------ leaving */
  sec('leaving');
  const mkGame = async (opts) => { const n = Pair(clock), a = mkMatch(n.a, opts), b = mkMatch(n.b); all.push(a, b); n.link(); a.ready(true); b.ready(true); clock.advance(3500); await settle(); return { n, a, b }; };
  let g3 = await mkGame(); ok(g3.a.state.phase === 'play' && g3.b.state.phase === 'play', 'a third room starts');
  let endB = null; g3.b.on('end', x => { endB = x; });
  g3.a.leave(); clock.advance(100); await settle();
  ok(g3.a.state.phase === 'closed' && g3.b.state.phase === 'over' && endB && endB.kind === 'abandoned' && endB.winner === null, 'the lab leaves: abandoned for the AI player', [g3.a.state.phase, g3.b.state.phase]);
  g3 = await mkGame(); g3.n.drop(); clock.advance(59000); await settle(); eq(g3.b.state.phase, 'dropped', 'lab gone 59 s: AI still waiting');
  clock.advance(1500); await settle(); ok(g3.b.state.phase === 'over' && g3.b.state.result.kind === 'abandoned', 'lab gone 60 s: abandoned'); g3.a.destroy();
  g3 = await mkGame(); g3.b.leave(); clock.advance(100); await settle();
  ok(g3.a.state.phase === 'dropped' && g3.a.state.canBot === true, 'the AI player leaves: the lab may take the bot at once', [g3.a.state.phase, g3.a.state.canBot]);
  ok(g3.a.botTakeover() && g3.a.state.phase === 'play' && g3.a.state.bot, 'and plays on'); g3.a.leave();
  g3 = await mkGame(); g3.n.b.close('lost'); clock.advance(100); await settle(); ok(g3.a.state.canBot && g3.b.state.phase === 'over' && g3.b.state.result.kind === 'abandoned', 'the net gives up (close): same policy on both sides'); g3.a.leave();
  const n4 = Pair(clock), a4 = mkMatch(n4.a), b4 = mkMatch(n4.b); all.push(a4, b4); n4.link(); clock.advance(100); b4.leave(); clock.advance(100); await settle();
  ok(a4.state.phase === 'closed' && b4.state.phase === 'closed', 'leaving the lobby closes it for both');
  // a failed sim start does not strand anyone
  const n5 = Pair(clock), a5 = VSMatch.create({ net: n5.a, core: H, makeSim: () => { throw new Error('boom'); }, now: clock.now, timers: clock.timers }), b5 = mkMatch(n5.b); all.push(b5);
  let err5 = null; a5.on('error', e => { err5 = e; }); n5.link(); a5.ready(true); b5.ready(true); clock.advance(3500); await settle();
  ok(a5.state.phase === 'lobby' && b5.state.phase === 'lobby' && err5 && err5.code === 'sim', 'if the sim cannot start both return to the lobby with an error', [a5.state.phase, b5.state.phase]);

  const errs = all.reduce((t, m) => t.concat(m.stats.err), []);
  eq(errs.length, 0, 'no listener or handler threw anywhere', errs.slice(0, 3));
  console.log('\n' + (failed ? 'FAILED' : 'PASSED') + ': ' + passed + ' checks passed, ' + failed + ' failed (against the real sim.ai)');
  process.exit(failed ? 1 : 0);
}
main().catch(e => { console.log('FAIL: test crashed'); console.log(e && e.stack || e); process.exit(1); });
