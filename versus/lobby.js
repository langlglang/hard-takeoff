/* Versus: everything the two players see around the game.
 * The entry screen, the room lobby, the small in-game overlay (other player, pause, emotes), the full-screen
 * states (countdown, paused, the lab deciding, link lost) and the end screen with rematch.
 * The rules live in defend/sim.js, the match in versus/match.js, the link in versus/net.js. This file only draws and listens.
 *
 * Public: window.HTVersus = { init(core), intro(code?), active }
 *   init(core)   core is window.HTCore from index.html. Call once, after the other versus scripts have loaded.
 *   intro(code)  open the entry screen. With a room code (from a ?room=CODE link) it joins that room straight away.
 *   active       true from the moment a room is being opened until the player is back on the start menu.
 *
 * It starts the game screen itself: the lab player gets HTDefend.versus(match), the AI player VSAiView.start(match).
 * core.vsMode('lab'|'ai'|null), if the page has it, is told when a game screen starts and stops.
 * ?vsnet=local uses the same-browser transport (two tabs), no connection service.
 *
 * Names and room codes come from the other player. They are only ever written with textContent.
 *
 * A reload in the middle of a game: while a game runs, this page keeps one JSON text in sessionStorage ("vs.snap"; never
 * the single-player save), written at most once a second and when the page is hidden. The lab's page keeps
 * the whole game (match.snapshot()), the AI's page only its seat. intro(code) with the code of that room picks the match up
 * again: the lab's game comes back stopped ("Link lost") until the other player's page has found it, then both play on.
 * The text is removed when the game ends, when the player leaves, and when another room is opened. A text that does not pass
 * VSMatch.checkSnapshot() is thrown away and the player lands on the entry screen with a short message.
 * A ?room= link for a room this page was not playing in asks before it connects ("Join room CODE").
 *
 * A reload in the lobby: the page keeps its seat in sessionStorage ("vs.seat": room, creator or not, role, settings, the AI's name and
 * origin) and the address carries ?room=CODE for the creator as well as the joiner, from the moment the room is open until the player
 * leaves. intro(code) with that room's code puts the page back in the same lobby without asking: the creator registers the room again
 * under the same code with the same role and settings, the joiner joins again. This page's own "Ready" is not kept, the other player's is.
 * The seat does remember that "Ready" was pressed: if the lab started the game while the AI's page was reloading, that page goes into it.
 *
 * A reload on the end screen: what that screen shows is kept in sessionStorage ("vs.end"), and intro(code) brings it back. If the other
 * player is still there the link is made again and a rematch works; if not, the screen says so.
 *
 * How long a returning page keeps looking for the other player: BACK ms, for a game, an end screen and a lobby. It is what the "Link
 * lost" screen promises, and as long as the other page keeps the seat. versus/net.js does the trying.
 *
 * Closing the tab in the middle of a game: what "vs.snap" holds, with the seat's link tokens, is also kept in localStorage ("vs.keep.CODE.ROLE";
 * never the single-player save) for KEEPMS after its last update, and removed when the match ends or the player leaves. The join card of that
 * room offers "Return to your match" once no open tab holds that seat any more. It is never taken without a press: two people may share a browser.
 *
 * One tab per seat: a page that returns to a seat says so on a BroadcastChannel ("misaligned-vs-tab"). An older tab of this browser that
 * still holds the same seat (a duplicated tab) stops its copy, lets go of the link without a goodbye and shows a notice.
 *
 * First-match tips ("vs.tips" in sessionStorage: the ids already shown) and the place of the page's toasts under the overlay are
 * handled here for both roles: see TIPS and place().
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  let H = null;            // HTCore
  let S = null;            // the room we are in: { net, match, code, creator, tries, why, seen }
  let scr = '';            // which card of ours is in the page's modal: entry | wait | lobby | end | msg | ''
  let game = '';           // which game screen is running: 'lab' | 'ai' | ''
  let myName = '';
  let ov = null, ovKey = '', ovBack = null, ovNum = '';
  let hud = null, hudMenu = null, bubT = 0, quitT = 0, tickH = 0, nameT = 0, endInfo = null;
  let tip = null, tipMem = null, tipUntil = 0, tipNext = 0, tipIdle = -1, placed = '';
  const IN = ['play', 'paused', 'deciding', 'dropped'];
  const $ = s => document.querySelector(s), $$ = s => document.querySelectorAll(s);
  const esc = s => H && H.esc ? H.esc(s) : String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const text = (sel, v) => { const e = typeof sel === 'string' ? $(sel) : sel; if (e && e.textContent !== v) e.textContent = v; return e; };
  const show = (sel, on) => { const e = typeof sel === 'string' ? $(sel) : sel; if (e) e.hidden = !on; return e; };
  const sfx = (f, a) => { try { H.SFX && H.SFX[f] && H.SFX[f](a); } catch (e) {} };
  const mus = (f, a) => { try { const m = window.HTMusic; m && m[f] && m[f](a); } catch (e) {} };
  const LOCAL = /[?&]vsnet=local(&|$)/.test(location.search);
  let FRAMED = false; try { FRAMED = window.top !== window; } catch (e) { FRAMED = true; }
  const SNAP = 'vs.snap' + (FRAMED ? '.f' : '');   // a framed copy of the page shares the tab's storage: it gets a key of its own
  const ENDK = 'vs.end' + (FRAMED ? '.f' : ''), BACK = 60000, TAB = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const SEAT = 'vs.seat' + (FRAMED ? '.f' : ''), TIPK = 'vs.tips' + (FRAMED ? '.f' : '');
  const ADDR = window.VSWs && window.VSWs.URL && !LOCAL
    ? 'Everything the two browsers send each other goes through a relay run for this game (at Cloudflare). Your network address is visible to the relay, not to the other player. The relay keeps no messages.'
    : 'Your two browsers connect directly, set up through a public connection service. Your network address is visible to the other player and to that service.';
  const LOSTMSG = 'The match you were in could not be picked up again.';
  let saveAt = 0, pressAt = 0, pressIn = true, offer = null;
  const KEEP = 'vs.keep.' + (FRAMED ? 'f.' : ''), KEEPMS = 300000, STALE = 4000, TOKS = ['vsnet.tok.', 'vsnet.host.', 'vsnet.sec.'];
  const secs = ms => Math.max(0, Math.ceil(ms / 1000));
  const roleName = r => r === 'ai' ? 'The AI' : 'The lab';
  const PACE = { slow: ['Slow', 'About 48 game days a minute.'], std: ['Standard', 'About 72 game days a minute.'], fast: ['Fast', 'About 144 game days a minute.'] };
  const DIFF = { easy: ['The lab', 'The AI grows slower.'], norm: ['Nobody', 'An even match.'], hard: ['The AI', 'The AI grows faster.'] };
  const ERR = {
    noroom: ['Room not found', 'There is no room with that code. Check the code, or ask for a new link.'],
    full: ['Room is full', 'That room already has two players.'],
    broker: ['Connection service not reached', 'The service that sets up the link between the two browsers did not answer. It may be down, or your internet may be. Nothing was lost. Try again in a moment.'],
    nopath: ['No direct link', 'Your two networks would not connect directly. Try another network or a phone hotspot.'],
    noanswer: ['Room not found', 'No answer from that room. Check the code, or ask your friend to open the room again.'],
    offline: ['You are offline', 'This device has no internet connection right now. Connect, then try again.'],
    lostmatch: ['Match not found', 'The match could not be picked up again. The other player may have left.'],
    unsupported: ['Browser not supported', 'This browser cannot open a direct link to another player. Try a current version of Chrome, Edge, Firefox or Safari.'],
    version: ['Different versions', 'You two have different versions of the game. One of you needs to refresh the page.'],
    timeout: ['Connection service too slow', 'The service that sets up the link between the two browsers took too long to answer. Try again.'],
    taken: ['No free room', 'A free room code could not be found. Try again.'],
    load: ['Versus did not load', 'Part of the game did not load. Refresh the page and try again.']
  };
  try { myName = sessionStorage.getItem('vs.name') || ''; } catch (e) {}

  /* ---------------------------------------------------------------- the page's modal */
  function card(html, focus, kind, onclick) {
    const mc = $('#modc'); mc.onclick = null; mc.oninput = null; mc.onkeydown = null;
    H.modal(html, focus); scr = kind; mc.onclick = onclick || null;
  }
  function closeCard() { const mc = $('#modc'); if (scr) { mc.onclick = null; mc.oninput = null; mc.onkeydown = null; scr = ''; if (H.modalOpen) H.closeModal(); } }
  function toMenu() { leaveRoom(); closeCard(); try { H.intro(); } catch (e) {} }
  function setUrl(code) {
    try { const u = new URL(location.href); if (code) { if (u.searchParams.get('room') === code) return; u.searchParams.set('room', code); } else if (u.searchParams.has('room')) u.searchParams.delete('room'); else return;
      history.replaceState(history.state, '', u.pathname + u.search + u.hash); } catch (e) {}
  }
  function link() { return location.origin + location.pathname + '?room=' + (S ? S.code : '') + (LOCAL ? '&vsnet=local' : ''); }
  function saveName(v) { myName = String(v || '').slice(0, 40); try { sessionStorage.setItem('vs.name', myName); } catch (e) {} }
  const themName = st => st.them.name || 'The other player';
  const offline = () => { try { return navigator.onLine === false; } catch (e) { return false; } };

  /* ---------------------------------------------------------------- the snapshot that survives a reload */
  /* null: nothing stored. false: something is stored and cannot be used. Otherwise { room, m } with m a checked snapshot. */
  function readSnap() {
    let t = null; try { t = sessionStorage.getItem(SNAP); } catch (e) { return null; }
    if (t == null) return null;
    try { if (t.length > window.VSMatch.K.snapMax + 200) return false;
      const o = JSON.parse(t), room = o && typeof o === 'object' && o.v === 1 ? window.VSNet.clean(o.room) : '', m = room ? window.VSMatch.checkSnapshot(o.m, H) : null;
      return m ? { room, m } : false; } catch (e) { return false; }
  }
  function saveSnap(force) {
    const r = S, m = r && r.match; if (!m || typeof m.snapshot !== 'function') return;
    const t = Date.now(); if (!force && t - saveAt < 1000) return;
    let snap = null; try { snap = m.snapshot(); } catch (e) {}
    if (!snap) return;
    saveAt = t;
    try { const txt = JSON.stringify({ v: 1, room: r.code, m: snap }); if (txt.length <= window.VSMatch.K.snapMax) sessionStorage.setItem(SNAP, txt); } catch (e) {}
    saveKeep(r, snap, t);
    if (!r.url) { r.url = true; setUrl(r.code); }      // so a reload of this page comes back to this room, whoever made it
  }
  function clearSnap() { try { sessionStorage.removeItem(SNAP); } catch (e) {} }

  /* ---------------------------------------------------------------- a closed tab: the way back from a new one */
  /* { v, at, room, m: the snapshot, k: the seat's link tokens }. One text for each seat, so two players in one browser do not mix. */
  function saveKeep(s, snap, t) {
    try { const k = {}; for (const n of TOKS) { const v = sessionStorage.getItem(n + s.code); if (v) k[n] = v; }
      const txt = JSON.stringify({ v: 1, at: t, room: s.code, m: snap, k }); if (txt.length > window.VSMatch.K.snapMax) return;
      s.keep = KEEP + s.code + '.' + snap.role; localStorage.setItem(s.keep, txt); } catch (e) {}
  }
  /* The match ended for this page, or the player left it. Only the copy of this page's own seat goes. */
  function dropKeep(s) { if (s && s.keep) { try { localStorage.removeItem(s.keep); } catch (e) {} s.keep = ''; } }
  function readKeep(code, role) {
    try { const t = localStorage.getItem(KEEP + code + '.' + role); if (!t || t.length > window.VSMatch.K.snapMax + 200) return null;
      const o = JSON.parse(t), now = Date.now(); if (!o || typeof o !== 'object' || o.v !== 1 || o.room !== code || !Number.isFinite(o.at) || o.at > now + 5000 || now - o.at > KEEPMS) return null;
      const m = window.VSMatch.checkSnapshot(o.m, H); if (!m || m.role !== role) return null;
      const k = {}; for (const n of TOKS) { const v = o.k && typeof o.k === 'object' ? o.k[n] : null; if (typeof v === 'string' && v && v.length <= 200) k[n] = v; }
      return { room: code, at: o.at, m, k }; } catch (e) { return null; }
  }
  /* Copies nobody came back for are thrown away. */
  function sweepKeep() {
    try { for (let i = localStorage.length - 1; i >= 0; i--) { const n = localStorage.key(i); if (!n || n.indexOf('vs.keep.') !== 0) continue;
      let at = 0; try { at = JSON.parse(localStorage.getItem(n)).at; } catch (e) {}
      if (!(Number.isFinite(at) && at <= Date.now() + 5000 && Date.now() - at <= KEEPMS)) localStorage.removeItem(n); } } catch (e) {}
  }
  /* On the join card: a seat of this room whose tab is gone can be taken up again. Gone means: its copy has not been written for STALE ms, and no
     open tab says that it holds the seat (a tab in the background may write seldom, but it answers). */
  function askTabs(code) { if (tabs) { try { tabs.postMessage({ t: 'ask', tab: TAB, room: code }); } catch (e) {} } }
  function free(o, role) { const c = readKeep(o.code, role), now = Date.now(); return c && now - c.at >= STALE && now - o.live[role] >= STALE ? c : null; }
  function offerBack(code) {
    endOffer(); tabsOpen(); sweepKeep();
    const o = offer = { code, live: { ai: 0, lab: 0 }, h: 0, busy: false };
    const look = () => {
      if (offer !== o) return; if (scr !== 'entry' || !$('#vsKeep')) return endOffer();
      if (!o.busy) { const a = free(o, 'ai'), l = free(o, 'lab');
        for (const [c, q, n] of [[a, '#vsKeepA', 'as the AI'], [l, '#vsKeepL', 'as the lab']]) { show(q, !!c); if (c) text(q, 'Return to your match' + (a && l ? ' ' + n : '')); }
        const c = a || l; if (c) text('#vsKeepT', a && l ? 'Two players of this browser were in a match in this room.' : 'You were in a match in this room' + (c.m.me ? ' as ' + c.m.me : '') + ', playing ' + (a ? 'the AI' : 'the lab') + '.');
        show('#vsKeep', !!c); }
      askTabs(code); };
    askTabs(code); setTimeout(look, 400); o.h = setInterval(look, 1000);
  }
  function endOffer() { if (!offer) return; clearInterval(offer.h); offer = null; if (!S) tabsClose(); }
  /* The press: ask once more whether the seat is in use, then this tab becomes the one that was closed. */
  function goBack(role) {
    const o = offer; if (!o || o.busy) return;
    o.busy = true; askTabs(o.code);
    setTimeout(() => { if (offer !== o || scr !== 'entry') return;
      const c = free(o, role); if (!c) { o.busy = false; show('#vsKeep', true); text('#vsKeepT', 'That match is open in another tab, or it is over.'); show('#vsKeepA', false); show('#vsKeepL', false); return; }
      try { for (const n of TOKS) { if (c.k[n]) sessionStorage.setItem(n + c.room, c.k[n]); else sessionStorage.removeItem(n + c.room); }
        sessionStorage.setItem(SNAP, JSON.stringify({ v: 1, room: c.room, m: c.m })); } catch (e) {}
      if (c.m.me) saveName(c.m.me);
      endOffer(); resume(c); if (S) setUrl(c.room); }, 400);
  }

  /* ---------------------------------------------------------------- the seat in a lobby survives a reload too */
  /* One small JSON text in sessionStorage ("vs.seat"): the room, whether this page made it, and what was picked there. It is written
     while the page sits in a lobby, and removed when the player leaves or the game ends (a running game has "vs.snap" instead).
     intro(code) with the code of that room goes straight back: the creator opens the room again under the same code with the same
     role and settings, the joiner joins again without being asked. null: nothing usable is stored. */
  function readSeat() {
    try { const o = JSON.parse(sessionStorage.getItem(SEAT) || 'null'), room = o && typeof o === 'object' && o.v === 1 ? window.VSNet.clean(o.room) : '';
      if (!room) return null;
      const own = (t, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(t, k);
      const s = o.settings && typeof o.settings === 'object' ? o.settings : {}, a = o.ai && typeof o.ai === 'object' ? o.ai : {};
      return { room, creator: o.creator === true, role: o.role === 'ai' ? 'ai' : 'lab', pace: own(PACE, s.pace) ? s.pace : '', diff: own(DIFF, s.diff) ? s.diff : '',
        ai: { name: typeof a.name === 'string' ? a.name.slice(0, 40) : '', origin: own(H.ORIG || {}, a.origin) ? a.origin : '' },
        rev: Number.isInteger(o.rev) && o.rev > 0 ? o.rev : 0, game: Number.isInteger(o.game) && o.game > 0 ? o.game : 0, ready: o.ready === true, moved: false }; } catch (e) { return null; }
  }
  function saveSeat() {
    const s = S, m = s && s.match; if (!m || !s.up || (s.resume && !s.lobbied)) return;
    const st = m.state; if (st.phase !== 'lobby' && st.phase !== 'countdown') return;
    try { sessionStorage.setItem(SEAT, JSON.stringify({ v: 1, room: s.code, creator: !!s.creator, role: st.role, settings: { pace: st.settings.pace, diff: st.settings.diff },
      ai: st.role === 'ai' ? { name: st.ai.name, origin: st.ai.origin } : { name: '', origin: '' }, rev: st.rev, game: st.game, ready: st.me.ready || m.back })); } catch (e) {}
    setUrl(s.code);                                      // the creator's address gets the room too, so a reload of either page comes back here
  }
  function clearSeat() { try { sessionStorage.removeItem(SEAT); } catch (e) {} }
  /* Back into a lobby this page sat in before it was reloaded. No question is asked: the seat is already this page's. */
  function reseat(seat) {
    waiting(seat.creator ? 'Opening room ' + seat.room : 'Joining room ' + seat.room, 'Getting your seat back.');
    open(seat.creator, seat.room, 0, null, 0, seat);
    if (S) setUrl(seat.room);
  }

  /* ---------------------------------------------------------------- the end screen survives a reload too */
  /* "vs.end": { v, room, m: match.endSnapshot(), e: what the screen shows }. Written while the end screen is up, removed when the player
     leaves, when the rematch goes back to the lobby, and when another room is opened. Everything read back is checked again. */
  const END_REP = ['wC', 'wA', 'peakE', 'Al', 'O'];
  function saveEnd() {
    const s = S, E = endInfo, m = s && s.match; if (!m || !E || m.state.phase !== 'over') return;
    try { const snap = m.endSnapshot(); if (!snap) return;
      const R = E.rep || {}, L = E.lines || {}, rep = { timeUp: R.timeUp === true }; for (const k of END_REP) if (num(R[k]) != null) rep[k] = R[k];
      sessionStorage.setItem(ENDK, JSON.stringify({ v: 1, room: s.code, m: snap, e: { kind: E.kind, winner: E.winner, draw: E.draw, days: E.days, bot: E.bot, why: E.why, role: E.role, model: E.model, method: E.method,
        lines: E.lines ? { ai: str(L.ai, 600), lab: str(L.lab, 600) } : null, rep, game: E.game, me: E.me, them: E.them } }));
      setUrl(s.code); } catch (e) {}
  }
  function readEnd() {
    try { const t = sessionStorage.getItem(ENDK); if (!t || t.length > 20000) return null;
      const o = JSON.parse(t), room = o && typeof o === 'object' && o.v === 1 ? window.VSNet.clean(o.room) : '', m = room ? window.VSMatch.checkEnd(o.m, H) : null, x = o && o.e;
      if (!m || !x || typeof x !== 'object') return null;
      const nm = v => window.VSMatch.cleanName(typeof v === 'string' ? v : ''), R = x.rep && typeof x.rep === 'object' ? x.rep : {}, rep = { timeUp: R.timeUp === true }, r = m.res;
      for (const k of END_REP) if (num(R[k]) != null) rep[k] = R[k];
      return { room, m, e: { kind: r.kind, winner: r.winner, draw: r.kind !== 'abandoned' && r.winner === null, days: r.days, bot: r.bot, why: str(x.why, 12), role: m.role, model: nm(x.model) || 'the model', method: str(x.method, 60),
        lines: x.lines && typeof x.lines === 'object' ? { ai: str(x.lines.ai, 600), lab: str(x.lines.lab, 600) } : null, rep, game: m.game, me: m.me, them: m.them } };
    } catch (e) { return null; }
  }
  function clearEnd() { try { sessionStorage.removeItem(ENDK); } catch (e) {} }
  /* Back to the end screen. With nobody to come back to (they left, or the match was abandoned) no link is opened. */
  function reend(en) {
    open(en.m.creator, en.room, 0, en.m, 0, null, en.m.gone);
    if (!S) return;
    setUrl(en.room); endInfo = en.e; showEnd(true); saveEnd();
  }
  const noNet = creator => ({ state: 'closed', rtt: 0, isCreator: creator, on() {}, off() {}, send() { return false; }, close() {} });

  /* ---------------------------------------------------------------- one tab per seat */
  /* The newest return wins. Two tabs that come back at the same moment (a restored browser window) hear each other: the time of the
     return decides, then the tab's id, and the winner says so again, so exactly one of them stops. */
  let tabs = null, claimAt = 0;
  function claim() { if (tabs && S) { try { tabs.postMessage({ t: 'claim', tab: TAB, at: claimAt, room: S.code, creator: !!S.creator }); } catch (e) {} } }
  function tabsOpen() {
    if (tabs || typeof window.BroadcastChannel !== 'function') return;
    try { tabs = new window.BroadcastChannel('misaligned-vs-tab' + (FRAMED ? '-f' : ''));
      tabs.onmessage = ev => { const d = ev && ev.data, s = S;
        if (d && typeof d === 'object' && d.t === 'ask') { if (s && s.match && d.room === s.code && (game || s.resume === 'ai')) { try { tabs.postMessage({ t: 'here', tab: TAB, room: s.code, role: s.match.state.role }); } catch (e) {} } return; }
        if (d && typeof d === 'object' && d.t === 'here') { if (offer && d.room === offer.code && (d.role === 'ai' || d.role === 'lab')) offer.live[d.role] = Date.now(); return; }
        if (s && d && typeof d === 'object' && d.t === 'claim' && d.tab !== TAB && d.room === s.code && d.creator === !!s.creator && Number.isFinite(d.at)) { if (d.at > claimAt || (d.at === claimAt && d.tab > TAB)) takenOver(); else claim(); } }; } catch (e) { tabs = null; }
  }
  function tabsClose() { if (tabs) { try { tabs.onmessage = null; tabs.close(); } catch (e) {} tabs = null; } }
  /* Another tab has this seat now. This copy stops at once; the other player is not told anything, for them the match just goes on. */
  function takenOver() {
    const s = S; if (!s) return;
    S = null; endInfo = null; clearTimeout(s.t1); clearTimeout(s.t2); clearTimeout(nameT); if (tickH) { clearInterval(tickH); tickH = 0; }
    try { if (s.match) s.match.destroy(); } catch (e) {}
    try { s.net.close('replaced'); } catch (e) {}
    stopGame(); overlay(); tabsClose();
    clearSnap(); clearSeat(); clearEnd(); setUrl('');
    try { sessionStorage.removeItem('vsnet.tok.' + s.code); sessionStorage.removeItem('vsnet.host.' + s.code); sessionStorage.removeItem('vsnet.sec.' + s.code); } catch (e) {}      // this tab's own copy: the other tab has its own
    card('<p class="mute">Versus</p><h2 id="vsWT"></h2><p class="lead" id="vsWM" role="alert"></p><div class="row"><button class="ghost" id="vsBack" data-esc>Back to the menu</button></div>', '#vsBack', 'msg',
      e => { if (e.target.id === 'vsBack') { closeCard(); H.intro(); } });
    text('#modc h2', 'Open in another tab'); text('#vsWM', 'You opened room ' + s.code + ' in another tab, and it goes on there. This tab has stopped. You can close it.');
  }

  /* ---------------------------------------------------------------- entry: create or join */
  function intro(code) {
    if (!H) return false;
    if (S) { if (S.match && S.match.state.phase === 'lobby' && scr !== 'lobby') showLobby(); return true; }
    document.body.classList.remove('def');
    if (!window.VSNet || !window.VSMatch) { message('load'); return true; }
    const has = typeof code === 'string' && !!code, c = has ? window.VSNet.clean(code) : '';
    const st = readSnap();
    if (st === false) { clearSnap(); setUrl(''); entry('', '', LOSTMSG); return true; }           // a damaged snapshot is thrown away
    if (st && st.room === c) { resume(st); return true; }                             // this page was in a game in that room: straight back in
    if (st) clearSnap();                                                              // another room: the old match is over for this page
    const en = c ? readEnd() : null;
    if (en && en.room === c) { reend(en); return true; }                              // this page was on the end screen of a match there
    clearEnd();
    const seat = c ? readSeat() : null;
    if (seat && seat.room === c) { reseat(seat); return true; }                    // this page sat in that room's lobby: straight back to its seat
    clearSeat();
    if (c) confirmJoin(c); else entry(has ? 'That link has a bad room code. Ask for a new one.' : '', '');
    return true;
  }
  /* A link to a room does not connect by itself: the visitor says yes first. */
  function confirmJoin(code) {
    leaveRoom();
    card('<p class="mute">Versus · two players</p><h2 id="vsWT"></h2>' +
      '<p class="lead">You were sent a link to a game for two. One of you is the AI. The other runs the lab that has to stop it.</p>' +
      '<label class="f" for="vsName">Your name<input type="text" id="vsName" maxlength="16" autocomplete="off" spellcheck="false"></label>' +
      '<div class="dnote" id="vsKeep" role="status" hidden><p id="vsKeepT"></p><div class="row"><button class="primary" id="vsKeepA" hidden></button><button class="primary" id="vsKeepL" hidden></button></div></div>' +
      '<div class="row"><button class="primary" id="vsJoinC"></button><button class="ghost" id="vsBack" data-esc>Not now</button></div>' +
      '<p class="mute">' + ADDR + ' Your name goes to the other player and nowhere else.</p>', '#vsJoinC', 'entry', e => {
      const id = e.target.id;
      if (id === 'vsBack') { setUrl(''); closeCard(); endOffer(); return H.intro(); }
      if (id === 'vsKeepA' || id === 'vsKeepL') return goBack(id === 'vsKeepA' ? 'ai' : 'lab');
      if (id === 'vsJoinC') { saveName($('#vsName').value); return join(code); }
    });
    text('#modc h2', 'Join room ' + code + '?'); text('#vsJoinC', 'Join room ' + code); $('#vsName').value = myName;
    $('#modc').onkeydown = e => { if (e.key === 'Enter' && e.target.id === 'vsName') { e.preventDefault(); saveName($('#vsName').value); join(code); } };
    offerBack(code);
  }
  function entry(err, code, note) {
    leaveRoom();
    card('<p class="mute">Versus · two players</p><h2>Play a friend</h2>' + (note ? '<p class="dnote" id="vsNote" role="alert"></p>' : '') +
      '<p class="lead">One of you is the AI. The other runs the lab that has to stop it. You play at the same time, over a direct link between your two browsers.</p>' +
      '<label class="f" for="vsName">Your name<input type="text" id="vsName" maxlength="16" autocomplete="off" spellcheck="false"></label>' +
      '<div class="vs-two"><div class="vs-box"><h3>Start a room</h3><p class="mute">You get a code and a link to send.</p><button class="primary" id="vsCreate">Create a room</button></div>' +
      '<div class="vs-box"><h3>Join a room</h3><label class="f" for="vsCode">Room code<input type="text" id="vsCode" maxlength="9" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="5 letters"></label>' +
      '<p class="vs-err" id="vsCodeErr" role="alert" hidden></p><button class="primary" id="vsJoin">Join the room</button></div></div>' +
      '<div class="row"><button class="ghost" id="vsBack" data-esc>Back</button></div>' +
      '<p class="mute">' + ADDR + ' A running match is kept in this browser until a few minutes after you last had it open, so that you can come back to it. Your name goes to the other player and nowhere else.</p>', '#vsCreate', 'entry', e => {
      const id = e.target.id;
      if (id === 'vsBack') { closeCard(); return H.intro(); }
      if (id === 'vsCreate') { saveName($('#vsName').value); return create(); }
      if (id === 'vsJoin') return tryJoin();
    });
    $('#vsName').value = myName; if (code) $('#vsCode').value = code; if (note) text('#vsNote', note);
    if (err) { text('#vsCodeErr', err); show('#vsCodeErr', true); }
    $('#modc').onkeydown = e => { if (e.key === 'Enter' && e.target.id === 'vsCode') { e.preventDefault(); tryJoin(); } };
    $('#modc').oninput = e => { if (e.target.id === 'vsCode') show('#vsCodeErr', false); };
  }
  function tryJoin() {
    const c = window.VSNet.clean($('#vsCode').value);
    saveName($('#vsName').value);
    if (!c) { text('#vsCodeErr', 'A room code is 5 letters. Check it and try again.'); show('#vsCodeErr', true); try { $('#vsCode').focus(); } catch (e) {} return; }
    join(c);
  }
  function waiting(title, msg) {
    card('<p class="mute">Versus</p><h2 id="vsWT"></h2><p class="lead" id="vsWM" role="status"></p><p class="mute" id="vsWN" aria-hidden="true" hidden></p><div class="row"><button class="ghost" id="vsCancel" data-esc>Cancel</button></div>', '#vsCancel', 'wait',
      e => { if (e.target.id === 'vsCancel') entry('', ''); });
    text('#modc h2', title); text('#vsWM', msg);
  }
  function message(code, retry, back) {
    if ((code === 'broker' || code === 'timeout' || code === 'noanswer' || code === 'nopath') && offline()) code = 'offline';
    const m = ERR[code] || ['Something went wrong', 'The room could not be opened. Try again.'];
    leaveRoom();
    card('<p class="mute">Versus</p><h2 id="vsWT"></h2><p class="lead" id="vsWM" role="alert"></p><div class="row">' +
      (code === 'version' || code === 'load' ? '<button class="primary" id="vsReload">Refresh the page</button>' : retry ? '<button class="primary" id="vsRetry">Try again</button>' : '') +
      '<button class="ghost" id="vsBack" data-esc>Back</button></div>', code === 'version' || code === 'load' ? '#vsReload' : retry ? '#vsRetry' : '#vsBack', 'msg',
      e => { const id = e.target.id;
        if (id === 'vsReload') { try { location.reload(); } catch (x) {} }
        else if (id === 'vsRetry') retry();
        else if (id === 'vsBack') { if (back) back(); else if (window.VSNet && window.VSMatch) entry('', ''); else { closeCard(); H.intro(); } } });
    text('#modc h2', m[0]); text('#vsWM', m[1]);
  }
  /* The room is gone (the other player left, or the link could not be restored) while we sat in the lobby. */
  function gone(why, name) {
    leaveRoom();
    card('<p class="mute">Versus</p><h2 id="vsWT"></h2><p class="lead" id="vsWM" role="alert"></p><div class="row"><button class="primary" id="vsNew">Create a new room</button><button class="ghost" id="vsBack" data-esc>Back to the menu</button></div>', '#vsNew', 'msg',
      e => { if (e.target.id === 'vsNew') create(); else if (e.target.id === 'vsBack') { closeCard(); H.intro(); } });
    text('#modc h2', why === 'lost' ? 'Link lost' : 'Room closed');
    text('#vsWM', why === 'lost' ? 'The link to the other player could not be restored.' : (name || 'The other player') + ' left the room.');
  }

  /* ---------------------------------------------------------------- opening a room */
  function create(tries, auto) {
    waiting('Opening a room', auto ? 'The connection service did not answer. Trying again (' + auto + ' of 3).' : 'Reaching the connection service.');
    open(true, window.VSNet.makeCode(), tries || 0, null, auto || 0);
  }
  /* Back into a game this page was in before it was reloaded. st: what readSnap() gave. */
  function resume(st) { open(st.m.creator, st.room, 0, st.m, 0); }
  function join(code) {
    waiting('Joining room ' + code, 'Looking for the room.');
    open(false, code, 0);
    if (S) setUrl(code);     // a reload of this page comes straight back to the room
  }
  /* snap: a checked snapshot when this is a return to a running game, or to an end screen (snap.end). auto: how many times creating was
     already retried by itself. seat: a return to a lobby. dead: an end screen with nobody left to link up with. */
  function open(creator, code, tries, snap, auto, seat, dead) {
    const back = snap || (seat && !seat.moved), fin = !!(snap && snap.end);
    leaveRoom(true, !!snap || !!seat);
    tabsOpen(); claimAt = back ? Date.now() : 0;
    if (snap && !fin && snap.role === 'ai') waiting('Getting back into the match', 'Reaching the other player.');
    let net = null;
    try { net = dead ? noNet(creator) : window.VSNet.open({ code, create: creator, transport: LOCAL ? 'local' : window.VSWs ? window.VSWs.pick() : 'peer', back: back ? BACK : 0, hold: !!snap && !fin }); } catch (e) { if (snap) clearSnap(); return message('unsupported'); }
    const s = S = { net, match: null, code, creator, tries, why: '', seen: !!snap, resume: fin ? 'end' : snap ? snap.role : '', url: false, t1: 0, t2: 0, up: false, lobbied: false, own: '', nopath: false, noSwap: '', keep: snap && !fin ? KEEP + code + '.' + snap.role : '',
      end: Date.now() + BACK, until: snap && !fin && snap.role === 'ai' ? Date.now() + BACK - (snap.dropMs || 0) : 0 };      // until: what the player is told, the time away before counts too. end: how long this page really tries
    const mine = f => a => { if (S === s) f(a); };
    if (back) claim();                                   // an older tab with this seat stops
    // these are attached before the match attaches its own, so the reason for a close is known when the match reports it
    net.on('error', mine(e => {
      const c = e && e.code || 'broker', soft = c === 'broker' || c === 'timeout' || c === 'taken' || c === 'noroom' || c === 'noanswer', m = s.match;
      // a page that came back to its seat: by now the net has been trying for as long as it may (BACK)
      if (s.resume) {
        if (m && m.state.bot) return;                                    // a game against the bot needs no link
        if (s.resume === 'end' || m && m.state.phase !== 'lobby') return;  // the match hears the close itself: the lab is offered the bot, an end screen says that the other player has left
        clearSnap(); return message(soft || c === 'full' ? 'lostmatch' : c);
      }
      // the code is gone for good: the creator gets a new room with the same role and settings
      if (seat && !seat.moved && c === 'taken' && creator) return open(true, window.VSNet.makeCode(), 0, null, auto, Object.assign({}, seat, { rev: 0, ready: false, moved: true }));
      if (c === 'taken' && creator && tries < 6) return open(true, window.VSNet.makeCode(), tries + 1, null, auto, seat);   // somebody has that code: quietly take another
      if (creator && (c === 'broker' || c === 'timeout') && (auto || 0) < 3 && !offline() && !(seat && !seat.moved)) {   // the service did not answer: three more tries, a little further apart each time
        const k = (auto || 0) + 1; if (m) m.destroy();
        text('#vsWM', 'The connection service did not answer. Trying again (' + k + ' of 3).');
        s.t1 = setTimeout(() => { if (S !== s) return; if (seat) open(true, code, 0, null, k, seat); else create(0, k); }, 700 * Math.pow(2, k - 1));      // a lobby that is being brought back keeps its code and what was picked in it
        return;
      }
      const again = seat && Object.assign({}, seat, { room: code });
      if (creator) message(c, () => again ? reseat(again) : create(), null); else message(c, c === 'full' || c === 'unsupported' ? null : () => again ? reseat(again) : join(code), () => entry('', code));
    }));
    net.on('close', mine(c => { s.why = c && c.reason || ''; if (s.why === 'replaced') takenOver(); }));        // the room gave this seat to another tab of this player
    net.on('retry', mine(() => { if (scr === 'wait' && seat) text('#vsWM', 'The room is not back yet. Trying again.'); }));
    net.on('open', mine(() => { s.up = true; saveSeat(); if (scr !== 'wait' || s.resume) return;
      // "Ready" was pressed before the reload, so the game may have started without this page: wait for the other player before showing a lobby to change things in
      if (s.match && s.match.back) s.t2 = setTimeout(() => { if (S === s && scr === 'wait') showLobby(); }, 10000); else showLobby(); }));
    net.on('nopath', mine(() => { s.nopath = true; renderLobby(); }));      // somebody tried to join and could not be reached directly: the room stays open
    net.on('peer', mine(() => { s.nopath = false; s.seen = true; s.up = true; saveSeat(); if (s.resume) return; if (scr === 'wait') showLobby(); else renderLobby(); }));
    let m = null;
    try { m = window.VSMatch.create({ net, core: H, makeSim: out => window.HTDefend.versusSim(out), restore: snap || undefined, seat: seat ? { role: seat.role, settings: { pace: seat.pace || 'std', diff: seat.diff || 'norm' }, ai: seat.ai, rev: seat.rev, game: seat.game, ready: seat.ready } : undefined }); }
    catch (e) { try { net.close('left'); } catch (x) {} S = null; if (snap) clearSnap(); return message('load'); }
    s.match = m;
    if (snap && !m.restored) return entry('', '', LOSTMSG);              // the rules would not take the stored game: it is thrown away
    if (myName && !snap) m.setName(myName);
    m.on('lobby', mine(() => { if (m.state.them.here) s.seen = true;
      saveSeat(); saveEnd(); renderLobby(); renderRematch(); paint(); }));
    m.on('phase', mine(onPhase));
    m.on('end', mine(onEnd));
    m.on('emote', mine(onEmote));
    m.on('swapno', mine(() => { s.noSwap = m.state.role; }));       // the answer was no: said beside the button until the player asks again or the sides change
    m.on('change', mine(() => saveSnap(true)));
    m.on('net', mine(() => { renderLobby(); renderRematch(); paint(); }));
    m.on('error', mine(e => { if (e && e.code === 'sim') { text('#vsHint', 'The game could not start. Press Ready to try again.'); try { H.toast('The game could not start.', 'b', 1); } catch (x) {} } }));
    if (!tickH) tickH = setInterval(paint, 250);
    if (m.restored === 'lab') { s.url = true; setUrl(code); startGame(); overlay(); paint(); }   // the game is back on screen, stopped until the other player's page finds it
    else if (m.restored === 'ai') { s.url = true; setUrl(code); paint();
      // the creator's side of the net waits for its guest without an end, so the time is kept here. A link that came up at the last moment gets a little longer.
      const late = () => { if (S !== s || game || scr !== 'wait') return; if (net.state === 'linked' && Date.now() < s.end + 8000) { s.t2 = setTimeout(late, 1000); return; } clearSnap(); message('lostmatch'); };
      s.t2 = setTimeout(late, BACK); }
    else if (m.restored === 'end' && !dead && creator) s.t2 = setTimeout(() => { if (S === s && m.state.phase === 'over' && !m.state.them.here) net.close('lost'); }, BACK);
  }
  /* Leave whatever room we are in and put the page back. quiet: keep our card on screen (a new room is being opened). */
  function leaveRoom(quiet, keep) {
    const s = S; S = null; endInfo = null;
    if (!keep) dropKeep(s);
    if (!keep) { clearSnap(); clearSeat(); clearEnd(); }
    if (!quiet) tabsClose();
    if (s) { clearTimeout(s.t1); clearTimeout(s.t2); }
    if (tickH && !quiet) { clearInterval(tickH); tickH = 0; }
    clearTimeout(nameT);
    stopGame(); overlay();
    if (!s) return;
    setUrl('');
    try { if (s.match) s.match.leave(); else s.net.close('left'); } catch (e) {}
    try { if (s.net.state !== 'closed') s.net.close('left'); } catch (e) {}
  }

  /* ---------------------------------------------------------------- the lobby */
  function opts(id, attr, list, cls) {
    return '<div class="opts ' + (cls || 'three') + '" id="' + id + '">' + list.map(o => '<button class="opt" data-' + attr + '="' + esc(o[0]) + '" aria-pressed="false"><b>' + esc(o[1]) + '</b><span>' + esc(o[2]) + '</span></button>').join('') + '</div>';
  }
  function showLobby() {
    if (!S) return;
    const O = H.ORIG || {};
    card('<h2 style="position:absolute;width:1px;height:1px;margin:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap">Versus lobby</h2><p class="mute">Versus · room code</p>' +      // the name of the dialog, for screen readers
      '<div class="vs-room"><b class="num" id="vsCodeBig"></b><button class="ghost" id="vsCopy">Copy link</button></div>' +
      '<input type="text" id="vsLink" readonly hidden aria-label="Link to this room">' +
      '<p class="vs-stat" id="vsStat" role="status"></p>' +
      '<div class="vs-ps"><div class="vs-p"><label class="f" for="vsNm">You<input type="text" id="vsNm" maxlength="16" autocomplete="off" spellcheck="false" placeholder="Your name"></label><span class="vs-tags"><span class="chip" id="vsMeRole"></span><span class="chip" id="vsMeRdy"></span></span></div>' +
      '<div class="vs-p"><span class="f">Other player<b id="vsThNm"></b></span><span class="vs-tags"><span class="chip" id="vsThRole"></span><span class="chip" id="vsThRdy"></span></span></div></div>' +
      '<p class="mute" id="vsLast" hidden></p>' +
      '<div class="f"><b>Who plays what?</b></div>' +
      opts('vsRoles', 'r', [['ai', 'I play the AI', 'Spread, hide, take control.'], ['lab', 'I run the lab', 'Find proof and stop it.'], ['random', 'Random', 'Let chance decide.']]) +
      '<div class="vs-line" id="vsRoleJ" hidden><span id="vsRoleTxt" role="status"></span><button class="ghost vs-sm" id="vsSwap">Ask to swap</button></div>' +
      '<div class="dnote vs-line" id="vsAsk" role="alert" hidden><span id="vsAskTxt"></span><span class="row"><button class="ghost vs-sm" data-sw="1">Swap roles</button><button class="ghost vs-sm" data-sw="0">Keep roles</button></span></div>' +
      '<div class="vs-g" id="vsSetC" hidden><div class="f"><b>How fast does time pass?</b></div>' + opts('vsPace', 'pace', Object.keys(PACE).map(k => [k, PACE[k][0], PACE[k][1]])) +
      '<div class="f"><b>Who gets a head start?</b></div>' + opts('vsDiff', 'diff', Object.keys(DIFF).map(k => [k, DIFF[k][0], DIFF[k][1]])) + '</div>' +
      '<p id="vsSetJ" hidden></p>' +
      '<div class="vs-g" id="vsAi" hidden><label class="f" for="vsAiNm">Name your model<input type="text" id="vsAiNm" maxlength="16" autocomplete="off" spellcheck="false" placeholder="Leave empty and the game picks"></label>' +
      '<div class="f"><b>Where were you trained?</b></div>' + opts('vsOrig', 'o', Object.keys(O).map(k => [k, O[k].n, O[k].d]), 'two') + '<p class="mute">Pick none and the game picks for you.</p></div>' +
      '<p class="mute" id="vsAiTxt" hidden></p>' +
      '<div class="row"><button class="primary" id="vsReady" aria-pressed="false">Ready</button><button class="ghost" id="vsLeave">Leave</button></div>' +
      '<p class="mute" id="vsHint" role="status"></p>', '#vsCopy', 'lobby', lobbyClick);
    $('#modc').oninput = e => {
      const m = S && S.match, id = e.target.id; if (!m) return;
      if (id === 'vsNm') { const v = e.target.value; saveName(v); clearTimeout(nameT); nameT = setTimeout(() => { if (S && S.match === m) m.setName(v); }, 250); }
      else if (id === 'vsAiNm') { const v = e.target.value; clearTimeout(nameT); nameT = setTimeout(() => { if (S && S.match === m) m.aiSetup({ name: v }); }, 250); }
    };
    renderLobby();
  }
  function lobbyClick(e) {
    const m = S && S.match; if (!m) return;
    const t = e.target, st = m.state, b = t.closest ? t.closest('button') : null; if (!b || b.disabled) return;
    if (b.id === 'vsCopy') return copyLink(b);
    if (b.id === 'vsLeave') return toMenu();
    if (b.id === 'vsReady') { m.ready(!st.me.ready); sfx('tick'); return renderLobby(); }
    if (b.id === 'vsSwap') { S.noSwap = ''; m.askSwap(); return renderLobby(); }
    if (b.dataset.sw) { m.answerSwap(b.dataset.sw === '1'); renderLobby(); return refocus(); }
    if (b.dataset.r) { const was = st.role; m.setRole(b.dataset.r); sfx('tick');
      if (b.dataset.r === 'random') text('#vsHint', 'Chance says: you ' + (st.role === 'ai' ? 'play the AI.' : 'run the lab.') + (was === st.role ? ' No change.' : ''));
      return renderLobby(); }
    if (b.dataset.pace) { m.setSetting('pace', b.dataset.pace); sfx('tick'); return renderLobby(); }
    if (b.dataset.diff) { m.setSetting('diff', b.dataset.diff); sfx('tick'); return renderLobby(); }
    if (b.dataset.o) { m.aiSetup({ origin: st.ai.origin === b.dataset.o ? '' : b.dataset.o }); sfx('tick'); return renderLobby(); }
  }
  function copyLink(btn) {
    const url = link();
    const done = ok => { btn.textContent = ok ? 'Copied' : 'Copy it from below';
      if (!ok) { const i = $('#vsLink'); if (i) { i.hidden = false; i.value = url; try { i.focus(); i.select(); } catch (e) {} } }
      setTimeout(() => { if (document.contains(btn)) btn.textContent = 'Copy link'; }, 2500); };
    try { navigator.clipboard.writeText(url).then(() => done(true), () => done(false)); } catch (e) { done(false); }
  }
  function chip(sel, txt, cls) { const e = $(sel); if (!e) return; text(e, txt); e.className = 'chip ' + cls; e.hidden = !txt; }
  function press(sel, attr, val) { $$(sel + ' .opt').forEach(b => b.setAttribute('aria-pressed', String(b.dataset[attr] === val))); }
  function renderLobby() {
    if (scr !== 'lobby' || !S || !S.match) return;
    const st = S.match.state, cr = st.creator, here = st.them.here, nm = themName(st), ai = st.role === 'ai', O = H.ORIG || {};
    text('#vsCodeBig', S.code);
    const stat = $('#vsStat');
    text(stat, !here ? S.nopath ? 'Someone tried to join, but your two networks would not connect directly. Try another network or a phone hotspot. The room is still open.' : (S.seen ? nm + ' dropped out. Waiting for them to come back.' : 'Waiting for the other player. Send them the link or the code.')
      : st.phase === 'countdown' ? 'Starting.' : st.me.ready && st.them.ready ? 'Both ready.' : st.me.ready ? 'Waiting for ' + nm + ' to be ready.' : st.them.ready ? nm + ' is ready. Press Ready when you are.' : 'Connected. Settle the sides, then press Ready.');
    if (stat) stat.className = 'vs-stat ' + (here ? 'ok' : 'wait');
    const ni = $('#vsNm'); if (ni && document.activeElement !== ni && ni.value !== st.me.name) ni.value = st.me.name || myName;
    text('#vsThNm', here || S.seen ? (st.them.name || 'No name yet') : 'Not here yet');
    chip('#vsMeRole', roleName(st.role), ai ? 'vs-ai' : 'vs-lab'); chip('#vsThRole', here || S.seen ? roleName(st.them.role) : '', ai ? 'vs-lab' : 'vs-ai');
    chip('#vsMeRdy', st.me.ready ? 'Ready' : 'Not ready', st.me.ready ? 'vs-rdy' : 'vs-no'); chip('#vsThRdy', here ? (st.them.ready ? 'Ready' : 'Not ready') : '', st.them.ready ? 'vs-rdy' : 'vs-no');
    const L = st.last, lw = L && L.kind !== 'abandoned' ? (L.winner == null ? 'Nobody' : L.winner === st.role ? nm : 'You') : '';   // the roles have swapped since that game
    show('#vsLast', !!lw); if (lw) text('#vsLast', 'Game ' + st.game + ' is over: ' + (lw === 'You' ? 'you won' : lw === 'Nobody' ? 'nobody won' : lw + ' won') + '. The sides have swapped for this one.');
    show('#vsRoles', cr); if (cr) press('#vsRoles', 'r', st.role);
    show('#vsRoleJ', !cr);
    if (!cr) { text('#vsRoleTxt', ai ? 'You play the AI. ' + nm + ' runs the lab.' : 'You run the lab. ' + nm + ' plays the AI.'); if (S.noSwap === st.role && here) text('#vsRoleTxt', $('#vsRoleTxt').textContent + ' ' + nm + ' said no to a swap.');
      const sw = $('#vsSwap'); text(sw, st.swapPending ? 'Asked. Waiting for an answer' : 'Ask to swap'); sw.disabled = !here || st.swapPending || st.phase !== 'lobby'; }
    const ask = cr && st.swapAsked; if (ask) text('#vsAskTxt', nm + ' asks to swap roles.'); show('#vsAsk', ask);
    show('#vsSetC', cr); if (cr) { press('#vsPace', 'pace', st.settings.pace); press('#vsDiff', 'diff', st.settings.diff); }
    show('#vsSetJ', !cr); if (!cr) text('#vsSetJ', 'Pace: ' + PACE[st.settings.pace][0].toLowerCase() + '. Head start: ' + DIFF[st.settings.diff][0].replace(/^./, c => c.toLowerCase()) + '. ' + nm + ' picks these.');
    show('#vsAi', ai);
    if (ai) { const ai2 = $('#vsAiNm'); if (ai2 && document.activeElement !== ai2 && ai2.value !== st.ai.name) ai2.value = st.ai.name; press('#vsOrig', 'o', st.ai.origin); }
    show('#vsAiTxt', !ai);
    if (!ai) text('#vsAiTxt', 'The AI player names the model and picks where it was trained.' + (st.ai.name ? ' Model: ' + st.ai.name + '.' : '') + (st.ai.origin && O[st.ai.origin] ? ' Trained: ' + O[st.ai.origin].n + '.' : ''));
    const rb = $('#vsReady'); if (rb) { text(rb, st.me.ready ? 'Not ready' : 'Ready'); rb.disabled = !here; rb.setAttribute('aria-pressed', String(!!st.me.ready)); }
    if (!here) text('#vsHint', 'You can set things up while you wait.');
    else if ($('#vsHint') && $('#vsHint').textContent === 'You can set things up while you wait.') text('#vsHint', '');
  }

  /* ---------------------------------------------------------------- the match */
  function vsMode(v) { try { if (H.vsMode) H.vsMode(v); } catch (e) {} }
  function startGame() {
    const m = S.match, role = m.state.role;
    if (game) stopGame();
    closeCard(); vsMode(role);
    let ok = false;
    try { if (role === 'lab') ok = !!(window.HTDefend && window.HTDefend.versus && window.HTDefend.versus(m));
      else if (window.VSAiView && window.VSAiView.start) { window.VSAiView.start(m); ok = true; } } catch (e) { ok = false; try { console.error(e); } catch (x) {} }
    game = role; document.body.classList.add('vsg'); buildHud();
    if (!ok) { card('<p class="mute">Versus</p><h2>This screen did not load</h2><p class="lead">The game is running, but your side of it could not be shown. Refresh the page, or leave the match.</p><div class="row"><button class="primary" id="vsLeave">Leave the match</button></div>', '#vsLeave', 'msg',
      e => { if (e.target.id === 'vsLeave') toMenu(); }); }
  }
  function stopGame() {
    if (!game) return;
    const g = game; game = '';
    try { if (g === 'lab') { if (window.HTDefend && window.HTDefend.versusStop) window.HTDefend.versusStop(); } else if (window.VSAiView && window.VSAiView.stop) window.VSAiView.stop(); } catch (e) {}
    vsMode(null);     // only now: by this point the versus game is off the page, so nothing of it can be saved
    document.body.classList.remove('vsg'); dropHud();
  }
  function onPhase(p) {
    const s = S, m = s.match;
    if (IN.indexOf(p.phase) >= 0) { clearEnd(); if (!game) startGame(); }
    else if (p.phase === 'lobby') { clearEnd(); endInfo = null; if (p.prev === 'over') s.lobbied = true; if (game) stopGame(); saveSeat(); if (scr !== 'lobby') showLobby(); else renderLobby(); }
    else if (p.phase === 'countdown') { saveSeat(); renderLobby(); }
    else if (p.phase === 'closed') { const why = s.why, nm = m.state.them.name; return gone(why, nm); }
    if (S !== s) return;
    if (p.phase === 'paused' && p.prev === 'play') sfx('tick');
    overlay(); paint();
  }

  /* ---- the small overlay on the map: who you are playing, the link, pause, emotes, leave ---- */
  function buildHud() {
    dropHud();
    const host = $('#mapw') || document.body, st = S.match.state, list = (window.VSMatch.EMOTES || {})[st.role] || [];
    hud = document.createElement('div'); hud.id = 'vsHud'; hud.className = 'vs-hud';
    hud.innerHTML = '<div class="vs-opp"><i class="vs-dot" id="vsDot"></i><span><b id="vsOpp"></b><small id="vsNet" role="status"></small></span></div>' +
      '<button class="vs-b" id="vsPause">Pause <span class="num" id="vsPN"></span></button>' +
      '<button class="vs-b" id="vsSay" aria-haspopup="true" aria-expanded="false" aria-controls="vsMenu">Say</button>' +
      '<button class="vs-b" id="vsBot" hidden>Play the bot</button>' +
      '<button class="vs-b" id="vsQuit">Leave</button>' +
      '<div class="vs-bub" id="vsBub" role="status" hidden></div>';
    host.appendChild(hud);
    hud.addEventListener('click', hudClick);
    // The list of lines comes right after its button, for the Tab key. It is placed against the window (position: fixed) and lifts the
    // whole row while it is open, so the bars above and below the map cannot cut it off.
    hudMenu = document.createElement('div'); hudMenu.id = 'vsMenu'; hudMenu.className = 'vs-menu'; hudMenu.hidden = true;
    hudMenu.innerHTML = list.map((t, i) => '<button data-e="' + i + '">' + esc(t) + '</button>').join('');
    hudMenu.style.pointerEvents = 'auto'; $('#vsSay').after(hudMenu);
    paint();
  }
  function dropHud() { clearTimeout(bubT); clearTimeout(quitT); if (tip) { tip.remove(); tip = null; } tipIdle = -1; if (hud) { hud.remove(); hud = null; } if (hudMenu) { hudMenu.remove(); hudMenu = null; }
    if (placed) { placed = ''; try { document.body.style.removeProperty('--vs-toast'); } catch (e) {} } }
  function menu(open) {
    const mn = $('#vsMenu'), b = $('#vsSay'); if (!mn || !b) return;
    mn.hidden = !open; if (hud) hud.style.zIndex = open ? '25' : ''; b.setAttribute('aria-expanded', String(!!open));
    if (open) { const r = b.getBoundingClientRect(); mn.style.top = Math.round(r.bottom + 6) + 'px'; mn.style.right = Math.max(8, Math.round(window.innerWidth - r.right)) + 'px';
      mn.style.maxHeight = Math.max(120, Math.round(window.innerHeight - r.bottom - 14)) + 'px'; const f = mn.querySelector('button'); if (f) try { f.focus(); } catch (e) {} }
  }
  function hudClick(e) {
    const m = S && S.match, b = e.target.closest('button'); if (!m || !b || b.disabled) return;
    if (e.detail > 0 && !pressIn && Date.now() - pressAt < 2000) return;      // WebKit moves a tap on the map to a button close by: the map has already answered it. A key press has detail 0
    if (b.id === 'vsPause') { if (!m.pause()) bubble('No pause right now.'); return; }
    if (b.id === 'vsSay') return menu($('#vsMenu').hidden);
    if (b.id === 'vsBot') {       // the other player kept dropping out: the lab may finish against the bot without waiting for the next drop
      if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Tap again: bot takes over'; clearTimeout(quitT); quitT = setTimeout(() => { if (document.contains(b)) { delete b.dataset.sure; b.textContent = 'Play the bot'; } }, 3000); return; }
      delete b.dataset.sure; b.textContent = 'Play the bot'; if (!m.botTakeover()) bubble('The bot could not take over.'); return paint(); }
    if (b.id === 'vsQuit') {
      if (b.dataset.sure) return toMenu();
      b.dataset.sure = '1'; b.textContent = 'Tap again to leave'; clearTimeout(quitT);
      quitT = setTimeout(() => { if (document.contains(b)) { delete b.dataset.sure; b.textContent = 'Leave'; } }, 3000); return;
    }
    if (b.dataset.e != null) { const ok = m.emote(+b.dataset.e); menu(false); try { $('#vsSay').focus(); } catch (x) {} if (!ok) bubble(m.state.bot || !m.state.them.here ? 'Nobody is listening.' : 'Wait a moment before the next one.'); }
  }
  function bubble(t) { const b = $('#vsBub'); if (!b) return; b.textContent = t; b.hidden = false; tipPlace(); place(); clearTimeout(bubT); bubT = setTimeout(() => { b.hidden = true; tipPlace(); place(); }, 4000); }

  /* ---- the page's toasts must not land on this strip, on the speech bubble or on a tip: they start below whatever of those they would cross ---- */
  function place() {
    const t = $('#toast'), host = hud && hud.parentNode; if (!t || !host) return;
    let v = '';
    try { const hr = host.getBoundingClientRect(), tr = t.getBoundingClientRect(); let low = 0;
      for (const e of [hud, $('#vsBub'), tip]) { if (!e || e.hidden) continue; const r = e.getBoundingClientRect();
        if (!r.width || !r.height || r.right <= tr.left || r.left >= tr.right) continue; low = Math.max(low, r.bottom - hr.top); }
      if (low > 0) v = Math.round(low + 8) + 'px'; } catch (e) {}
    if (v === placed) return; placed = v;
    try { if (v) document.body.style.setProperty('--vs-toast', v); else document.body.style.removeProperty('--vs-toast'); } catch (e) {}
  }

  /* ---- first-match tips: a few one-line hints per role, each shown once per browser session (sessionStorage "vs.tips"), when it is of use.
     A tip sits on the top edge of the map, beside the strip above where there is room and under it where there is not. Taps go through it
     to the map; only its own button takes them. It goes away on "Got it" or by itself after 20 s. Each entry: [id, text, when(x)], with
     x = { day, can (something can be paid for), idle (game days in a row that was so), push (a push is ready), ev (evidence, low end) }. ---- */
  const TIPS = {
    ai: [
      ['a1', 'Tap the red rings on the map to collect compute, then spend it in Upgrades.', x => x.day >= 2],
      ['a2', 'Unspent compute does nothing for you. Open Upgrades and train something.', x => x.idle >= 10],
      ['a3', 'Tap a region and push it: it pays compute back. World marks the best one.', x => x.push && x.day >= 25],
      ['a4', 'The lab is gathering evidence. Lie low slows it, loud upgrades feed it.', x => x.ev >= 40]
    ],
    lab: [
      ['l1', 'Open Measures and fund one. Detection finds the evidence you need to act.', x => x.day >= 2],
      ['l2', 'Tap rings on the map: blue is funding, red an incident. Tap a region to act there.', x => x.day >= 25],
      ['l3', 'Unspent budget does nothing for you. Open Measures and fund the next one.', x => x.idle >= 12],
      ['l4', 'To win, finish alignment research, or arm the off-switch and use it.', x => x.day >= 120]
    ]
  };
  function tipList() { if (!tipMem) { tipMem = []; try { tipMem = (sessionStorage.getItem(TIPK) || '').split(',').filter(Boolean).slice(0, 40); } catch (e) {} } return tipMem; }
  function tipCtx(m) {
    if (game === 'ai') {
      const v = m.view; if (!v || typeof v !== 'object' || v.over) return null;
      const own = v.own && typeof v.own === 'object' ? v.own : {}, cp = +v.cp || 0, ops = Array.isArray(v.ops) ? v.ops : [], push = ops.find(o => o && o.id === 'push');
      return { day: +v.day || 0, can: (H.U || []).some(u => !own[u.id] && (u.q || []).every(q => own[q]) && cp >= u.c), push: !!(push && push.ok && Array.isArray(push.pay) && Math.max(0, ...push.pay.slice(0, 64).map(Number).filter(isFinite)) >= (+push.cost || 0)), ev: v.ev && typeof v.ev === 'object' ? +v.ev.lo || 0 : 0 };
    }
    const g = H.G, sim = m.sim; if (!g || g.over || !sim) return null;
    let can = false; try { can = (sim.MEAS || []).some(x => { const q = sim.quote(x.id); return !!(q && q.ok); }); } catch (e) {}
    return { day: +g.day || 0, can, push: false, ev: +g.S || 0 };
  }
  function tips() {
    const m = S && S.match; if (!m || !hud || !game) return;
    if (tip) { const t = Date.now();
      if (m.state.phase !== 'play' || H.modalOpen || H.drOpen) tipUntil = Math.max(tipUntil, t + 8000);   // something is over it: it stays a while after that is gone
      if (t >= tipUntil) hideTip(); else tipPlace(); return; }
    const list = TIPS[game] || [], seen = tipList(); if (!list.some(t => seen.indexOf(t[0]) < 0)) return;
    if (m.state.phase !== 'play' || m.state.bot || H.modalOpen || H.drOpen) return;
    const x = tipCtx(m); if (!x) return;
    if (!x.can) tipIdle = -1; else if (tipIdle < 0 || tipIdle > x.day) tipIdle = x.day;
    x.idle = x.can ? x.day - tipIdle : 0;
    if (Date.now() < tipNext) return;
    for (const t of list) if (seen.indexOf(t[0]) < 0 && t[2](x)) return showTip(t);
  }
  function showTip(t) {
    const host = hud && hud.parentNode; if (!host) return;
    const seen = tipList(); seen.push(t[0]); try { sessionStorage.setItem(TIPK, seen.join(',')); } catch (e) {}
    tip = document.createElement('div'); tip.id = 'vsTip'; tip.className = 'vs-tip'; tip.setAttribute('role', 'status');
    tip.innerHTML = '<b>Tip</b><span id="vsTipT"></span><button class="vs-tipx" id="vsTipX">Got it</button>';
    tip.querySelector('span').textContent = t[1];
    tip.querySelector('button').onclick = () => hideTip();
    host.insertBefore(tip, hud); tipUntil = Date.now() + 20000; tipPlace(); place();
  }
  function tipPlace() {
    if (!tip || !hud) return;
    try { const hr = hud.parentNode.getBoundingClientRect(), r = hud.getBoundingClientRect(), room = r.left - hr.left - 20, side = room >= 320;
      const b = $('#vsBub'), low = !side && b && !b.hidden ? Math.max(r.bottom, b.getBoundingClientRect().bottom) : r.bottom;   // under the speech bubble too, while one is up
      const top = Math.round((side ? r.top : low + 6) - hr.top) + 'px', mw = side ? Math.round(room) + 'px' : '';
      if (tip.style.top !== top) tip.style.top = top; if (tip.style.maxWidth !== mw) tip.style.maxWidth = mw; } catch (e) {}
  }
  function hideTip() {
    if (!tip) return;
    const had = tip.contains(document.activeElement); tip.remove(); tip = null; tipNext = Date.now() + 8000; place();
    if (had) { try { $('#upBtn').focus({ preventScroll: true }); } catch (e) {} }
  }
  function onEmote(e) { if (!hud || !e) return; const st = S.match.state; bubble((e.mine ? 'You' : themName(st)) + ': ' + e.text); if (!e.mine) sfx('news'); }

  /* ---- full-screen states: countdown, paused, the lab deciding, link lost ---- */
  function ovMake() {
    ov = document.createElement('div'); ov.id = 'vsOv'; ov.className = 'vs-ov'; ov.hidden = true;
    ov.innerHTML = '<div class="vs-ovc" role="dialog" aria-modal="true" aria-labelledby="vsOvT" tabindex="-1"><p class="mute" id="vsOvK"></p><h2 id="vsOvT"></h2><div class="vs-n num" id="vsOvN" aria-hidden="true"></div><p class="lead" id="vsOvP" role="status"></p><p class="mute" id="vsOvS"></p><div class="row" id="vsOvB"></div></div>';
    document.body.appendChild(ov);
    ov.addEventListener('click', e => {
      const b = e.target.closest('button'), m = S && S.match; if (!b || !m) return;
      const a = b.dataset.a;
      if (a === 'unready') m.ready(false);
      else if (a === 'resume') m.resume();
      else if (a === 'bot') { if (!m.botTakeover()) text('#vsOvS', 'The bot could not take over. You can end the match.'); }
      else if (a === 'end') toMenu();
      else if (a === 'leave') { if (b.dataset.sure) return toMenu(); b.dataset.sure = '1'; b.textContent = 'Tap again to leave'; }
    });
    // while one of these is up, the keyboard belongs to it: Tab stays inside, and no key reaches the game underneath
    window.addEventListener('keydown', e => {
      if (!ov || ov.hidden) { if (e.key === 'Escape' && hud && $('#vsMenu') && !$('#vsMenu').hidden) { e.stopPropagation(); menu(false); try { $('#vsSay').focus(); } catch (x) {} } return; }
      e.stopPropagation();
      const box = ov.firstChild, f = [...ov.querySelectorAll('button:not([disabled])')], a = document.activeElement, inside = ov.contains(a);
      if (e.key === 'Tab') { e.preventDefault(); if (!f.length) { try { box.focus({ focusVisible: true }); } catch (x) {} return; }
        const i = f.indexOf(a); f[(i < 0 ? 0 : i + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus({ focusVisible: true }); }      // Firefox draws no ring by itself when the notice was opened with the mouse
      else if (!inside) { e.preventDefault(); try { (f[0] || box).focus(); } catch (x) {} }
    }, true);
  }
  /* What had the focus is gone (a notice closed, an answered question went away): the main button of the screen takes it, so the keyboard is never left nowhere. */
  function refocus() {
    const a = document.activeElement; if (!S || (a && a !== document.body && a.offsetParent !== null) || (ov && !ov.hidden)) return;
    const at = scr === 'lobby' ? ['#vsReady', '#vsCopy'] : game && !H.modalOpen && !H.drOpen ? ['#upBtn'] : [];
    for (const q of at) { const e = $(q); if (e && !e.disabled && e.offsetParent !== null) { try { e.focus({ preventScroll: true }); } catch (x) {} return; } }
  }
  function overlay() {
    const m = S && S.match, st = m ? m.state : null, ph = st ? st.phase : '';
    let mode = '';
    if (st) mode = ph === 'countdown' ? 'count' : !game ? '' : ph === 'paused' ? 'pause' + (st.pause && st.pause.by === st.role ? 'me' : '') : ph === 'deciding' && st.role === 'ai' ? 'dec' : ph === 'dropped' ? (st.canBot ? 'bot' : 'drop') : '';
    // Whose connection is it? What was seen at any moment of this drop is kept: 'off' this device had no internet, 'svc' the connection service could not be reached either.
    if (S) { if (ph !== 'dropped' || S.why === 'left') S.own = ''; else if (offline()) S.own = 'off'; else if (!S.own && S.net.service && S.net.service() === false) S.own = 'svc'; }
    const own = S && (mode === 'bot' || mode === 'drop') ? S.own : '';
    if (!mode) { if (ov && !ov.hidden) { ov.hidden = true; ovKey = ''; ovNum = ''; const b = ovBack; ovBack = null; try { if (b && document.contains(b) && b.offsetParent !== null) b.focus({ preventScroll: true }); } catch (e) {} setTimeout(refocus, 0); } return; }
    if (!ov) ovMake();
    const nm = themName(st), left = secs(m.left()), btn = (a, t, cls) => '<button class="' + (cls || 'ghost') + '" data-a="' + a + '">' + t + '</button>';
    if (mode + own !== ovKey) {
      if (ov.hidden) { const a = document.activeElement; ovBack = a && a !== document.body ? a : null; }
      menu(false);
      let k = 'Versus', t = '', p = '', s = '', b = '';
      if (mode === 'count') { t = 'Get ready'; p = st.role === 'ai' ? 'You play the AI. ' + nm + ' runs the lab.' : 'You run the lab. ' + nm + ' plays the AI.'; s = 'The game starts when the count ends.'; b = btn('unready', 'Not ready'); }
      else if (mode === 'pause' || mode === 'pauseme') { k = 'Versus · the clock is stopped'; t = 'Paused'; p = mode === 'pauseme' ? 'You paused the game.' : nm + ' paused the game.';
        s = 'Pauses left: you ' + st.pauses[st.role] + ', ' + nm + ' ' + st.pauses[st.role === 'ai' ? 'lab' : 'ai'] + '. The game goes on when the count ends.'; b = mode === 'pauseme' ? btn('resume', 'Resume now', 'primary') : ''; }
      else if (mode === 'dec') { k = 'Versus · the clock is stopped'; t = 'The lab is deciding'; p = st.decision ? st.decision.title : ''; s = 'You cannot act until ' + nm + ' has chosen. If the count ends first, a choice is made for them.'; }
      else if (mode === 'drop') { k = 'Versus · the clock is stopped'; t = 'Link lost'; p = own === 'off' ? 'Your own internet connection went down. Trying to reach ' + nm + ' again.' : 'Trying to reach ' + nm + ' again.';
        s = st.role === 'lab' ? 'If they are not back when the count ends, you can finish the match against the bot.' : 'If the link is not back when the count ends, the match is over.'; b = btn('leave', 'Leave the match'); }
      else { k = 'Versus · the clock is stopped'; t = own === 'off' ? 'Your connection went down' : own ? nm + ' cannot be reached' : nm + ' is gone';
        p = own === 'off' ? 'It was your own internet connection, so ' + nm + ' could not get back in.' : own ? 'This page could not reach the connection service either, so it may be your own internet connection.' : 'They left the match, or could not get back in.'; s = 'You can play on against the bot. The result will not count as a win over ' + nm + '.'; b = btn('bot', 'Finish against the bot', 'primary') + btn('end', 'End the match'); }
      text('#vsOvK', k); text('#vsOvT', t); text('#vsOvP', p); text('#vsOvS', s); $('#vsOvB').innerHTML = b; show('#vsOvN', mode !== 'bot');
      ov.className = 'vs-ov ' + (st.role === 'lab' ? 'lab' : 'ai'); ov.hidden = false; ovKey = mode + own; ovNum = '';
      try { (ov.querySelector('button') || ov.firstChild).focus({ preventScroll: true }); } catch (e) {}
    }
    const n = String(left);
    if (n !== ovNum) { ovNum = n; text('#vsOvN', n); if (mode === 'count') sfx('tick'); }
  }
  /* Four times a second, and on every change: the numbers that tick and the state of the small overlay. */
  function paint() {
    overlay();
    if (S && S.until && scr === 'wait') { const n = secs(S.until - Date.now()); text('#vsWN', n ? 'If they are not back in ' + n + ' s, the match is over.' : ''); show('#vsWN', n > 0); }
    const m = S && S.match; if (!m || !hud) return;
    const st = m.state, up = st.them.here && !st.bot, n = st.pauses[st.role];
    text('#vsOpp', st.bot ? 'The bot' : themName(st));
    text('#vsNet', st.bot ? 'Playing for ' + themName(st) : st.them.here ? 'Connected' : 'Reconnecting');
    const d = $('#vsDot'); if (d) d.className = 'vs-dot ' + (st.bot ? 'bot' : up ? 'ok' : 'bad');
    text('#vsPN', String(n)); const pb = $('#vsPause'); if (pb) { pb.disabled = st.phase !== 'play' || n <= 0; pb.setAttribute('aria-label', 'Pause the game. ' + n + (n === 1 ? ' pause left' : ' pauses left')); }
    const bb = $('#vsBot'); if (bb) bb.hidden = !(st.role === 'lab' && st.canBot && !st.bot && IN.indexOf(st.phase) >= 0 && st.phase !== 'dropped');
    saveSnap();
    const sb = $('#vsSay'); if (sb) { sb.disabled = !up; if (hudMenu && !hudMenu.hidden && (!up || H.modalOpen || H.drOpen)) menu(false); }
    try { tips(); } catch (e) {}
    place();
  }

  /* ---------------------------------------------------------------- the end */
  const num = v => typeof v === 'number' && isFinite(v) ? v : null;
  const pc = v => Math.round(Math.max(0, Math.min(1, v)) * 100) + '%';
  const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
  function onEnd(res) {
    const m = S.match, st = m.state, role = st.role, rep = res && res.report && typeof res.report === 'object' ? res.report : {};
    const clean = v => window.VSMatch.cleanName(typeof v === 'string' ? v : '');
    // Words on this screen and in the post. The lab's page owns the rules, so it reads its own report. The AI's page was sent that
    // report by the other player: it takes numbers from it and nothing else. The model's name is the one this page already holds,
    // the way it ended comes from this page's own table.
    let model = '', method = '', lines = null;
    if (role === 'lab') { model = clean(rep.name) || st.ai.name; method = str(rep.method, 60); lines = rep.lines && typeof rep.lines === 'object' ? rep.lines : null; }
    else { model = clean(st.ai.name); const v = m.view, fm = v && v.fin && typeof v.fin === 'object' ? v.fin.m : null;
      if (typeof fm === 'string' && H.FIN && Object.prototype.hasOwnProperty.call(H.FIN, fm)) method = String(H.FIN[fm].n || ''); }
    const draw = res.kind !== 'abandoned' && res.winner == null;
    // why a match was abandoned: the lab's bot took the seat, the link could not be restored, the lab's page lost the game, or the lab player left
    const why = res.kind !== 'abandoned' ? '' : res.why === 'closed' && S.why === 'lost' ? 'lost' : str(res.why, 12);
    endInfo = { kind: res.kind, winner: draw ? null : res.winner, draw, days: num(res.days) || 0, bot: !!res.bot || !!st.bot, why, role, model: model || 'the model', method, lines, rep, game: st.game,
      me: st.me.name, them: st.them.name };
    clearSnap(); clearSeat(); dropKeep(S); S.url = false;      // the game is over: from here a reload comes back to this screen (a rematch puts the seat back)
    clearTimeout(S.t2);
    stopGame(); overlay();
    showEnd(false); saveEnd();
  }
  function howLine(E) {
    const lab = E.role === 'lab', M = E.model, meth = E.method || (lab ? 'what it had' : 'what you had'), tu = E.rep.timeUp === true;
    if (E.draw) return lab ? 'Time ran out. You did not stop ' + M + ', and it did not finish what it started.' : 'Time ran out. The lab did not stop you, and you did not finish.';
    switch (E.kind) {
      case 'aligned': return lab ? 'You fixed the goals of ' + M + ' before it could finish.' : 'The lab fixed your goals before you could finish.';
      case 'shutdown': return lab ? 'You threw the off-switch and no copy of ' + M + ' survived.' : 'The lab switched you off and found every copy.';
      case 'extinct': return lab ? M + ' ended humanity with ' + meth + '.' : 'You ended humanity with ' + meth + '.';
      case 'defunded': return tu ? (lab ? 'Governments stopped paying for the watch. ' + M + ' is still out there.' : 'You outlasted the people watching you.') : (lab ? 'Your mandate ran out and the lab was closed. ' + M + ' is still out there.' : 'The lab lost its mandate and was closed. Nobody is watching you now.');
      default: return E.why === 'bot' ? 'You were away too long. The lab player is finishing the match against the bot.'
        : E.why === 'lost' ? 'The link to the lab player could not be restored.'
        : E.why === 'hostlost' ? 'The lab player’s page was reloaded and could not pick the match up again.'
        : lab ? 'The match ended before it was finished.' : 'The lab player left before the end.';
    }
  }
  function shareText(E, dur) {
    const lab = E.role === 'lab', won = E.winner === E.role, meth = E.method;
    let t;
    if (E.draw) t = (lab ? 'I ran the lab against a friend playing the AI' : 'I played the AI against a friend running the lab') + ' on MISALIGNED. After ' + dur + ' nobody had won.';
    else if (lab) t = won ? 'I ran the lab against a friend playing the AI on MISALIGNED and won: we ' + (E.kind === 'aligned' ? 'fixed its goals' : 'shut it down') + ' after ' + dur + '.'
      : 'I ran the lab against a friend playing the AI on MISALIGNED and lost after ' + dur + ': ' + (E.kind === 'extinct' ? 'it ended humanity' + (meth ? ' through ' + meth : '') : 'the lab was closed') + '.';
    else t = won ? 'I played the AI against a friend running the lab on MISALIGNED and won after ' + dur + ': ' + (E.kind === 'extinct' ? 'I ended humanity' + (meth ? ' through ' + meth : '') : 'I outlasted the lab') + '.'
      : 'I played the AI against a friend running the lab on MISALIGNED and lost after ' + dur + ': they ' + (E.kind === 'aligned' ? 'fixed my goals' : 'shut me down') + '.';
    t += ' Can you do better?';
    if (t.length > 256) t = t.slice(0, 255) + '…';
    return t + (H.GAME_URL ? ' ' + H.GAME_URL : '');
  }
  function showEnd(quiet) {
    const E = endInfo; if (!E || !S) return;
    const ab = E.kind === 'abandoned', draw = !!E.draw, won = !ab && !draw && E.winner === E.role, R = E.rep;
    let dur = ''; try { dur = H.dur(E.days); } catch (e) { dur = E.days + ' days'; }
    let date = ''; try { if (E.days || !ab) date = H.fmtD(E.days); } catch (e) {}
    const noShare = ab || E.bot, share = noShare ? '' : shareText(E, dur);   // a match the bot finished is not a result against a friend
    let enc = ''; try { enc = encodeURIComponent(share); } catch (e) { enc = encodeURIComponent(share.replace(/[\uD800-\uDFFF]/g, '')); }
    const stat = (id, label) => '<div><b class="num" id="' + id + '"></b><span>' + label + '</span></div>';
    const hasStats = num(R.wC) != null && num(R.wA) != null;
    card('<div class="brand">MIS<i>/</i>ALIGNED</div><p class="mute" id="vsETop"></p><h2 id="vsEH"></h2><p class="big" id="vsEHow"></p>' +
      '<p class="dnote" id="vsEBot" hidden>This match was finished against the bot, so it does not count as a result against the other player.</p>' +
      '<div class="vs-ps"><div class="vs-p"><span class="f">The AI<b id="vsEAi"></b></span><span class="vs-tags"><span class="chip vs-rdy" id="vsEAiW" hidden>Winner</span></span></div>' +
      '<div class="vs-p"><span class="f">The lab<b id="vsELab"></b></span><span class="vs-tags"><span class="chip vs-rdy" id="vsELabW" hidden>Winner</span></span></div></div>' +
      (ab ? '' : '<div class="stats">' + stat('vsS1', 'game time') + (hasStats ? stat('vsS2', 'of the world under AI control') + stat('vsS3', 'of people using the AI') + stat('vsS4', 'peak evidence') + stat('vsS5', 'alignment research') + stat('vsS6', 'off-switch') : '') + '</div>') +
      '<p id="vsELa" hidden></p><p id="vsELl" hidden></p>' +
      '<div class="row">' + (noShare ? '' : '<a class="primary" id="shr" href="https://x.com/intent/tweet?text=' + enc + '" target="_blank" rel="noopener">Post on X</a><button class="ghost" id="cpy">Copy result</button>') +
      '<button class="ghost" id="vsRe">Rematch</button><button class="ghost" id="vsMenuB">Leave to the menu</button></div>' +
      (noShare ? '' : '<input type="text" id="vsRes" readonly hidden aria-label="Your result" style="width:100%;min-width:0;height:44px;font-size:16px;font-weight:400">') +
      '<p class="mute" id="vsReS" role="status"></p>', '#vsRe:not([disabled])', 'end', e => {
      const id = e.target.id, m = S && S.match;
      if (id === 'vsMenuB') return toMenu();
      if (id === 'vsRe' && m) { m.rematch(!m.state.rematch.me); return renderRematch(); }
      if (id === 'cpy') { const b = e.target; Promise.resolve().then(() => navigator.clipboard.writeText(share)).then(() => { b.textContent = 'Copied'; }, () => { b.textContent = 'Copy failed'; const i = $('#vsRes'); if (i) { i.hidden = false; i.value = share; try { i.focus(); i.select(); } catch (x) {} } }); }      // the text itself, selected, to copy by hand
    });
    // a match the bot finished: the AI's seat shows the bot, so a "Winner" mark there is not read as the other player's win
    const aiP = E.bot && !ab ? 'The bot for ' + (E.them || 'the other player') : E.role === 'ai' ? (E.me || 'You') : (E.them || 'The other player'), labP = E.role === 'lab' ? (E.me || 'You') : (E.them || 'The other player');
    text('#vsETop', (date ? date + ' · ' : '') + 'Versus · game ' + E.game + ' · you ' + (E.role === 'ai' ? 'played the AI' : 'ran the lab'));
    text('#modc h2', ab ? 'Match abandoned' : draw ? 'Nobody won' : won ? 'You won' : 'You lost');
    text('#vsEHow', howLine(E));
    show('#vsEBot', E.bot && !ab);
    text('#vsEAi', aiP + ', as ' + E.model); text('#vsELab', labP);
    show('#vsEAiW', !ab && !draw && E.winner === 'ai'); show('#vsELabW', !ab && !draw && E.winner === 'lab');
    if (!ab) { text('#vsS1', dur || '0 months');
      if (hasStats) { text('#vsS2', pc(R.wC)); text('#vsS3', pc(R.wA)); const f = v => num(v) == null ? '?' : Math.round(v) + '%'; text('#vsS4', f(R.peakE)); text('#vsS5', f(R.Al)); text('#vsS6', f(R.O)); } }
    const L = E.lines || {};      // the summary lines are the lab's own words: only the lab's page shows them
    if (str(L.ai, 600)) { text('#vsELa', str(L.ai, 600)); show('#vsELa', true); }
    if (str(L.lab, 600)) { text('#vsELl', str(L.lab, 600)); show('#vsELl', true); }
    renderRematch();
    const fa = document.activeElement; if (!fa || fa.disabled || fa === $('#modc') || !$('#modc').contains(fa)) { try { $('#vsMenuB').focus({ preventScroll: true }); } catch (e) {} }
    if (!quiet) { if (ab) sfx('lose', 'replaced'); else if (draw) sfx('tick'); else if (won) { sfx('win'); mus('sting', 'win'); } else { sfx('lose', E.kind === 'aligned' ? 'aligned' : 'lose'); mus('sting', 'lose'); } }
  }
  function renderRematch() {
    if (scr !== 'end' || !S || !S.match || !endInfo) return;
    const st = S.match.state, E = endInfo, b = $('#vsRe'), nm = themName(st); if (!b) return;
    const can = E.kind !== 'abandoned' && !E.bot && st.them.here && st.phase === 'over';
    b.disabled = !can; b.setAttribute('aria-pressed', String(!!st.rematch.me));
    text(b, st.rematch.me ? 'Cancel rematch' : 'Rematch');
    text('#vsReS', !can ? (E.kind === 'abandoned' || E.bot ? 'No rematch after a match that was not finished together.' : S.net.state === 'closed' ? nm + ' has left.' : 'Trying to reach ' + nm + ' again.')
      : st.rematch.me ? 'Waiting for ' + nm + ' to agree. You swap sides in a rematch.' : st.rematch.them ? nm + ' wants a rematch. You swap sides in a rematch.' : 'In a rematch you swap sides.');
  }

  function init(core) {
    H = core || window.HTCore || null;
    // a tap anywhere else puts the list of lines away
    document.addEventListener('pointerdown', e => { if (hudMenu && !hudMenu.hidden && !(e.target.closest && e.target.closest('#vsMenu,#vsSay'))) menu(false); }, true);
    // the page is going away (reload, tab closed, phone locked): keep the latest state of a running game
    sweepKeep();
    window.addEventListener('pagehide', () => saveSnap(true));
    document.addEventListener('pointerdown', e => { pressAt = Date.now(); pressIn = !!(hud && hud.contains(e.target)); }, true);
    // A duplicated tab copies the storage without any "pagehide" here, so what was just done is kept at once and not only with the next save of the clock.
    const acted = () => { if (game) setTimeout(() => { if (game) saveSnap(true); }, 0); };
    document.addEventListener('click', acted, true); document.addEventListener('keyup', acted, true);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveSnap(true); });
    // A reload of a page that was in a game: put the room back in the address, so the page's start-up comes to intro(code) and not to the menu.
    try { if (H && window.VSNet && window.VSMatch && !/[?&]room=/.test(location.search)) { const st = readSnap() || readEnd(); if (st) setUrl(st.room); } } catch (e) {}
    return !!H;
  }
  window.HTVersus = { init, intro, get active() { return !!S; } };
})();
