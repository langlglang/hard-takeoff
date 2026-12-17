/* Real-browser rig for Versus (two players). See README.md for how to run, and sel.js for every selector.
 *
 * Nothing here edits or patches game files. What the rig adds to a page, from the test side only:
 *   - an init script that wraps window.RTCPeerConnection, to remember the connections (for getStats) and,
 *     with relayOnly, to force iceTransportPolicy 'relay' (TURN only);
 *   - page.evaluate calls that read window.HTCore / HTVersus / HTDefend, and in speedUp() call HTDefend.sim.step().
 *
 * Background pages: every wait polls on a timer (never requestAnimationFrame, which stops in a hidden tab), Chromium is
 * started with timer throttling off, and a page is brought to the front before it is clicked.
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
/* Browsers: if tests/versus/e2e/.browsers exists, Playwright uses the engines in it (set before Playwright loads). On this Windows machine the
 * default place, %LOCALAPPDATA%\ms-playwright, cannot start Chromium ("side-by-side configuration is incorrect"), a copy elsewhere can. */
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync(path.join(__dirname, '.browsers'))) process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(__dirname, '.browsers');
const pw = require('@playwright/test');
const SEL = require('./sel');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const OUT = path.join(__dirname, 'out');
const DEFAULT_PORT = 8737;
const POLL = 100;
const META = new WeakMap();          // page -> { session, label }

/* ------------------------------------------------------------------ server */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.webp': 'image/webp' };
let serverP = null;

async function answers(url) {
  try {
    const r = await fetch(url + '/versus/match.js', { signal: AbortSignal.timeout(2500) });
    return r.ok && /VSMatch/.test(await r.text());
  } catch (e) { return false; }
}
function serveStatic() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      let p;
      try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch (e) { res.writeHead(400); return res.end(); }
      if (p.endsWith('/')) p += 'index.html';
      const file = path.join(ROOT, p);
      if (file !== ROOT && !file.startsWith(ROOT + path.sep)) { res.writeHead(403); return res.end(); }
      fs.readFile(file, (err, buf) => {
        if (err) { res.writeHead(404, { 'content-type': 'text/plain' }); return res.end('not found'); }
        res.writeHead(200, { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
        res.end(buf);
      });
    });
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => { srv.unref(); resolve(srv); });
  });
}
/* startServer() -> { url, reused, close() }. Reuses http://localhost:8737 if it serves this game, else serves the repo root on a free port.
 * VS_BASE_URL=http://host:port overrides both. The result is cached for the process. */
function startServer() {
  if (!serverP) serverP = (async () => {
    const env = process.env.VS_BASE_URL;
    if (env) return { url: env.replace(/\/+$/, ''), reused: true, close: async () => {} };
    const url = 'http://localhost:' + DEFAULT_PORT;
    if (await answers(url)) return { url, reused: true, close: async () => {} };
    const srv = await serveStatic();
    return { url: 'http://127.0.0.1:' + srv.address().port, reused: false, close: () => new Promise(r => { serverP = null; srv.close(() => r()); }) };
  })();
  return serverP;
}

/* ------------------------------------------------------------------ small helpers */
/* A locator for an entry of sel.js: the id; and only if nothing has that id, the visible text. */
function L(page, entry) {
  const e = typeof entry === 'string' ? SEL[entry] : entry;
  if (!e || !e.css) throw new Error('sel.js has no entry ' + JSON.stringify(entry));
  let loc = page.locator(e.css);
  if (e.text != null) {
    // the fallback only counts while the id matches nothing, so it can never win over the real element
    const none = page.locator('html:not(:has(' + e.css + '))');
    const root = e.within ? none.locator(e.within) : none, role = e.role || 'button';
    const exact = typeof e.text === 'string';
    const fb = role === 'label' ? root.getByLabel(e.text, { exact }) : role === 'any' ? root.getByText(e.text, { exact }) : root.getByRole(role, { name: e.text, exact });
    loc = loc.or(fb);
  }
  return loc.first();
}
/* waitForFunction on a timer, so it also works in a tab that is not in front. */
function waitFn(page, fn, arg, timeout) { return page.waitForFunction(fn, arg, { polling: POLL, timeout: timeout || 15000 }); }
async function front(page) { try { await page.bringToFront(); } catch (e) {} }
async function click(page, entry, opts) { await front(page); await L(page, entry).click(Object.assign({ timeout: 10000 }, opts)); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const slug = s => String(s).replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120) || 'shot';
const labelOf = page => (META.get(page) || {}).label || 'page';

/* ------------------------------------------------------------------ init script: WebRTC wrapper */
function rtcInit(cfg) {
  const w = window;
  if (w.__e2e) return;
  const E = w.__e2e = { pcs: [], relayOnly: !!cfg.relayOnly };
  const wrap = name => {
    const O = w[name]; if (typeof O !== 'function') return;
    const W = function (conf, ...rest) {
      const c = Object.assign({}, conf || {});
      if (E.relayOnly) c.iceTransportPolicy = 'relay';
      const pc = new O(c, ...rest);
      E.pcs.push(pc);
      return pc;
    };
    W.prototype = O.prototype;
    try { Object.setPrototypeOf(W, O); } catch (e) {}
    try { Object.defineProperty(W, 'name', { value: name }); } catch (e) {}
    w[name] = W;
  };
  wrap('RTCPeerConnection'); wrap('webkitRTCPeerConnection');
}

/* ------------------------------------------------------------------ console / error capture */
const IGNORE = [
  /fonts\.(googleapis|gstatic)\.com/i,      // web fonts need the internet; the game works without them
  /favicon\.ico/i
];
function capture(page, session, label) {
  const push = (kind, text, where) => {
    const line = '[' + label + '] ' + kind + ': ' + text + (where ? ' (' + where + ')' : '');
    session.log.push(line);
    if (kind === 'console.error' || kind === 'pageerror' || kind === 'crash') {
      if (session.ignore.some(re => re.test(text) || (where && re.test(where)))) return;
      session.errors.push(line);
    }
  };
  page.on('console', m => {
    const t = m.type(); if (t !== 'error' && t !== 'warning') return;
    const loc = m.location && m.location(); push('console.' + t, m.text(), loc && loc.url ? loc.url + ':' + loc.lineNumber : '');
  });
  page.on('pageerror', e => push('pageerror', (e && (e.stack || e.message)) || String(e)));
  page.on('crash', () => push('crash', 'the page crashed'));
}

/* ------------------------------------------------------------------ devices */
/* phone('iPhone 13', 'landscape') -> context options for a touch phone. Names are Playwright device names (playwright.devices). */
function phone(name, orientation, browserType) {
  name = name || 'iPhone 13';
  const key = orientation === 'landscape' ? name + ' landscape' : name;
  const d = pw.devices[key];
  if (!d) throw new Error('No Playwright device called "' + key + '". Try "iPhone 13", "Pixel 7", "iPhone SE", "Galaxy S9+".');
  const o = Object.assign({}, d); delete o.defaultBrowserType;
  o.hasTouch = true;
  if (browserType === 'firefox') delete o.isMobile;     // Firefox has no isMobile emulation; viewport, UA and touch still apply
  return o;
}

/* engineInstalled('chromium' | 'firefox' | 'webkit') -> true if Playwright has that engine's files on this machine */
function engineInstalled(name) {
  try { const p = pw[name].executablePath(); return !!p && fs.existsSync(p); } catch (e) { return false; }
}

/* ------------------------------------------------------------------ two players */
const LAUNCH = {
  chromium: { args: ['--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--autoplay-policy=no-user-gesture-required'] },
  firefox: { firefoxUserPrefs: { 'dom.min_background_timeout_value': 4, 'dom.timeout.enable_budget_timer_throttling': false, 'media.autoplay.default': 0 } },
  webkit: {}
};
/* twoPlayers(opts) -> session
 *   browserType     'chromium' (default) | 'firefox' | 'webkit'
 *   transport       'local' (default): BroadcastChannel, so ONE context with two pages (same browser profile).
 *                   'peer': the real PeerJS broker + WebRTC, TWO separate contexts (two different people).
 *   contextOptions  Playwright context options; for 'peer' may be an array [forA, forB]
 *   device          a Playwright device name ('iPhone 13', 'Pixel 7', ...) or [forA, forB]; orientation 'portrait' (default) | 'landscape' or [a, b]
 *   relayOnly       true: every RTCPeerConnection gets iceTransportPolicy 'relay' (TURN only), as on a strict network
 *   headless        default true (the rig fixture passes Playwright's --headed through)
 *   launchOptions   extra browserType.launch options
 *   ignoreErrors    extra RegExps: console errors that may happen in this test
 * session = { a, b, pages, contexts, browser, transport, baseURL, relayOnly, errors, log, ignore,
 *             shot(name) -> [files], assertClean(), close() }
 */
async function twoPlayers(opts) {
  opts = opts || {};
  const browserType = opts.browserType || 'chromium', transport = opts.transport || 'local';
  if (!pw[browserType] || typeof pw[browserType].launch !== 'function') throw new Error('Unknown browserType ' + browserType);
  if (transport !== 'local' && transport !== 'peer') throw new Error("transport must be 'local' or 'peer'");
  const server = await startServer();
  const base = LAUNCH[browserType] || {}, extra = opts.launchOptions || {};
  // VS_CHANNEL=chromium|chrome|msedge picks a Chromium channel ('chromium' = the full browser in new headless mode instead of the headless shell)
  const chan = browserType === 'chromium' && (opts.channel || process.env.VS_CHANNEL) ? { channel: opts.channel || process.env.VS_CHANNEL } : {};
  const browser = await pw[browserType].launch(Object.assign({}, base, chan, extra, { headless: opts.headless !== false,
    args: [].concat(base.args || [], extra.args || []) }));
  const session = { browser, contexts: [], pages: [], a: null, b: null, transport, baseURL: server.url, browserType, relayOnly: !!opts.relayOnly,
    errors: [], log: [], ignore: IGNORE.concat(opts.ignoreErrors || []), closed: false };
  const pick = (v, i) => Array.isArray(v) ? v[i] : v;
  const ctxOpts = i => {
    const dev = pick(opts.device, i);
    return Object.assign({}, dev ? phone(dev, pick(opts.orientation, i), browserType) : { viewport: { width: 1280, height: 800 } }, pick(opts.contextOptions, i) || {});
  };
  try {
    const n = transport === 'local' ? 1 : 2;
    for (let i = 0; i < n; i++) {
      const ctx = await browser.newContext(ctxOpts(i));
      await ctx.addInitScript(rtcInit, { relayOnly: !!opts.relayOnly });
      session.contexts.push(ctx);
    }
    for (let i = 0; i < 2; i++) {
      const page = await session.contexts[transport === 'local' ? 0 : i].newPage();
      const label = i ? 'B' : 'A';
      META.set(page, { session, label });
      capture(page, session, label);
      session.pages.push(page);
    }
  } catch (e) { try { await browser.close(); } catch (x) {} throw e; }
  session.a = session.pages[0]; session.b = session.pages[1];
  session.shot = name => Promise.all(session.pages.map(p => shot(p, slug(name) + '-' + labelOf(p))));
  session.assertClean = () => { if (session.errors.length) throw new Error('Browser errors:\n' + session.errors.join('\n')); };
  session.close = async () => { if (session.closed) return; session.closed = true; try { await browser.close(); } catch (e) {} };
  return session;
}

/* shot(page, name) -> absolute path of out/<name>.png. Never throws: a page that is gone gives ''. */
async function shot(page, name) {
  try {
    fs.mkdirSync(OUT, { recursive: true });
    const file = path.join(OUT, slug(name || labelOf(page) + '-' + Date.now()) + '.png');
    await page.screenshot({ path: file, timeout: 10000 });
    return file;
  } catch (e) { return ''; }
}

/* ------------------------------------------------------------------ reading the page */
/* state(page) -> what this player's page shows right now. Plain data, safe to log.
 *   { url, day, over, vs ('ai'|'lab'|null), active, cp, body: [classes], inGame, modalOpen, modalTitle, drawerOpen,
 *     overlay: null | { kicker, title, count, text, sub, buttons: [text] },      the full-screen versus state, if one is up
 *     lobby: null | { code, status, myRole, theirRole, myReady, theirReady, theirName, readyEnabled, creator },
 *     hud: null | { opp, net, pauses },  message: null | { title, text },
 *     end: null | { title, how, result: 'won'|'lost'|'draw'|'abandoned', winner: 'ai'|'lab'|null },   a game that ran out of time is a draw:
 *                                                                                             over === 'draw', nobody is marked Winner
 *     joinCard: true while the "Join room CODE?" card of a ?room= link is up,  hasSnap: sessionStorage holds a mid-game snapshot }
 */
function state(page) {
  return page.evaluate(S => {
    const q = s => document.querySelector(s);
    const vis = e => !!e && !e.hidden && !e.closest('[hidden]');
    const txt = s => { const e = q(s); return vis(e) ? e.textContent.trim() : ''; };
    const H = window[S.globals.core] || null, V = window[S.globals.versus] || null;
    let G = null; try { G = H && H.G; } catch (e) {}
    const body = [...document.body.classList];
    const out = { url: location.href, day: G ? G.day : null, over: G ? G.over || null : null, vs: H ? H.vs || null : null, active: !!(V && V.active),
      cp: G ? Math.floor(G.cp) : null, body, inGame: body.indexOf(S.body.inGame) >= 0, modalOpen: !!(H && H.modalOpen), modalTitle: '', drawerOpen: !!(H && H.drOpen),
      overlay: null, lobby: null, hud: null, end: null, message: null, joinCard: false, hasSnap: false };
    try { out.hasSnap = !!sessionStorage.getItem(S.snapKey); } catch (e) {}
    out.joinCard = vis(q(S.joinConfirm.css));
    if (vis(q(S.modal.css))) out.modalTitle = txt(S.modalTitle.css);
    const ov = q(S.overlay.css);
    if (vis(ov)) out.overlay = { kicker: txt(S.overlayKicker.css), title: txt(S.overlayTitle.css), count: txt(S.overlayCount.css), text: txt(S.overlayText.css), sub: txt(S.overlaySub.css),
      buttons: [...ov.querySelectorAll('button')].map(b => b.textContent.trim()) };
    if (vis(q(S.lobbyCode.css))) { const rb = q(S.lobbyReady.css);
      out.lobby = { code: txt(S.lobbyCode.css), status: txt(S.lobbyStatus.css), myRole: txt(S.lobbyMyRole.css), theirRole: txt(S.lobbyTheirRole.css), myReady: txt(S.lobbyMyReady.css) === 'Ready',
        theirReady: txt(S.lobbyTheirReady.css) === 'Ready', theirName: txt(S.lobbyTheirName.css), readyEnabled: !!rb && !rb.disabled, creator: vis(q(S.lobbyRoles.css)) }; }
    if (vis(q(S.hud.css))) out.hud = { opp: txt(S.hudOpp.css), net: txt(S.hudNet.css), pauses: txt(S.hudPausesLeft.css) };
    if (vis(q(S.endHow.css))) out.end = { title: out.modalTitle, how: txt(S.endHow.css), result: S.endResult[out.modalTitle] || '', winner: vis(q(S.endAiWon.css)) ? 'ai' : vis(q(S.endLabWon.css)) ? 'lab' : null };
    if (vis(q(S.waitMsg.css))) out.message = { title: txt(S.waitTitle.css) || out.modalTitle, text: txt(S.waitMsg.css) };
    return out;
  }, plainSel());
}
/* sel.js without its functions and RegExps, so it can cross into the page */
let PLAIN = null;
function plainSel() {
  if (PLAIN) return PLAIN;
  PLAIN = {};
  for (const k of Object.keys(SEL)) { const v = SEL[k]; if (typeof v === 'function') continue; PLAIN[k] = v && v.css ? { css: v.css } : v; }
  return PLAIN;
}
/* roleOf(page) -> 'ai' | 'lab' | null. In a game from HTCore.vs, in the lobby from this player's role chip. */
async function roleOf(page) {
  const s = await state(page);
  if (s.vs) return s.vs;
  if (s.lobby) return /AI/.test(s.lobby.myRole) ? 'ai' : /lab/i.test(s.lobby.myRole) ? 'lab' : null;
  return null;
}
/* sides(a, b) -> { ai: page, lab: page } */
async function sides(a, b) {
  const ra = await roleOf(a), rb = await roleOf(b);
  if (ra === 'ai' && rb === 'lab') return { ai: a, lab: b };
  if (ra === 'lab' && rb === 'ai') return { ai: b, lab: a };
  throw new Error('Cannot tell the sides apart: A is ' + ra + ', B is ' + rb);
}

/* ------------------------------------------------------------------ entry, lobby */
function urlFor(page, query) {
  const m = META.get(page); if (!m) throw new Error('This page was not made by twoPlayers()');
  const q = [].concat(query || [], m.session.transport === 'local' ? ['vsnet=local'] : []);
  return m.session.baseURL + '/' + (q.length ? '?' + q.join('&') : '');
}
async function loaded(page) {
  await waitFn(page, g => !!(window[g.core] && window[g.versus] && window[g.net] && window[g.match]), SEL.globals, 30000);
}
/* openVersus(page) -> the entry screen ("Play a friend") is up. Goes through the start menu; falls back to HTVersus.intro() if the menu button is not found. */
async function openVersus(page) {
  await front(page);
  await page.goto(urlFor(page), { waitUntil: 'domcontentloaded' });
  await loaded(page);
  const create = L(page, 'entryCreate');
  if (!(await create.isVisible())) {
    try { await L(page, 'menuVersus').click({ timeout: 8000 }); }
    catch (e) { await page.evaluate(g => window[g.versus].intro(), SEL.globals); }
  }
  await create.waitFor({ state: 'visible', timeout: 10000 });
}
/* wait for the lobby card; a message card (room not found, no connection, ...) becomes an Error with its text */
async function waitLobby(page, timeout, what) {
  const h = await waitFn(page, S => {
    const vis = e => !!e && !e.hidden && !e.closest('[hidden]');
    const c = document.querySelector(S.lobbyCode.css);
    if (vis(c) && /^[A-Z]{5}$/.test(c.textContent.trim())) return { code: c.textContent.trim() };
    const m = document.querySelector(S.waitMsg.css);
    if (vis(m) && m.getAttribute('role') === 'alert') { const t = document.querySelector(S.waitTitle.css) || document.querySelector(S.modalTitle.css); return { err: (t ? t.textContent.trim() + ': ' : '') + m.textContent.trim() }; }
    const ce = document.querySelector(S.entryCodeErr.css);
    if (vis(ce)) return { err: ce.textContent.trim() };
    return null;
  }, plainSel(), timeout).catch(async e => { throw new Error(what + ' timed out after ' + timeout + ' ms. Page shows: ' + JSON.stringify(await state(page).catch(() => null))); });
  const r = await h.jsonValue();
  if (r.err) throw new Error(what + ' failed: ' + r.err);
  return r.code;
}
/* createRoom(page, { name, timeout }) -> the 5-letter room code. Loads the game, opens "Play a friend", creates a room. */
async function createRoom(page, o) {
  o = o || {};
  await openVersus(page);
  if (o.name != null) await L(page, 'entryName').fill(String(o.name));
  await click(page, 'entryCreate');
  return waitLobby(page, o.timeout || 40000, 'createRoom');
}
/* joinRoom(page, code, { name, viaLink, timeout }) -> code. Types the code on the entry screen, or with viaLink opens ?room=CODE
 * and confirms the "Join room CODE?" card.
 * Resolves when this page is in the lobby and the link to the other player is up (Ready is enabled). */
async function joinRoom(page, code, o) {
  o = o || {};
  if (o.viaLink) {
    await front(page);
    await page.goto(urlFor(page, ['room=' + encodeURIComponent(code)]), { waitUntil: 'domcontentloaded' });
    await loaded(page);
    // a link asks first ("Join room CODE?"). A page that was playing in that room resumes without asking, so the card is optional.
    const h = await waitFn(page, S => { const vis = e => !!e && !e.hidden && !e.closest('[hidden]'), q = s => document.querySelector(s);
      return vis(q(S.joinConfirm.css)) ? 'ask' : vis(q(S.lobbyCode.css)) || document.body.classList.contains(S.body.inGame) ? 'in' : vis(q(S.waitMsg.css)) || vis(q(S.entryCreate.css)) ? 'other' : null; }, plainSel(), 15000);
    if ((await h.jsonValue()) === 'ask') {
      if (o.name != null) await L(page, 'joinConfirmName').fill(String(o.name));
      await click(page, 'joinConfirm');
    }
  } else {
    await openVersus(page);
    if (o.name != null) await L(page, 'entryName').fill(String(o.name));
    await L(page, 'entryCode').fill(String(code));
    await click(page, 'entryJoin');
  }
  const got = await waitLobby(page, o.timeout || 40000, 'joinRoom');
  await waitLinked(page, o.timeout || 40000);
  return got;
}
/* waitLinked(page) -> the other player is in the room (this page's Ready button is enabled) */
async function waitLinked(page, timeout) {
  await waitFn(page, s => { const b = document.querySelector(s); return !!b && !b.disabled && !b.closest('[hidden]'); }, SEL.lobbyReady.css, timeout || 40000)
    .catch(async e => { throw new Error('The other player never showed up. Page shows: ' + JSON.stringify(await state(page).catch(() => null))); });
}
/* setRole(page, 'ai' | 'lab' | 'random') -> the role this page ends up with. Creator only (the joiner uses askSwap / answerSwap).
 * Changing the role clears both players' ready. */
async function setRole(page, role) {
  if (!(await L(page, 'lobbyRoles').isVisible())) throw new Error('setRole: only the room creator picks roles. Use askSwap(joiner) and answerSwap(creator, true).');
  await click(page, role === 'ai' ? 'roleAi' : role === 'lab' ? 'roleLab' : 'roleRandom');
  if (role !== 'random') await waitFn(page, a => { const e = document.querySelector(a.s); return !!e && (a.ai ? /AI/.test(e.textContent) : /lab/i.test(e.textContent)); }, { s: SEL.lobbyMyRole.css, ai: role === 'ai' }, 5000);
  return roleOf(page);
}
async function askSwap(joiner) { await click(joiner, 'swapAsk'); }
async function answerSwap(creator, yes) { await L(creator, yes ? 'swapYes' : 'swapNo').waitFor({ state: 'visible', timeout: 10000 }); await click(creator, yes ? 'swapYes' : 'swapNo'); }
/* setSettings(page, { pace: 'slow'|'std'|'fast', diff: 'easy'|'norm'|'hard' }). Creator only. Clears ready. */
async function setSettings(page, o) {
  o = o || {};
  if (o.pace) await click(page, SEL.pace(o.pace));
  if (o.diff) await click(page, SEL.diff(o.diff));
}
/* aiSetup(page, { name, origin }) on the AI player's lobby. origin: a key of HTCore.ORIG ('sv', 'bj', 'ldn', 'os'). */
async function aiSetup(page, o) {
  o = o || {};
  await L(page, 'aiBox').waitFor({ state: 'visible', timeout: 5000 }).catch(() => { throw new Error('aiSetup: this player is not the AI (the model box is hidden).'); });
  if (o.name != null) { await front(page); await L(page, 'aiName').fill(String(o.name)); await sleep(400); }   // the lobby sends the name 250 ms after the last key
  if (o.origin) {
    const b = L(page, SEL.aiOrigin(o.origin));
    if ((await b.getAttribute('aria-pressed')) !== 'true') await click(page, SEL.aiOrigin(o.origin));
    await waitFn(page, s => { const e = document.querySelector(s); return !!e && e.getAttribute('aria-pressed') === 'true'; }, SEL.aiOrigin(o.origin).css, 5000);
  }
}
/* ready(page, on = true) presses Ready (or takes it back). */
async function ready(page, on) {
  on = on !== false;
  const b = L(page, 'lobbyReady');
  await b.waitFor({ state: 'visible', timeout: 10000 });
  if (((await b.getAttribute('aria-pressed')) === 'true') === on) return;
  await click(page, 'lobbyReady');
}
/* waitForPlay(page, { timeout, clear }) -> state(page), once the countdown is over and this player's game screen is running.
 * clear: also wait until no full-screen state (paused, deciding, link lost) covers it, e.g. after a reload. */
async function waitForPlay(page, o) {
  const timeout = (o && o.timeout) || 25000, clear = !!(o && o.clear);
  await waitFn(page, S => {
    const H = window[S.globals.core]; if (!H || !H.vs || !H.G) return false;
    if (!document.body.classList.contains(S.body.inGame)) return false;
    const ov = document.querySelector(S.overlay.css), t = document.querySelector(S.overlayTitle.css);
    return !(ov && !ov.hidden && (S.clear || (t && /Get ready/i.test(t.textContent))));
  }, Object.assign({ clear }, plainSel()), timeout).catch(async e => { throw new Error('waitForPlay timed out after ' + timeout + ' ms. Page shows: ' + JSON.stringify(await state(page).catch(() => null))); });
  return state(page);
}

/* ------------------------------------------------------------------ in the game */
async function overlayGone(page, timeout) {
  await waitFn(page, s => { const o = document.querySelector(s); return !o || o.hidden; }, SEL.overlay.css, timeout || 40000);
}
async function openDrawer(page) {
  if (await L(page, 'drawer').isVisible()) return;
  await click(page, 'drawerOpen');
  await L(page, 'drawer').waitFor({ state: 'visible', timeout: 5000 });
}
async function closeDrawer(page) {
  if (!(await L(page, 'drawer').isVisible())) return;
  await click(page, 'drawerClose').catch(() => {});
}
/* aiBuyCheapest(page, { timeout }) -> { id, name, cost } | null. On the AI player's page: waits until the cheapest upgrade whose
 * prerequisites are met is affordable, then trains it through the Upgrades drawer and waits for the lab's answer. null: nothing left to buy. */
async function aiBuyCheapest(page, o) {
  const timeout = (o && o.timeout) || 40000, g = SEL.globals;
  const pickFn = g => { const H = window[g.core], G = H && H.G; if (!G || G.over) return null;
    const c = H.U.filter(u => !G.own[u.id] && (u.q || []).every(q => G.own[q])).sort((a, b) => a.c - b.c)[0];
    return c ? { id: c.id, name: c.n, cost: c.c, tab: c.t, cp: G.cp } : null; };
  const u = await page.evaluate(pickFn, g);
  if (!u) return null;
  await waitFn(page, a => { const H = window[a.g.core], G = H && H.G; return !!G && G.cp >= a.c; }, { g, c: u.cost }, timeout)
    .catch(() => { throw new Error('aiBuyCheapest: never had ' + u.cost + ' compute for "' + u.name + '" within ' + timeout + ' ms'); });
  await overlayGone(page);
  await openDrawer(page);
  await front(page);
  await page.locator(SEL.drawerTabs.css + '[data-t="' + u.tab + '"]').click({ timeout: 5000 });
  await page.locator(SEL.treeNodes.css + '[data-u="' + u.id + '"]').click({ timeout: 5000 });
  await click(page, 'buyButton');
  await waitFn(page, a => { const H = window[a.g.core], G = H && H.G; return !!G && !!G.own[a.id]; }, { g, id: u.id }, 10000)
    .catch(() => { throw new Error('aiBuyCheapest: the lab never confirmed "' + u.name + '"'); });
  await closeDrawer(page);
  return { id: u.id, name: u.name, cost: u.cost };
}
/* aiOwned(labPage) -> ids of the upgrades the AI has trained, as the lab player's rules (the authority) know them. */
function aiOwned(page) {
  return page.evaluate(g => { const H = window[g.core], G = H && H.G; if (!G) return [];
    const ids = {}; for (const k of Object.keys(G.own || {})) if (G.own[k]) ids[k] = 1;
    if (G.def && Array.isArray(G.def.log)) for (const l of G.def.log) if (l && l.id) ids[l.id] = 1;
    return Object.keys(ids); }, SEL.globals);
}
/* waitAiOwned(labPage, id, { timeout }) -> resolves when the AI's purchase has arrived on the lab side */
async function waitAiOwned(page, id, o) {
  await waitFn(page, a => { const H = window[a.g.core], G = H && H.G; if (!G) return false;
    return !!(G.own && G.own[a.id]) || !!(G.def && Array.isArray(G.def.log) && G.def.log.some(l => l && l.id === a.id)); }, { g: SEL.globals, id }, (o && o.timeout) || 10000)
    .catch(() => { throw new Error('The AI purchase "' + id + '" never arrived on the lab side'); });
}
/* labDecide(page, index) -> the label of the choice taken, or null if no decision is open. Clicks the sheet (index: among the allowed choices, default 0). */
async function labDecide(page, index) {
  const ok = page.locator(SEL.labChoicesOk.css);
  if (!(await ok.count()) || !(await ok.first().isVisible())) return null;
  const b = ok.nth(Math.min(index || 0, (await ok.count()) - 1));
  const label = ((await b.locator('b').first().textContent().catch(() => '')) || '').trim();
  await front(page); await b.click({ timeout: 5000 });
  return label;
}
/* labBuyCheapest(page, { timeout }) -> { id, name, cost, mandate } | null. On the lab player's page: funds the cheapest measure the rules allow
 * (plain ones before ones that must be forced or cost mandate) through the Measures drawer. Answers an open decision first. */
async function labBuyCheapest(page, o) {
  const timeout = (o && o.timeout) || 40000, g = SEL.globals;
  const pickFn = g => { const D = window[g.defend], sim = D && D.sim, H = window[g.core]; if (!sim || !H || !H.G || H.G.over) return null;
    const c = sim.MEAS.map(m => ({ m, q: sim.quote(m.id) })).filter(x => x.q.ok && !x.q.own && !x.q.fatal)
      .sort((a, b) => (a.q.force ? 1 : 0) - (b.q.force ? 1 : 0) || (a.q.mc || 0) - (b.q.mc || 0) || a.m.cost - b.m.cost)[0];
    return c ? { id: c.m.id, name: c.m.name, cost: c.m.cost, tab: c.m.tree, mandate: c.q.mc || 0 } : null; };
  const end = Date.now() + timeout;
  let u = null;
  for (;;) {
    await labDecide(page);
    u = await page.evaluate(pickFn, g);
    if (u || Date.now() > end) break;
    if ((await state(page)).over) return null;
    await sleep(250);
  }
  if (!u) return null;
  await overlayGone(page);
  await openDrawer(page);
  await front(page);
  await page.locator(SEL.drawerTabs.css + '[data-t="' + u.tab + '"]').click({ timeout: 5000 });
  await page.locator(SEL.treeNodes.css + '[data-u="' + u.id + '"]').click({ timeout: 5000 });
  const owned = () => page.evaluate(a => { const D = window[a.g.defend]; return !!(D && D.sim && D.sim.quote(a.id).own); }, { g, id: u.id });
  for (let i = 0; i < 3 && !(await owned()); i++) { await click(page, 'buyButton'); await sleep(150); }   // a costly measure asks for a second tap
  if (!(await owned())) throw new Error('labBuyCheapest: "' + u.name + '" was not funded');
  await closeDrawer(page);
  return u;
}
/* speedUp(labPage, { days = 30, untilOver = false, decide = true, maxDays = 4000, batch = 20, gap = 50 }) -> { stepped, day, over, decisions }
 * over: null | 'aligned' | 'shutdown' | 'extinct' | 'defunded' | 'draw' (time ran out: nobody wins).
 * Makes game time pass faster than the match clock, from the test side only. It calls step() on the rules of the LAB player's page: during a
 * versus game window.HTDefend.sim is a guarded copy of the match's rules instance (step and choose switched off), made with Object.create(real),
 * so the real instance (match.sim) is Object.getPrototypeOf(window.HTDefend.sim), and that is what is stepped. The match's 250 ms pump then finds the new day, a pending
 * decision or the end by itself and tells the AI player, exactly as after its own steps. With decide, a pending decision is answered with
 * sim.choose(pending, first allowed choice) so the clock is not held for 30 s. The AI player's page has no clock, so it cannot be used here. */
async function speedUp(page, o) {
  o = Object.assign({ days: 30, untilOver: false, decide: true, maxDays: 4000, batch: 20, gap: 50 }, o || {});
  const g = SEL.globals;
  const can = await page.evaluate(g => { const D = window[g.defend]; return !!(D && D.vs && D.sim && typeof D.sim.step === 'function'); }, g);
  if (!can) throw new Error('speedUp: call it on the lab player\'s page while a versus game runs (window.HTDefend.vs is false here)');
  const want = o.untilOver ? o.maxDays : o.days;
  let stepped = 0, decisions = 0, r = null;
  while (stepped < want) {
    r = await page.evaluate(a => {
      const D = window[a.g.defend], H = window[a.g.core], G = H && H.G;
      // the lab screen holds a guarded copy of the rules (Object.create(real), with step and choose switched off): the real one is its prototype
      let sim = D && D.sim; for (let p = sim && Object.getPrototypeOf(sim); p && p !== Object.prototype; p = Object.getPrototypeOf(p)) if (Object.prototype.hasOwnProperty.call(p, 'step')) sim = p;
      if (!D || !D.vs || !sim || !G) return { n: 0, gone: true, day: G ? G.day : null, over: G ? G.over || null : null };
      let n = 0, dec = 0; const day0 = G.day;
      for (let i = 0; i < a.n && !G.over; i++) {
        const e = sim.pending();
        if (e) { if (!a.decide) break; const k = e.choices.findIndex(c => { const ok = sim.choiceOk(c); return ok && ok.tree && ok.cost; }); if (k < 0 || !sim.choose(e, k)) break; dec++; continue; }
        sim.step(); n++;
      }
      if (n && G.day - day0 < n) return { n: 0, stuck: true, day: G.day, over: G.over || null };
      return { n, dec, day: G.day, over: G.over || null, pending: !!sim.pending() };
    }, { g, n: Math.min(o.batch, want - stepped), decide: o.decide });
    if (r.stuck) throw new Error('speedUp: sim.step() did not move the day. The game no longer lets the test side step its rules; speedUp needs another way in.');
    stepped += r.n; decisions += r.dec || 0;
    if (r.gone || r.over) break;
    if (!r.n && !r.dec) { if (!o.decide && r.pending) break; await sleep(250); }   // waiting on a decision the game will make itself
    else await sleep(o.gap);
  }
  return { stepped, decisions, day: r ? r.day : null, over: r ? r.over : null };
}
/* waitForEnd(page, { timeout }) -> state(page) with .end set, once the versus end screen is up on this page */
async function waitForEnd(page, o) {
  await L(page, 'endHow').waitFor({ state: 'visible', timeout: (o && o.timeout) || 20000 });
  return state(page);
}
/* snapshot(page) -> the parsed mid-game snapshot this page keeps in sessionStorage ('vs.snap'), or null. { v, room, m } */
function snapshot(page) {
  return page.evaluate(k => { try { const t = sessionStorage.getItem(k); return t ? JSON.parse(t) : null; } catch (e) { return null; } }, SEL.snapKey);
}
/* reloadInGame(page, { timeout, clear = true }) -> state(page). Reloads a page that is in a game (either side) and waits until it is back in it:
 * the game keeps ?room=CODE in the address and a snapshot in sessionStorage, so the reload resumes by itself. Throws if the page lands anywhere else. */
async function reloadInGame(page, o) {
  o = Object.assign({ timeout: 40000, clear: true }, o || {});
  await front(page);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await loaded(page);
  return waitForPlay(page, { timeout: o.timeout, clear: o.clear });
}
/* leave(page) -> leaves whatever this page is in (game: Leave twice; lobby: Leave; end screen: Leave to the menu) and waits until it is out of the room. */
async function leave(page) {
  await front(page);
  if (await L(page, 'hudQuit').isVisible()) {
    const ovLeave = L(page, SEL.overlayBtn('leave')), ovEnd = L(page, SEL.overlayBtn('end'));
    if (await ovEnd.isVisible()) await ovEnd.click();
    else if (await ovLeave.isVisible()) { await ovLeave.click(); await ovLeave.click(); }
    else { if (await L(page, 'modal').isVisible()) await L(page, 'labSheetBack').click({ timeout: 2000 }).catch(() => {});
      await click(page, 'hudQuit'); await click(page, 'hudQuit'); }
  } else if (await L(page, 'endMenu').isVisible()) await click(page, 'endMenu');
  else if (await L(page, 'lobbyLeave').isVisible()) await click(page, 'lobbyLeave');
  else if (await L(page, 'waitCancel').isVisible()) await click(page, 'waitCancel');
  await waitFn(page, g => { const V = window[g.versus]; return !V || !V.active; }, SEL.globals, 10000)
    .catch(async () => { throw new Error('leave: still in a room. Page shows: ' + JSON.stringify(await state(page).catch(() => null))); });
}

/* ------------------------------------------------------------------ WebRTC: which path did the link take */
/* icePath(page, { timeout }) -> { kind: 'direct' | 'relayed' | 'none', local, remote, policy, connections }
 *   local / remote: { type: 'host'|'srflx'|'prflx'|'relay', protocol, relayProtocol }
 *   Read with getStats() from the RTCPeerConnections the init script remembered. 'none': no connected pair (the local transport has none). */
async function icePath(page, o) {
  const timeout = (o && o.timeout) || 10000, end = Date.now() + timeout;
  for (;;) {
    const r = await page.evaluate(async () => {
      const E = window.__e2e; if (!E) return { kind: 'none', connections: 0, policy: null };
      let best = null, policy = null;
      for (const pc of E.pcs) {
        if (pc.connectionState === 'closed' || pc.signalingState === 'closed') continue;
        try { const c = pc.getConfiguration && pc.getConfiguration(); if (c) policy = c.iceTransportPolicy || 'all'; } catch (e) {}
        let stats; try { stats = await pc.getStats(); } catch (e) { continue; }
        const all = {}; stats.forEach(s => { all[s.id] = s; });
        let pair = null;
        for (const id in all) { const s = all[id]; if (s.type === 'transport' && s.selectedCandidatePairId && all[s.selectedCandidatePairId]) pair = all[s.selectedCandidatePairId]; }
        if (!pair) for (const id in all) { const s = all[id]; if (s.type === 'candidate-pair' && (s.selected || (s.nominated && s.state === 'succeeded'))) { pair = s; if (s.selected) break; } }
        if (!pair) continue;
        const cand = c => c ? { type: c.candidateType || '', protocol: c.protocol || '', relayProtocol: c.relayProtocol || '' } : null;
        const local = cand(all[pair.localCandidateId]), remote = cand(all[pair.remoteCandidateId]);
        best = { kind: (local && local.type === 'relay') || (remote && remote.type === 'relay') ? 'relayed' : 'direct', local, remote };
      }
      return Object.assign({ kind: 'none', local: null, remote: null }, best, { policy, connections: E.pcs.length });
    });
    if (r.kind !== 'none' || Date.now() > end) return r;
    await sleep(250);
  }
}

/* iceProbe(page, { timeout = 8000 }) -> { servers: [urls], all: [types], relay: [types], errors: [text], turnOk }
 * Asks the game's own ICE servers (PeerJS's defaults, read from window.peerjs.util.defaultConfig on a loaded game page) for candidates,
 * once with every kind allowed and once TURN-only. turnOk is false when this network gets no relay candidate: a relayOnly test cannot connect then. */
async function iceProbe(page, o) {
  const timeout = (o && o.timeout) || 8000;
  if (!/^https?:/.test(page.url())) { await page.goto(urlFor(page), { waitUntil: 'domcontentloaded' }); await loaded(page); }
  return page.evaluate(async ms => {
    const E = window.__e2e, was = E ? E.relayOnly : false; if (E) E.relayOnly = false;
    const cfg = (window.peerjs && window.peerjs.util && window.peerjs.util.defaultConfig) || {}, servers = cfg.iceServers || [];
    const run = async policy => { const pc = new RTCPeerConnection({ iceServers: servers, iceTransportPolicy: policy }), types = {}, errs = [];
      pc.onicecandidate = e => { if (e.candidate && e.candidate.candidate) { const m = / typ (\w+)/.exec(e.candidate.candidate); if (m) types[m[1]] = 1; } };
      pc.onicecandidateerror = e => errs.push((e.url || '') + ' ' + (e.errorCode || '') + ' ' + (e.errorText || ''));
      pc.createDataChannel('probe'); await pc.setLocalDescription(await pc.createOffer());
      await new Promise(r => { pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') r(); }; setTimeout(r, ms); });
      pc.close(); if (E) { const i = E.pcs.indexOf(pc); if (i >= 0) E.pcs.splice(i, 1); }
      return { types: Object.keys(types), errs }; };
    const all = await run('all'), relay = await run('relay');
    if (E) E.relayOnly = was;
    return { servers: servers.map(s => [].concat(s.urls).join(' ')), all: all.types, relay: relay.types, errors: [...new Set(all.errs.concat(relay.errs))].slice(0, 12), turnOk: relay.types.indexOf('relay') >= 0 };
  }, timeout);
}

/* ------------------------------------------------------------------ the test fixture */
/* const { test, expect } = require('../lib');  test('...', async ({ rig }) => { const s = await rig.twoPlayers({...}); ... });
 * After each test: screenshots of every page into out/ if the test failed, the browser log attached, every browser closed,
 * and the test FAILS if any page logged a console error or threw (unless matched by ignoreErrors). */
const test = pw.test.extend({
  rig: async ({ headless }, use, testInfo) => {
    const sessions = [];
    const rig = {
      twoPlayers: async o => { const s = await twoPlayers(Object.assign({ headless }, o)); sessions.push(s); return s; },
      shot: (page, name) => shot(page, name),
      sessions
    };
    await use(rig);
    const failed = testInfo.status !== testInfo.expectedStatus;
    const errors = [];
    for (let i = 0; i < sessions.length; i++) {
      const s = sessions[i];
      if (failed && !s.closed) {
        const files = await s.shot('FAIL-' + testInfo.titlePath.slice(1).join('-') + (sessions.length > 1 ? '-s' + i : ''));
        for (const f of files) if (f) await testInfo.attach(path.basename(f), { path: f, contentType: 'image/png' });
        const st = await Promise.all(s.pages.map(p => state(p).catch(e => ({ error: String(e) }))));
        await testInfo.attach('page-state-s' + i + '.json', { body: JSON.stringify(st, null, 1), contentType: 'application/json' });
      }
      if (s.log.length) await testInfo.attach('browser-log-s' + i + '.txt', { body: s.log.join('\n'), contentType: 'text/plain' });
      errors.push(...s.errors);
      await s.close();
    }
    if (errors.length && !failed) throw new Error('The test steps passed, but the browser logged errors:\n' + errors.join('\n'));
  }
});

module.exports = {
  test, expect: pw.expect, SEL, L, ROOT, OUT,
  startServer, twoPlayers, engineInstalled, phone, shot, state, roleOf, sides,
  openVersus, createRoom, joinRoom, waitLinked, setRole, askSwap, answerSwap, setSettings, aiSetup, ready, waitForPlay,
  aiBuyCheapest, aiOwned, waitAiOwned, labBuyCheapest, labDecide, speedUp, waitForEnd, snapshot, reloadInGame, leave, icePath, iceProbe, sleep, waitFn
};
