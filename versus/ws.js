/* Misaligned, Versus mode: the relay transport (VSWs).
 *
 * The transport interface of versus/net.js (host, dial, close, link) over plain WebSockets to the relay in server/.
 * For players whose networks do not let two browsers reach each other.
 *
 *   VSWs.URL                the relay's address. Empty: no relay, everything stays on WebRTC.
 *   VSWs.pick()             what to hand to VSNet.open({transport}): 'peer' without a URL, otherwise a new relay transport.
 *                           There is no fallback from one to the other: both players load the same URL, so both take the same path.
 *   VSWs.make(url, opts)    one transport, for one session. opts: storage, timers (as in VSNet.open), socket(url, protocols) -> WebSocket.
 *
 * One socket per host carries all its visitors; every dial is a socket of its own. The frames are described in server/src/index.js.
 * The host's right to its code is a random secret in sessionStorage ("vsnet.sec.<CODE>"): after a reload the same tab registers the
 * same room again, anybody else hears 'taken'. It is removed when the room is given up.
 * Error codes: 'noroom', 'taken', 'full' (too many visitors at once), 'broker' (relay not reached, refused, or over its daily limit), 'unsupported'.
 */
(function (root) {
  'use strict';

  var RELAY = 'wss://misaligned-relay.langlglang.workers.dev';   // server/ deployed on Cloudflare; '' = WebRTC only

  var PROTO = 'vsrelay1', SEC = 'vsnet.sec.', MAX = 65536;
  var T = {
    connect: 10000,            // a socket must be let in within this time
    ping: 20000,               // the host's socket is checked this often (it also keeps the socket from idling out)
    pong: 6000,                // and must answer in this time
    again: 500,                // first try to register the room again after its socket went
    retry: 3000, slow: 15000,  // later tries: every 3 s, after slowAfter of them every 15 s
    slowAfter: 40
  };
  var CODES = { 4404: 'noroom', 4410: 'noroom', 4409: 'taken', 4429: 'full' };

  var realTimers = {
    setTimeout: function (f, ms) { return setTimeout(f, ms); },
    clearTimeout: function (h) { clearTimeout(h); },
    setInterval: function (f, ms) { return setInterval(f, ms); },
    clearInterval: function (h) { clearInterval(h); }
  };

  function makeSecret() {
    var b = new Uint8Array(16), s = '', i;
    root.crypto.getRandomValues(b);              // no weak fallback: every browser with WebSocket has it
    for (i = 0; i < b.length; i++) s += (b[i] < 16 ? '0' : '') + b[i].toString(16);
    return s;
  }

  function make(url, opts) {
    opts = opts || {};
    var timers = opts.timers || realTimers, store = opts.storage;
    if (store === undefined) { try { store = root.sessionStorage || null; } catch (e) { store = null; } }
    var base = String(url || '').replace(/^http/, 'ws').replace(/\/+$/, '');
    var socket = opts.socket || function (u, p) { return new root.WebSocket(u, p); };
    var closed = false, H = null, dials = [];

    /* One socket. on.up() once the relay let it in, on.text(s) for every frame after that, on.down(code, why) once, unless cut() came first. */
    function connect(path, protos, on) {
      var c = { up: false, over: false }, t = null, ws;
      function end(code, why) {
        if (c.over) return;
        c.over = true; timers.clearTimeout(t);
        try { ws.close(); } catch (e) {}
        on.down(code, why);
      }
      c.send = function (s) { ws.send(s); };
      c.lose = function (why) { end(1006, why); };
      c.cut = function (code) { c.over = true; timers.clearTimeout(t); try { if (code) ws.close(code); else ws.close(); } catch (e) {} };
      ws = socket(base + path, protos);          // throws on an address that cannot work
      t = timers.setTimeout(function () { end(1006, 'the relay did not answer'); }, T.connect);
      ws.onmessage = function (ev) {
        if (c.over || typeof ev.data !== 'string') return;
        if (c.up) on.text(ev.data);
        else if (ev.data === '!ok') { c.up = true; timers.clearTimeout(t); on.up(); }
      };
      ws.onerror = function () {};               // a close event follows
      ws.onclose = function (ev) { end(ev && ev.code || 1006, ev && ev.reason || 'connection to the relay lost'); };
      return c;
    }

    function mkLink(send, shut) {
      var l = { ondata: null, onclose: null, dead: false };
      l.send = function (o) {
        if (l.dead) return;
        var s = JSON.stringify(o);
        if (s.length > MAX) throw new Error('frame too large');
        send(s);
      };
      l.close = function () { if (l.dead) return; l.dead = true; shut(); };
      l.feed = function (s) {
        var o = null;
        try { o = JSON.parse(s); } catch (e) {}  // not JSON arrives as null, which the session counts as bad
        if (!l.dead && l.ondata) l.ondata(o);
      };
      l.gone = function () { if (l.dead) return; l.dead = true; if (l.onclose) l.onclose(); };
      return l;
    }

    function later(f) { timers.setTimeout(function () { if (!closed) f(); }, 0); }

    /* ---- host ---- */

    function dropHost(code) {
      if (!H) return;
      var h = H; H = null;
      timers.clearInterval(h.beat); timers.clearTimeout(h.pong); timers.clearTimeout(h.next);
      if (h.c) h.c.cut(code);
    }

    function host(code, cb) {
      dropHost();
      if (closed) return;
      var h = H = { c: null, code: code, opened: false, tries: 0, links: {}, beat: null, pong: null, next: null }, sec = null;
      try { sec = store ? store.getItem(SEC + code) : null; } catch (e) {}
      try { if (typeof sec !== 'string' || !/^[A-Za-z0-9]{16,64}$/.test(sec)) sec = makeSecret(); }
      catch (e2) { H = null; later(function () { cb.error('unsupported', 'no random numbers'); }); return; }
      try { if (store) store.setItem(SEC + code, sec); } catch (e3) {}

      function heard() { if (h.pong !== null) { timers.clearTimeout(h.pong); h.pong = null; } }
      function probe() {                         // a socket can be dead without saying so
        if (H !== h || !h.c || !h.c.up || h.pong !== null) return;
        try { h.c.send('p'); } catch (e) {}
        h.pong = timers.setTimeout(function () { h.pong = null; if (H === h && h.c) h.c.lose('the relay went silent'); }, T.pong);
      }
      function visitor(c, id) {
        var l = h.links[id] = mkLink(
          function (s) { c.send('=' + id + ' ' + s); },
          function () {
            delete h.links[id];
            if (c.over) return;
            try { c.send('-' + id); } catch (e) {}
            probe();                             // the session may have given up on a silent link because this socket is dead
          });
        cb.link(l);
      }
      function register() {
        h.next = null;
        try {
          var c = h.c = connect('/v1/' + code + '/host', [PROTO, 's.' + sec], {
            up: function () {
              h.tries = 0;
              if (!h.opened) { h.opened = true; cb.open(); }
            },
            text: function (s) {
              heard();
              var k = s.charAt(0), id = s.slice(1, 9), l = h.links[id];
              if (k === '+') visitor(c, id);
              else if (k === '=') { if (l) l.feed(s.slice(10)); }
              else if (k === '-') { if (l) { delete h.links[id]; l.gone(); } }
            },
            down: function (cc, why) {
              h.c = null; heard();
              var old = h.links, id; h.links = {};
              for (id in old) old[id].gone();
              if (H !== h) return;               // a handler closed the transport
              if (!h.opened) { dropHost(); cb.error(cc === 4409 ? 'taken' : 'broker', why); return; }
              if (cc === 4001) { dropHost(); return; }       // another tab with this seat has the room now: do not fight over it
              h.tries++;
              h.next = timers.setTimeout(register, h.tries === 1 ? T.again : h.tries > T.slowAfter ? T.slow : T.retry);
            }
          });
        } catch (e) {
          if (h.opened) { h.next = timers.setTimeout(register, T.slow); return; }
          dropHost(); later(function () { cb.error('unsupported', String(e && e.message || e)); });
        }
      }
      h.beat = timers.setInterval(probe, T.ping);
      register();
    }

    /* ---- guest ---- */

    function dial(code, cb) {
      var d = { c: null, link: null, done: false };
      function fin() { d.done = true; var i = dials.indexOf(d); if (i >= 0) dials.splice(i, 1); }
      if (closed) return { cancel: function () {} };
      dials.push(d);
      try {
        d.c = connect('/v1/' + code + '/guest', [PROTO], {
          up: function () {
            d.link = mkLink(function (s) { d.c.send(s); }, function () { fin(); d.c.cut(); });
            cb.link(d.link);
          },
          text: function (s) { d.link.feed(s); },
          down: function (cc, why) { fin(); if (d.link) d.link.gone(); else cb.error(CODES[cc] || 'broker', why); }
        });
      } catch (e) { later(function () { if (d.done) return; fin(); cb.error('unsupported', String(e && e.message || e)); }); }
      return { cancel: function () { if (d.done || d.link) return; fin(); if (d.c) d.c.cut(); } };
    }

    function close() {
      if (closed) return;
      closed = true;
      if (H) {
        var up = H.c && H.c.up, key = SEC + H.code;
        dropHost(4000);                          // gives the room up at once
        if (up) { try { if (store) store.removeItem(key); } catch (e) {} }   // if the relay did not hear it, the secret is still needed
      }
      var list = dials, i; dials = [];
      for (i = 0; i < list.length; i++) {
        list[i].done = true;
        if (list[i].link) list[i].link.dead = true;
        if (list[i].c) list[i].c.cut();
      }
    }

    return { host: host, dial: dial, close: close };
  }

  var api = { URL: RELAY, T: T, make: make, pick: function () { return api.URL ? make(api.URL) : 'peer'; } };
  root.VSWs = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
