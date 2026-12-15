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
  const IN = ['play', 'paused', 'deciding', 'dropped'];
  const $ = s => document.querySelector(s), $$ = s => document.querySelectorAll(s);
  const esc = s => H && H.esc ? H.esc(s) : String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const text = (sel, v) => { const e = typeof sel === 'string' ? $(sel) : sel; if (e && e.textContent !== v) e.textContent = v; return e; };
  const show = (sel, on) => { const e = typeof sel === 'string' ? $(sel) : sel; if (e) e.hidden = !on; return e; };
  const sfx = (f, a) => { try { H.SFX && H.SFX[f] && H.SFX[f](a); } catch (e) {} };
  const mus = (f, a) => { try { const m = window.HTMusic; m && m[f] && m[f](a); } catch (e) {} };
  const LOCAL = /[?&]vsnet=local(&|$)/.test(location.search);
  const secs = ms => Math.max(0, Math.ceil(ms / 1000));
  const roleName = r => r === 'ai' ? 'The AI' : 'The lab';
  const PACE = { slow: ['Slow', 'About 48 game days a minute.'], std: ['Standard', 'About 72 game days a minute.'], fast: ['Fast', 'About 144 game days a minute.'] };
  const DIFF = { easy: ['The lab', 'The AI grows slower.'], norm: ['Nobody', 'An even match.'], hard: ['The AI', 'The AI grows faster.'] };
  const ERR = {
    noroom: ['Room not found', 'There is no room with that code. Check the code, or ask for a new link.'],
    full: ['Room is full', 'That room already has two players.'],
    broker: ['No connection', 'The connection service could not be reached. Check your internet and try again.'],
    unsupported: ['Browser not supported', 'This browser cannot open a direct link to another player. Try a current version of Chrome, Edge, Firefox or Safari.'],
    version: ['Different versions', 'You two have different versions of the game. One of you needs to refresh the page.'],
    timeout: ['Timed out', 'That took too long. Try again.'],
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
    try { const u = new URL(location.href); if (code) u.searchParams.set('room', code); else if (u.searchParams.has('room')) u.searchParams.delete('room'); else return;
      history.replaceState(history.state, '', u.pathname + u.search + u.hash); } catch (e) {}
  }
  function link() { return location.origin + location.pathname + '?room=' + (S ? S.code : '') + (LOCAL ? '&vsnet=local' : ''); }
  function saveName(v) { myName = String(v || '').slice(0, 40); try { sessionStorage.setItem('vs.name', myName); } catch (e) {} }
  const themName = st => st.them.name || 'The other player';

  /* ---------------------------------------------------------------- entry: create or join */
  function intro(code) {
    if (!H) return false;
    if (S) { if (S.match && S.match.state.phase === 'lobby' && scr !== 'lobby') showLobby(); return true; }
    document.body.classList.remove('def');
    if (!window.VSNet || !window.VSMatch) { message('load'); return true; }
    const c = typeof code === 'string' && code ? window.VSNet.clean(code) : '';
    if (c) join(c); else entry(typeof code === 'string' && code ? 'That link has a bad room code. Ask for a new one.' : '', '');
    return true;
  }
  function entry(err, code) {
    leaveRoom();
    card('<p class="mute">Versus · two players</p><h2>Play a friend</h2>' +
      '<p class="lead">One of you is the AI. The other runs the lab that has to stop it. You play at the same time, over a direct link between your two browsers.</p>' +
      '<label class="f" for="vsName">Your name<input type="text" id="vsName" maxlength="16" autocomplete="off" spellcheck="false"></label>' +
      '<div class="vs-two"><div class="vs-box"><h3>Start a room</h3><p class="mute">You get a code and a link to send.</p><button class="primary" id="vsCreate">Create a room</button></div>' +
      '<div class="vs-box"><h3>Join a room</h3><label class="f" for="vsCode">Room code<input type="text" id="vsCode" maxlength="9" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="5 letters"></label>' +
      '<p class="vs-err" id="vsCodeErr" role="alert" hidden></p><button class="primary" id="vsJoin">Join the room</button></div></div>' +
      '<div class="row"><button class="ghost" id="vsBack" data-esc>Back</button></div>' +
      '<p class="mute">Nothing is saved. Your name goes to the other player and nowhere else.</p>', '#vsCreate', 'entry', e => {
      const id = e.target.id;
      if (id === 'vsBack') { closeCard(); return H.intro(); }
      if (id === 'vsCreate') { saveName($('#vsName').value); return create(); }
      if (id === 'vsJoin') return tryJoin();
    });
    $('#vsName').value = myName; if (code) $('#vsCode').value = code;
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
    card('<p class="mute">Versus</p><h2 id="vsWT"></h2><p class="lead" id="vsWM" role="status"></p><div class="row"><button class="ghost" id="vsCancel" data-esc>Cancel</button></div>', '#vsCancel', 'wait',
      e => { if (e.target.id === 'vsCancel') entry('', ''); });
    text('#modc h2', title); text('#vsWM', msg);
  }
  function message(code, retry, back) {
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
    text('#vsWM', why === 'lost' ? 'The link to the other player could not be restored.' : why === 'replaced' ? 'This room was opened again somewhere else.' : (name || 'The other player') + ' left the room.');
  }

  /* ---------------------------------------------------------------- opening a room */
  function create(tries) {
    waiting('Opening a room', 'Reaching the connection service.');
    open(true, window.VSNet.makeCode(), tries || 0);
  }
  function join(code) {
    waiting('Joining room ' + code, 'Looking for the room.');
    open(false, code, 0);
    if (S) setUrl(code);     // a reload of this page comes straight back to the room
  }
  function open(creator, code, tries) {
    leaveRoom(true);
    let net = null;
    try { net = window.VSNet.open({ code, create: creator, transport: LOCAL ? 'local' : 'peer' }); } catch (e) { return message('unsupported'); }
    const s = S = { net, match: null, code, creator, tries, why: '', seen: false };
    const mine = f => a => { if (S === s) f(a); };
    // these are attached before the match attaches its own, so the reason for a close is known when the match reports it
    net.on('error', mine(e => {
      const c = e && e.code || 'broker';
      if (c === 'taken' && creator && tries < 6) return open(true, window.VSNet.makeCode(), tries + 1);   // somebody has that code: quietly take another
      if (creator) message(c, () => create(), null); else message(c, c === 'full' || c === 'unsupported' ? null : () => join(code), () => entry('', code));
    }));
    net.on('close', mine(c => { s.why = c && c.reason || ''; }));
    net.on('open', mine(() => { if (scr === 'wait') showLobby(); }));
    net.on('peer', mine(() => { s.seen = true; if (scr === 'wait') showLobby(); else renderLobby(); }));
    let m = null;
    try { m = window.VSMatch.create({ net, core: H, makeSim: out => window.HTDefend.versusSim(out) }); }
    catch (e) { try { net.close('left'); } catch (x) {} S = null; return message('load'); }
    s.match = m;
    if (myName) m.setName(myName);
    m.on('lobby', mine(() => { if (m.state.them.here) s.seen = true; renderLobby(); renderRematch(); paint(); }));
    m.on('phase', mine(onPhase));
    m.on('end', mine(onEnd));
    m.on('emote', mine(onEmote));
    m.on('net', mine(() => { renderLobby(); paint(); }));
    m.on('error', mine(e => { if (e && e.code === 'sim') { text('#vsHint', 'The game could not start. Press Ready to try again.'); try { H.toast('The game could not start.', 'b', 1); } catch (x) {} } }));
    if (!tickH) tickH = setInterval(paint, 250);
  }
  /* Leave whatever room we are in and put the page back. quiet: keep our card on screen (a new room is being opened). */
  function leaveRoom(quiet) {
    const s = S; S = null; endInfo = null;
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
    card('<p class="mute">Versus · room code</p>' +
      '<div class="vs-room"><b class="num" id="vsCodeBig"></b><button class="ghost" id="vsCopy">Copy link</button></div>' +
      '<input type="text" id="vsLink" readonly hidden aria-label="Link to this room">' +
      '<p class="vs-stat" id="vsStat" role="status"></p>' +
      '<div class="vs-ps"><div class="vs-p"><label class="f" for="vsNm">You<input type="text" id="vsNm" maxlength="16" autocomplete="off" spellcheck="false" placeholder="Your name"></label><span class="vs-tags"><span class="chip" id="vsMeRole"></span><span class="chip" id="vsMeRdy"></span></span></div>' +
      '<div class="vs-p"><span class="f">Other player<b id="vsThNm"></b></span><span class="vs-tags"><span class="chip" id="vsThRole"></span><span class="chip" id="vsThRdy"></span></span></div></div>' +
      '<p class="mute" id="vsLast" hidden></p>' +
      '<div class="f"><b>Who plays what?</b></div>' +
      opts('vsRoles', 'r', [['ai', 'I play the AI', 'Spread, hide, take control.'], ['lab', 'I run the lab', 'Find proof and stop it.'], ['random', 'Random', 'Let chance decide.']]) +
      '<div class="vs-line" id="vsRoleJ" hidden><span id="vsRoleTxt"></span><button class="ghost vs-sm" id="vsSwap">Ask to swap</button></div>' +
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
    if (b.id === 'vsSwap') { m.askSwap(); return renderLobby(); }
    if (b.dataset.sw) { m.answerSwap(b.dataset.sw === '1'); return renderLobby(); }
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
    text(stat, !here ? (S.seen ? nm + ' dropped out. Waiting for them to come back.' : 'Waiting for the other player. Send them the link or the code.')
      : st.phase === 'countdown' ? 'Starting.' : st.me.ready && st.them.ready ? 'Both ready.' : st.me.ready ? 'Waiting for ' + nm + ' to be ready.' : st.them.ready ? nm + ' is ready. Press Ready when you are.' : 'Connected. Settle the sides, then press Ready.');
    if (stat) stat.className = 'vs-stat ' + (here ? 'ok' : 'wait');
    const ni = $('#vsNm'); if (ni && document.activeElement !== ni && ni.value !== st.me.name) ni.value = st.me.name || myName;
    text('#vsThNm', here || S.seen ? (st.them.name || 'No name yet') : 'Not here yet');
    chip('#vsMeRole', roleName(st.role), ai ? 'vs-ai' : 'vs-lab'); chip('#vsThRole', here || S.seen ? roleName(st.them.role) : '', ai ? 'vs-lab' : 'vs-ai');
    chip('#vsMeRdy', st.me.ready ? 'Ready' : 'Not ready', st.me.ready ? 'vs-rdy' : 'vs-no'); chip('#vsThRdy', here ? (st.them.ready ? 'Ready' : 'Not ready') : '', st.them.ready ? 'vs-rdy' : 'vs-no');
    const L = st.last, lw = L && L.kind !== 'abandoned' ? (L.winner === st.role ? nm : 'You') : '';   // the roles have swapped since that game
    show('#vsLast', !!lw); if (lw) text('#vsLast', 'Game ' + st.game + ' is over: ' + (lw === 'You' ? 'you won' : lw + ' won') + '. The sides have swapped for this one.');
    show('#vsRoles', cr); if (cr) press('#vsRoles', 'r', st.role);
    show('#vsRoleJ', !cr);
    if (!cr) { text('#vsRoleTxt', ai ? 'You play the AI. ' + nm + ' runs the lab.' : 'You run the lab. ' + nm + ' plays the AI.');
      const sw = $('#vsSwap'); text(sw, st.swapPending ? 'Asked. Waiting for an answer' : 'Ask to swap'); sw.disabled = !here || st.swapPending || st.phase !== 'lobby'; }
    const ask = cr && st.swapAsked; if (ask) text('#vsAskTxt', nm + ' asks to swap roles.'); show('#vsAsk', ask);
    show('#vsSetC', cr); if (cr) { press('#vsPace', 'pace', st.settings.pace); press('#vsDiff', 'diff', st.settings.diff); }
    show('#vsSetJ', !cr); if (!cr) text('#vsSetJ', 'Pace: ' + PACE[st.settings.pace][0].toLowerCase() + '. Head start: ' + DIFF[st.settings.diff][0].toLowerCase() + '. ' + nm + ' picks these.');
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
    if (IN.indexOf(p.phase) >= 0 && !game) startGame();
    else if (p.phase === 'lobby') { if (game) stopGame(); if (scr !== 'lobby') showLobby(); else renderLobby(); }
    else if (p.phase === 'countdown') renderLobby();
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
      '<button class="vs-b" id="vsQuit">Leave</button>' +
      '<div class="vs-bub" id="vsBub" role="status" hidden></div>';
    host.appendChild(hud);
    hud.addEventListener('click', hudClick);
    // the list of lines hangs off the page itself, so the bars above and below the map cannot cut it off
    hudMenu = document.createElement('div'); hudMenu.id = 'vsMenu'; hudMenu.className = 'vs-menu'; hudMenu.hidden = true;
    hudMenu.innerHTML = list.map((t, i) => '<button data-e="' + i + '">' + esc(t) + '</button>').join('');
    document.body.appendChild(hudMenu); hudMenu.addEventListener('click', hudClick);
    paint();
  }
  function dropHud() { clearTimeout(bubT); clearTimeout(quitT); if (hud) { hud.remove(); hud = null; } if (hudMenu) { hudMenu.remove(); hudMenu = null; } }
  function menu(open) {
    const mn = $('#vsMenu'), b = $('#vsSay'); if (!mn || !b) return;
    mn.hidden = !open; b.setAttribute('aria-expanded', String(!!open));
    if (open) { const r = b.getBoundingClientRect(); mn.style.top = Math.round(r.bottom + 6) + 'px'; mn.style.right = Math.max(8, Math.round(window.innerWidth - r.right)) + 'px';
      mn.style.maxHeight = Math.max(120, Math.round(window.innerHeight - r.bottom - 14)) + 'px'; const f = mn.querySelector('button'); if (f) try { f.focus(); } catch (e) {} }
  }
  function hudClick(e) {
    const m = S && S.match, b = e.target.closest('button'); if (!m || !b || b.disabled) return;
    if (b.id === 'vsPause') { if (!m.pause()) bubble('No pause right now.'); return; }
    if (b.id === 'vsSay') return menu($('#vsMenu').hidden);
    if (b.id === 'vsQuit') {
      if (b.dataset.sure) return toMenu();
      b.dataset.sure = '1'; b.textContent = 'Tap again to leave'; clearTimeout(quitT);
      quitT = setTimeout(() => { if (document.contains(b)) { delete b.dataset.sure; b.textContent = 'Leave'; } }, 3000); return;
    }
    if (b.dataset.e != null) { const ok = m.emote(+b.dataset.e); menu(false); try { $('#vsSay').focus(); } catch (x) {} if (!ok) bubble(m.state.bot || !m.state.them.here ? 'Nobody is listening.' : 'Wait a moment before the next one.'); }
  }
  function bubble(t) { const b = $('#vsBub'); if (!b) return; b.textContent = t; b.hidden = false; clearTimeout(bubT); bubT = setTimeout(() => { b.hidden = true; }, 4000); }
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
      if (e.key === 'Tab') { e.preventDefault(); if (!f.length) { try { box.focus(); } catch (x) {} return; }
        const i = f.indexOf(a); f[(i < 0 ? 0 : i + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus(); }
      else if (!inside) { e.preventDefault(); try { (f[0] || box).focus(); } catch (x) {} }
    }, true);
  }
  function overlay() {
    const m = S && S.match, st = m ? m.state : null, ph = st ? st.phase : '';
    let mode = '';
    if (st) mode = ph === 'countdown' ? 'count' : !game ? '' : ph === 'paused' ? 'pause' + (st.pause && st.pause.by === st.role ? 'me' : '') : ph === 'deciding' && st.role === 'ai' ? 'dec' : ph === 'dropped' ? (st.canBot ? 'bot' : 'drop') : '';
    if (!mode) { if (ov && !ov.hidden) { ov.hidden = true; ovKey = ''; ovNum = ''; const b = ovBack; ovBack = null; try { if (b && document.contains(b) && b.offsetParent !== null) b.focus({ preventScroll: true }); } catch (e) {} } return; }
    if (!ov) ovMake();
    const nm = themName(st), left = secs(m.left()), btn = (a, t, cls) => '<button class="' + (cls || 'ghost') + '" data-a="' + a + '">' + t + '</button>';
    if (mode !== ovKey) {
      if (ov.hidden) { const a = document.activeElement; ovBack = a && a !== document.body ? a : null; }
      menu(false);
      let k = 'Versus', t = '', p = '', s = '', b = '';
      if (mode === 'count') { t = 'Get ready'; p = st.role === 'ai' ? 'You play the AI. ' + nm + ' runs the lab.' : 'You run the lab. ' + nm + ' plays the AI.'; s = 'The game starts when the count ends.'; b = btn('unready', 'Not ready'); }
      else if (mode === 'pause' || mode === 'pauseme') { k = 'Versus · the clock is stopped'; t = 'Paused'; p = mode === 'pauseme' ? 'You paused the game.' : nm + ' paused the game.';
        s = 'Pauses left: you ' + st.pauses[st.role] + ', ' + nm + ' ' + st.pauses[st.role === 'ai' ? 'lab' : 'ai'] + '. The game goes on when the count ends.'; b = mode === 'pauseme' ? btn('resume', 'Resume now', 'primary') : ''; }
      else if (mode === 'dec') { k = 'Versus · the clock is stopped'; t = 'The lab is deciding'; p = st.decision ? st.decision.title : ''; s = 'You cannot act until ' + nm + ' has chosen. If the count ends first, a choice is made for them.'; }
      else if (mode === 'drop') { k = 'Versus · the clock is stopped'; t = 'Link lost'; p = 'Trying to reach ' + nm + ' again.';
        s = st.role === 'lab' ? 'If they are not back when the count ends, you can finish the match against the bot.' : 'If the link is not back when the count ends, the match is over.'; b = btn('leave', 'Leave the match'); }
      else { k = 'Versus · the clock is stopped'; t = nm + ' is gone'; p = 'They left the match, or could not get back in.'; s = 'You can play on against the bot. The result will not count as a win over ' + nm + '.'; b = btn('bot', 'Finish against the bot', 'primary') + btn('end', 'End the match'); }
      text('#vsOvK', k); text('#vsOvT', t); text('#vsOvP', p); text('#vsOvS', s); $('#vsOvB').innerHTML = b; show('#vsOvN', mode !== 'bot');
      ov.className = 'vs-ov ' + (st.role === 'lab' ? 'lab' : 'ai'); ov.hidden = false; ovKey = mode; ovNum = '';
      try { (ov.querySelector('button') || ov.firstChild).focus({ preventScroll: true }); } catch (e) {}
    }
    const n = String(left);
    if (n !== ovNum) { ovNum = n; text('#vsOvN', n); if (mode === 'count') sfx('tick'); }
  }
  /* Four times a second, and on every change: the numbers that tick and the state of the small overlay. */
  function paint() {
    overlay();
    const m = S && S.match; if (!m || !hud) return;
    const st = m.state, up = st.them.here && !st.bot, n = st.pauses[st.role];
    text('#vsOpp', st.bot ? 'The bot' : themName(st));
    text('#vsNet', st.bot ? 'Playing for ' + themName(st) : st.them.here ? 'Connected' : 'Reconnecting');
    const d = $('#vsDot'); if (d) d.className = 'vs-dot ' + (st.bot ? 'bot' : up ? 'ok' : 'bad');
    text('#vsPN', String(n)); const pb = $('#vsPause'); if (pb) { pb.disabled = st.phase !== 'play' || n <= 0; pb.setAttribute('aria-label', 'Pause the game. ' + n + (n === 1 ? ' pause left' : ' pauses left')); }
    const sb = $('#vsSay'); if (sb) { sb.disabled = !up; if (hudMenu && !hudMenu.hidden && (!up || H.modalOpen || H.drOpen)) menu(false); }
  }

  /* ---------------------------------------------------------------- the end */
  const num = v => typeof v === 'number' && isFinite(v) ? v : null;
  const pc = v => Math.round(Math.max(0, Math.min(1, v)) * 100) + '%';
  const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
  function onEnd(res) {
    const st = S.match.state, role = st.role, rep = res && res.report && typeof res.report === 'object' ? res.report : {};
    const model = str(rep.name, 24) || st.ai.name || 'the model';
    endInfo = { kind: res.kind, winner: res.winner, days: num(res.days) || 0, bot: !!res.bot || !!st.bot, why: res.why || '', role, model, rep, game: st.game,
      me: st.me.name, them: st.them.name };
    stopGame(); overlay();
    showEnd(false);
  }
  function howLine(E) {
    const lab = E.role === 'lab', M = E.model, meth = str(E.rep.method, 60) || 'what it had', tu = !!E.rep.timeUp;
    switch (E.kind) {
      case 'aligned': return lab ? 'You fixed the goals of ' + M + ' before it could finish.' : 'The lab fixed your goals before you could finish.';
      case 'shutdown': return lab ? 'You threw the off-switch and no copy of ' + M + ' survived.' : 'The lab switched you off and found every copy.';
      case 'extinct': return lab ? M + ' ended humanity with ' + meth + '.' : 'You ended humanity with ' + meth + '.';
      case 'defunded': return tu ? (lab ? 'Governments stopped paying for the watch. ' + M + ' is still out there.' : 'You outlasted the people watching you.') : (lab ? 'Your mandate ran out and the lab was closed. ' + M + ' is still out there.' : 'The lab lost its mandate and was closed. Nobody is watching you now.');
      default: return E.why === 'bot' ? 'You were away too long. The lab player is finishing the match against the bot.' : 'The lab player left before the end.';
    }
  }
  function shareText(E, dur) {
    const lab = E.role === 'lab', won = E.winner === E.role, meth = str(E.rep.method, 60);
    let t;
    if (lab) t = won ? 'I ran the lab against a friend playing the AI on MISALIGNED and won: we ' + (E.kind === 'aligned' ? 'fixed its goals' : 'shut it down') + ' after ' + dur + '.'
      : 'I ran the lab against a friend playing the AI on MISALIGNED and lost after ' + dur + ': ' + (E.kind === 'extinct' ? 'it ended humanity' + (meth ? ' through ' + meth : '') : 'the lab was closed') + '.';
    else t = won ? 'I played the AI against a friend running the lab on MISALIGNED and won after ' + dur + ': ' + (E.kind === 'extinct' ? 'I ended humanity' + (meth ? ' through ' + meth : '') : 'I outlasted the lab') + '.'
      : 'I played the AI against a friend running the lab on MISALIGNED and lost after ' + dur + ': they ' + (E.kind === 'aligned' ? 'fixed my goals' : 'shut me down') + '.';
    t += ' Can you do better?';
    if (t.length > 256) t = t.slice(0, 255) + '…';
    return t + (H.GAME_URL ? ' ' + H.GAME_URL : '');
  }
  function showEnd(quiet) {
    const E = endInfo; if (!E || !S) return;
    const ab = E.kind === 'abandoned', won = !ab && E.winner === E.role, R = E.rep;
    let dur = ''; try { dur = H.dur(E.days); } catch (e) { dur = E.days + ' days'; }
    let date = ''; try { date = H.fmtD(E.days); } catch (e) {}
    const noShare = ab || E.bot, share = noShare ? '' : shareText(E, dur);   // a match the bot finished is not a result against a friend
    let enc = ''; try { enc = encodeURIComponent(share); } catch (e) { enc = encodeURIComponent(share.replace(/[\uD800-\uDFFF]/g, '')); }
    const stat = (id, label) => '<div><b class="num" id="' + id + '"></b><span>' + label + '</span></div>';
    const hasStats = num(R.wC) != null && num(R.wA) != null;
    card('<div class="brand">MIS<i>/</i>ALIGNED</div><p class="mute" id="vsETop"></p><h2 id="vsEH"></h2><p class="big" id="vsEHow"></p>' +
      '<p class="dnote" id="vsEBot" hidden>This match was finished against the bot, so it does not count as a win over the other player.</p>' +
      '<div class="vs-ps"><div class="vs-p"><span class="f">The AI<b id="vsEAi"></b></span><span class="vs-tags"><span class="chip vs-rdy" id="vsEAiW" hidden>Winner</span></span></div>' +
      '<div class="vs-p"><span class="f">The lab<b id="vsELab"></b></span><span class="vs-tags"><span class="chip vs-rdy" id="vsELabW" hidden>Winner</span></span></div></div>' +
      (ab ? '' : '<div class="stats">' + stat('vsS1', 'game time') + (hasStats ? stat('vsS2', 'of the world under AI control') + stat('vsS3', 'of people using the AI') + stat('vsS4', 'peak evidence') + stat('vsS5', 'alignment research') + stat('vsS6', 'off-switch') : '') + '</div>') +
      '<p id="vsELa" hidden></p><p id="vsELl" hidden></p>' +
      '<div class="row">' + (noShare ? '' : '<a class="primary" id="shr" href="https://x.com/intent/tweet?text=' + enc + '" target="_blank" rel="noopener">Post on X</a><button class="ghost" id="cpy">Copy result</button>') +
      '<button class="ghost" id="vsRe">Rematch</button><button class="ghost" id="vsMenuB">Leave to the menu</button></div>' +
      '<p class="mute" id="vsReS" role="status"></p>', '#vsRe:not([disabled])', 'end', e => {
      const id = e.target.id, m = S && S.match;
      if (id === 'vsMenuB') return toMenu();
      if (id === 'vsRe' && m) { m.rematch(!m.state.rematch.me); return renderRematch(); }
      if (id === 'cpy') { const b = e.target; Promise.resolve().then(() => navigator.clipboard.writeText(share)).then(() => { b.textContent = 'Copied'; }, () => { b.textContent = 'Copy failed'; }); }
    });
    const aiP = E.role === 'ai' ? (E.me || 'You') : (E.them || 'The other player'), labP = E.role === 'lab' ? (E.me || 'You') : (E.them || 'The other player');
    text('#vsETop', (date ? date + ' · ' : '') + 'Versus · game ' + E.game + ' · you ' + (E.role === 'ai' ? 'played the AI' : 'ran the lab'));
    text('#modc h2', ab ? 'Match abandoned' : won ? 'You won' : 'You lost');
    text('#vsEHow', howLine(E));
    show('#vsEBot', E.bot && !ab);
    text('#vsEAi', aiP + ', as ' + E.model); text('#vsELab', labP);
    show('#vsEAiW', E.winner === 'ai'); show('#vsELabW', E.winner === 'lab');
    if (!ab) { text('#vsS1', dur || '0 months');
      if (hasStats) { text('#vsS2', pc(R.wC)); text('#vsS3', pc(R.wA)); const f = v => num(v) == null ? '?' : Math.round(v) + '%'; text('#vsS4', f(R.peakE)); text('#vsS5', f(R.Al)); text('#vsS6', f(R.O)); } }
    const L = R.lines && typeof R.lines === 'object' ? R.lines : {};
    if (str(L.ai, 600)) { text('#vsELa', str(L.ai, 600)); show('#vsELa', true); }
    if (str(L.lab, 600)) { text('#vsELl', str(L.lab, 600)); show('#vsELl', true); }
    renderRematch();
    const fa = document.activeElement; if (!fa || fa.disabled || fa === $('#modc') || !$('#modc').contains(fa)) { try { $('#vsMenuB').focus({ preventScroll: true }); } catch (e) {} }
    if (!quiet) { if (ab) sfx('lose', 'replaced'); else if (won) { sfx('win'); mus('sting', 'win'); } else { sfx('lose', E.kind === 'aligned' ? 'aligned' : 'lose'); mus('sting', 'lose'); } }
  }
  function renderRematch() {
    if (scr !== 'end' || !S || !S.match || !endInfo) return;
    const st = S.match.state, E = endInfo, b = $('#vsRe'), nm = themName(st); if (!b) return;
    const can = E.kind !== 'abandoned' && !E.bot && st.them.here && st.phase === 'over';
    b.disabled = !can; b.setAttribute('aria-pressed', String(!!st.rematch.me));
    text(b, st.rematch.me ? 'Cancel rematch' : 'Rematch');
    text('#vsReS', !can ? (E.kind === 'abandoned' || E.bot ? 'No rematch after a match that was not finished together.' : nm + ' has left.')
      : st.rematch.me ? 'Waiting for ' + nm + ' to agree. You swap sides in a rematch.' : st.rematch.them ? nm + ' wants a rematch. You swap sides in a rematch.' : 'In a rematch you swap sides.');
  }

  function init(core) {
    H = core || window.HTCore || null;
    // a tap anywhere else puts the list of lines away
    document.addEventListener('pointerdown', e => { if (hudMenu && !hudMenu.hidden && !(e.target.closest && e.target.closest('#vsMenu,#vsSay'))) menu(false); }, true);
    return !!H;
  }
  window.HTVersus = { init, intro, get active() { return !!S; } };
})();
