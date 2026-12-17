'use strict';
/* Shared helpers for the netw*.spec.js files (connection under bad conditions, chromium, transport 'peer').
 * Not a spec. Nothing here edits a game file; everything is added from the test side with an init script:
 *
 *   window.__nw   { delay, jitter, mode, brokerDown, ... }  set from the test with fault(page, {...})
 *     RTCDataChannel.prototype.send / onmessage are wrapped:
 *       delay / jitter   every OUTGOING frame of this page is held for delay + rand*jitter ms, order kept (the channel is ordered)
 *       mode 'hold'      nothing leaves or arrives; frames wait and are delivered when the mode is cleared (what a reliable
 *                        channel does over a short outage: SCTP retransmits)
 *       mode 'drop'      frames are thrown away in both directions (a link that "dies silently"; a real reliable channel never
 *                        loses single frames, so this is harsher than any real network)
 *     window.WebSocket is wrapped for *.peerjs.com:
 *       brokerDown 'refuse'  a new broker socket fails after 300 ms (connection refused / reset)
 *       brokerDown 'hang'    a new broker socket never opens and never fails (packets silently dropped by a firewall)
 *       killBroker()         closes the broker sockets that are open now
 *     VSNet.open / VSMatch.create are wrapped (when net.js / match.js assign their globals) only to REMEMBER the session and the
 *     match (window.__nw.net / .match) and to log what goes over net.send and what arrives ('msg'), with Date.now() stamps.
 *     Both players run on one machine, so their Date.now() is the same clock and send/arrival stamps can be subtracted.
 *     codes: [..]        VSNet.makeCode() returns these first (to force two creators onto one code)
 *     hiV / okV          the protocol version inside the 'hi' (joiner) / 'ok' (creator) handshake frame is rewritten on the wire
 *                        (VSNet.V is only a copy of the closure variable, so changing VSNet.V changes nothing)
 */
const fs = require('fs');
const path = require('path');
const lib = require('../lib');
const { createRoom, joinRoom, waitLinked, setRole, ready, waitForPlay, state, sleep, waitFn, aiBuyCheapest, labBuyCheapest, labDecide, icePath } = lib;

const OUTDIR = path.join(lib.OUT, 'netw');
function save(name, obj) { fs.mkdirSync(OUTDIR, { recursive: true }); fs.writeFileSync(path.join(OUTDIR, name + '.json'), JSON.stringify(obj, null, 1)); }

function netInit(cfg) {
  if (window.__nw) return;
  let ssDown = ''; try { ssDown = sessionStorage.getItem('nw.down') || ''; } catch (e) {}      // a test may leave the broker 'down' across a reload of this page
  const N = window.__nw = { delay: 0, jitter: 0, mode: '', brokerDown: cfg.brokerDown || ssDown, hiV: cfg.hiV || 0, okV: cfg.okV || 0, codes: (cfg.codes || []).slice(),
    sent: [], got: [], ev: [], ws: [], sockets: [], ice: [], net: null, match: null, nets: 0, dc: { sent: 0, got: 0, dropped: 0, held: 0, types: {} } };
  const cap = (a, x) => { if (a.length < 30000) a.push(x); };

  /* ---- data channel ---- */
  if (typeof RTCDataChannel === 'function') {
    const P = RTCDataChannel.prototype, send0 = P.send;
    let lastAt = 0; const held = [], waiting = [];
    N.release = () => { const h = held.splice(0); N.dc.held = 0; for (const f of h) { try { f(); } catch (e) {} } };
    P.send = function (data) {
      const dc = this;
      N.dc.sent++; N.dc.types[typeof data] = (N.dc.types[typeof data] || 0) + 1;
      if (N.hiV || N.okV) {                                        // PeerJS sends its JSON as UTF-8 bytes, not as a string
        try { const bin = typeof data !== 'string', o = JSON.parse(bin ? new TextDecoder().decode(data) : data);
          if ((o.k === 'hi' && N.hiV) || (o.k === 'ok' && N.okV)) { o.v = o.k === 'hi' ? N.hiV : N.okV; const t = JSON.stringify(o); data = bin ? new TextEncoder().encode(t) : t; N.rewrote = (N.rewrote || 0) + 1; } } catch (e) {}
      }
      const go = () => { try { send0.call(dc, data); } catch (e) {} };
      if (N.mode === 'drop') { N.dc.dropped++; return; }
      if (N.mode === 'hold') { held.push(go); N.dc.held = held.length; return; }
      const now = performance.now(), at = Math.max(now + N.delay + Math.random() * N.jitter, lastAt);
      if (at <= now + 0.5 && !waiting.length) return go();
      // one queue, first in first out: each timer sends the OLDEST waiting frame (two timers may fire in either order, the channel never reorders)
      lastAt = at; waiting.push(go);
      setTimeout(() => { const g = waiting.shift(); if (!g) return; if (N.mode === 'drop') { N.dc.dropped++; return; } if (N.mode === 'hold') { held.push(g); N.dc.held = held.length; return; } g(); }, at - now);
    };
    // PeerJS's JSON connection listens with addEventListener('message'); its onmessage only writes a log line. (An earlier version of this
    // file wrapped onmessage alone, so 'hold' and 'drop' stopped what a page sent and not what it received: a one-way fault.)
    const add0 = P.addEventListener;
    P.addEventListener = function (type, h, o) {
      if (type !== 'message' || typeof h !== 'function') return add0.call(this, type, h, o);
      const dc = this;
      return add0.call(this, type, function (ev) {
        N.dc.got++;
        if (N.mode === 'drop' || (N.mode === 'hold' && dc.readyState !== 'open')) { N.dc.dropped++; return; }
        if (N.mode === 'hold') { held.push(() => { if (dc.readyState === 'open') h.call(dc, ev); }); N.dc.held = held.length; return; }
        h.call(dc, ev);
      }, o);
    };
  }

  /* ---- ICE: what was gathered, what failed ---- */
  const wrapPC = name => {
    const O = window[name]; if (typeof O !== 'function') return;
    const W = function (...a) {
      const pc = new O(...a), t0 = Date.now(); let conf = null; try { conf = pc.getConfiguration(); } catch (e) {}
      const rec = { t0, servers: conf ? (conf.iceServers || []).map(s => [].concat(s.urls).join(',')) : [], policy: conf ? conf.iceTransportPolicy : '', cands: [], errors: [], states: [] };
      N.ice.push(rec);
      pc.addEventListener('icecandidate', e => { if (e.candidate) rec.cands.push({ t: Date.now() - t0, type: e.candidate.type, proto: e.candidate.protocol, url: e.url || '' }); else rec.cands.push({ t: Date.now() - t0, type: 'end' }); });
      pc.addEventListener('icecandidateerror', e => rec.errors.push({ t: Date.now() - t0, url: e.url, code: e.errorCode, text: e.errorText }));
      pc.addEventListener('iceconnectionstatechange', () => rec.states.push({ t: Date.now() - t0, ice: pc.iceConnectionState }));
      pc.addEventListener('connectionstatechange', () => rec.states.push({ t: Date.now() - t0, conn: pc.connectionState }));
      return pc;
    };
    W.prototype = O.prototype; try { Object.setPrototypeOf(W, O); } catch (e) {}
    window[name] = W;
  };
  wrapPC('RTCPeerConnection');

  /* ---- broker WebSocket ---- */
  const WS0 = window.WebSocket, isBroker = u => /peerjs\.com/i.test(String(u));
  const WS = function (url, protos) {
    const broker = isBroker(url), down = broker ? N.brokerDown : '';
    N.ws.push({ t: Date.now(), broker, down, id: (String(url).match(/[?&]id=([^&]*)/) || [])[1] || '' });
    if (down) {
      const f = { readyState: 0, url: String(url), send() {}, close() { f.readyState = 3; }, onopen: null, onmessage: null, onclose: null, onerror: null, addEventListener() {}, removeEventListener() {} };
      if (down === 'refuse') setTimeout(() => { if (f.readyState === 3) return; f.readyState = 3; try { f.onerror && f.onerror(new Event('error')); } catch (e) {} try { f.onclose && f.onclose(new CloseEvent('close', { code: 1006 })); } catch (e) {} }, 300);
      return f;
    }
    const ws = protos === undefined ? new WS0(url) : new WS0(url, protos);
    if (broker) { N.sockets.push(ws); ws.addEventListener('close', e => N.ws.push({ t: Date.now(), broker: true, closed: e.code })); ws.addEventListener('open', () => N.ws.push({ t: Date.now(), broker: true, opened: true }));
      ws.addEventListener('message', e => { try { const m = JSON.parse(e.data); if (m && m.type && m.type !== 'HEARTBEAT' && m.type !== 'OFFER' && m.type !== 'ANSWER' && m.type !== 'CANDIDATE') N.ws.push({ t: Date.now(), broker: true, msg: m.type, payload: JSON.stringify(m.payload || null).slice(0, 200) }); } catch (x) {} }); }
    return ws;
  };
  WS.prototype = WS0.prototype; ['CONNECTING', 'OPEN', 'CLOSING', 'CLOSED'].forEach(k => { WS[k] = WS0[k]; });
  window.WebSocket = WS;
  N.killBroker = () => { let n = 0; for (const ws of N.sockets) if (ws.readyState < 2) { try { ws.close(); n++; } catch (e) {} } return n; };
  N.brokerOpen = () => N.sockets.filter(ws => ws.readyState === 1).length;

  /* ---- remember the session and the match; log the traffic ---- */
  const trap = (name, wrap) => { let v; Object.defineProperty(window, name, { configurable: true, enumerable: true, get() { return v; }, set(x) { v = x; try { wrap(x); } catch (e) {} } }); };
  const idOf = d => d && typeof d === 'object' ? (typeof d.n === 'number' ? d.n : typeof d.id === 'number' ? d.id : null) : null;
  trap('VSNet', api => {
    const o = api.open, mk = api.makeCode;
    api.makeCode = () => N.codes.length ? N.codes.shift() : mk();
    api.open = function (opts) {
      const s = o.apply(this, arguments); N.net = s; N.nets++;
      N.ev.push({ e: 'OPEN', t: Date.now(), p: JSON.stringify({ code: opts && opts.code, create: !!(opts && opts.create) }) });
      const send = s.send;
      s.send = function (type, data) { const r = send.apply(this, arguments); cap(N.sent, { y: type, t: Date.now(), i: idOf(data), ok: r, st: s.state, d: type === 'st' ? data.phase : type === 'view' && data.v ? data.v.day : undefined }); return r; };
      s.on('msg', m => cap(N.got, { y: m.type, t: Date.now(), i: idOf(m.data), d: m.type === 'st' ? m.data.phase : m.type === 'view' && m.data && m.data.v ? m.data.v.day : undefined }));
      ['open', 'peer', 'drop', 'back', 'close', 'error'].forEach(e => s.on(e, p => N.ev.push({ e, t: Date.now(), p: JSON.stringify(p || null) })));
      return s;
    };
  });
  trap('VSMatch', api => { const c = api.create; api.create = function () { const m = c.apply(this, arguments); N.match = m; return m; }; });
}

/* arm(session, cfgA, cfgB): add the init script to both contexts (call before the first goto). */
async function arm(s, cfgA, cfgB) {
  const cfgs = [cfgA || {}, cfgB || cfgA || {}];
  for (let i = 0; i < s.contexts.length; i++) await s.contexts[i].addInitScript(netInit, cfgs[i]);
}
/* fault(page, { delay, jitter, mode, brokerDown }) sets the knobs; leaving 'hold' delivers what was held. */
function fault(page, o) {
  return page.evaluate(o => { const N = window.__nw; if (!N) return null; const was = N.mode;
    for (const k of ['delay', 'jitter', 'mode', 'brokerDown', 'hiV', 'okV']) if (o[k] !== undefined) N[k] = o[k];
    if (was === 'hold' && N.mode !== 'hold') N.release();
    return { delay: N.delay, jitter: N.jitter, mode: N.mode, brokerDown: N.brokerDown }; }, o);
}
const killBroker = page => page.evaluate(() => window.__nw.killBroker());
/* net(page) -> what the page's session and match say right now */
function net(page) {
  return page.evaluate(() => { const N = window.__nw; if (!N) return null; const s = N.net, m = N.match, st = m && m.state;
    return { t: Date.now(), state: s ? s.state : null, rtt: s ? s.rtt : null, code: s ? s.code : null, nstats: s ? s.stats : null,
      phase: st ? st.phase : null, role: st ? st.role : null, day: st ? st.day : null, here: st ? st.them.here : null, canBot: st ? st.canBot : null, bot: st ? st.bot : null,
      pauses: st ? st.pauses : null, left: m ? m.left() : null, mstats: m ? { bad: m.stats.bad, dup: m.stats.dup, late: m.stats.late, lastBad: m.stats.lastBad, err: m.stats.err.length } : null,
      result: st && st.result ? { kind: st.result.kind, winner: st.result.winner, why: st.result.why || '' } : null,
      gday: window.HTCore && window.HTCore.G ? window.HTCore.G.day : null, online: navigator.onLine, brokerOpen: N.brokerOpen(), dc: N.dc, nets: N.nets }; });
}
/* drain(page) -> { sent, got, ev, ws, ice } logged so far (and empties sent/got/ev/ws) */
function drain(page) {
  return page.evaluate(() => { const N = window.__nw; if (!N) return { sent: [], got: [], ev: [], ws: [], ice: [] };
    return { sent: N.sent.splice(0), got: N.got.splice(0), ev: N.ev.splice(0), ws: N.ws.splice(0), ice: N.ice }; }).catch(() => ({ sent: [], got: [], ev: [], ws: [], ice: [] }));
}
const pct = (a, p) => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const summ = a => a.length ? { n: a.length, min: Math.min(...a), p50: pct(a, .5), p95: pct(a, .95), max: Math.max(...a), mean: Math.round(a.reduce((x, y) => x + y, 0) / a.length) } : { n: 0 };
/* delays(labLog, aiLog) -> view delay (lab net.send -> AI 'msg'), command round trip (AI send cmd -> AI gets res), order of views on the AI side */
function delays(labLog, aiLog) {
  const sentV = new Map(); for (const x of labLog.sent) if (x.y === 'view' && x.i != null && x.st === 'linked') sentV.set(x.i, x.t);
  const view = [], gotN = [];
  for (const x of aiLog.got) if (x.y === 'view' && x.i != null) { gotN.push(x.i); if (sentV.has(x.i)) view.push(x.t - sentV.get(x.i)); }
  let ordered = true; for (let i = 1; i < gotN.length; i++) if (gotN[i] <= gotN[i - 1]) ordered = false;
  const cs = new Map(); for (const x of aiLog.sent) if (x.y === 'cmd' && x.i != null && !cs.has(x.i)) cs.set(x.i, x.t);
  const cmd = [], answered = new Set(); for (const x of aiLog.got) if (x.y === 'res' && cs.has(x.i) && !answered.has(x.i)) { answered.add(x.i); cmd.push(x.t - cs.get(x.i)); }
  return { view: summ(view), viewsSent: sentV.size, viewsGot: gotN.length, ordered, cmd: summ(cmd), cmdsSent: cs.size, cmdsAnswered: answered.size };
}
const merge = (a, b) => ({ sent: a.sent.concat(b.sent), got: a.got.concat(b.got), ev: a.ev.concat(b.ev), ws: a.ws.concat(b.ws), ice: b.ice && b.ice.length ? b.ice : a.ice });

/* startMatch(rig, { relayOnly, cfgA, cfgB, creatorRole = 'lab', ignoreErrors, pace }) -> { s, code, ai, lab, a, b, times }
 * A creates, B joins by code. times: ms for create (click -> lobby) and join (click -> linked). */
async function startMatch(rig, o) {
  o = o || {};
  const s = await rig.twoPlayers({ browserType: 'chromium', transport: 'peer', relayOnly: !!o.relayOnly, ignoreErrors: o.ignoreErrors || [] });
  await arm(s, o.cfgA, o.cfgB);
  if (o.iceServers) for (const c of s.contexts) await c.addInitScript(ice => { const O = window.RTCPeerConnection;       // test side only: other ICE servers than the game's
    const W = function (conf, ...r) { return new O(Object.assign({}, conf || {}, { iceServers: ice }), ...r); }; W.prototype = O.prototype; try { Object.setPrototypeOf(W, O); } catch (e) {} window.RTCPeerConnection = W; }, o.iceServers);
  const times = {};
  let t = Date.now();
  const code = await createRoom(s.a, { name: 'Ada', timeout: 60000 }); times.createMs = Date.now() - t;
  t = Date.now();
  // The public broker is shared and sometimes slow: a failed join is recorded (out/netw/joinfail-*.json) and tried again, at most 3 times in all.
  times.joinFailures = [];
  try { await joinRoom(s.b, code, { name: 'Bob', timeout: o.joinTimeout || 60000 }); }
  catch (e) {
    if (o.relayOnly) throw e;
    for (let k = 1; ; k++) {
      const diag = { at: new Date().toISOString(), code, err: String(e.message).slice(0, 300), a: await drain(s.a), b: await drain(s.b) };
      times.joinFailures.push(diag.err); save('joinfail-' + Date.now(), diag); console.log('  [broker] join failed (' + k + '): ' + diag.err);
      if (k >= 3) throw e;
      await sleep(8000);
      await s.b.locator('#vsRetry').click({ timeout: 5000 });
      try { const r = await outcome(s.b, 60000); if (r.kind !== 'linked') throw new Error('joinRoom failed again: ' + r.title + ': ' + r.msg); break; } catch (e2) { e = e2; }
    }
  }
  times.joinMs = Date.now() - t;
  await waitLinked(s.a, 30000);
  // the join time above includes loading the page; the link itself: the joiner's OPEN -> 'peer'
  const ev = await s.b.evaluate(() => window.__nw.ev.slice());
  const op = ev.find(e => e.e === 'OPEN'), pe = ev.find(e => e.e === 'peer'); if (op && pe) times.linkMs = pe.t - op.t;
  if ((o.creatorRole || 'lab') === 'ai') await setRole(s.a, 'ai');
  if (o.pace) await lib.setSettings(s.a, { pace: o.pace });
  await ready(s.a); await ready(s.b);
  await Promise.all([waitForPlay(s.a), waitForPlay(s.b)]);
  const sd = await lib.sides(s.a, s.b);
  return { s, code, a: s.a, b: s.b, ai: sd.ai, lab: sd.lab, times };
}
/* waitNet(page, pred(netInfo) as a string of JS over `n`, timeout) polls net(page) */
async function waitNet(page, pred, timeout, what) {
  const end = Date.now() + (timeout || 15000); let n = null;
  for (;;) { n = await net(page).catch(() => null); if (n && pred(n)) return n; if (Date.now() > end) throw new Error('waitNet timed out (' + (what || pred) + '): ' + JSON.stringify(n)); await sleep(150); }
}
/* tryBuy: one purchase each way, never throws; returns what happened */
async function tryBuy(ai, lab, timeout) {
  const r = { ai: null, lab: null, aiErr: '', labErr: '' };
  try { await labDecide(lab); } catch (e) {}
  try { const t = Date.now(); const b = await aiBuyCheapest(ai, { timeout: timeout || 8000 }); if (b) { await lib.waitAiOwned(lab, b.id, { timeout: 10000 }); r.ai = { id: b.id, ms: Date.now() - t }; } } catch (e) { r.aiErr = String(e.message).slice(0, 160); await lib.L(ai, 'drawerClose').click({ timeout: 1000 }).catch(() => {}); }
  try { await labDecide(lab); const m = await labBuyCheapest(lab, { timeout: 3000 }); if (m) r.lab = { id: m.id }; } catch (e) { r.labErr = String(e.message).slice(0, 160); await lib.L(lab, 'drawerClose').click({ timeout: 1000 }).catch(() => {}); }
  return r;
}
/* both pages agree: same phase, day within `slack` days, link up */
async function agree(ai, lab, slack) {
  const [x, y] = [await net(ai), await net(lab)];
  return { ok: x.state === 'linked' && y.state === 'linked' && x.phase === y.phase && Math.abs((x.day || 0) - (y.gday || 0)) <= (slack == null ? 3 : slack), ai: x, lab: y };
}

/* recovered(ai, lab, timeout): both linked, same phase, not dropped, and the game day moved on and reached the AI page. Answers lab decisions meanwhile. */
async function recovered(ai, lab, timeout) {
  const t = Date.now(), end = t + (timeout || 40000); let d0 = null, last = null;
  for (;;) {
    await labDecide(lab).catch(() => {});
    const [x, y] = [await net(ai).catch(() => null), await net(lab).catch(() => null)]; last = { ai: x, lab: y };
    if (x && y && (x.result || y.result)) return { ms: Date.now() - t, over: x.result || y.result, last };
    if (x && y && x.state === 'linked' && y.state === 'linked' && x.phase !== 'dropped' && y.phase !== 'dropped' && x.phase === y.phase) { if (d0 == null) d0 = y.gday; if (y.gday > d0 && x.day >= y.gday - 3) return { ms: Date.now() - t, last }; }
    if (Date.now() > end) throw new Error('not recovered after ' + (Date.now() - t) + ' ms: ' + JSON.stringify(last));
    await sleep(200);
  }
}
/* watch(ai, lab, ms, rec): for ms, note what each page shows (HUD link text, overlay titles, end screen) */
async function watch(ai, lab, ms, rec) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const [a, b] = await Promise.all([state(ai), state(lab)]);
    for (const [k, s] of [['ai', a], ['lab', b]]) { const r = rec[k] = rec[k] || { hud: {}, ov: {}, end: null };
      if (s.hud) r.hud[s.hud.net] = (r.hud[s.hud.net] || 0) + 1; if (s.overlay) { r.ov[s.overlay.title] = s.overlay.count; r.lastOv = s.overlay; } if (s.end) r.end = s.end; }
    await sleep(400);
  }
}
/* outage(page, on): this player's network goes away / comes back. On one machine that is three things at once:
 * context.setOffline (navigator.onLine, HTTP and new sockets), the data channel holds every frame (setOffline does not touch
 * WebRTC), and the broker socket is closed and refuses (setOffline does not close an open WebSocket). */
async function outage(page, on) {
  await page.context().setOffline(!!on);
  await fault(page, on ? { mode: 'hold', brokerDown: 'refuse' } : { mode: '', brokerDown: '' });
  if (on) await killBroker(page);
}
/* ---- visitors that twoPlayers() did not make (a third context) ---- */
async function visitor(s, cfg) {
  const ctx = await s.browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(netInit, cfg || {});
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error' && !s.ignore.some(re => re.test(m.text()) || re.test((m.location() || {}).url || ''))) s.errors.push('[C] console.error: ' + m.text()); });
  page.on('pageerror', e => s.errors.push('[C] pageerror: ' + (e && e.message)));
  return page;
}
async function enter(page, base, query) {
  await page.goto(base + '/' + (query ? '?' + query : ''), { waitUntil: 'domcontentloaded' });
  await waitFn(page, () => !!(window.HTCore && window.HTVersus && window.VSNet && window.VSMatch), null, 30000);
  if (query) return;
  const c = page.locator('#vsCreate');
  if (!(await c.isVisible())) await page.locator('#modc [data-m="vs"]').click({ timeout: 8000 });
  await c.waitFor({ state: 'visible', timeout: 10000 });
}
/* outcome(page, timeout) -> { kind: 'linked' | 'lobby' | 'msg' | 'inline' | 'timeout', title, msg, ms, buttons } after a click that tries to get into a room */
async function outcome(page, timeout, wantLinked) {
  const t = Date.now();
  const h = await waitFn(page, w => { const vis = e => !!e && !e.hidden && !e.closest('[hidden]'), q = s => document.querySelector(s);
    const c = q('#vsCodeBig'), rb = q('#vsReady');
    if (vis(c) && /^[A-Z]{5}$/.test(c.textContent.trim()) && (!w || (rb && !rb.disabled))) return { kind: rb && !rb.disabled ? 'linked' : 'lobby', title: c.textContent.trim(), msg: q('#vsStat').textContent.trim() };
    const m = q('#vsWM'); if (vis(m) && m.getAttribute('role') === 'alert') return { kind: 'msg', title: (q('#modc h2') || { textContent: '' }).textContent.trim(), msg: m.textContent.trim(), buttons: [...q('#modc').querySelectorAll('button')].map(b => b.textContent.trim()) };
    const e = q('#vsCodeErr'); if (vis(e)) return { kind: 'inline', title: '', msg: e.textContent.trim() };
    return null; }, wantLinked !== false, timeout || 45000).catch(() => null);
  const r = h ? await h.jsonValue() : { kind: 'timeout', title: '', msg: '' };
  r.ms = Date.now() - t; return r;
}
async function joinTry(page, code, name) {
  if (name != null) await page.locator('#vsName').fill(name);
  await page.locator('#vsCode').fill(code); await page.locator('#vsJoin').click();
  return outcome(page, 45000);
}

module.exports = Object.assign({}, lib, { netInit, arm, fault, killBroker, net, drain, delays, merge, summ, startMatch, waitNet, tryBuy, agree, save, OUTDIR, recovered, watch, outage, visitor, enter, outcome, joinTry });
