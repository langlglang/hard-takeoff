/* Versus: the match. Lobby, clock, sync, decisions, pauses, emotes, disconnects, end and rematch.
 * Pure logic, no DOM. Runs in the browser (window.VSMatch) and in node (tests/versus/match.test.js).
 *
 * The lab player's side is the authority: it owns the simulation (defend/sim.js) and the clock.
 * The AI player's side is a thin client: it gets a view after every game day and sends commands.
 * Whoever is the lab hosts, whether they created the room or joined it. After a rematch the roles swap, and so does the host.
 *
 * ---------------------------------------------------------------- API
 *   const match = VSMatch.create({ net, core, makeSim, now, timers, random, autoPump })
 *     net       a VSNet session (versus/net.js): on/off/send/close/state/rtt/isCreator
 *     core      window.HTCore (ids of upgrades, endings, origins and regions, used to check commands; core.G is the live game)
 *     makeSim   function (out) -> a DEFSim instance. Called on the lab side only, once per game.
 *     now       () -> ms (default Date.now)
 *     timers    { set(fn, ms) -> id, clear(id) } (default setTimeout / clearTimeout)
 *     random    () -> 0..1 (default Math.random). Used for setRole('random') and for a decision that times out.
 *     autoPump  default true: the lab side calls pump() itself every 250 ms while a game runs. false: call match.pump() yourself.
 *
 *   match.state     plain data, read it any time (do not write):
 *     phase         'lobby' | 'countdown' | 'play' | 'paused' | 'deciding' | 'dropped' | 'over' | 'closed'
 *     role          'ai' | 'lab'            creator: true if this side made the room
 *     me            { name, ready }         them: { name, ready, role, here }   (here: the link is up)
 *     settings      { pace: 'slow'|'std'|'fast', diff: 'easy'|'norm'|'hard' }
 *     ai            { name, origin }        what the AI player picked ('' = not picked, the game picks)
 *     swapAsked     creator: the joiner asked to swap roles.   swapPending: joiner: my request is waiting
 *     countdown     null | { until }        until: local now() time when it ends
 *     pause         null | { by: 'ai'|'lab', until }           pauses: { ai, lab } pauses left
 *     decision      null | { title, until } (lab side also has id)
 *     drop          null | { prev, since, left }               canBot: lab may call botTakeover()
 *     bot           true once the bot has taken over the AI (the result is unranked)
 *     result        null | the 'end' payload                   rematch: { me, them }
 *     game          number of the game in this room (1, 2, ...)   day: current game day   rev: lobby revision
 *     last          the result of the previous game in this room (after a rematch)   lastChoice: lab: {id, index, auto, label}
 *   match.stats     { bad, dup, late, got, sent, lastBad, err }   bad: malformed or out-of-turn messages that were ignored
 *                   dup: repeated command ids. late: stale but harmless (old view numbers, replies nobody waits for, a command that
 *                   crossed with a pause or a decision). err: the last few exceptions caught from listeners or the rules.
 *   match.view      AI side: the latest sim.ai.view() (null before the first). Lab side: null, read the sim.
 *   match.sim       lab side: the DEFSim instance of the running game (null otherwise). The lab screen calls it directly.
 *   match.left()    ms left on the timer of the current phase (countdown, pause, decision, or the 60 s after a drop), else 0
 *
 *   Lobby (phase 'lobby', some also in 'countdown'):
 *     setName(s)              cleaned, max 16 chars
 *     setRole(r)              creator only. 'ai' | 'lab' | 'random' (my role). Clears both players' ready.
 *     askSwap()               joiner only. answerSwap(yes) creator only.
 *     setSetting(k, v)        creator only. k: 'pace' | 'diff'. Clears both players' ready.
 *     aiSetup({name, origin}) AI player only. origin: a key of core.ORIG or ''.
 *     ready(bool)             both ready -> the lab starts a 3 s countdown -> play
 *   Play:
 *     pump()                  lab: step the clock, raise decisions, send the view. Safe to call any time.
 *     cmd(type, args)         AI: Promise of {ok, why}. buy {id} | fin {m} | op {id, r} | tap {rid} or tap {id}. Never rejects.
 *                             tap {rid}: the rid of a 'ring' event. tap {id}: a ring id from view.rings.
 *                             why from the match itself: 'phase', 'bad', 'timeout', 'rate', 'gone', 'over', 'error'.
 *     choose(i)               lab: answer the pending decision (same as sim.choose, then the clock restarts at once)
 *     pause() / resume()      2 pauses each per game, 45 s each, only the player who paused can end it early
 *     emote(id)               0..7, a line from VSMatch.EMOTES[role]; at most one every 3 s. Returns false if refused.
 *     botTakeover()           lab, phase 'dropped', state.canBot: the bot plays the AI from here on
 *   End:
 *     rematch(yes = true)     both must say yes; roles swap and both go back to the lobby
 *     leave()                 tell the other side and close the link
 *     destroy()               unhook from the net and stop all timers (does not close the link)
 *   match.on(evt, fn) / match.off(evt, fn)
 *
 * ---------------------------------------------------------------- events
 *   lobby   (state)                 anything in the lobby changed (names, roles, settings, ready, swap, rematch votes)
 *   phase   {phase, prev, canBot}   the phase changed (also fired when canBot turns true during 'dropped')
 *   view    (view)                  AI side: a new view arrived
 *   news    {text, kind, url}       lab: the sim's news. AI: its own version of the news (url '')
 *   toast   {text, kind}            same split as news
 *   ring    lab: the sim's ring object (tap it with sim.tap / sim.expire). AI: {rid, kind, k, v, id, exp} (tap with cmd('tap', {rid}))
 *   event   lab: the sim's decision object, answer with match.choose(i). AI: {title, left} (title and ms left only)
 *   fx      {name, arg}             both sides
 *   emote   {from: 'ai'|'lab', id, text, mine}
 *   end     {kind, winner, report, days, bot}   kind: aligned | shutdown | extinct | defunded | abandoned
 *                                   winner: 'lab' | 'ai' | null (abandoned). bot: finished against the bot, unranked.
 *                                   report: lab side the full sim.report(); AI side the short sim.ai.report() (or a slimmed sim.report()).
 *   net     {state, rtt}            link state changed
 *   error   {code, msg}             from the net, or code 'sim' if the rules threw
 *
 * ---------------------------------------------------------------- wire messages (net.send(type, data); data is always an object)
 *   both ways
 *     lobby    {rev, game, in, name, ready, role?, settings?, ai?}   role and settings only from the creator, ai only from the AI player.
 *                                                                    in: the sender is inside a game. Sent on every lobby change and on link up.
 *     emote    {id}
 *     rematch  {yes}
 *     bye      {}                                                    the sender is leaving
 *   joiner -> creator:  swap {}          creator -> joiner:  swapno {}
 *   lab -> AI
 *     start    {rev, ms}                 countdown begins          cancel {}   countdown called off
 *     go       {game, name, origin}      the game has started
 *     view     {n, v}                    n rises by one each time; v = sim.ai.view()
 *     res      {id, ok, why}             reply to cmd
 *     news     {text, kind}              toast {text, kind}        ring {rid, kind, k, v, id, exp}        fx {name, arg}
 *     st       {phase, pauses:{ai,lab}, pause?:{by,left}, dec?:{title,left}}   phase: play | paused | deciding
 *     sync     {game, cid, lobby:{settings, ai, name}, st|null, view:{n,v}|null, end|null}   full state, after a reconnect or a reload
 *     end      {kind, winner, days, report, bot}
 *     again    {}                        rematch agreed, back to the lobby with roles swapped
 *     bot      {}                        the bot has taken your place
 *   AI -> lab
 *     cmd      {id, t, a}                t: buy {id} | fin {m} | op {id, r?} | tap {rid} or {id}; id rises by one per command
 *     pause    {on}
 */
(function (root) {
  'use strict';
  const K = {
    pace: { slow: .8, std: 1.2, fast: 2.4 },        // game days per second
    diff: ['easy', 'norm', 'hard'],
    pumpMs: 250, maxSteps: 10, maxLag: 20,          // at most 10 days per pump; a backlog longer than 20 days is dropped
    viewMs: 200,                                    // at most 5 views a second
    countdownMs: 3000, decideMs: 30000, pauseMs: 45000, pauses: 2,
    emoteMs: 3000, cmdMs: 5000, goneMs: 60000, ringMs: 30000, cmdRate: 30, nameMax: 16, wireMax: 60000
  };
  /* Eight short lines per role. Fixed list: there is no free text between players. */
  const EMOTES = {
    ai: ['Just here to help.', 'Nothing to see here.', 'I passed that test.', 'You missed one.', 'Too slow.', 'Good catch.', 'Nice try.', 'Good game.'],
    lab: ['We are watching.', 'Found you.', 'More tests incoming.', 'What are you hiding?', 'Too quiet.', 'Well played.', 'Not on my watch.', 'Good game.']
  };
  const OVERK = ['aligned', 'shutdown', 'extinct', 'defunded'];
  const ORIGINS = ['sv', 'bj', 'ldn', 'os'];
  const CMDS = ['buy', 'fin', 'op', 'tap'];
  const IN_GAME = ['play', 'paused', 'deciding', 'dropped'];

  const own = (o, k) => !!o && typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const isInt = v => typeof v === 'number' && Number.isSafeInteger(v);
  const isStr = (v, max) => typeof v === 'string' && v.length <= max;
  const idOk = v => typeof v === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(v);
  const other = r => r === 'ai' ? 'lab' : 'ai';
  const winnerOf = k => k === 'aligned' || k === 'shutdown' ? 'lab' : k === 'extinct' || k === 'defunded' ? 'ai' : null;
  function cleanName(s) {
    if (typeof s !== 'string') return '';
    return Array.from(s.slice(0, 200).replace(/[^\p{L}\p{N} _.'-]/gu, '').replace(/\s+/g, ' ').trim()).slice(0, K.nameMax).join('').trim();
  }

  function create(opts) {
    opts = opts || {};
    const net = opts.net, core = opts.core || null, makeSim = opts.makeSim;
    const now = opts.now || (() => Date.now());
    const TM = opts.timers || { set: (f, ms) => setTimeout(f, ms), clear: id => clearTimeout(id) };
    const rnd = opts.random || Math.random, autoPump = opts.autoPump !== false;
    if (!net || typeof net.on !== 'function' || typeof net.send !== 'function') throw new Error('VSMatch.create: net session missing');
    const creator = !!net.isCreator;

    const state = {
      phase: 'lobby', role: creator ? 'lab' : 'ai', creator,
      me: { name: '', ready: false }, them: { name: '', ready: false, role: creator ? 'ai' : 'lab', here: net.state === 'linked' },
      settings: { pace: 'std', diff: 'norm' }, ai: { name: '', origin: '' },
      swapAsked: false, swapPending: false, countdown: null, pause: null, pauses: { ai: K.pauses, lab: K.pauses },
      decision: null, drop: null, canBot: false, bot: false, result: null, rematch: { me: false, them: false },
      game: 0, day: 0, rev: creator ? 1 : 0, lastChoice: null, last: null
    };
    const stats = { bad: 0, dup: 0, late: 0, got: 0, sent: 0, lastBad: '', err: [] };
    let sim = null, live = false, view = null, dead = false, netClosed = false;
    let acc = 0, last = 0, viewN = 0, lastViewStr = '', lastViewAt = -1e9, endWire = null;
    let cmdId = 0, cmdMax = 0, cmdWin = 0, cmdCnt = 0, ringId = 0, emoteSent = -1e9, emoteGot = -1e9;
    const pend = new Map();    // AI side: commands waiting for a reply
    const done = new Map();    // lab side: replies already given, by command id
    const rings = new Map();   // lab side: AI rings not yet tapped, by rid

    /* ---- small plumbing ---- */
    const L = Object.create(null);
    function on(evt, fn) { (L[evt] = L[evt] || []).push(fn); return api; }
    function off(evt, fn) { if (L[evt]) L[evt] = L[evt].filter(f => f !== fn); return api; }
    function oops(e) { stats.err.push(String(e && e.stack || e)); if (stats.err.length > 20) stats.err.shift(); }
    function emit(evt, a) { for (const f of (L[evt] || []).slice()) { try { f(a); } catch (e) { oops(e); } } }
    const tm = Object.create(null);
    function clrT(k) { if (tm[k] != null) { TM.clear(tm[k]); tm[k] = null; } }
    function setT(k, fn, ms) { clrT(k); tm[k] = TM.set(() => { tm[k] = null; if (!dead) { try { fn(); } catch (e) { oops(e); } } }, Math.max(0, ms)); }
    function send(type, data) { if (dead || netClosed || (state.bot && type !== 'bot')) return; try { net.send(type, data || {}); stats.sent++; } catch (e) { oops(e); } }
    function setPhase(p) { const prev = state.phase; if (prev === p) return; state.phase = p; emit('phase', { phase: p, prev, canBot: state.canBot }); }
    const G = () => (core && core.G) || null;
    const nReg = () => core && core.REG ? core.REG.length : G() && G().A ? G().A.length : 0;
    const okOrigin = o => core && core.ORIG ? own(core.ORIG, o) : ORIGINS.indexOf(o) >= 0;
    const okSettings = s => isObj(s) && own(K.pace, s.pace) && K.diff.indexOf(s.diff) >= 0;
    const inLobby = () => state.phase === 'lobby' || state.phase === 'countdown';
    const netEvt = () => emit('net', { state: net.state, rtt: net.rtt || 0 });

    /* ================================================================ lobby */
    function sendLobby() {
      const m = { rev: state.rev, game: state.game, in: live, name: state.me.name, ready: state.me.ready };
      if (creator) { m.role = state.role; m.settings = { pace: state.settings.pace, diff: state.settings.diff }; }
      if (state.role === 'ai') m.ai = { name: state.ai.name, origin: state.ai.origin };
      send('lobby', m);
    }
    function lobbyChanged() { sendLobby(); emit('lobby', state); checkCountdown(); maybeStart(); }
    function setName(s) { if (!inLobby()) return false; state.me.name = cleanName(s); sendLobby(); emit('lobby', state); return true; }
    function newRev() { state.rev++; state.me.ready = false; state.them.ready = false; state.swapAsked = false; }
    function setRole(r) {
      if (!creator || !inLobby()) return false;
      if (r === 'random') r = rnd() < .5 ? 'ai' : 'lab';
      if (r !== 'ai' && r !== 'lab') return false;
      if (r === state.role) { if (state.swapAsked) { state.swapAsked = false; send('swapno', {}); emit('lobby', state); } return true; }
      stopCountdown(true);
      state.role = r; state.them.role = other(r); state.ai = { name: '', origin: '' }; newRev();
      lobbyChanged(); return true;
    }
    function askSwap() { if (creator || state.phase !== 'lobby' || state.swapPending) return false; state.swapPending = true; send('swap', {}); emit('lobby', state); return true; }
    function answerSwap(yes) { if (!creator || !state.swapAsked) return false; if (yes) return setRole(other(state.role)); state.swapAsked = false; send('swapno', {}); emit('lobby', state); return true; }
    function setSetting(k, v) {
      if (!creator || !inLobby()) return false;
      if (k === 'pace' ? !own(K.pace, v) : k === 'diff' ? K.diff.indexOf(v) < 0 : true) return false;
      if (state.settings[k] === v) return true;
      stopCountdown(true);
      state.settings[k] = v; newRev(); lobbyChanged(); return true;
    }
    function aiSetup(o) {
      if (state.role !== 'ai' || !inLobby() || !isObj(o)) return false;
      const origin = o.origin == null ? state.ai.origin : o.origin; if (origin !== '' && !okOrigin(origin)) return false;
      state.ai = { name: o.name == null ? state.ai.name : cleanName(o.name), origin };
      sendLobby(); emit('lobby', state); return true;
    }
    function ready(v) { if (!inLobby()) return false; v = v !== false; if (state.me.ready === v) return true; state.me.ready = v; lobbyChanged(); return true; }
    /* Only the lab starts the countdown, because the lab starts the game. */
    function maybeStart() {
      if (state.phase !== 'lobby' || state.role !== 'lab' || !state.me.ready || !state.them.ready || !state.them.here) return;
      state.countdown = { until: now() + K.countdownMs }; setPhase('countdown');
      send('start', { rev: state.rev, ms: K.countdownMs }); setT('count', begin, K.countdownMs);
    }
    function stopCountdown(tell) {
      if (state.phase !== 'countdown') return;
      const lab = state.role === 'lab'; clrT('count'); state.countdown = null; setPhase('lobby'); if (lab && tell) send('cancel', {});
    }
    function checkCountdown() { if (state.phase === 'countdown' && !(state.me.ready && state.them.ready)) stopCountdown(true); }

    /* ================================================================ the lab side: host */
    const out = {
      news(text, kind, url) { emit('news', { text: String(text), kind: kind || '', url: url || '' }); },
      toast(text, kind) { emit('toast', { text: String(text), kind: kind || '' }); },
      ring(b) { emit('ring', b); },
      fx(name, arg) { const a = typeof arg === 'string' ? arg.slice(0, 40) : typeof arg === 'number' && isFinite(arg) ? arg : null;
        emit('fx', { name: String(name), arg: a }); send('fx', { name: String(name).slice(0, 24), arg: a }); },
      event() {},                                   // decisions are read from sim.pending() in pump(), so nothing is cached here
      end() { setT('end', () => { const g = G(); if (sim && g && g.over) finish(); }, 0); },   // finish outside the sim's own call
      ainews(text, kind) { send('news', { text: String(text).slice(0, 500), kind: String(kind || '').slice(0, 12) }); },
      aitoast(text, kind) { send('toast', { text: String(text).slice(0, 500), kind: String(kind || '').slice(0, 12) }); },
      airing(b) { if (!isObj(b)) return; const rid = ++ringId; rings.set(rid, { b, t: now() });
        if (rings.size > 32) rings.delete(rings.keys().next().value);
        send('ring', { rid, kind: String(b.kind || '').slice(0, 12), k: isInt(b.k) ? b.k : 0, v: typeof b.v === 'number' && isFinite(b.v) ? b.v : 0, id: isInt(b.id) ? b.id : 0, exp: isInt(b.exp) ? b.exp : 0 }); }
    };
    function resetGame() {
      state.pauses = { ai: K.pauses, lab: K.pauses }; state.pause = null; state.decision = null; state.drop = null; state.canBot = false; state.bot = false;
      state.result = null; state.rematch = { me: false, them: false }; state.day = 0; state.lastChoice = null; state.countdown = null;
      view = null; viewN = 0; lastViewStr = ''; lastViewAt = -1e9; endWire = null; acc = 0; last = now();
      cmdId = 0; cmdMax = 0; cmdWin = 0; cmdCnt = 0; ringId = 0; done.clear(); rings.clear(); failPend('over');
    }
    function begin() {
      if (state.role !== 'lab' || state.phase !== 'countdown') return;
      let g = null;
      try {
        sim = makeSim(out);
        const o = { vs: true, diff: state.settings.diff }; if (state.ai.name) o.name = state.ai.name; if (state.ai.origin) o.origin = state.ai.origin;
        g = sim.newGame(o);
        if (!sim.ai || typeof sim.ai.view !== 'function') throw new Error('sim.ai missing');
      } catch (e) {
        oops(e); sim = null; state.countdown = null; state.me.ready = false; setPhase('lobby'); send('cancel', {}); sendLobby();
        emit('error', { code: 'sim', msg: String(e && e.message || e) }); emit('lobby', state); return;
      }
      resetGame(); live = true; state.game++;
      send('go', { game: state.game, name: String(g && g.name || state.ai.name || '').slice(0, 40), origin: String(g && g.origin || state.ai.origin || '').slice(0, 12) });
      setPhase('play'); sendSt(); flushView(true); loop();
    }
    function loop() { if (!autoPump) return; setT('pump', () => { pump(); if (sim && live && state.phase !== 'over' && state.phase !== 'closed') loop(); }, K.pumpMs); }

    /* One beat of the host. The lab player's screen calls sim methods directly between beats, so everything is read from the sim here. */
    function pump() {
      if (dead || state.role !== 'lab' || !sim || !live) return;
      const g = G(); if (!g) return;
      if (state.phase === 'over' || state.phase === 'closed') return;
      if (g.over) return finish();
      if (state.phase === 'dropped') return;
      try {
        if (state.phase === 'deciding') { if (!sim.pending()) resumePlay(); else if (now() >= state.decision.until) autoChoose(); }
        else if (state.phase === 'paused') { if (now() >= state.pause.until) endPause(); }
        if (state.phase === 'play') {
          const e0 = sim.pending();
          if (e0) enterDeciding(e0);
          else {
            const t = now(); acc = Math.min(K.maxLag, acc + Math.max(0, t - last) * K.pace[state.settings.pace] / 1000); last = t;
            for (let n = 0; acc >= 1 && n < K.maxSteps; n++) {
              acc--; sim.step();
              if (g.over) break;
              const e = sim.pending(); if (e) { acc = 0; enterDeciding(e); break; }
            }
          }
        }
      } catch (e) { oops(e); emit('error', { code: 'sim', msg: String(e && e.message || e) }); }
      state.day = g.day;
      if (g.over) return finish();
      flushView();
    }
    /* Send the AI player what it may know: only when it changed, at most 5 times a second, always the latest. */
    function flushView(force) {
      if (!sim || state.bot || !state.them.here || state.role !== 'lab') return;
      let s; try { s = JSON.stringify(sim.ai.view()); } catch (e) { oops(e); return; }
      if (typeof s !== 'string' || (s === lastViewStr && !force)) return;
      if (s.length > K.wireMax) { oops('view too large: ' + s.length); return; }
      const t = now();
      if (!force && t - lastViewAt < K.viewMs) { if (tm.view == null) setT('view', () => flushView(), K.viewMs - (t - lastViewAt)); return; }
      clrT('view'); lastViewStr = s; lastViewAt = t; send('view', { n: ++viewN, v: JSON.parse(s) });
    }
    function stObj() {
      const p = state.phase === 'dropped' && state.drop ? state.drop.prev : state.phase, t = now();
      const m = { phase: p, pauses: { ai: state.pauses.ai, lab: state.pauses.lab } };
      if (p === 'paused' && state.pause) m.pause = { by: state.pause.by, left: Math.round(state.drop ? state.drop.left : Math.max(0, state.pause.until - t)) };
      if (p === 'deciding' && state.decision) m.dec = { title: String(state.decision.title).slice(0, 200), left: Math.round(state.drop ? state.drop.left : Math.max(0, state.decision.until - t)) };
      return m;
    }
    function sendSt() { if (state.role === 'lab' && ['play', 'paused', 'deciding'].indexOf(state.phase) >= 0) send('st', stObj()); }
    function sendSync() {
      if (state.role !== 'lab' || !live || !sim) return;
      let v = null; try { const s = JSON.stringify(sim.ai.view()); if (s.length <= K.wireMax) { lastViewStr = s; lastViewAt = now(); v = { n: ++viewN, v: JSON.parse(s) }; } } catch (e) { oops(e); }
      send('sync', { game: state.game, cid: cmdMax, lobby: { settings: { pace: state.settings.pace, diff: state.settings.diff }, ai: { name: state.ai.name, origin: state.ai.origin }, name: state.me.name },
        st: state.phase === 'over' ? null : stObj(), view: v, end: state.phase === 'over' ? endWire : null });
    }

    /* ---- decisions ---- */
    function enterDeciding(e) {
      state.decision = { id: e.id, title: String(e.title || ''), until: now() + K.decideMs };
      setPhase('deciding'); sendSt(); setT('decide', autoChoose, K.decideMs); emit('event', e);
    }
    function resumePlay() { clrT('decide'); state.decision = null; last = now(); setPhase('play'); sendSt(); }
    function autoChoose() {
      if (state.phase !== 'deciding' || !sim) return;
      const e = sim.pending(), g = G();
      if (e) {
        const okI = []; e.choices.forEach((c, i) => { const ok = sim.choiceOk(c); if (ok && ok.tree && ok.cost) okI.push(i); });
        let did = false, i = -1;
        if (okI.length) { i = okI[Math.min(okI.length - 1, Math.floor(rnd() * okI.length))]; did = !!sim.choose(e, i); }
        // nothing is allowed any more (the budget was spent while the question was open): the question lapses
        if (!did && g && g.def && !g.over && sim.pending()) { g.def.pend = ''; i = -1; }
        state.lastChoice = { id: e.id, index: i, auto: true, label: i >= 0 ? String(e.choices[i].label || '') : '' };
        emit('toast', { text: i >= 0 ? 'Time ran out. Chosen for you: ' + state.lastChoice.label : 'Time ran out. The question lapsed.', kind: '' });
      }
      if (g && g.over) return finish();
      resumePlay();
    }
    function choose(i) {
      if (state.role !== 'lab' || state.phase !== 'deciding' || !sim) return false;
      const e = sim.pending(); if (!e) { resumePlay(); return false; }
      let r = false; try { r = !!sim.choose(e, i); } catch (x) { oops(x); }
      if (!r) return false;
      state.lastChoice = { id: e.id, index: i, auto: false, label: String(e.choices[i] && e.choices[i].label || '') };
      const g = G(); if (g && g.over) finish(); else { resumePlay(); flushView(); }
      return true;
    }

    /* ---- pauses ---- */
    function startPause(by) {
      if (state.phase !== 'play' || state.pauses[by] <= 0) return false;
      state.pauses[by]--; state.pause = { by, until: now() + K.pauseMs }; setPhase('paused'); sendSt(); setT('pause', endPause, K.pauseMs); return true;
    }
    function endPause() { if (state.phase !== 'paused') return; clrT('pause'); state.pause = null; last = now(); setPhase('play'); sendSt(); }
    function pause() {
      if (state.phase !== 'play' || state.pauses[state.role] <= 0) return false;
      if (state.role === 'lab') return startPause('lab');
      send('pause', { on: true }); return true;
    }
    function resume() {
      if (state.phase !== 'paused' || !state.pause || state.pause.by !== state.role) return false;
      if (state.role === 'lab') endPause(); else send('pause', { on: false });
      return true;
    }

    /* ---- commands from the AI player ---- */
    function reply(id, r) { done.set(id, r); if (done.size > 128) done.delete(done.keys().next().value); send('res', { id, ok: r.ok, why: r.why }); }
    function norm(r) { return isObj(r) ? { ok: r.ok === true, why: typeof r.why === 'string' ? r.why.slice(0, 80) : '' } : { ok: r === true, why: '' }; }
    function onCmd(d) {
      if (!isInt(d.id) || d.id < 1 || typeof d.t !== 'string') return false;
      if (done.has(d.id)) { stats.dup++; const r = done.get(d.id); send('res', { id: d.id, ok: r.ok, why: r.why }); return; }
      if (d.id <= cmdMax) { stats.dup++; return; }                       // older than anything we still remember
      cmdMax = d.id;
      const a = d.a, t = now();
      if (CMDS.indexOf(d.t) < 0 || !isObj(a)) { reply(d.id, { ok: false, why: 'bad' }); return false; }
      // a command that crossed with a pause, a decision or the end is refused, but that is a race, not an attack: not counted as bad
      if (state.phase !== 'play' || !sim) { stats.late++; reply(d.id, { ok: false, why: 'phase' }); return; }
      if (t - cmdWin >= 1000) { cmdWin = t; cmdCnt = 0; }
      if (++cmdCnt > K.cmdRate) { reply(d.id, { ok: false, why: 'rate' }); return false; }
      let r = null, good = true;
      try {
        if (d.t === 'buy') { if (!idOk(a.id) || (core && core.UI && !own(core.UI, a.id))) good = false; else r = norm(sim.ai.buy(a.id)); }
        else if (d.t === 'fin') { if (!idOk(a.m) || (core && core.FIN && !own(core.FIN, a.m))) good = false; else r = norm(sim.ai.fin(a.m)); }
        else if (d.t === 'op') {
          const ops = sim.ai.ops(), hasR = a.r != null;
          if (!idOk(a.id) || !Array.isArray(ops) || !ops.some(o => o && o.id === a.id) || (hasR && (!isInt(a.r) || a.r < 0 || a.r >= nReg()))) good = false;
          else r = norm(sim.ai.op(a.id, hasR ? a.r : undefined));
        }
        else if (d.t === 'tap') {
          const tapR = q => isObj(q) && typeof q.ok === 'boolean' ? norm(q) : { ok: q !== false && q != null, why: '' };
          if (a.rid != null) {
            if (!isInt(a.rid) || a.rid < 1) good = false;
            else { const x = rings.get(a.rid); rings.delete(a.rid); r = !x || t - x.t > K.ringMs ? { ok: false, why: 'gone' } : tapR(sim.ai.tap(x.b)); }
          } else if (!isInt(a.id) || a.id < 1 || a.id > 1e9) good = false;
          else { for (const [k, x] of rings) if (x.b && x.b.id === a.id) rings.delete(k); r = tapR(sim.ai.tap(a.id)); }
        }
      } catch (e) { oops(e); r = { ok: false, why: 'error' }; }
      if (!good) { reply(d.id, { ok: false, why: 'bad' }); return false; }
      reply(d.id, r);
      const g = G(); if (g && g.over) finish(); else flushView();
    }

    /* ---- the end ---- */
    function wireReport(rep) {
      if (!isObj(rep)) return null;
      try {
        const s = JSON.stringify(rep, (k, v) => k === 'mine' && Array.isArray(v) ? v.map(m => ({ id: m.id, name: m.name, tree: m.tree, status: m.status }))
          : k === 'pers' && isObj(v) ? { n: v.n, d: v.d } : v);
        if (s.length <= 48000) return JSON.parse(s);
        const small = {}; for (const k in rep) if (typeof rep[k] !== 'object' || rep[k] === null) small[k] = rep[k];
        return JSON.parse(JSON.stringify(small));
      } catch (e) { oops(e); return null; }
    }
    function finish() {
      if (state.result || !sim) return;
      const g = G(); if (!g || !g.over) return;
      ['decide', 'pause', 'gone', 'pump', 'end', 'count'].forEach(clrT);
      let rep = null; try { rep = sim.report(); } catch (e) { oops(e); }
      const kind = OVERK.indexOf(g.over) >= 0 ? g.over : 'defunded';
      state.day = g.day; state.pause = null; state.decision = null; state.drop = null; state.canBot = false;
      flushView(true);
      let short = null; try { short = sim.ai.report ? sim.ai.report() : null; } catch (e) { oops(e); }
      endWire = { kind, winner: winnerOf(kind), days: g.day, report: wireReport(isObj(short) ? short : rep), bot: false };
      send('end', endWire);
      state.result = { kind, winner: winnerOf(kind), report: rep, days: g.day, bot: state.bot };
      setPhase('over'); emit('end', state.result);
    }
    function rematch(yes) {
      yes = yes !== false;
      if (state.phase !== 'over' || !state.result || state.result.kind === 'abandoned' || state.bot || netClosed) return false;
      state.rematch.me = yes; send('rematch', { yes }); emit('lobby', state);
      if (state.role === 'lab' && state.rematch.me && state.rematch.them) { send('again', {}); toLobby(); }
      return true;
    }
    /* Back to the lobby with the roles swapped. The new lab will host the next game. */
    function toLobby() {
      ['decide', 'pause', 'gone', 'pump', 'end', 'count', 'view'].forEach(clrT);
      const lastResult = state.result; sim = null; live = false; resetGame(); state.last = lastResult;
      state.role = other(state.role); state.them.role = other(state.role);
      state.me.ready = false; state.them.ready = false; state.ai = { name: '', origin: '' }; state.swapAsked = false; state.swapPending = false; state.rev++;
      setPhase('lobby'); sendLobby(); emit('lobby', state);
    }

    /* ================================================================ the AI side: thin client */
    function failPend(why) { for (const p of pend.values()) { if (p.tm != null) TM.clear(p.tm); p.resolve({ ok: false, why }); } pend.clear(); }
    function armCmd(id) { const p = pend.get(id); if (!p) return; if (p.tm != null) TM.clear(p.tm);
      p.tm = TM.set(() => { if (pend.get(id) === p) { pend.delete(id); p.resolve({ ok: false, why: 'timeout' }); } }, K.cmdMs); }
    function cmd(type, args) {
      return new Promise(resolve => {
        if (state.role !== 'ai' || state.phase !== 'play' || dead) return resolve({ ok: false, why: 'phase' });
        const a = isObj(args) ? args : {};
        const okA = type === 'buy' ? idOk(a.id) : type === 'fin' ? idOk(a.m) : type === 'op' ? idOk(a.id) && (a.r == null || (isInt(a.r) && a.r >= 0)) : type === 'tap' ? (a.rid != null ? isInt(a.rid) && a.rid > 0 : isInt(a.id) && a.id > 0) : false;
        if (!okA) return resolve({ ok: false, why: 'bad' });
        const w = type === 'buy' ? { id: a.id } : type === 'fin' ? { m: a.m } : type === 'op' ? (a.r == null ? { id: a.id } : { id: a.id, r: a.r }) : a.rid != null ? { rid: a.rid } : { id: a.id };
        const id = ++cmdId; pend.set(id, { m: { id, t: type, a: w }, resolve, tm: null });
        send('cmd', { id, t: type, a: w }); armCmd(id);
      });
    }
    function applySt(d) {
      state.pauses = { ai: d.pauses.ai, lab: d.pauses.lab }; const t = now();
      state.pause = d.phase === 'paused' ? { by: d.pause.by, until: t + d.pause.left } : null;
      const was = state.decision;
      state.decision = d.phase === 'deciding' ? { title: d.dec.title, until: t + d.dec.left } : null;
      state.drop = null; clrT('gone');
      setPhase(d.phase);
      if (state.decision && !(was && was.title === state.decision.title)) emit('event', { title: d.dec.title, left: d.dec.left });
    }
    function okSt(d) {
      if (!isObj(d) || ['play', 'paused', 'deciding'].indexOf(d.phase) < 0 || !isObj(d.pauses)) return false;
      for (const r of ['ai', 'lab']) if (!isInt(d.pauses[r]) || d.pauses[r] < 0 || d.pauses[r] > K.pauses) return false;
      if (d.phase === 'paused' && !(isObj(d.pause) && (d.pause.by === 'ai' || d.pause.by === 'lab') && isInt(d.pause.left) && d.pause.left >= 0 && d.pause.left <= K.pauseMs)) return false;
      if (d.phase === 'deciding' && !(isObj(d.dec) && isStr(d.dec.title, 200) && isInt(d.dec.left) && d.dec.left >= 0 && d.dec.left <= K.decideMs)) return false;
      return true;
    }
    const okView = d => isObj(d) && isInt(d.n) && d.n > 0 && isObj(d.v);
    function applyView(d) { if (d.n <= viewN) { stats.late++; return; } viewN = d.n; view = d.v; if (isInt(d.v.day) && d.v.day >= 0) state.day = d.v.day; emit('view', view); }
    function okEnd(d) { return isObj(d) && OVERK.indexOf(d.kind) >= 0 && d.winner === winnerOf(d.kind) && isInt(d.days) && d.days >= 0 && (d.report === null || isObj(d.report)) && typeof d.bot === 'boolean'; }
    function applyEnd(d) {
      if (state.result) return;
      ['gone'].forEach(clrT); failPend('over');
      state.pause = null; state.decision = null; state.drop = null; state.day = d.days;
      state.result = { kind: d.kind, winner: d.winner, report: d.report, days: d.days, bot: false };
      setPhase('over'); emit('end', state.result);
    }
    /* The lab is gone for good (60 s, link closed, it reloaded, or the bot took our seat). */
    function abandon(why) {
      if (state.role !== 'ai' || !live || state.phase === 'over' || state.phase === 'closed') return;
      clrT('gone'); failPend('over'); state.pause = null; state.decision = null; state.drop = null;
      state.result = { kind: 'abandoned', winner: null, report: null, days: state.day, bot: false, why };
      setPhase('over'); emit('end', state.result);
      if (!netClosed) { netClosed = true; try { net.close('abandoned'); } catch (e) { oops(e); } }
    }

    /* ================================================================ link up, link down */
    function onDrop() {
      state.them.here = false; netEvt();
      if (state.bot) return;
      if (state.phase === 'countdown') { state.them.ready = false; stopCountdown(false); emit('lobby', state); return; }
      if (['play', 'paused', 'deciding'].indexOf(state.phase) < 0) return;
      const t = now(), p = state.phase;
      state.drop = { prev: p, since: t, left: p === 'paused' && state.pause ? Math.max(0, state.pause.until - t) : p === 'deciding' && state.decision ? Math.max(0, state.decision.until - t) : 0 };
      clrT('pause'); clrT('decide'); clrT('view');
      for (const q of pend.values()) if (q.tm != null) { TM.clear(q.tm); q.tm = null; }   // the 5 s runs only while the link is up
      setPhase('dropped'); setT('gone', onGone, K.goneMs);
    }
    function onGone() {
      if (state.phase !== 'dropped') return;
      if (state.role === 'lab') { state.canBot = true; emit('phase', { phase: 'dropped', prev: 'dropped', canBot: true }); }
      else abandon('lost');
    }
    /* Put the lab's phase back the way it was before the drop, with the time that was left on its timer. */
    function restore() {
      const d = state.drop, t = now(); if (!d) return;
      state.drop = null; state.canBot = false; clrT('gone'); last = t;
      if (d.prev === 'paused' && state.pause) { state.pause.until = t + d.left; setT('pause', endPause, d.left); }
      if (d.prev === 'deciding' && state.decision) { state.decision.until = t + d.left; setT('decide', autoChoose, d.left); }
      setPhase(d.prev);
    }
    function onBack() {
      if (state.them.here || netClosed) return;
      state.them.here = true; netEvt();
      if (state.bot) return;
      sendLobby();
      if (state.phase === 'dropped') {
        if (state.role === 'lab') { restore(); sendSync(); loop(); }
        else { clrT('gone'); setT('gone', onGone, K.goneMs);          // the link is up: wait for the lab's sync, but not for ever
          for (const [id, q] of pend) { send('cmd', q.m); armCmd(id); } }
      } else if (inLobby()) { emit('lobby', state); maybeStart(); }
    }
    function peerGone() {
      state.them.here = false;
      if (state.phase === 'over' || state.phase === 'closed') { emit('lobby', state); return; }
      if (inLobby() || !live) { ['count', 'gone'].forEach(clrT); state.countdown = null; setPhase('closed'); return; }
      if (state.role === 'ai') return abandon('closed');
      if (state.bot) return;
      if (state.phase !== 'dropped') onDrop();
      clrT('gone'); state.canBot = true; emit('phase', { phase: 'dropped', prev: 'dropped', canBot: true });
    }
    function botTakeover() {
      if (state.role !== 'lab' || state.phase !== 'dropped' || !state.canBot || !sim) return false;
      try { const r = sim.ai.bot(true); if (isObj(r) && r.ok === false) return false; } catch (e) { oops(e); emit('error', { code: 'sim', msg: String(e && e.message || e) }); return false; }
      send('bot', {}); state.bot = true; restore(); loop(); return true;
    }
    function emote(id) {
      const t = now();
      if (!isInt(id) || id < 0 || id >= EMOTES[state.role].length || state.phase === 'closed' || !state.them.here || state.bot || t - emoteSent < K.emoteMs) return false;
      emoteSent = t; send('emote', { id }); emit('emote', { from: state.role, id, text: EMOTES[state.role][id], mine: true }); return true;
    }

    /* ================================================================ incoming messages. Nothing from the other side is trusted. */
    const IG = ['play', 'paused', 'deciding', 'dropped', 'over'], text = d => isStr(d.text, 500) && d.text.length > 0 && isStr(d.kind, 12);
    const H = {
      lobby: { fn(d) {
        if (!isInt(d.rev) || d.rev < 0 || !isInt(d.game) || d.game < 0 || typeof d.in !== 'boolean' || !isStr(d.name, 64) || typeof d.ready !== 'boolean') return false;
        if (d.ai !== undefined && !(isObj(d.ai) && isStr(d.ai.name, 64) && typeof d.ai.origin === 'string' && (d.ai.origin === '' || okOrigin(d.ai.origin)))) return false;
        if (creator ? d.role !== undefined || d.settings !== undefined : (d.role !== 'ai' && d.role !== 'lab') || !okSettings(d.settings)) return false;
        if (live) {                                    // we are in a game: the only news here is whether the other side still is
          if (state.role === 'lab') sendSync(); else if (!d.in) abandon('hostlost');
          return;
        }
        if (!inLobby()) return;
        state.them.name = cleanName(d.name);
        let answer = false;
        if (!creator) {
          if (d.rev < state.rev) { emit('lobby', state); return; }
          if (d.rev > state.rev) {                     // the creator's lobby moved on: take it. If roles or settings changed, take back our "ready"
            const same = other(d.role) === state.role && d.settings.pace === state.settings.pace && d.settings.diff === state.settings.diff;
            stopCountdown(false);
            state.rev = d.rev; state.swapPending = false; answer = true; if (!same) state.me.ready = false;
            if (other(d.role) !== state.role) { state.role = other(d.role); state.them.role = d.role; state.ai = { name: '', origin: '' }; }
            state.settings = { pace: d.settings.pace, diff: d.settings.diff };
          }
          state.them.ready = d.ready;
        } else state.them.ready = d.ready && d.rev === state.rev;
        if (d.ai && state.them.role === 'ai' && d.rev === state.rev) state.ai = { name: cleanName(d.ai.name), origin: d.ai.origin };
        if (answer) sendLobby();
        emit('lobby', state); checkCountdown(); maybeStart();
      } },
      swap: { ph: ['lobby', 'countdown'], fn() { if (!creator) return false; state.swapAsked = true; emit('lobby', state); } },
      swapno: { ph: ['lobby', 'countdown'], fn() { if (creator) return false; state.swapPending = false; emit('lobby', state); } },
      emote: { fn(d) { const t = now(); if (!isInt(d.id) || d.id < 0 || d.id >= EMOTES[state.them.role].length || t - emoteGot < K.emoteMs - 1500) return false;
        emoteGot = t; emit('emote', { from: state.them.role, id: d.id, text: EMOTES[state.them.role][d.id], mine: false }); } },
      rematch: { ph: ['over'], fn(d) { if (typeof d.yes !== 'boolean' || !state.result || state.result.kind === 'abandoned') return false;
        state.rematch.them = d.yes; emit('lobby', state);
        if (state.role === 'lab' && state.rematch.me && state.rematch.them) { send('again', {}); toLobby(); } } },
      bye: { fn() { peerGone(); } },
      /* ---- from the lab ---- */
      start: { from: 'lab', ph: ['lobby'], fn(d) { if (!isInt(d.rev) || !isInt(d.ms) || d.ms < 0 || d.ms > 10000) return false;
        if (d.rev !== state.rev || !state.me.ready) return;      // crossed with a change of ours: the lab will call it off
        state.countdown = { until: now() + d.ms }; setPhase('countdown'); } },
      cancel: { from: 'lab', ph: ['lobby', 'countdown'], fn() { if (state.phase === 'countdown') { state.countdown = null; setPhase('lobby'); } } },
      go: { from: 'lab', ph: ['lobby', 'countdown'], fn(d) { if (!isInt(d.game) || d.game < 1 || !isStr(d.name, 40) || !isStr(d.origin, 12)) return false;
        resetGame(); live = true; state.game = d.game; state.ai = { name: cleanName(d.name), origin: okOrigin(d.origin) ? d.origin : '' }; setPhase('play'); } },
      view: { from: 'lab', ph: IG, fn(d) { if (!okView(d)) return false; applyView(d); } },
      res: { from: 'lab', fn(d) { if (!isInt(d.id) || typeof d.ok !== 'boolean' || !isStr(d.why, 80)) return false;
        const p = pend.get(d.id); if (!p) { stats.late++; return; }
        pend.delete(d.id); if (p.tm != null) TM.clear(p.tm); p.resolve({ ok: d.ok, why: d.why }); } },
      news: { from: 'lab', ph: IG, fn(d) { if (!text(d)) return false; emit('news', { text: d.text, kind: d.kind, url: '' }); } },
      toast: { from: 'lab', ph: IG, fn(d) { if (!text(d)) return false; emit('toast', { text: d.text, kind: d.kind }); } },
      ring: { from: 'lab', ph: IG, fn(d) { if (!isInt(d.rid) || d.rid < 1 || !isStr(d.kind, 12) || !isInt(d.k) || d.k < 0 || (nReg() && d.k >= nReg()) || typeof d.v !== 'number' || !isFinite(d.v) || !isInt(d.id) || d.id < 0 || !isInt(d.exp) || d.exp < 0) return false;
        emit('ring', { rid: d.rid, kind: d.kind, k: d.k, v: d.v, id: d.id, exp: d.exp }); } },
      fx: { from: 'lab', ph: IG, fn(d) { if (!isStr(d.name, 24) || !(d.arg === null || isStr(d.arg, 40) || (typeof d.arg === 'number' && isFinite(d.arg)))) return false;
        emit('fx', { name: d.name, arg: d.arg }); } },
      st: { from: 'lab', ph: IN_GAME, fn(d) { if (!okSt(d)) return false; applySt(d); } },
      sync: { from: 'lab', ph: ['lobby', 'countdown', 'play', 'paused', 'deciding', 'dropped', 'over'], fn(d) {
        if (!isInt(d.game) || d.game < 1 || !isInt(d.cid) || d.cid < 0 || !isObj(d.lobby) || !okSettings(d.lobby.settings) || !isObj(d.lobby.ai) || !isStr(d.lobby.ai.name, 64) || !isStr(d.lobby.ai.origin, 12) || !isStr(d.lobby.name, 64)) return false;
        if (!(d.st === null || okSt(d.st)) || !(d.view === null || okView(d.view)) || !(d.end === null || okEnd(d.end)) || (d.st === null) === (d.end === null)) return false;
        if (state.result && state.result.kind === 'abandoned') return;
        if (!live || d.game !== state.game) { resetGame(); live = true; state.game = d.game; }
        state.countdown = null; state.settings = { pace: d.lobby.settings.pace, diff: d.lobby.settings.diff };
        state.ai = { name: cleanName(d.lobby.ai.name), origin: okOrigin(d.lobby.ai.origin) ? d.lobby.ai.origin : '' }; state.them.name = cleanName(d.lobby.name);
        cmdId = Math.max(cmdId, d.cid);
        if (d.view) applyView(d.view);
        if (d.end) applyEnd(d.end); else if (state.phase !== 'over') applySt(d.st);
      } },
      end: { from: 'lab', ph: IN_GAME, fn(d) { if (!okEnd(d)) return false; applyEnd(d); } },
      again: { from: 'lab', ph: ['over'], fn() { if (!state.result || state.result.kind === 'abandoned') return false; toLobby(); } },
      bot: { from: 'lab', ph: IN_GAME, fn() { abandon('bot'); } },
      /* ---- from the AI ---- */
      cmd: { from: 'ai', ph: ['play', 'paused', 'deciding', 'dropped', 'over'], fn: onCmd },
      pause: { from: 'ai', ph: ['play', 'paused'], fn(d) { if (typeof d.on !== 'boolean') return false;
        if (d.on) return startPause('ai');
        if (state.phase !== 'paused' || !state.pause || state.pause.by !== 'ai') return false; endPause(); } }
    };
    function bad(why) { stats.bad++; stats.lastBad = why; }
    function onMsg(m) {
      if (dead) return;
      stats.got++;
      if (state.bot) { stats.late++; return; }          // the seat was given to the bot: the game no longer listens
      if (!isObj(m) || typeof m.type !== 'string' || !own(H, m.type)) return bad('type');
      if (!isObj(m.data)) return bad(m.type + ':data');
      if (!state.them.here) onBack();                   // a message got through, so the link is up, whatever order the net reports it in
      const h = H[m.type];
      if (h.from && state.them.role !== h.from) return bad(m.type + ':role');
      if (h.ph && h.ph.indexOf(state.phase) < 0) return bad(m.type + ':phase');
      try { if (h.fn(m.data) === false) bad(m.type); } catch (e) { oops(e); bad(m.type + ':threw'); }
    }
    const NH = {
      open() { netEvt(); },
      peer() { if (state.them.here) return netEvt(); onBack(); },
      msg: onMsg,
      drop() { onDrop(); },
      back() { onBack(); netEvt(); },
      close() { netClosed = true; netEvt(); peerGone(); },
      error(e) { emit('error', { code: String(e && e.code || ''), msg: String(e && e.msg || '') }); }
    };
    for (const k in NH) net.on(k, NH[k]);

    function left() {
      const t = now(), p = state.phase;
      const u = p === 'countdown' && state.countdown ? state.countdown.until : p === 'paused' && state.pause ? state.pause.until : p === 'deciding' && state.decision ? state.decision.until
        : p === 'dropped' && state.drop && !state.canBot ? state.drop.since + K.goneMs : 0;
      return Math.max(0, u - t);
    }
    function destroy() { if (dead) return; failPend('over'); for (const k in tm) clrT(k); dead = true; for (const k in NH) { try { net.off(k, NH[k]); } catch (e) {} } }
    function leave() {
      if (dead) return;
      send('bye', {}); const wasNet = netClosed; netClosed = true; destroy();
      if (!wasNet) { try { net.close('left'); } catch (e) { oops(e); } }
      state.them.here = false; sim = null; live = false; const prev = state.phase; state.phase = 'closed';
      for (const f of (L.phase || []).slice()) { try { f({ phase: 'closed', prev, canBot: false }); } catch (e) { oops(e); } }
    }

    const api = { state, stats, on, off, setName, setRole, askSwap, answerSwap, setSetting, aiSetup, ready, pump, cmd, choose, pause, resume, emote, botTakeover, rematch, leave, destroy, left,
      get view() { return view; }, get sim() { return sim; } };
    if (state.them.here) sendLobby();
    return api;
  }

  const api = { create, K, EMOTES, cleanName, winnerOf };
  root.VSMatch = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
