/* Misaligned, Versus mode: transport (VSNet).
 *
 * A small session state machine over a transport interface. Three transports:
 *   'peer'   WebRTC data channel through PeerJS's public broker (window.Peer, vendored in versus/vendor/)
 *   'local'  BroadcastChannel, two tabs of the same browser (tests, ?vsnet=local)
 *   object   anything a test injects (see "Transport interface" below)
 *
 * A page can be reloaded and come back to its seat. The joiner keeps a random seat token in sessionStorage
 * ("vsnet.tok.<CODE>") and shows it again. The creator registers the room again under the same code and keeps
 * the token of its guest ("vsnet.host.<CODE>"), so the room that comes back only lets that same guest in.
 * The other side hears 'drop', then 'back' {fresh: true}. Both keys are removed when the session ends.
 *
 * Nothing about the player goes into the peer id or connection metadata. The room peer id is
 * "misaligned-vs-<CODE>", the joiner's peer id is random. Incoming data is only ever treated as JSON data.
 *
 * A page that comes back like that passes `back`, the time in ms it may keep trying: while it is still opening, a room that is
 * not there yet, a code the broker has not let go of, or a broker that does not answer is tried again every 2 s instead of
 * being an error (event 'retry' {code} each time). Without `back` the first failure ends the session, as a new visitor expects.
 * A creator that comes back keeps the other seat for the guest it had, for T.redial. After that anybody with the link may take it,
 * unless `hold` is set (a game is running, and the seat in it is nobody else's).
 * close('replaced') lets go of the link without a goodbye and without forgetting the seat: another tab of this player has
 * taken it over, and the other side only sees a short drop.
 *
 * Transport interface (what a fake must implement):
 *   host(code, cb)  register room <code>. cb.open() once registered, cb.link(link) for every visitor whose
 *                   link is open, cb.error(code, msg) if it cannot register ('taken'|'broker'|'unsupported').
 *                   May be called again after such an error. The transport keeps the room registered by itself until close().
 *   dial(code, cb)  one attempt to reach room <code>. cb.link(link) when open, or cb.error(code, msg)
 *                   ('noroom'|'broker'|'unsupported'|'timeout'). Returns {cancel()}.
 *   close()         drop everything.
 *   Optional: cb.nopath() in host() when a visitor was heard of but no link to it can be made (event 'nopath' {} while waiting);
 *   why() -> 'nopath'|'noanswer'|'' for a dial that is taking long; up() -> is the connection service there (see S.service()).
 *   link = { send(obj), close(), ondata: null, onclose: null }   the session sets ondata(obj) and onclose().
 *   A link is reliable and ordered, carries JSON-safe objects under 16 KB each, and may die silently.
 *
 * Limits on what the other side can make this page do: at most 4 visitors waiting to say hello; a seat that was
 * just taken over cannot be taken over again for 2 s (the newcomer is told 'busy' and tries again); more than
 * about 200 frames a second, after a burst of 1200, and the link is dropped (stats.flood counts these).
 */
(function (root) {
  'use strict';

  var V = 1;                                  // protocol version
  var ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ';      // no I, L, O
  var ROOM = 'misaligned-vs-';
  var JOIN = 'misaligned-vsj-';
  var MAX = 65536;                            // largest message, measured as JSON text length
  var CHUNK = 4000;                           // PeerJS JSON channels refuse frames of 16300 bytes or more
  var NMAX = Math.ceil((MAX + 64) / (CHUNK - 1)) + 1;
  var QCAP = 256;                             // messages held while not linked
  var TYPEMAX = 40;
  var T = {
    tick: 500,        // housekeeping interval
    beat: 2000,       // heartbeat
    silence: 6000,    // no frame for this long: drop
    redial: 60000,    // how long a dropped session keeps trying
    retry: 2000,      // pause between redial attempts
    attempt: 9000,    // one redial attempt may take this long
    hello: 5000,      // handshake must finish in this time once a link is open
    openWait: 20000,  // creating or joining must get somewhere in this time
    flush: 300,       // let a last frame leave before closing a link
    rehello: 2000     // a seat that was just taken over cannot be taken over again for this long
  };
  var PENDMAX = 4;                            // visitors that have not said hello yet
  var RATE = 200, BURST = 1200;               // frames a second the other side may send, and how many at once (a queue being flushed)

  function isObj(o) {
    if (o === null || typeof o !== 'object' || Array.isArray(o)) return false;
    var p = Object.getPrototypeOf(o);
    return p === Object.prototype || p === null;
  }
  function isInt(n) { return typeof n === 'number' && isFinite(n) && Math.floor(n) === n; }

  function rand(n, alphabet) {
    alphabet = alphabet || 'abcdefghijklmnopqrstuvwxyz0123456789';
    var out = '', i, buf = null, c = root.crypto;
    if (c && typeof c.getRandomValues === 'function') {
      try { buf = new Uint32Array(n); c.getRandomValues(buf); } catch (e) { buf = null; }
    }
    for (i = 0; i < n; i++) {
      var r = buf ? buf[i] / 4294967296 : Math.random();
      out += alphabet.charAt(Math.floor(r * alphabet.length));
    }
    return out;
  }

  function makeCode() { return rand(5, ALPHA); }

  function clean(str) {
    if (typeof str !== 'string') return '';
    var s = str.toUpperCase().replace(/[\s\-_.]/g, '');
    if (s.length !== 5) return '';
    for (var i = 0; i < 5; i++) if (ALPHA.indexOf(s.charAt(i)) < 0) return '';
    return s;
  }

  var realTimers = {
    setTimeout: function (f, ms) { return setTimeout(f, ms); },
    clearTimeout: function (h) { clearTimeout(h); },
    setInterval: function (f, ms) { return setInterval(f, ms); },
    clearInterval: function (h) { clearInterval(h); }
  };

  /* ---------- transport: PeerJS ---------- */

  function mapPeerError(type) {
    switch (type) {
      case 'unavailable-id': return 'taken';
      case 'browser-incompatible': return 'unsupported';
      case 'network': case 'server-error': case 'socket-error': case 'socket-closed':
      case 'invalid-id': case 'invalid-key': case 'ssl-unavailable': return 'broker';
      default: return '';   // 'peer-unavailable' is handled by the dialler; 'webrtc', 'disconnected' are not fatal
    }
  }

  function makePeerTransport(factory, timers) {
    var P = factory;
    if (!P) {
      if (typeof root.Peer !== 'function' || typeof root.RTCPeerConnection === 'undefined') return null;
      P = function (id, o) { return new root.Peer(id, o); };
    }
    var closed = false, hostPeer = null, joinPeer = null, keeper = null, curDial = null;

    /* PeerJS says so when ICE has given up: the two browsers found each other, but no direct way between their networks. */
    function noPath(e) { return !!e && e.type === 'negotiation-failed'; }

    /* Chrome ends in connectionState 'failed' while its iceConnectionState only says 'disconnected', which PeerJS does not report. */
    function onPathFailed(conn, fn) {
      var pc = conn.peerConnection; if (!pc || typeof pc.addEventListener !== 'function') return;
      pc.addEventListener('connectionstatechange', function () { if (pc.connectionState === 'failed') fn(); });
    }

    function wrap(conn) {
      var l = { ondata: null, onclose: null, dead: false };
      l.send = function (o) { if (!l.dead) conn.send(o); };
      l.close = function () { l.dead = true; try { conn.close(); } catch (e) {} };
      conn.on('data', function (d) { if (!l.dead && l.ondata) l.ondata(d); });
      conn.on('close', function () { if (l.dead) return; l.dead = true; if (l.onclose) l.onclose(); });
      return l;
    }

    function host(code, cb) {
      var opened = false, failed = false;
      if (keeper !== null) { timers.clearInterval(keeper); keeper = null; }       // a second try after an error
      if (hostPeer) { var old = hostPeer; hostPeer = null; try { old.destroy(); } catch (e) {} }
      function make() {
        var p;
        try { p = P(ROOM + code, { debug: 0 }); }   // default host, key and ICE servers
        catch (e) { if (!opened && !failed) { failed = true; cb.error('unsupported', String(e && e.message || e)); } return; }
        hostPeer = p;
        p.on('open', function () {
          if (closed || p !== hostPeer || opened) return;
          opened = true; cb.open();
        });
        p.on('connection', function (conn) {
          if (closed || p !== hostPeer) { try { conn.close(); } catch (e) {} return; }
          var l = wrap(conn), told = false, late = null;
          var blocked = function () { if (late !== null) { timers.clearTimeout(late); late = null; } if (told || closed) return; told = true; if (cb.nopath) cb.nopath(); };
          late = timers.setTimeout(blocked, 18000);     // neither open nor given up: some browsers never say that it failed
          conn.on('error', function (e) { if (noPath(e)) blocked(); });
          onPathFailed(conn, blocked);
          conn.on('open', function () {
            told = true; if (late !== null) { timers.clearTimeout(late); late = null; }
            if (closed || conn.serialization !== 'json') { l.close(); return; }
            cb.link(l);
          });
        });
        p.on('error', function (e) {
          if (closed || p !== hostPeer || opened || failed) return;   // once open, the keeper below repairs things
          var c = mapPeerError(e && e.type);
          if (c) { failed = true; cb.error(c, String(e && e.message || c)); }
        });
      }
      make();
      // The broker link can die while the data channel lives. Keep the room id registered.
      keeper = timers.setInterval(function () {
        if (closed || failed || !opened) return;
        var p = hostPeer;
        if (!p || p.destroyed) make();
        else if (p.disconnected) { try { p.reconnect(); } catch (e) {} }
      }, 3000);
    }

    function wireJoiner(p) {
      p.on('open', function () {
        if (closed || p !== joinPeer) return;
        if (curDial && !curDial.conn) curDial.go(p);
      });
      p.on('error', function (e) {
        if (closed || p !== joinPeer || !curDial) return;
        var type = e && e.type, msg = String(e && e.message || type);
        if (type === 'peer-unavailable') curDial.err('noroom', msg);
        else {
          var c = mapPeerError(type);
          if (c) curDial.err(c === 'taken' ? 'broker' : c, msg);
        }
      });
    }

    function dial(code, cb) {
      var a = { done: false, conn: null };
      function fin() { a.done = true; if (curDial === a) curDial = null; }
      a.err = function (c, m) {
        if (a.done || closed) return;
        fin();
        if (a.conn) { try { a.conn.close(); } catch (e) {} }
        cb.error(c, m);
      };
      a.go = function (p) {
        if (a.done || a.conn) return;
        var conn = null;
        try { conn = p.connect(ROOM + code, { reliable: true, serialization: 'json' }); } catch (e) {}
        if (!conn) { a.err('broker', 'not connected to the broker'); return; }
        a.conn = conn;
        var l = wrap(conn);
        conn.on('error', function (e) { a.err(noPath(e) ? 'nopath' : 'timeout', String(e && e.message || 'connection failed')); });
        onPathFailed(conn, function () { a.err('nopath', 'no direct way to the other browser'); });
        conn.on('open', function () {
          if (a.done || closed) { l.close(); return; }
          fin(); cb.link(l);
        });
      };
      curDial = a;
      var p = joinPeer;
      if (!p || p.destroyed) {
        try { p = P(JOIN + rand(14), { debug: 0 }); }
        catch (e) { a.err('unsupported', String(e && e.message || e)); return { cancel: function () {} }; }
        joinPeer = p;
        wireJoiner(p);
      }
      if (p.open) a.go(p);
      else if (p.disconnected && !p.destroyed) { try { p.reconnect(); } catch (e) {} }
      return { cancel: function () {
        if (a.done) return;
        fin();
        if (a.conn) { try { a.conn.close(); } catch (e) {} }
      } };
    }

    function close() {
      if (closed) return;
      closed = true;
      if (keeper !== null) timers.clearInterval(keeper);
      try { if (hostPeer) hostPeer.destroy(); } catch (e) {}
      try { if (joinPeer) joinPeer.destroy(); } catch (e2) {}
      hostPeer = joinPeer = curDial = null;
    }

    /* Why has the attempt that is running got nowhere? 'nopath': the room answered, and the browsers are still looking for a way to each other.
       'noanswer': the connection service is there, the room has not said a word (a wrong code the service keeps quiet about, or a page that is
       gone). '': the service itself is not there. */
    function why() {
      if (!joinPeer || !joinPeer.open || !curDial || !curDial.conn) return '';
      var pc = curDial.conn.peerConnection; return pc && pc.remoteDescription ? 'nopath' : 'noanswer';
    }
    /* Is the connection service there right now? */
    function up() { var p = hostPeer || joinPeer; return p ? !!p.open : null; }

    return { host: host, dial: dial, close: close, why: why, up: up };
  }

  /* ---------- transport: BroadcastChannel (same browser, two tabs) ---------- */

  function makeLocalTransport(BC) {
    BC = BC || root.BroadcastChannel;
    if (typeof BC !== 'function') return null;
    var me = rand(12), closed = false, closers = [];

    function chan(code) {
      var c = new BC(ROOM + code);
      if (typeof c.unref === 'function') c.unref();   // node: do not hold the process open
      return c;
    }
    function post(c, m) { try { c.postMessage(m); } catch (e) {} }

    function mkLink(c, lid, other, onEnd) {
      var l = { ondata: null, onclose: null, dead: false, lid: lid, other: other };
      l.send = function (o) { if (!l.dead) c.postMessage({ t: 'd', lid: lid, from: me, d: o }); };
      l.close = function () {
        if (l.dead) return;
        l.dead = true; post(c, { t: 'fin', lid: lid, from: me }); onEnd();
      };
      l.feed = function (m) {
        if (l.dead || m.from !== other) return;
        if (m.t === 'd') { if (l.ondata) l.ondata(m.d); }
        else if (m.t === 'fin') { l.dead = true; onEnd(); if (l.onclose) l.onclose(); }
      };
      return l;
    }

    function host(code, cb) {
      var c = chan(code), opened = false, failed = false, links = {};
      c.onmessage = function (ev) {
        var m = ev && ev.data;
        if (closed || failed || !isObj(m) || typeof m.from !== 'string') return;
        if (m.t === 'probe') { if (opened) post(c, { t: 'here', to: m.from, from: me }); }
        else if (m.t === 'here') {
          if (!opened && m.to === me) { failed = true; try { c.close(); } catch (e) {} cb.error('taken', 'room code in use'); }
        }
        else if (m.t === 'syn') {
          if (!opened || typeof m.lid !== 'string' || links[m.lid]) return;
          var lid = m.lid;
          var l = links[lid] = mkLink(c, lid, m.from, function () { delete links[lid]; });
          post(c, { t: 'ack', to: m.from, from: me, lid: lid });
          cb.link(l);
        }
        else if ((m.t === 'd' || m.t === 'fin') && typeof m.lid === 'string' && links[m.lid]) links[m.lid].feed(m);
      };
      post(c, { t: 'probe', from: me });
      setTimeout(function () { if (closed || failed) return; opened = true; cb.open(); }, 200);
      closers.push(function () {
        for (var k in links) if (links[k]) links[k].close();
        try { c.close(); } catch (e) {}
      });
    }

    function dial(code, cb) {
      var c = chan(code), lid = rand(12), link = null, done = false;
      function end() { done = true; try { c.close(); } catch (e) {} }
      c.onmessage = function (ev) {
        var m = ev && ev.data;
        if (closed || !isObj(m) || typeof m.from !== 'string' || m.lid !== lid) return;
        if (m.t === 'ack' && m.to === me && !link && !done) {
          // close the channel a beat later so the 'fin' can leave
          link = mkLink(c, lid, m.from, function () { done = true; setTimeout(function () { try { c.close(); } catch (e) {} }, 50); });
          cb.link(link);
        }
        else if ((m.t === 'd' || m.t === 'fin') && link) link.feed(m);
      };
      post(c, { t: 'syn', from: me, lid: lid });
      setTimeout(function () { if (closed || done || link) return; end(); cb.error('noroom', 'no such room'); }, 1000);
      closers.push(function () { if (link) link.close(); else if (!done) end(); });
      return { cancel: function () { if (!link && !done) end(); } };
    }

    function close() {
      if (closed) return;
      for (var i = 0; i < closers.length; i++) { try { closers[i](); } catch (e) {} }
      closed = true; closers = [];
    }

    return { host: host, dial: dial, close: close };
  }

  /* ---------- session ---------- */

  function open(opts) {
    opts = opts || {};
    var timers = opts.timers || realTimers;
    var now = opts.now || function () { return Date.now(); };
    var code = clean(opts.code);
    var creator = !!opts.create;

    var S = { state: 'opening', rtt: 0, isCreator: creator, code: code, stats: { bad: 0, rejected: 0, flood: 0, busy: 0 } };
    var adoptAt = -1e12, bucket = BURST, bucketAt = 0, again = false;
    var handlers = {};
    var tr = null, link = null, queue = [], asm = null, mid = 0;
    var sid = rand(12), everLinked = false;
    var startAt = now(), lastSeen = 0, lastBeat = 0, dropAt = 0, tickH = null;
    var backMs = typeof opts.back === 'number' && opts.back > 0 ? Math.min(opts.back, 600000) : 0, lastErr = null, hostAt = 0;
    var pending = [], guestTok = null, guestSid = null;                     // creator
    var token = null, hostSid = null, attempt = null, nextDialAt = 0;        // joiner
    var store = opts.storage;
    if (store === undefined) { try { store = root.sessionStorage || null; } catch (e) { store = null; } }
    var KEY = 'vsnet.tok.' + code, HKEY = 'vsnet.host.' + code, hadGuest = false, failing = false, waitAt = 0;

    function emit(evt, payload) {
      var list = (handlers[evt] || []).slice();
      for (var i = 0; i < list.length; i++) {
        try { list[i](payload); }
        catch (e) { if (typeof console !== 'undefined' && console.error) console.error('VSNet handler', evt, e); }
      }
    }
    function detach(l) { if (l) { l.ondata = null; l.onclose = null; } }
    function kill(l) { if (!l) return; detach(l); try { l.close(); } catch (e) {} }
    function raw(l, o) { if (!l) return; try { l.send(o); } catch (e) {} }
    function closeSoon(l) { detach(l); timers.setTimeout(function () { try { l.close(); } catch (e) {} }, T.flush); }
    function forget() { try { if (store) store.removeItem(creator ? HKEY : KEY); } catch (e) {} }

    function shut(reason, errCode, polite) {
      if (S.state === 'closed') return;
      S.state = 'closed';
      if (tickH !== null) timers.clearInterval(tickH);
      if (reason !== 'replaced' && reason !== 'error' && reason !== 'lost' && !failing) forget();   // keep the seat token when a retry could still use it
      var l = link, t = tr, i;
      link = null; tr = null; queue = []; asm = null;
      for (i = 0; i < pending.length; i++) kill(pending[i].link);
      pending = [];
      if (attempt) abortAttempt();
      detach(l);
      var end = function () { if (l) { try { l.close(); } catch (e) {} } if (t) { try { t.close(); } catch (e2) {} } };
      if (polite && l) timers.setTimeout(end, T.flush); else end();
      var p = { reason: reason };
      if (errCode) p.code = errCode;
      emit('close', p);
    }
    function fail(c, msg) {
      if (S.state === 'closed') return;
      failing = true;                                  // a caller that closes the session from inside its error handler keeps the seat too
      emit('error', { code: c, msg: msg || c });
      shut('error', c);
    }

    /* wire format: {k:'hi'|'ok'|'no'|'p'|'q'|'m'|'c'|'bye'} */

    function wire(s) {
      if (s.length <= CHUNK) { raw(link, JSON.parse(s)); return; }
      var parts = [], i = 0, id = ++mid, x;
      while (i < s.length) {
        var end = Math.min(s.length, i + CHUNK);
        var cu = s.charCodeAt(end - 1);
        if (end < s.length && cu >= 0xD800 && cu <= 0xDBFF) end--;   // never split a surrogate pair
        parts.push(s.substring(i, end)); i = end;
      }
      for (x = 0; x < parts.length; x++) raw(link, { k: 'c', i: id, x: x, n: parts.length, s: parts[x] });
    }
    function flush() {
      var q = queue; queue = [];
      for (var i = 0; i < q.length && link; i++) wire(q[i]);
    }
    function bad() { S.stats.bad++; }

    function deliver(g) {
      if (typeof g.t !== 'string' || !g.t || g.t.length > TYPEMAX) { bad(); return; }
      emit('msg', { type: g.t, data: g.d === undefined ? null : g.d });
    }

    function onFrame(f) {
      // a token bucket over everything the other side sends: a flood costs it the link, not this page its main thread
      var tn = now();
      bucket = Math.min(BURST, bucket + Math.max(0, tn - bucketAt) * RATE / 1000); bucketAt = tn;
      if (bucket < 1) { S.stats.flood++; lost(); return; }
      bucket--;
      lastSeen = tn;
      if (!isObj(f) || typeof f.k !== 'string') { bad(); return; }
      var s, g;
      switch (f.k) {
        case 'p':
          if (typeof f.t === 'number' && isFinite(f.t)) raw(link, { k: 'q', t: f.t }); else bad();
          break;
        case 'q':
          if (typeof f.t === 'number' && isFinite(f.t)) {
            var r = now() - f.t;
            if (r >= 0 && r < T.redial) S.rtt = S.rtt ? Math.round(S.rtt * 0.6 + r * 0.4) : Math.round(r);
          } else bad();
          break;
        case 'm':
          try { s = JSON.stringify(f); } catch (e) { s = null; }
          if (!s || s.length > MAX + 64) { bad(); return; }
          deliver(JSON.parse(s));   // a clean JSON copy, whatever the transport handed over
          break;
        case 'c':
          if (typeof f.s !== 'string' || f.s.length > CHUNK || !isInt(f.n) || f.n < 2 || f.n > NMAX ||
              !isInt(f.x) || f.x < 0 || f.x >= f.n || !isInt(f.i)) { asm = null; bad(); return; }
          if (f.x === 0) asm = { i: f.i, n: f.n, parts: [] };
          else if (!asm || asm.i !== f.i || asm.n !== f.n || asm.parts.length !== f.x) { asm = null; bad(); return; }
          asm.parts.push(f.s);
          if (asm.parts.length < asm.n) return;
          s = asm.parts.join(''); asm = null;
          if (s.length > MAX + 64) { bad(); return; }
          try { g = JSON.parse(s); } catch (e2) { g = null; }
          if (!isObj(g) || g.k !== 'm') { bad(); return; }
          deliver(g);
          break;
        case 'bye':
          shut(f.why === 'replaced' ? 'replaced' : 'left');
          break;
        default: bad();
      }
    }

    function adopt(l, fresh, resumed) {
      link = l; asm = null; lastSeen = now(); lastBeat = 0; adoptAt = lastSeen;
      l.ondata = function (f) { if (link === l) onFrame(f); };
      l.onclose = function () { if (link === l) lost(); };
      var prev = S.state;
      if (!everLinked) {
        everLinked = true; S.state = 'linked';
        flush(); emit('peer', { resumed: !!resumed });
      } else if (prev === 'dropped') {
        S.state = 'linked';
        if (fresh) queue = [];
        flush(); emit('back', { fresh: !!fresh });
      } else {                          // the other side redialled before we noticed the old link had gone:
        if (fresh) queue = [];          // frames sent into the old link may be lost, so the caller must hear drop and back
        S.state = 'dropped'; emit('drop', {});
        if (S.state !== 'dropped' || link !== l) return;
        S.state = 'linked'; emit('back', { fresh: !!fresh });
      }
    }

    function lost() {
      if (S.state !== 'linked') return;
      var l = link; link = null; asm = null;
      kill(l);
      S.state = 'dropped'; dropAt = now(); nextDialAt = dropAt;
      emit('drop', {});
      if (!creator && S.state === 'dropped' && !attempt) dial();
    }

    /* creator side */

    function onIncoming(l) {
      if (S.state === 'closed') { try { l.close(); } catch (e) {} return; }
      if (pending.length >= PENDMAX) { detach(l); try { l.close(); } catch (e) {} return; }
      var p = { link: l, at: now() };
      pending.push(p);
      l.ondata = function (f) { onHello(p, f); };
      l.onclose = function () { unpend(p); };
    }
    function unpend(p) { var i = pending.indexOf(p); if (i >= 0) pending.splice(i, 1); }
    function onHello(p, f) {
      var l = p.link;
      unpend(p);
      if (!isObj(f) || f.k !== 'hi' || typeof f.tok !== 'string' || f.tok.length < 8 || f.tok.length > 64 ||
          typeof f.sid !== 'string' || !f.sid || f.sid.length > 64) { bad(); kill(l); return; }
      if (f.v !== V) { raw(l, { k: 'no', why: 'version', v: V }); closeSoon(l); return; }
      if (guestTok !== null && f.tok !== guestTok) { raw(l, { k: 'no', why: 'full' }); closeSoon(l); return; }
      // the seat was taken over a moment ago and that link is alive: no second take-over yet (the newcomer tries again by itself)
      if (link && now() - adoptAt < T.rehello) { S.stats.busy++; raw(l, { k: 'no', why: 'busy' }); closeSoon(l); return; }
      var known = guestTok !== null;
      var fresh = guestSid !== null && guestSid !== f.sid;
      var old = link;
      if (old) {
        link = null;
        if (fresh) { raw(old, { k: 'bye', why: 'replaced' }); closeSoon(old); } else kill(old);
      }
      if (guestTok !== f.tok) { try { if (store) store.setItem(HKEY, f.tok); } catch (e) {} }   // a reload of this page lets the same guest back in, nobody else
      guestTok = f.tok; guestSid = f.sid;
      raw(l, { k: 'ok', v: V, sid: sid, known: known });
      adopt(l, fresh, hadGuest && known);
    }

    /* joiner side */

    function abortAttempt() {
      var a = attempt; attempt = null;
      if (!a) return;
      kill(a.link);
      if (a.h && typeof a.h.cancel === 'function') { try { a.h.cancel(); } catch (e) {} }
    }
    /* a returning page that is still opening: is there time for another try? */
    function tryAgain(c, msg) {
      if (!backMs || everLinked || S.state !== 'opening' || c === 'unsupported' || now() - startAt >= backMs) return false;
      lastErr = { c: c, msg: msg };
      emit('retry', { code: c });
      return true;
    }
    function attemptFailed(c, msg) {
      abortAttempt();
      if (S.state === 'closed') return;
      if (tryAgain(c, msg)) { if (S.state === 'opening') { again = true; nextDialAt = now() + T.retry; } return; }
      if (!everLinked || c === 'unsupported') fail(c, msg);
      else nextDialAt = now() + T.retry;
    }
    function dial() {
      if (attempt || !tr) return;
      var a = { at: now(), link: null, helloAt: 0, h: null };
      attempt = a;
      var h = tr.dial(code, {
        link: function (l) {
          if (attempt !== a) { try { l.close(); } catch (e) {} return; }
          a.link = l; a.helloAt = now();
          l.ondata = function (f) { if (attempt === a) onReply(a, f); };
          l.onclose = function () { if (attempt === a) attemptFailed('noroom', 'the room closed the link'); };
          raw(l, { k: 'hi', v: V, tok: token, sid: sid });
        },
        error: function (c, msg) { if (attempt === a) attemptFailed(c || 'broker', msg); }
      });
      if (attempt === a) a.h = h;
    }
    function onReply(a, f) {
      if (!isObj(f)) { bad(); return; }
      if (f.k === 'ok') {
        if (f.v !== V) { abortAttempt(); fail('version', 'the other player has a different version'); return; }
        var l = a.link; attempt = null;
        var s = typeof f.sid === 'string' ? f.sid : '';
        var fresh = hostSid !== null && hostSid !== s;
        hostSid = s;
        adopt(l, fresh, !!f.known);
      } else if (f.k === 'no') {
        abortAttempt();
        if (f.why === 'full') fail('full', 'the room already has two players');
        else if (f.why === 'version') fail('version', 'the other player has a different version');
        else if (f.why === 'busy') { abortAttempt(); again = true; nextDialAt = now() + T.retry; }   // the room is there, it just changed hands: try again shortly
        else attemptFailed('noroom', 'refused');
      } else bad();
    }

    /* housekeeping */

    /* the word for an attempt that ran out of time, as exact as the transport can tell */
    function stuck() { return !creator && tr && typeof tr.why === 'function' && tr.why() || 'timeout'; }

    function tick() {
      if (S.state === 'closed') return;
      var t = now(), i;
      for (i = pending.length - 1; i >= 0; i--) {
        if (t - pending[i].at >= T.hello) { var p = pending[i]; pending.splice(i, 1); kill(p.link); }
      }
      if (attempt && attempt.link && t - attempt.helloAt >= T.hello) attemptFailed('noanswer', 'no answer from the room');
      if (S.state === 'opening') {
        if (t - startAt >= (backMs || T.openWait)) fail(lastErr ? lastErr.c : stuck(), lastErr ? lastErr.msg : creator ? 'could not create the room in time' : 'could not join in time');
        else if (creator) { if (hostAt && t >= hostAt) { hostAt = 0; host(); } }
        else if (backMs && attempt && t - attempt.at >= T.attempt) attemptFailed(stuck(), 'no answer');
        else if (again && !creator && !attempt && t >= nextDialAt) { again = false; dial(); }
      } else if (S.state === 'waiting') {
        // the guest from before the reload did not come back: the seat is free again for whoever has the link
        if (guestTok !== null && !opts.hold && t - waitAt >= T.redial) { guestTok = null; guestSid = null; hadGuest = false; forget(); }
      } else if (S.state === 'linked') {
        if (t - lastSeen >= T.silence) lost();
        else if (t - lastBeat >= T.beat) { lastBeat = t; raw(link, { k: 'p', t: t }); }
      } else if (S.state === 'dropped') {
        if (t - dropAt >= T.redial) { shut('lost'); return; }
        if (!creator) {
          if (attempt && t - attempt.at >= T.attempt) { abortAttempt(); nextDialAt = t; }
          if (!attempt && t >= nextDialAt) dial();
        }
      }
    }

    function host() {
      tr.host(code, {
        open: function () { if (S.state === 'opening') { S.state = 'waiting'; waitAt = now(); emit('open', { code: code }); } },
        link: onIncoming,
        nopath: function () { if (S.state === 'waiting') emit('nopath', {}); },        // the room stays open
        error: function (c, msg) { if (S.state !== 'opening') return; c = c || 'broker'; if (tryAgain(c, msg)) hostAt = now() + T.retry; else fail(c, msg); }
      });
    }

    function start() {
      if (S.state === 'closed') return;
      if (!code) { fail('noroom', 'bad room code'); return; }
      var tsp = opts.transport;
      if (tsp && typeof tsp === 'object') tr = tsp;
      else if (tsp === 'local') tr = makeLocalTransport(opts.channelFactory);
      else tr = makePeerTransport(opts.peerFactory, timers);
      if (!tr) { fail('unsupported', 'this browser cannot open a direct link'); return; }
      startAt = now();
      tickH = timers.setInterval(tick, T.tick);
      if (creator) {
        // this page was reloaded while it had a guest: the seat stays theirs
        try { var gt = store ? store.getItem(HKEY) : null; if (typeof gt === 'string' && gt.length >= 8 && gt.length <= 64) { guestTok = gt; hadGuest = true; } } catch (e) {}
        host();
      } else {
        try { token = store ? store.getItem(KEY) : null; } catch (e) { token = null; }
        if (typeof token !== 'string' || token.length < 8 || token.length > 64) {
          token = rand(20);
          try { if (store) store.setItem(KEY, token); } catch (e2) {}
        }
        dial();
      }
    }

    /* public */

    S.on = function (evt, fn) {
      if (typeof fn !== 'function') return S;
      (handlers[evt] = handlers[evt] || []).push(fn);
      return S;
    };
    S.off = function (evt, fn) {
      var list = handlers[evt]; if (!list) return S;
      var i = list.indexOf(fn); if (i >= 0) list.splice(i, 1);
      return S;
    };
    S.send = function (type, data) {
      if (S.state === 'closed') return false;
      if (typeof type !== 'string' || !type || type.length > TYPEMAX) { S.stats.rejected++; return false; }
      var s;
      try { s = JSON.stringify({ k: 'm', t: type, d: data === undefined ? null : data }); } catch (e) { s = null; }
      if (!s || s.length > MAX) { S.stats.rejected++; return false; }
      if (S.state === 'linked' && link) { wire(s); return true; }
      if (queue.length >= QCAP) { S.stats.rejected++; return false; }
      queue.push(s);
      return true;
    };
    /* true, false, or null when the transport cannot tell: is the connection service within reach of this page? */
    S.service = function () { return tr && typeof tr.up === 'function' ? tr.up() : null; };
    S.close = function (reason) {
      if (S.state === 'closed') return;
      var polite = !!link && reason !== 'replaced';
      if (polite) raw(link, { k: 'bye' });
      shut(typeof reason === 'string' && reason ? reason : 'local', null, polite);
    };

    timers.setTimeout(start, 0);   // never emit before the caller has attached handlers
    return S;
  }

  var api = {
    V: V, ROOM: ROOM, MAX: MAX, T: T,
    makeCode: makeCode, clean: clean, open: open
  };
  root.VSNet = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
