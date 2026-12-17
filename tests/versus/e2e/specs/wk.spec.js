'use strict';
/* WebKit pass over Versus (tester prefix: wk).
 *
 * Engine: WK_ENGINE=webkit (default) | chromium. The same cases run on either, so they can be proven on Chromium first.
 *   WK_ENGINE=chromium npx playwright test specs/wk.spec.js --workers=1
 *   npx playwright test specs/wk.spec.js --workers=1 -g "local:"         only the same-browser cases
 *   npx playwright test specs/wk.spec.js --workers=1 -g "peer:"          the real connection (public broker: one at a time)
 *   npx playwright test specs/wk.spec.js --workers=1 -g "mixed:"         webkit with chromium
 * Playwright's WebKit on Windows is not Safari: nothing here says anything about a real iPhone.
 * Screenshots and audit files go to out/wk/.
 *
 * The WebKit build of Playwright on Windows (webkit-2405, 27.2) has BroadcastChannel but NO RTCPeerConnection and NO AudioContext. So 'peer' and
 * 'mixed' cases are skipped there (see needsRtc), and what the game tells a player without WebRTC is tested instead ("no WebRTC:").
 * That build sits in %LOCALAPPDATA%\ms-playwright while the working chromium sits in .browsers/: set PLAYWRIGHT_BROWSERS_PATH to a folder that holds both.
 *
 * Everything lives in this one file because the brief allows only specs/wk*.spec.js, and one spec may not import another.
 */
const fs = require('fs');
const path = require('path');
const { test, expect, SEL, L, OUT, state, sides, createRoom, joinRoom, waitLinked, setRole, askSwap, answerSwap, setSettings, aiSetup, ready,
  waitForPlay, aiBuyCheapest, aiOwned, waitAiOwned, labBuyCheapest, labDecide, speedUp, waitForEnd, leave, icePath, sleep } = require('../lib');

const ENGINE = process.env.WK_ENGINE || 'webkit';
const T = '[' + ENGINE + '] ';
const DIR = path.join(OUT, 'wk');
const EMO = { ai: 'Just here to help.', lab: 'We are watching.' };

/* ------------------------------------------------------------------ helpers */
function note(k, v) { const s = typeof v === 'string' ? v : JSON.stringify(v); test.info().annotations.push({ type: k, description: s }); console.log('    · ' + k + ': ' + s); }
function save(name, data) { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(path.join(DIR, name), typeof data === 'string' ? data : JSON.stringify(data, null, 1)); }
async function pic(page, name) { try { fs.mkdirSync(DIR, { recursive: true }); await page.screenshot({ path: path.join(DIR, ENGINE + '-' + name + '.png'), timeout: 10000 }); } catch (e) {} }
const waitFn = (page, fn, arg, timeout) => page.waitForFunction(fn, arg, { polling: 100, timeout: timeout || 15000 });
const loaded = page => waitFn(page, () => !!(window.HTCore && window.HTVersus && window.VSNet && window.VSMatch), null, 30000);

/* two players; an unhandled promise rejection on either page is logged as a console error, which fails the test */
async function players(rig, o) {
  const s = await rig.twoPlayers(Object.assign({ browserType: ENGINE, transport: 'local' }, o || {}));
  for (const c of s.contexts) await c.addInitScript(() => {
    window.addEventListener('unhandledrejection', e => { let m = ''; try { m = String((e.reason && (e.reason.stack || e.reason.message)) || e.reason); } catch (x) {} console.error('UNHANDLED REJECTION: ' + m); });
  });
  return s;
}
/* skips a test that needs a real connection when the engine under test has no WebRTC (this is a missing engine feature, not a pass) */
let rtcHere = null;
async function needsRtc(rig) {
  if (rtcHere == null) { const s = await rig.twoPlayers({ browserType: ENGINE, transport: 'local' }); await s.a.goto(s.baseURL + '/README.md'); rtcHere = await s.a.evaluate(() => typeof RTCPeerConnection === 'function'); await s.close(); }
  test.skip(!rtcHere, ENGINE + ' here has no RTCPeerConnection: the real connection cannot be tested on it');
}
/* create, join by code, sides, ready, both playing. -> { s, a, b, ai, lab, code }.  o: { players, aRole, pace } */
async function toPlay(rig, o) {
  o = o || {};
  const s = o.session || await players(rig, o.players);
  const code = await createRoom(s.a, { name: 'Ada' });
  await joinRoom(s.b, code, { name: 'Bob' });
  await waitLinked(s.a);
  await setRole(s.a, o.aRole || 'ai');
  if (o.pace) await setSettings(s.a, { pace: o.pace });
  await ready(s.a); await ready(s.b);
  await Promise.all([waitForPlay(s.a), waitForPlay(s.b)]);
  return Object.assign({ s, a: s.a, b: s.b, code }, await sides(s.a, s.b));
}
const dayOf = page => page.evaluate(() => { const H = window.HTCore, G = H && H.G; return G ? G.day : null; });
async function daysMove(page, n, timeout) { const d0 = await dayOf(page);
  await waitFn(page, a => { const G = window.HTCore && window.HTCore.G; return !!G && G.day >= a.d + a.n; }, { d: d0, n: n || 2 }, timeout || 15000)
    .catch(() => { throw new Error('the day did not move on this page (stuck at ' + d0 + ')'); });
  return dayOf(page); }
/* answer any open lab decision through its sheet and wait until no full-screen notice is left on either page */
async function settle(lab, other) {
  for (let i = 0; i < 6; i++) {
    if (!(await lab.evaluate(() => { const H = window.HTCore, D = window.HTDefend; return !!(D && D.vs && H.G && !H.G.over && D.sim.pending()); }).catch(() => false))) break;
    await L(lab, 'labDecisionTimer').waitFor({ state: 'visible', timeout: 6000 }).catch(() => {});
    await labDecide(lab); await sleep(400);
  }
  await ovGone(lab, 50000); if (other) await ovGone(other, 50000);
}
/* both pages are in the running game, no full-screen notice, the clock runs and the AI's page follows it */
async function bothRunning(ai, lab, timeout) {
  await settle(lab, ai).catch(() => {});
  await waitFn(lab, () => { const o = document.querySelector('#vsOv'); return (!o || o.hidden) && !!window.HTCore.G && window.HTDefend.vs; }, null, timeout || 30000);
  await waitFn(ai, () => { const o = document.querySelector('#vsOv'); return (!o || o.hidden) && !!window.HTCore.G && window.VSAiView.active; }, null, timeout || 30000);
  let d = await daysMove(lab, 2, 12000).catch(() => null);
  if (d == null) { await settle(lab, ai); d = await daysMove(lab, 2, 20000); }
  await waitFn(ai, d0 => window.HTCore.G && window.HTCore.G.day >= d0, d, 15000).catch(() => { throw new Error('the AI page did not follow the lab clock to day ' + d); });
}
/* the AI buys its cheapest upgrade through the drawer. A lab decision can stop the clock in the middle of the taps (the drawer goes inert): settle and try again. */
async function buy(ai, lab, o) {
  for (let i = 0; ; i++) { await settle(lab, ai);
    try { return await aiBuyCheapest(ai, o); } catch (e) { if (i >= 2) { const g = await buyAtOnce(ai, lab); if (g) return g; throw e; } if (!/never confirmed|inert|detached|locator\.click|Timeout \d+ms exceeded/.test(String(e.message))) throw e; } }
}
/* Last resort when three goes with the pointer failed because the drawer kept being redrawn under it (finding WK-2, which has tests of its own):
 * the same buttons, pressed and released in one script turn, so no redraw can fall in between. */
async function buyAtOnce(ai, lab) {
  await settle(lab, ai);
  const u = await ai.evaluate(() => { const H = window.HTCore, G = H.G; const c = H.U.filter(u => !G.own[u.id] && (u.q || []).every(q => G.own[q])).sort((x, y) => x.c - y.c)[0]; if (!c || G.cp < c.c) return null;
    if (!H.drOpen) document.querySelector('#upBtn').click(); document.querySelector('#dr .tabs button[data-t="' + c.t + '"]').click(); document.querySelector('#grid [data-u="' + c.id + '"]').click(); const b = document.querySelector('#buyB'); if (!b || b.disabled) return null; b.click(); return { id: c.id, name: c.n, cost: c.c }; });
  if (!u) return null;
  const ok = await waitFn(ai, id => !!window.HTCore.G.own[id], u.id, 10000).then(() => true, () => false);
  note('WK-2 got in the way of a pointer buy, bought at once instead', u.id + ' ' + ok);
  await ai.evaluate(() => { if (window.HTCore.drOpen) document.querySelector('#drX').click(); });
  return ok ? u : null;
}
const labRead = (page, expr) => page.evaluate(e => { const H = window.HTCore, G = H.G, D = G && G.def, X = D && D.vsx, sim = window.HTDefend.sim; return eval(e); }, expr);   // test side only
const ovText = page => page.evaluate(() => { const o = document.querySelector('#vsOv'); if (!o || o.hidden) return null; const t = s => (document.querySelector(s) || {}).textContent || '';
  return { title: t('#vsOvT'), text: t('#vsOvP'), sub: t('#vsOvS'), n: t('#vsOvN'), buttons: [...o.querySelectorAll('button')].map(b => b.textContent.trim()) }; });
const ovGone = (page, timeout) => waitFn(page, () => { const o = document.querySelector('#vsOv'); return !o || o.hidden; }, null, timeout || 15000);
const ovTitle = (page, re, timeout) => waitFn(page, r => { const o = document.querySelector('#vsOv'), t = document.querySelector('#vsOvT'); return !!o && !o.hidden && !!t && new RegExp(r).test(t.textContent); }, re, timeout || 15000)
  .catch(async () => { throw new Error('no "' + re + '" notice. Page shows: ' + JSON.stringify(await state(page).catch(() => null))); });

/* ---- the map: rings and regions (test side reads, real pointer input) ---- */
const ringsOf = page => page.evaluate(() => { const o = []; window.HTCore.dropB(b => { o.push({ id: b.id || 0, rid: b.rid || 0, kind: b.kind, x: b.x, y: b.y, v: b.v || 0, k: b.k }); return false; }); return o; });
/* client point of map cell (x, y); scrolls the map sideways so it is on screen. ok: nothing lies over the canvas there */
const cellPoint = (page, x, y) => page.evaluate(a => { const H = window.HTCore, cv = document.querySelector('#cv'), scr = document.querySelector('#scr');
  scr.scrollLeft = Math.max(0, a.x * H.cell - scr.clientWidth / 2);
  const r = cv.getBoundingClientRect(), px = Math.round(r.left + a.x * H.cell), py = Math.round(r.top + a.y * H.cell), top = [[0, 0], [-4, 0], [4, 0], [0, -4], [0, 4]].map(o => document.elementFromPoint(px + o[0], py + o[1])).find(e => e !== cv) || cv;
  return { x: px, y: py, ok: top === cv, over: top ? (top.id ? '#' + top.id : top.tagName + '.' + top.className) : 'nothing' }; }, { x, y });
async function poke(page, pt, touch) { await page.bringToFront(); if (touch) await page.touchscreen.tap(pt.x, pt.y); else await page.mouse.click(pt.x, pt.y); }
/* tap a region: a dot of it that is on screen, under nothing, and not next to a ring. -> the point used */
async function pickRegion(page, k, touch) {
  const tried = [];
  for (let n = 0; n < 3; n++) {
    const pt = await page.evaluate(a => { const H = window.HTCore, cv = document.querySelector('#cv'), scr = document.querySelector('#scr'), k = a.k;
      scr.scrollLeft = Math.max(0, H.CEN[k][0] * H.cell - scr.clientWidth / 2);
      const r = cv.getBoundingClientRect(), rings = []; H.dropB(b => { rings.push(b); return false; });
      const hr = Math.max(22, H.cell * 3) / H.cell + 2, cx = H.CEN[k][0], cy = H.CEN[k][1];
      const c = H.RD[k].map(d => ({ cx: d.c + .5, cy: d.r + .5 })).filter(d => !rings.some(b => Math.hypot(b.x - d.cx, b.y - d.cy) < hr))
        .map(d => ({ x: Math.round(r.left + d.cx * H.cell), y: Math.round(r.top + d.cy * H.cell), d: Math.hypot(d.cx - cx, d.cy - cy) }))
        .sort((p, q) => p.d - q.d), clear = m => c.filter(p => [[0, 0], [-m, 0], [m, 0], [0, -m], [0, m]].every(o => document.elementFromPoint(p.x + o[0], p.y + o[1]) === cv));
      const far = clear(12), ok = far.length ? far : clear(4);      // away from the buttons if there is room: webkit moves a tap to a button close by (finding WK-3)
      return ok[a.n * 3] || ok[0] || null; }, { k, n });
    if (!pt) throw new Error('no dot of region ' + k + ' can be tapped on this screen');
    await sleep(150);
    await poke(page, pt, touch);
    if (await waitFn(page, k => window.HTCore.sel === k, k, 3000).then(() => true, () => false)) { if (n) note('region ' + k + ' needed ' + (n + 1) + ' taps; missed at', tried); return pt; }
    tried.push(Math.round(pt.x) + ',' + Math.round(pt.y) + ' sel=' + await page.evaluate(() => window.HTCore.sel));
  }
  throw new Error('tapping region ' + k + ' did not select it (tried ' + tried.join(' | ') + ')');
}
/* run the clock forward on the lab side until `test(page)` is true on `page` */
async function advanceUntil(lab, page, fn, arg, o) { o = Object.assign({ max: 900, step: 10, decide: true }, o || {});
  for (let n = 0; n < o.max; n += o.step) { if (await page.evaluate(fn, arg)) return true; const r = await speedUp(lab, { days: o.step, decide: o.decide }); if (r.over) break; await sleep(350); }
  await settle(lab, page === lab ? null : page);
  return !!(await page.evaluate(fn, arg)); }
/* the lab has an open question that the match has raised on both pages */
async function raiseDecision(ai, lab) {
  for (let i = 0; i < 40; i++) { const r = await speedUp(lab, { days: 40, decide: false, batch: 10, gap: 40 }); if (r.over) throw new Error('the game ended before a decision came up');
    if (await lab.evaluate(() => !!window.HTDefend.sim.pending())) break; }
  await L(lab, 'labDecisionTimer').waitFor({ state: 'visible', timeout: 10000 });
  await ovTitle(ai, 'The lab is deciding');
}
/* a quick game nobody plays, to its end screen on both pages */
async function runOut(ai, lab) {
  const r = await speedUp(lab, { untilOver: true, batch: 40, gap: 30, maxDays: 6000 });
  expect(r.over, 'the rules ended the game').toBeTruthy();
  const [ea, el] = await Promise.all([waitForEnd(ai, { timeout: 30000 }), waitForEnd(lab, { timeout: 30000 })]);
  return { r, ea, el };
}
function expectEndsAgree(ea, el) {
  const ra = SEL.endResult[ea.end.title], rl = SEL.endResult[el.end.title];
  expect(ra, 'AI end title: ' + ea.end.title).toBeTruthy(); expect(rl, 'lab end title: ' + el.end.title).toBeTruthy();
  if (ra === 'draw' || rl === 'draw') { expect(ra).toBe('draw'); expect(rl).toBe('draw'); }
  else expect([ra, rl].sort()).toEqual(['lost', 'won']);
  return { ai: ra, lab: rl };
}

/* ================================================================== 0. what this engine can do at all */
test(T + 'probe: BroadcastChannel, WebRTC data channel, clipboard, storage, dvh, AudioContext', async ({ rig }) => {
  const s = await players(rig, { transport: 'local' });
  const { a, b } = s;
  await a.goto(s.baseURL + '/README.md'); await b.goto(s.baseURL + '/README.md');
  const caps = await a.evaluate(() => ({ ua: navigator.userAgent, secure: window.isSecureContext, bc: typeof BroadcastChannel, rtc: typeof RTCPeerConnection, clip: !!(navigator.clipboard && navigator.clipboard.writeText),
    ss: (() => { try { sessionStorage.setItem('wk.t', '1'); const v = sessionStorage.getItem('wk.t'); sessionStorage.removeItem('wk.t'); return v === '1'; } catch (e) { return String(e); } })(),
    dvh: !!(window.CSS && CSS.supports && CSS.supports('height', '100dvh')), safe: !!(window.CSS && CSS.supports && CSS.supports('padding-left', 'env(safe-area-inset-left)')),
    ac: typeof (window.AudioContext || window.webkitAudioContext), online: navigator.onLine, pe: typeof window.PointerEvent, inert: 'inert' in HTMLElement.prototype }));
  note('capabilities', caps);
  // BroadcastChannel between two pages of one context
  await b.evaluate(() => { window.__got = []; window.__bc = new BroadcastChannel('wk-probe'); window.__bc.onmessage = e => window.__got.push(e.data); });
  await a.evaluate(() => { const c = new BroadcastChannel('wk-probe'); c.postMessage({ hi: 1 }); });
  const bcOk = await waitFn(b, () => window.__got.length > 0, null, 5000).then(() => true, () => false);
  note('BroadcastChannel across two pages', bcOk);
  // a data channel between two RTCPeerConnections in one page (no broker, no STUN)
  const rtc = await a.evaluate(() => new Promise(res => { const out = { open: false, echoed: false, err: '', ice: '' }; const done = () => res(out); setTimeout(done, 12000);
    try { const p1 = new RTCPeerConnection(), p2 = new RTCPeerConnection();
      p1.onicecandidate = e => { if (e.candidate) p2.addIceCandidate(e.candidate).catch(x => { out.err += ' addIce:' + x.message; }); };
      p2.onicecandidate = e => { if (e.candidate) p1.addIceCandidate(e.candidate).catch(x => { out.err += ' addIce:' + x.message; }); };
      p1.oniceconnectionstatechange = () => { out.ice = p1.iceConnectionState; };
      p2.ondatachannel = e => { e.channel.onmessage = m => e.channel.send('echo:' + m.data); };
      const ch = p1.createDataChannel('t'); ch.onopen = () => { out.open = true; ch.send('x'); }; ch.onmessage = m => { out.echoed = m.data === 'echo:x'; done(); };
      p1.createOffer().then(o => p1.setLocalDescription(o)).then(() => p2.setRemoteDescription(p1.localDescription)).then(() => p2.createAnswer()).then(an => p2.setLocalDescription(an)).then(() => p1.setRemoteDescription(p2.localDescription)).catch(x => { out.err += ' sdp:' + x.message; done(); });
    } catch (e) { out.err += ' throw:' + e.message; done(); } }));
  note('WebRTC data channel, loopback in one page', rtc);
  rtcHere = caps.rtc === 'function';
  save(ENGINE + '-probe.json', { caps, bcOk, rtc });
  expect(bcOk, 'BroadcastChannel delivers between two pages').toBe(true);
  if (caps.rtc === 'undefined') { note('NO WebRTC', 'peer transport cannot be tested on this engine'); return; }
  expect(rtc.open && rtc.echoed, 'a data channel opens and echoes: ' + JSON.stringify(rtc)).toBe(true);
});

/* ================================================================== 1. entry, create, join, lobby, ready, countdown, play */
test(T + 'local: entry, create, join by code, lobby, swap, settings, ready, countdown, both in play', async ({ rig }) => {
  const s = await players(rig, { transport: 'local' });
  const { a, b } = s;
  const code = await createRoom(a, { name: 'Ada' });
  expect(code).toMatch(/^[A-Z]{5}$/);
  await expect(L(a, 'lobbyStatus')).toHaveText(/Waiting for the other player/);
  await expect(L(a, 'lobbyReady')).toBeDisabled();
  // a wrong code first: the entry screen says so and stays usable
  await joinRoom(b, 'QQ', { name: 'Bob', timeout: 8000 }).then(() => { throw new Error('a 2-letter code was accepted'); }, e => expect(String(e.message)).toMatch(/5 letters/));
  await joinRoom(b, code.toLowerCase(), { name: 'Bob' });       // typed in lower case, as a phone keyboard may give it
  await waitLinked(a);
  await expect(L(a, 'lobbyTheirName')).toHaveText('Bob'); await expect(L(b, 'lobbyTheirName')).toHaveText('Ada');
  await expect(L(a, 'lobbyStatus')).toHaveText(/Connected/); await expect(L(b, 'lobbyStatus')).toHaveText(/Connected/);
  expect(await setRole(a, 'lab')).toBe('lab');
  await expect(L(b, 'lobbyMyRole')).toHaveText('The AI'); await expect(L(b, 'aiBox')).toBeVisible();
  // the joiner asks to swap, the creator agrees
  await askSwap(b); await answerSwap(a, true);
  await expect(L(a, 'lobbyMyRole')).toHaveText('The AI'); await expect(L(b, 'lobbyMyRole')).toHaveText('The lab');
  await aiSetup(a, { name: 'Wk-1', origin: 'bj' });
  await expect(b.locator('#vsAiTxt')).toHaveText(/Model: Wk-1\./);
  await setSettings(a, { pace: 'fast', diff: 'easy' });
  await expect(b.locator('#vsSetJ')).toHaveText(/Pace: fast\. Head start: the lab\./);
  await setSettings(a, { pace: 'std', diff: 'norm' });
  await ready(a);
  await expect(L(b, 'lobbyStatus')).toHaveText(/Ada is ready/); await expect(L(a, 'lobbyStatus')).toHaveText(/Waiting for Bob/);
  await pic(a, 'lobby-creator'); await pic(b, 'lobby-joiner');
  await ready(b);
  await ovTitle(a, 'Get ready', 5000); await ovTitle(b, 'Get ready', 5000);
  const oa = await ovText(a), ob = await ovText(b);
  expect(oa.text).toBe('You play the AI. Bob runs the lab.'); expect(ob.text).toBe('You run the lab. Ada plays the AI.');
  expect(oa.n).toMatch(/^[1-3]$/);
  const [sa, sb] = await Promise.all([waitForPlay(a), waitForPlay(b)]);
  expect(sa.vs).toBe('ai'); expect(sb.vs).toBe('lab'); expect(sa.body).toContain('vsai'); expect(sb.body).toContain('def');
  expect(sa.hud.opp).toBe('Bob'); expect(sb.hud.opp).toBe('Ada'); expect(sa.hud.net).toBe('Connected'); expect(sb.hud.net).toBe('Connected');
  await bothRunning(a, b);
  expect(await a.evaluate(() => window.HTCore.G.name)).toBe('Wk-1');
  expect(await b.evaluate(() => [window.HTCore.G.name, window.HTCore.G.origin])).toEqual(['Wk-1', 'bj']);
  await pic(a, 'play-ai'); await pic(b, 'play-lab');
  await leave(a);
  await ovTitle(b, 'is gone|Link lost', 20000);
  await leave(b);
});

test(T + 'local: join by link shows "Join room CODE?", Not now goes back, Join gets in and plays', async ({ rig }) => {
  const s = await players(rig, { transport: 'local' });
  const { a, b } = s;
  const code = await createRoom(a, { name: 'Ada' });
  const link = s.baseURL + '/?room=' + code + '&vsnet=local';
  await b.goto(link, { waitUntil: 'domcontentloaded' }); await loaded(b);
  await expect(b.locator('#modc h2')).toHaveText('Join room ' + code + '?');
  await expect(L(b, 'joinConfirm')).toHaveText('Join room ' + code);
  expect((await state(a)).lobby.theirName, 'the link alone must not connect').toBe('Not here yet');
  await pic(b, 'join-confirm');
  await L(b, 'entryBack').click();                                       // "Not now"
  await waitFn(b, () => !/[?&]room=/.test(location.search), null, 5000);
  expect((await state(b)).active).toBe(false);
  await b.goto(link, { waitUntil: 'domcontentloaded' }); await loaded(b);
  await L(b, 'joinConfirmName').fill('Bob');
  await L(b, 'joinConfirm').click();
  await waitLinked(b); await waitLinked(a);
  await expect(L(a, 'lobbyTheirName')).toHaveText('Bob');
  expect((await state(b)).lobby.code).toBe(code);
  await setRole(a, 'lab');
  await ready(a); await ready(b);
  await Promise.all([waitForPlay(a), waitForPlay(b)]);
  await bothRunning(b, a);
  // a bad code in a link
  const s2 = await players(rig, { transport: 'local' });
  await s2.a.goto(s2.baseURL + '/?room=12&vsnet=local', { waitUntil: 'domcontentloaded' }); await loaded(s2.a);
  await expect(L(s2.a, 'entryCodeErr')).toHaveText(/bad room code/);
  // a link to a room that does not exist
  await s2.b.goto(s2.baseURL + '/?room=ZZZZQ&vsnet=local', { waitUntil: 'domcontentloaded' }); await loaded(s2.b);
  await L(s2.b, 'joinConfirm').click();
  await expect(s2.b.locator('#modc h2')).toHaveText('Room not found', { timeout: 30000 });
  await expect(L(s2.b, 'waitMsg')).toHaveText(/no room with that code/);
});

/* ================================================================== 2. the AI screen */
test(T + 'local: AI screen: meters, drawer and buying, lie low, region panel, push, rings, world report', async ({ rig }) => {
  const { s, ai, lab } = await toPlay(rig);
  await bothRunning(ai, lab);
  // meters: nine of them built, the two late ones hidden, numbers in the expected shape
  const m = await ai.evaluate(() => { const o = {}; for (const k of 'ACEMLORFX') { const e = document.querySelector('#v' + k); o[k] = e ? { hidden: e.hidden || !e.getClientRects().length, t: e.querySelector('b').textContent } : null; } return o; });
  for (const k of 'ACEMLOR') { expect(m[k], 'meter v' + k).toBeTruthy(); expect(m[k].hidden, 'meter v' + k + ' shown').toBe(false); }
  expect(m.F.hidden && m.X.hidden).toBe(true);
  expect(m.A.t).toMatch(/%$/); expect(m.E.t).toMatch(/^\d+(-\d+)?%$/); expect(m.M.t).toMatch(/^\d+%$/);
  await expect(L(ai, 'aiIncome')).toHaveText(/^\+[\d.]+\/day$/);
  expect(await L(ai, 'labMeters').isVisible(), 'the lab meters are not on the AI screen').toBe(false);
  // buying through the drawer
  const cp0 = await ai.evaluate(() => window.HTCore.G.cp);
  const got = await buy(ai, lab);
  expect(got).not.toBeNull();
  await waitAiOwned(lab, got.id);
  expect(await ai.evaluate(id => !!window.HTCore.G.own[id], got.id)).toBe(true);
  expect(await labRead(lab, 'G.own["' + got.id + '"] ? 1 : 0')).toBe(1);
  note('AI bought', got.id + ' for ' + got.cost + ' (had ' + Math.floor(cp0) + ')');
  // a buy that cannot be paid: the button is disabled and says how much is missing
  await L(ai, 'drawerOpen').click(); await L(ai, 'drawer').waitFor({ state: 'visible' });
  const dear = await ai.evaluate(() => { const H = window.HTCore, G = H.G; const u = H.U.filter(u => !G.own[u.id] && (u.q || []).every(q => G.own[q]) && u.c > G.cp + 40).sort((x, y) => y.c - x.c)[0]; return u ? { id: u.id, t: u.t } : null; });
  if (dear) { await ai.locator('#dr .tabs button[data-t="' + dear.t + '"]').click(); await ai.locator('#grid [data-u="' + dear.id + '"]').click();
    await expect(ai.locator('#buyB')).toBeDisabled(); await expect(ai.locator('#det')).toContainText(/more to go/); }
  await pic(ai, 'ai-drawer');
  await L(ai, 'drawerClose').click(); await L(ai, 'drawer').waitFor({ state: 'hidden' });
  // lie low
  await expect(L(ai, 'aiLieLow')).toHaveText(/^Lie low: off/);
  await L(ai, 'aiLieLow').click();
  await expect(L(ai, 'aiLieLow')).toHaveText(/^Lie low: on/, { timeout: 8000 });
  expect(await labRead(lab, 'X.low')).toBe(1);
  // region panel: pick the home region, read it, push there
  const home = await ai.evaluate(() => { const H = window.HTCore, h = H.ORIG[H.G.origin].home; return h === 'all' ? H.RI.europe : H.RI[h]; });
  await pickRegion(ai, home, false);
  const regName = await ai.evaluate(k => window.HTCore.REG[k].name, home);
  await expect(ai.locator('#info > b')).toHaveText(regName);
  await expect(ai.locator('#info [data-op="push"]')).toBeVisible(); await expect(ai.locator('#info [data-op="seed"]')).toBeVisible();
  await pic(ai, 'ai-region');
  const canPush = await advanceUntil(lab, ai, () => { const b = document.querySelector('#info [data-op="push"]'); return !!b && b.getAttribute('aria-disabled') === 'false'; }, null, { max: 300 });
  expect(canPush, 'push becomes possible in the home region').toBe(true);
  await settle(lab, ai);
  await ai.locator('#info [data-op="push"]').click();
  await waitFn(lab, k => window.HTCore.G.def.vsx.pushK === k, home, 8000);
  await expect(ai.locator('#info [data-op="push"] b')).toHaveText('Pushing here', { timeout: 8000 });
  await expect(ai.locator('#info #iSt')).toContainText(/Pushing, \d+ days? left/);
  // plant a copy is refused with a reason while the upgrade is missing (said in a toast, nothing sent)
  expect(await ai.locator('#info [data-op="seed"]').getAttribute('aria-disabled')).toBe('true');
  // rings: wait for a cache, tap it on the map, the compute arrives and the lab's rules forget the ring
  const hasRing = await advanceUntil(lab, ai, () => { let n = 0; window.HTCore.dropB(b => { if (b.vs && b.id) n++; return false; }); return n > 0; }, null, { max: 900 });
  expect(hasRing, 'a compute ring showed up on the AI map').toBe(true);
  let tapped = null;
  for (let tries = 0; tries < 6 && !tapped; tries++) {
    for (const r of (await ringsOf(ai)).filter(r => r.id)) { const pt = await cellPoint(ai, r.x, r.y); if (!pt.ok) { note('ring under ' + pt.over, r); continue; }
      await settle(lab, ai);
      const before = await labRead(lab, 'D.aicp');
      await poke(ai, pt, false);
      await waitFn(lab, id => !Object.prototype.hasOwnProperty.call(window.HTCore.G.def.vsx.rings, String(id)), r.id, 8000);
      expect(await labRead(lab, 'X.taps')).toBeGreaterThan(0);
      expect(await labRead(lab, 'D.aicp')).toBeGreaterThan(before);
      tapped = r; break; }
    if (!tapped) await speedUp(lab, { days: 20 });
  }
  expect(tapped, 'a ring could be tapped').not.toBeNull();
  // world report
  await settle(lab, ai);
  await ai.locator('#wBtn').click();
  await expect(ai.locator('#vsheet[data-kind="world"] h2').first()).toHaveText('World report');
  expect(await ai.locator('#vsheet .wr [data-r]').count()).toBe(await ai.evaluate(() => window.HTCore.REG.length));
  await expect(ai.locator('#vsheet')).toContainText('What the lab has done');
  await pic(ai, 'ai-world');
  await ai.locator('#vsheet [data-esc]').last().click();
  await expect(L(ai, 'modal')).toBeHidden();
  await bothRunning(ai, lab);
});

test(T + 'local: AI starts the end, both see it, the game runs to an end screen, copy result, rematch swaps sides', async ({ rig }) => {
  test.setTimeout(420000);
  const { s, a, b, ai, lab } = await toPlay(rig, { pace: 'fast' });
  // play the AI for real (buy what can be paid) while the lab does nothing, until the end can be started
  let ok = false, over = null;
  for (let i = 0; i < 140 && !ok && !over; i++) {
    const r = await speedUp(lab, { days: 20, batch: 10, gap: 40 }); over = r.over;
    for (let k = 0; k < 4 && !over; k++) {
      const can = await ai.evaluate(() => { const H = window.HTCore, G = H.G; if (!G || G.over) return false; const c = H.U.filter(u => !G.own[u.id] && (u.q || []).every(q => G.own[q])).sort((x, y) => x.c - y.c)[0]; return !!c && G.cp >= c.c; });
      if (!can) break; await buy(ai, lab, { timeout: 5000 });
    }
    ok = await L(ai, 'aiStartEnd').isVisible();
  }
  note('before the end', await lab.evaluate(() => { const H = window.HTCore, G = H.G; return { day: G.day, wC: +H.world(G.C).toFixed(3), own: Object.keys(G.own).length, over: G.over || null }; }));
  if (ok) {
    await L(ai, 'aiStartEnd').click();
    await expect(ai.locator('#vsheet[data-kind="end"] h2')).toHaveText('Start the end');
    await pic(ai, 'ai-end-sheet');
    await ai.locator('#vsheet [data-m]:not([disabled])').first().click();
    await expect(ai.locator('#vsheet h2')).toHaveText(/^End it with .+\?$/);
    await ai.locator('#vsheet [data-yes]').click();
    await waitFn(lab, () => !!window.HTCore.G.def.fin, null, 8000);
    await expect(L(ai, SEL.aiMeter('X'))).toBeVisible(); await expect(L(lab, SEL.labMeter('X'))).toBeVisible();
    await expect(L(ai, 'aiStartEnd')).toBeHidden();
  } else expect(over, 'the AI never reached the end and the game did not end either').toBeTruthy();
  const { r, ea, el } = await runOut(ai, lab);
  const res = expectEndsAgree(ea, el);
  note('ending', { kind: r.over, day: r.day, ai: ea.end, lab: el.end });
  if (ok && r.over === 'extinct') { expect(res.ai).toBe('won'); expect(res.lab).toBe('lost'); await expect(L(ai, 'endAiWon')).toBeVisible(); await expect(L(lab, 'endAiWon')).toBeVisible(); }
  expect(await ai.locator('#vsS1').textContent()).toBe(await lab.locator('#vsS1').textContent());
  await expect(L(ai, 'endAi')).toHaveText(/^Ada, as /); await expect(L(lab, 'endLab')).toHaveText('Bob');
  await pic(ai, 'end-ai'); await pic(lab, 'end-lab');
  // copy result, whatever this engine's clipboard does without a grant: the button must say one or the other
  await ai.locator('#cpy').click();
  await expect(ai.locator('#cpy')).toHaveText(/^(Copied|Copy failed)$/, { timeout: 8000 });
  note('Copy result without a clipboard grant', await ai.locator('#cpy').textContent());
  expect(await ai.locator('#shr').getAttribute('href')).toMatch(/^https:\/\/x\.com\/intent\/tweet\?text=I%20played%20the%20AI/);
  // rematch: one asks, the other is told, both agree, sides swap
  await L(a, 'endRematch').click();
  await expect(L(a, 'endRematchStatus')).toHaveText(/Waiting for Bob to agree/); await expect(L(b, 'endRematchStatus')).toHaveText(/Ada wants a rematch/);
  await L(b, 'endRematch').click();
  await waitLinked(a); await waitLinked(b);
  await expect(L(a, 'lobbyMyRole')).toHaveText('The lab'); await expect(L(b, 'lobbyMyRole')).toHaveText('The AI');
  await expect(a.locator('#vsLast')).toHaveText(/Game 2 is over|Game 1 is over|The sides have swapped/);
  await ready(a); await ready(b);
  await Promise.all([waitForPlay(a), waitForPlay(b)]);
  expect((await state(a)).vs).toBe('lab'); expect((await state(b)).vs).toBe('ai');
  await bothRunning(b, a);
  expect(await dayOf(a)).toBeLessThan(60);                         // a new game, not the old one
  const got = await buy(b, a); await waitAiOwned(a, got.id);
});

/* ================================================================== 3. the lab screen */
test(T + 'local: lab screen: meters, measures, regional action, decision, rings, world report', async ({ rig }) => {
  test.setTimeout(240000);
  const { s, ai, lab } = await toPlay(rig);
  await bothRunning(ai, lab);
  const m = await lab.evaluate(() => { const o = {}; for (const k of 'ACEMLORFX') { const e = document.querySelector('#d' + k); o[k] = e ? { hidden: e.hidden || !e.getClientRects().length, t: e.querySelector('b').textContent } : null; } return o; });
  for (const k of 'ACEMLOR') { expect(m[k], 'meter d' + k).toBeTruthy(); expect(m[k].hidden).toBe(false); }
  expect(m.C.t).toMatch(/^\d+(–\d+)?%$/); expect(m.F.hidden && m.X.hidden).toBe(true);
  expect(await L(lab, 'aiMeters').isVisible(), 'the AI meters are not on the lab screen').toBe(false);
  await expect(lab.locator('#mName')).toHaveText(/^Tracking /);
  // a measure through the drawer; the AI's world report counts it
  const meas = await labBuyCheapest(lab);
  expect(meas).not.toBeNull();
  expect(await labRead(lab, 'D.own["' + meas.id + '"] ? 1 : 0')).toBe(1);
  note('lab funded', meas);
  await pic(lab, 'lab-after-measure');
  await ai.locator('#wBtn').click();
  await expect(ai.locator('#vsheet .vlab')).toBeVisible();
  const TN = { govern: 'Governance', contain: 'Containment', detect: 'Detection', align: 'Alignment' };
  await expect(ai.locator('#vsheet .vlab > div', { hasText: TN[meas.tab] }).locator('.num')).toHaveText('1', { timeout: 8000 });
  await ai.locator('#vsheet [data-esc]').last().click();
  // region: the box on the map, then the sheet, then the first action the rules allow
  const k = await lab.evaluate(() => { const H = window.HTCore, G = H.G; let best = 0; for (let i = 0; i < H.REG.length; i++) if (G.A[i] > G.A[best]) best = i; return best; });
  await pickRegion(lab, k, false);
  await expect(lab.locator('#info > b')).toHaveText(await lab.evaluate(k => window.HTCore.REG[k].name, k));
  await expect(L(lab, 'labRegionAct')).toBeVisible();
  await L(lab, 'labRegionAct').click();
  await expect(lab.locator('#modc h2')).toHaveText(await lab.evaluate(k => window.HTCore.REG[k].name, k));
  await pic(lab, 'lab-region-sheet');
  const okAct = await advanceUntil(lab, lab, () => !!document.querySelector('#modc .ch [data-a]:not([disabled])'), null, { max: 400 });
  expect(okAct, 'some regional action becomes possible').toBe(true);
  const acts0 = await labRead(lab, 'D.acts');
  const act = lab.locator('#modc .ch [data-a]:not([disabled])').first(), actId = await act.getAttribute('data-a');
  await act.click();
  if (await lab.locator('#modc .ch [data-a="' + actId + '"] b', { hasText: 'Tap again to confirm' }).count()) { await sleep(500); await lab.locator('#modc .ch [data-a="' + actId + '"]').click(); }
  await waitFn(lab, n => JSON.stringify(window.HTCore.G.def.acts) !== n, JSON.stringify(acts0), 8000).catch(() => { throw new Error('the regional action "' + actId + '" changed nothing in the rules'); });
  await expect(lab.locator('#modc .dnote').first()).toBeVisible();
  note('regional action', actId + ' in region ' + k);
  await L(lab, 'labSheetBack').click();
  await expect(L(lab, 'modal')).toBeHidden();
  // world report on the lab side
  await lab.locator('#wBtn').click();
  await expect(lab.locator('#modc h2').first()).toHaveText('World report');
  await pic(lab, 'lab-world');
  await lab.locator('#wX').click();
  // a decision: both pages stop, the lab answers, both go on
  await raiseDecision(ai, lab);
  const title = (await lab.locator('#modc h2').textContent()).trim();
  expect((await ovText(ai)).text).toBe(title);
  await expect(L(lab, 'labDecisionTimer')).toHaveText(/^Time to decide: \d+ s\./);
  const d0 = await dayOf(lab); await sleep(1500); expect(await dayOf(lab), 'the clock is stopped during a decision').toBe(d0);
  // the AI cannot act meanwhile
  expect(await L(ai, 'hudPause').isDisabled()).toBe(true);
  await pic(lab, 'lab-decision'); await pic(ai, 'ai-deciding');
  const label = await labDecide(lab);
  expect(label).toBeTruthy(); note('decision', title + ' -> ' + label);
  await ovGone(ai); await expect(L(lab, 'modal')).toBeHidden();
  await bothRunning(ai, lab);
  // rings on the lab map: tap one, the rules take it
  const hasRing = await advanceUntil(lab, lab, () => { let n = 0; window.HTCore.dropB(() => { n++; return false; }); return n > 0 && !window.HTDefend.sim.pending(); }, null, { max: 900 });
  expect(hasRing, 'a ring showed up on the lab map').toBe(true);
  let done = null;
  for (let tries = 0; tries < 6 && !done; tries++) {
    await labDecide(lab); await ovGone(lab).catch(() => {});
    for (const r of await ringsOf(lab)) { const pt = await cellPoint(lab, r.x, r.y); if (!pt.ok) { note('lab ring under ' + pt.over, r); continue; }
      const cp = await labRead(lab, 'G.cp'), inc = await labRead(lab, 'D.inc'), n0 = (await ringsOf(lab)).length;
      await poke(lab, pt, false);
      await waitFn(lab, n => { let c = 0; window.HTCore.dropB(() => { c++; return false; }); return c < n; }, n0, 5000);
      if (r.kind === 'fund') expect(await labRead(lab, 'G.cp')).toBeGreaterThan(cp - .5);
      done = r; note('lab ring tapped', r.kind + ' (incidents before ' + JSON.stringify(inc) + ', after ' + JSON.stringify(await labRead(lab, 'D.inc')) + ')'); break; }
    if (!done) await speedUp(lab, { days: 20 });
  }
  expect(done, 'a lab ring could be tapped').not.toBeNull();
});

/* ---- presses in the drawer. A view from the lab redraws the whole drawer (aiview.js tree(): innerHTML). If that falls between press and release the tap is lost. ---- */
const PRESS = 120;                                                      // ms a finger or a mouse button is down in an ordinary tap
for (const side of ['AI', 'lab']) {
  test(T + 'local: ' + side + ' drawer: ordinary ' + PRESS + ' ms presses on upgrade nodes all count while the clock runs', async ({ rig }) => {
    // FINDING WK-2, fixed 16 Dec (redraws wait for the release, and the AI's drawer is patched in place). Before: AI side 9 of 120 lost on webkit, 14 of 120 on chromium; lab 3 of 120 on webkit.
    test.setTimeout(300000);
    const { ai, lab } = await toPlay(rig, { pace: 'fast' });
    await bothRunning(ai, lab);
    await speedUp(lab, { days: 60 }); await settle(lab, ai);
    const p = side === 'AI' ? ai : lab;
    await L(p, 'drawerOpen').click(); await L(p, 'drawer').waitFor({ state: 'visible' }); await p.bringToFront();
    await p.evaluate(() => { window.__re = 0; new MutationObserver(m => { if (m.some(x => x.target.id === 'grid')) window.__re++; }).observe(document.querySelector('#grid'), { childList: true }); });
    let n = 0, lost = 0, hit = 0;
    for (let i = 0; i < 600 && n < 200; i++) {
      if (await lab.evaluate(() => !!window.HTDefend.sim.pending()) || await ovText(ai) || await ovText(lab)) { if (side === 'lab') { if (await L(lab, 'modal').isVisible()) await labDecide(lab).catch(() => {}); } else await labDecide(lab).catch(() => {}); await sleep(500); continue; }
      const t = await p.evaluate(i => { const b = [...document.querySelectorAll('#grid [data-u]')].filter(e => !e.classList.contains('sel')); const e = b[i % b.length]; if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.querySelector('.nd').getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, top = document.elementFromPoint(x, y); return top && e.contains(top) ? { id: e.dataset.u, x, y, re: window.__re } : null; }, i);
      if (!t) continue;
      await p.mouse.move(t.x, t.y); const re0 = await p.evaluate(() => window.__re); await p.mouse.down(); await sleep(PRESS);
      const re1 = await p.evaluate(() => window.__re); await p.mouse.up(); await sleep(60);
      if (await ovText(ai) || await ovText(lab)) continue;
      n++; if (re1 > re0) hit++;
      if (!(await p.evaluate(id => { const e = document.querySelector('#grid .sel'); return !!e && e.dataset.u === id; }, t.id))) lost++;
      await sleep(40 + (i * 37) % 160);
    }
    note(side + ' drawer presses', { presses: n, redrawnWhileDown: hit, lost });
    expect(n, 'enough presses were made').toBeGreaterThanOrEqual(200);
    expect(lost, lost + ' of ' + n + ' presses did nothing').toBe(0);
  });
}

test(T + 'local: AI world report: ordinary ' + PRESS + ' ms presses on its button all close it while the clock runs', async ({ rig }) => {
  // Before aiview.js patched this sheet in place (16 Dec, 19:27) 25 of 60 presses were lost on webkit and 23 of 60 on chromium (finding WK-2).
  test.setTimeout(300000);
  const { ai, lab } = await toPlay(rig, { pace: 'fast' });
  await bothRunning(ai, lab); await ai.bringToFront();
  let n = 0, lost = 0, hit = 0;
  for (let i = 0; i < 500 && n < 200; i++) {
    if (await lab.evaluate(() => !!window.HTDefend.sim.pending()) || await ovText(ai)) { await labDecide(lab).catch(() => {}); await ai.bringToFront(); await sleep(500); continue; }
    if (!(await L(ai, 'modal').isVisible())) await ai.evaluate(() => document.querySelector('#wBtn').click());
    await sleep(120 + (i * 53) % 400);
    const t = await ai.evaluate(() => { const b = [...document.querySelectorAll('#vsheet [data-esc]')].pop(); if (!b) return null; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); window.__b = b; return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    if (!t) continue;
    await ai.mouse.move(t.x, t.y); await ai.evaluate(() => { window.__b = [...document.querySelectorAll('#vsheet [data-esc]')].pop(); });
    await ai.mouse.down(); await sleep(PRESS); const same = await ai.evaluate(() => window.__b && window.__b.isConnected); await ai.mouse.up(); await sleep(60);
    if (await ovText(ai)) continue;
    n++; if (!same) hit++; if (await L(ai, 'modal').isVisible()) lost++;
  }
  note('AI world report presses', { presses: n, redrawnWhileDown: hit, lost });
  expect(n).toBeGreaterThan(40);
  expect(lost, lost + ' of ' + n + ' presses did nothing').toBe(0);
});

/* ================================================================== 4. pause, emotes, decision time-out */
test(T + 'local: pause and resume from both sides, pause budget, emotes both ways and their rate limit', async ({ rig }) => {
  const { ai, lab } = await toPlay(rig);
  await bothRunning(ai, lab);
  await L(ai, 'hudPause').click();
  await ovTitle(ai, 'Paused'); await ovTitle(lab, 'Paused');
  expect((await ovText(ai)).text).toBe('You paused the game.'); expect((await ovText(lab)).text).toBe('Ada paused the game.');
  expect((await ovText(ai)).buttons).toEqual(['Resume now']); expect((await ovText(lab)).buttons).toEqual([]);
  expect(+(await ovText(lab)).n).toBeGreaterThan(40);
  const d0 = await dayOf(lab); await sleep(2000); expect(await dayOf(lab)).toBe(d0); expect(await dayOf(ai)).toBeLessThanOrEqual(d0);
  await pic(ai, 'paused-by-me'); await pic(lab, 'paused-by-them');
  await L(ai, SEL.overlayBtn('resume')).click();
  await ovGone(ai); await ovGone(lab);
  await expect(L(ai, 'hudPausesLeft')).toHaveText('1');
  await bothRunning(ai, lab);
  await L(lab, 'hudPause').click();
  await ovTitle(ai, 'Paused'); expect((await ovText(ai)).text).toBe('Bob paused the game.'); expect((await ovText(ai)).buttons).toEqual([]);
  await L(lab, SEL.overlayBtn('resume')).click(); await ovGone(ai); await ovGone(lab);
  // the second and last pause of the AI: afterwards the button is off
  await L(ai, 'hudPause').click(); await ovTitle(lab, 'Paused'); await L(ai, SEL.overlayBtn('resume')).click(); await ovGone(lab); await ovGone(ai);
  await expect(L(ai, 'hudPausesLeft')).toHaveText('0'); await expect(L(ai, 'hudPause')).toBeDisabled();
  // emotes
  await L(ai, 'hudSay').click(); await expect(L(ai, 'hudMenu')).toBeVisible();
  expect(await ai.locator('#vsMenu button').count()).toBe(8);
  await pic(ai, 'emote-menu');
  await L(ai, SEL.hudEmote(0)).click();
  await expect(L(ai, 'hudBubble')).toHaveText('You: ' + EMO.ai); await expect(L(lab, 'hudBubble')).toHaveText('Ada: ' + EMO.ai);
  await L(ai, 'hudSay').click(); await L(ai, SEL.hudEmote(1)).click();
  await expect(L(ai, 'hudBubble')).toHaveText('Wait a moment before the next one.');
  await L(lab, 'hudSay').click(); await L(lab, SEL.hudEmote(0)).click();
  await expect(L(lab, 'hudBubble')).toHaveText('You: ' + EMO.lab); await expect(L(ai, 'hudBubble')).toHaveText('Bob: ' + EMO.lab);
  await bothRunning(ai, lab);
});

test(T + 'local: a decision nobody answers is made after 30 s and both go on', async ({ rig }) => {
  test.setTimeout(180000);
  const { ai, lab } = await toPlay(rig);
  await raiseDecision(ai, lab);
  const t0 = Date.now(), n0 = +((await L(lab, 'labDecisionTimer').textContent()).match(/(\d+) s/) || [])[1];
  expect(n0).toBeGreaterThan(20); expect(n0).toBeLessThanOrEqual(30);
  const day0 = await dayOf(lab);
  await ovGone(ai, 45000);
  const took = Date.now() - t0;
  expect(took, 'the choice was made near the 30 s mark, took ' + took + ' ms').toBeGreaterThan(18000);
  await expect(L(lab, 'modal')).toBeHidden();
  expect(await lab.evaluate(() => !!window.HTDefend.sim.pending())).toBe(false);
  await bothRunning(ai, lab);
  expect(await dayOf(lab)).toBeGreaterThan(day0);
  note('decision time-out', 'made after ' + took + ' ms');
});

/* ================================================================== 5. reloads, drops, the bot */
test(T + 'local: the AI reloads mid-match and is back in the same game', async ({ rig }) => {
  const { ai, lab, code } = await toPlay(rig);
  const got = await buy(ai, lab); await waitAiOwned(lab, got.id);
  await speedUp(lab, { days: 30 }); await sleep(1200);           // lets the seat be written to sessionStorage
  const d0 = await dayOf(lab);
  expect(await ai.evaluate(k => !!sessionStorage.getItem(k), SEL.snapKey), 'the AI page keeps its seat in sessionStorage').toBe(true);
  expect(await ai.evaluate(() => new URL(location.href).searchParams.get('room'))).toBe(code);
  const t0 = Date.now();
  await ai.reload({ waitUntil: 'domcontentloaded' }); await loaded(ai);
  await waitForPlay(ai, { timeout: 40000 });
  await bothRunning(ai, lab, 40000);
  note('AI reload: both playing again after ms', Date.now() - t0);
  expect(await ai.evaluate(id => !!window.HTCore.G.own[id], got.id), 'the upgrade bought before the reload is still owned').toBe(true);
  expect(await dayOf(lab)).toBeGreaterThanOrEqual(d0);
  expect((await state(ai)).hud.net).toBe('Connected'); expect((await state(lab)).hud.net).toBe('Connected');
  const g2 = await buy(ai, lab, { timeout: 60000 }); await waitAiOwned(lab, g2.id);       // commands still get through
});

test(T + 'local: the lab reloads mid-match, the game comes back with its state and both play on', async ({ rig }) => {
  const { ai, lab } = await toPlay(rig);
  const got = await buy(ai, lab); await waitAiOwned(lab, got.id);
  const meas = await labBuyCheapest(lab);
  await speedUp(lab, { days: 30 }); await sleep(1300);
  const before = await lab.evaluate(() => { const G = window.HTCore.G; return { day: G.day, name: G.name, own: Object.keys(G.own).sort(), meas: Object.keys(G.def.own).filter(k => G.def.own[k]).sort() }; });
  const t0 = Date.now();
  await lab.reload({ waitUntil: 'domcontentloaded' }); await loaded(lab);
  await waitForPlay(lab, { timeout: 40000 });
  await bothRunning(ai, lab, 45000);
  note('lab reload: both playing again after ms', Date.now() - t0);
  const after = await lab.evaluate(() => { const G = window.HTCore.G; return { day: G.day, name: G.name, own: Object.keys(G.own).sort(), meas: Object.keys(G.def.own).filter(k => G.def.own[k]).sort() }; });
  expect(after.name).toBe(before.name); expect(after.own).toEqual(expect.arrayContaining(before.own)); expect(after.meas).toEqual(expect.arrayContaining([meas.id]));
  expect(after.day).toBeGreaterThanOrEqual(before.day - 2);
  note('lab reload', { before: before.day, after: after.day });
  const g2 = await buy(ai, lab, { timeout: 60000 }); await waitAiOwned(lab, g2.id);
  const m2 = await labBuyCheapest(lab); expect(m2).not.toBeNull();
});

test(T + 'local: back button mid-match (pagehide, bfcache): AI navigates away for 9 s and comes back', async ({ rig }) => {
  test.setTimeout(180000);
  const { s, ai, lab } = await toPlay(rig);
  const got = await buy(ai, lab); await waitAiOwned(lab, got.id);
  await sleep(1300);
  await ai.evaluate(() => { window.__wkAlive = 1; });
  await ai.goto(s.baseURL + '/README.md');
  await ovTitle(lab, 'Link lost', 20000);
  expect((await ovText(lab)).text).toBe('Trying to reach Ada again.');
  const d0 = await dayOf(lab); await sleep(1500); expect(await dayOf(lab), 'the clock stops while the AI is away').toBe(d0);
  await pic(lab, 'link-lost-lab');
  const t0 = Date.now();
  await ai.goBack({ waitUntil: 'domcontentloaded' });
  await loaded(ai);
  const cached = await ai.evaluate(() => window.__wkAlive === 1);
  note('page came back from the back/forward cache', cached);
  await waitForPlay(ai, { timeout: 40000 });
  await bothRunning(ai, lab, 45000);
  note('AI back: both playing again after ms', Date.now() - t0);
  expect(await ai.evaluate(id => !!window.HTCore.G.own[id], got.id)).toBe(true);
});

test(T + 'local: back button mid-match: the lab navigates away for 9 s and comes back', async ({ rig }) => {
  test.setTimeout(180000);
  const { s, ai, lab } = await toPlay(rig);
  const got = await buy(ai, lab); await waitAiOwned(lab, got.id);
  await speedUp(lab, { days: 20 }); await sleep(1300);
  const d0 = await dayOf(lab);
  await lab.evaluate(() => { window.__wkAlive = 1; });
  await lab.goto(s.baseURL + '/README.md');
  await ovTitle(ai, 'Link lost', 20000);
  expect((await ovText(ai)).sub).toMatch(/the match is over/);
  await pic(ai, 'link-lost-ai');
  const t0 = Date.now();
  await lab.goBack({ waitUntil: 'domcontentloaded' });
  await loaded(lab);
  note('lab page came back from the back/forward cache', await lab.evaluate(() => window.__wkAlive === 1));
  await waitForPlay(lab, { timeout: 40000 });
  await bothRunning(ai, lab, 45000);
  note('lab back: both playing again after ms', Date.now() - t0);
  expect(await dayOf(lab)).toBeGreaterThanOrEqual(d0 - 2);
  expect(await labRead(lab, 'G.own["' + got.id + '"] ? 1 : 0')).toBe(1);
});

for (const who of ['the room creator', 'the joiner']) {
  test(T + 'local: the AI tab is closed and the link is opened in a new tab (no stored seat), AI is ' + who, async ({ rig }) => {
    // Was FINDING WK-1, fixed on 16 Dec: the join card offers the way back into the running match, and only on a press.
    test.setTimeout(180000);
    const { s, ai, lab, code } = await toPlay(rig, { aRole: who === 'the room creator' ? 'ai' : 'lab' });
    const aiName = ai === s.a ? 'Ada' : 'Bob';
    await sleep(1200);
    await ai.close();
    await ovTitle(lab, 'Link lost', 20000);
    const p = await s.contexts[0].newPage(); s.pages.push(p);
    const errs = []; p.on('console', m => { if (m.type() === 'error' && !/favicon/.test(m.text() + (m.location().url || ''))) errs.push(m.text()); }); p.on('pageerror', e => errs.push(String(e)));
    await p.goto(s.baseURL + '/?room=' + code + '&vsnet=local', { waitUntil: 'domcontentloaded' }); await loaded(p);
    await expect(p.locator('#modc h2')).toHaveText('Join room ' + code + '?');
    const ret = p.getByRole('button', { name: 'Return to your match', exact: true });
    await expect(ret).toBeVisible({ timeout: 10000 }); await expect(p.locator('#vsKeepT')).toContainText(aiName); await expect(p.locator('#vsJoinC')).toBeVisible();
    await ret.click();
    // what a person sees now: back in the game, or a plain message. Never a blank or stuck "Joining" card.
    const seen = await waitFn(p, () => { const H = window.HTCore; if (H.vs && H.G && document.body.classList.contains('vsg')) return 'game';
      const m = document.querySelector('#vsWM'); if (m && m.getAttribute('role') === 'alert') return 'message: ' + (document.querySelector('#modc h2') || {}).textContent + ' / ' + m.textContent;
      if (document.querySelector('#vsCodeBig')) return 'lobby: ' + (document.querySelector('#vsStat') || {}).textContent; return null; }, null, 45000).then(h => h.jsonValue(), () => 'stuck');
    await sleep(3000);
    note('new tab on the same link, mid-match, AI is ' + who, seen);
    note('the new tab 3 s later', await state(p).then(x => ({ modalTitle: x.modalTitle, lobby: x.lobby && x.lobby.status, message: x.message, inGame: x.inGame })));
    note('lab meanwhile', await ovText(lab));
    await pic(p, 'newtab-rejoin-' + (ai === s.a ? 'creator' : 'joiner')); await pic(lab, 'newtab-rejoin-lab-' + (ai === s.a ? 'creator' : 'joiner'));
    expect(errs).toEqual([]);
    expect(seen, 'a player whose tab was closed gets back into the running game from the link').toBe('game');
  });
}

test(T + 'local: the AI leaves for good: 60 s later the lab may finish against the bot, and does', async ({ rig }) => {
  test.setTimeout(240000);
  const { ai, lab } = await toPlay(rig);
  const got = await buy(ai, lab); await waitAiOwned(lab, got.id);
  await ai.close();
  await ovTitle(lab, 'Link lost', 20000);
  expect((await ovText(lab)).buttons).toEqual(['Leave the match']);
  expect(+(await ovText(lab)).n).toBeGreaterThan(40);
  await ovTitle(lab, 'Ada is gone', 75000);
  expect((await ovText(lab)).buttons).toEqual(['Finish against the bot', 'End the match']);
  await pic(lab, 'bot-offer');
  await L(lab, SEL.overlayBtn('bot')).click();
  await ovGone(lab);
  await expect(L(lab, 'hudOpp')).toHaveText('The bot'); await expect(L(lab, 'hudNet')).toHaveText('Playing for Ada');
  await expect(L(lab, 'hudSay')).toBeDisabled();
  expect(await labRead(lab, 'D.bot')).toBe(1);
  await daysMove(lab, 3);
  const own0 = (await aiOwned(lab)).length;
  const mid = await speedUp(lab, { days: 150, batch: 25, gap: 40 });
  if (!mid.over) expect((await aiOwned(lab)).length, 'the bot bought upgrades of its own').toBeGreaterThan(own0);
  const r = mid.over ? mid : await speedUp(lab, { untilOver: true, batch: 40, gap: 30, maxDays: 6000 });
  expect(r.over).toBeTruthy();
  const e = await waitForEnd(lab, { timeout: 30000 });
  expect(Object.keys(SEL.endResult)).toContain(e.end.title);
  await expect(L(lab, 'endBotNote')).toBeVisible();
  await expect(L(lab, 'endRematch')).toBeDisabled();
  await expect(lab.locator('#cpy')).toHaveCount(0);
  note('bot game', { over: r.over, day: r.day, title: e.end.title, how: e.end.how });
  await pic(lab, 'end-bot');
});

/* ================================================================== 6. background, storage, clipboard, audio */
test(T + 'local: each page left in the background for 60 s keeps its place', async ({ rig }) => {
  test.setTimeout(300000);
  const { ai, lab } = await toPlay(rig);
  await bothRunning(ai, lab);
  /* 60 s in which only the page in front is looked at. A lab decision stops the clock (30 s if nobody answers): that time is taken off.
   * -> { ms, stopped } */
  const minute = async (frontIsLab) => { const t0 = Date.now(); let stopped = 0, last = t0;
    while (Date.now() - t0 < 60000) { await sleep(1000); const now = Date.now();
      const halted = frontIsLab ? await lab.evaluate(() => !!window.HTDefend.sim.pending() || !!(document.querySelector('#vsOv') && !document.querySelector('#vsOv').hidden))
        : await ai.evaluate(() => { const o = document.querySelector('#vsOv'); return !!o && !o.hidden; });
      if (halted) { stopped += now - last; if (frontIsLab) await labDecide(lab); }
      last = now; }
    return { ms: Date.now() - t0, stopped }; };
  // the lab in front and awake, the AI page not touched for a minute
  await lab.bringToFront();
  const a0 = await dayOf(lab), m1 = await minute(true);
  const a1 = await dayOf(lab), aAi = await dayOf(ai), run1 = (m1.ms - m1.stopped) / 1000;
  note('AI page in the background 60 s', { visibility: await ai.evaluate(() => document.visibilityState), labDays: a1 - a0, aiDay: aAi, labDay: a1, clockRanSecs: Math.round(run1), daysPerSec: +((a1 - a0) / run1).toFixed(2) });
  expect(a1 - aAi, 'the AI page is at most a few days behind').toBeLessThan(6);
  expect((a1 - a0) / run1, 'about 1.2 days a second at standard pace').toBeGreaterThan(0.85);
  await settle(lab, ai);
  expect(await ovText(ai)).toBeNull();
  await ai.bringToFront(); const g1 = await buy(ai, lab, { timeout: 60000 }); await waitAiOwned(lab, g1.id);
  // the AI in front, the lab page (the clock) not touched for a minute. Nobody answers decisions now: each costs its 30 s.
  await ai.bringToFront();
  const b0 = await dayOf(ai), m2 = await minute(false);
  const b1 = await dayOf(ai), run2 = (m2.ms - m2.stopped) / 1000;
  note('lab page in the background 60 s', { visibility: await lab.evaluate(() => document.visibilityState), days: b1 - b0, clockRanSecs: Math.round(run2), daysPerSec: run2 > 5 ? +((b1 - b0) / run2).toFixed(2) : null });
  if (run2 > 10) expect((b1 - b0) / run2, 'the clock keeps its pace with the lab page in the background').toBeGreaterThan(0.85);
  await bothRunning(ai, lab);
});

for (const mode of ['setItem throws', 'storage access throws']) {
  test(T + 'local: sessionStorage blocked (' + mode + '): the match is still playable, a reload does not crash', async ({ rig }) => {
    test.setTimeout(180000);
    const s = await players(rig, { transport: 'local' });
    await s.contexts[0].addInitScript(m => {
      if (m === 'setItem throws') { const P = Storage.prototype, set = P.setItem; P.setItem = function () { if (this === window.sessionStorage) throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); return set.apply(this, arguments); }; }
      else Object.defineProperty(window, 'sessionStorage', { configurable: true, get() { throw new DOMException('The operation is insecure.', 'SecurityError'); } });
    }, mode);
    const { ai, lab, code } = await toPlay(rig, { session: s });
    await bothRunning(ai, lab);
    const got = await buy(ai, lab); await waitAiOwned(lab, got.id);
    await sleep(1300);
    // with nothing stored, a reload cannot resume. It must land on something a person can read, with no error.
    await ai.reload({ waitUntil: 'domcontentloaded' }); await loaded(ai);
    await sleep(1500);
    const st = await state(ai);
    note('after the AI reload with storage blocked', { url: st.url.replace(s.baseURL, ''), modalTitle: st.modalTitle, inGame: st.inGame });
    await pic(ai, 'storage-' + mode.replace(/\W+/g, '-'));
    expect(st.modalTitle).toBe('Join room ' + code + '?');
    await ovTitle(lab, 'Link lost', 20000);
    // and saying yes: with no stored seat this is the same dead end as a new tab (finding WK-1); it must at least be a readable message
    await ai.locator('#vsJoinC').click();
    const seen = await waitFn(ai, () => { const H = window.HTCore; if (H.vs && H.G && document.body.classList.contains('vsg')) return 'game';
      const m = document.querySelector('#vsWM'); return m && m.getAttribute('role') === 'alert' ? 'message: ' + (document.querySelector('#modc h2') || {}).textContent : null; }, null, 45000).then(h => h.jsonValue(), () => 'stuck');
    note('after Join on that card', seen);
    expect(seen).not.toBe('stuck');
  });
}

for (const mode of ['granted', 'refused', 'absent']) {
  test(T + 'local: clipboard ' + mode + ': Copy link and Copy result', async ({ rig }) => {
    test.setTimeout(180000);
    const s = await players(rig, { transport: 'local' });
    // 'granted' swaps in a clipboard that records what was written, so the text can be checked on any engine
    await s.contexts[0].addInitScript(m => {
      const fake = m === 'granted' ? { writeText: t => { window.__clip = String(t); return Promise.resolve(); } } : m === 'refused' ? { writeText: () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError')) } : undefined;
      try { Object.defineProperty(Navigator.prototype, 'clipboard', { configurable: true, get() { return fake; } }); } catch (e) {}
      try { Object.defineProperty(navigator, 'clipboard', { configurable: true, get() { return fake; } }); } catch (e) {}
    }, mode);
    const { a, b } = s;
    const code = await createRoom(a, { name: 'Ada' });
    const link = s.baseURL + '/?room=' + code + '&vsnet=local';
    await L(a, 'lobbyCopy').click();
    if (mode === 'granted') {
      await expect(L(a, 'lobbyCopy')).toHaveText('Copied');
      expect(await a.evaluate(() => window.__clip)).toBe(link);
      await expect(a.locator('#vsLink')).toBeHidden();
    } else {
      await expect(L(a, 'lobbyCopy')).toHaveText('Copy it from below');
      await expect(a.locator('#vsLink')).toBeVisible();
      expect(await a.locator('#vsLink').inputValue()).toBe(link);
      const selInfo = await a.evaluate(() => { const i = document.querySelector('#vsLink'); return { focused: document.activeElement === i, start: i.selectionStart, end: i.selectionEnd, len: i.value.length, ro: i.readOnly, fs: parseFloat(getComputedStyle(i).fontSize), sw: i.scrollWidth, cw: i.clientWidth }; });
      note('fallback field', selInfo);
      expect(selInfo.focused).toBe(true); expect(selInfo.start).toBe(0); expect(selInfo.end).toBe(selInfo.len);
      await pic(a, 'copy-link-fallback-' + mode);
    }
    await expect(L(a, 'lobbyCopy')).toHaveText('Copy link', { timeout: 6000 });
    // the link that was offered really opens the room
    await b.goto(link, { waitUntil: 'domcontentloaded' }); await loaded(b);
    await L(b, 'joinConfirmName').fill('Bob'); await L(b, 'joinConfirm').click();
    await waitLinked(a); await waitLinked(b);
    await setRole(a, 'ai'); await ready(a); await ready(b);
    await Promise.all([waitForPlay(a), waitForPlay(b)]);
    await runOut(a, b);
    for (const p of [a, b]) {
      await p.bringToFront(); await p.locator('#cpy').click();
      if (mode === 'granted') { await expect(p.locator('#cpy')).toHaveText('Copied');
        const t = await p.evaluate(() => window.__clip); expect(t).toMatch(/on MISALIGNED/); expect(t).toMatch(p === a ? /^I played the AI/ : /^I ran the lab/); expect(t.length).toBeLessThan(330); }
      else await expect(p.locator('#cpy')).toHaveText('Copy failed');
    }
    if (mode !== 'granted') { const r = a.locator('#vsRes'); await expect(r).toBeVisible(); expect(await r.evaluate(e => e.value.length > 40 && e.selectionStart === 0 && e.selectionEnd === e.value.length), 'the result is there, selected').toBe(true); await pic(a, 'copy-result-failed-' + mode); }
  });
}

test(T + 'local: clipboard as this engine really has it (no stub, no grant)', async ({ rig }) => {
  const s = await players(rig, { transport: 'local' });
  const { a } = s;
  const code = await createRoom(a, { name: 'Ada' });
  await L(a, 'lobbyCopy').click();
  await expect(L(a, 'lobbyCopy')).toHaveText(/^(Copied|Copy it from below)$/);
  const said = await L(a, 'lobbyCopy').textContent();
  let read = null; try { read = await a.evaluate(() => navigator.clipboard.readText()); } catch (e) { read = 'readText refused: ' + String(e.message).split('\n')[0]; }
  note('real clipboard: Copy link', { said, read });
  if (said === 'Copied' && read && !/^readText refused/.test(read)) expect(read).toBe(s.baseURL + '/?room=' + code + '&vsnet=local');
  if (said !== 'Copied') await expect(a.locator('#vsLink')).toBeVisible();
});

test(T + 'local: audio: nothing before a gesture, music after one, no autoplay error, also after a reload', async ({ rig }) => {
  test.setTimeout(180000);
  const s = await players(rig, { transport: 'local' });
  await s.contexts[0].addInitScript(() => {
    window.__acs = [];
    for (const n of ['AudioContext', 'webkitAudioContext']) { const O = window[n]; if (typeof O !== 'function') continue;
      const W = function (...a) { const c = new O(...a); window.__acs.push(c); return c; }; W.prototype = O.prototype; try { Object.setPrototypeOf(W, O); } catch (e) {} window[n] = W; }
  });
  const { a, b } = s;
  const audio = p => p.evaluate(() => ({ ctx: (window.__acs || []).map(c => c.state), music: !!(window.HTMusic && window.HTMusic.isPlaying && window.HTMusic.isPlaying()) }));
  await a.goto(s.baseURL + '/?vsnet=local', { waitUntil: 'domcontentloaded' }); await loaded(a); await sleep(800);
  const cold = await audio(a);
  note('before any gesture', cold);
  expect(cold.music).toBe(false); expect(cold.ctx.filter(x => x === 'running')).toEqual([]);
  const { ai, lab } = await toPlay(rig, { session: s });
  await bothRunning(ai, lab);
  await sleep(800);
  const pa = await audio(ai), pl = await audio(lab);
  note('in play', { ai: pa, lab: pl });
  const hasAc = await ai.evaluate(() => typeof (window.AudioContext || window.webkitAudioContext) === 'function');
  if (!hasAc) note('NO AudioContext', 'this engine has no Web Audio: only the absence of errors is checked');
  else {
  expect(pa.music, 'music runs on the AI page').toBe(true); expect(pl.music, 'music runs on the lab page').toBe(true);
  expect(pa.ctx.length).toBeGreaterThan(0); expect(pl.ctx.length).toBeGreaterThan(0);
  expect(pa.ctx.every(x => x === 'running'), 'AI AudioContext running after the Ready click: ' + pa.ctx).toBe(true);
  expect(pl.ctx.every(x => x === 'running'), 'lab AudioContext running after the Ready click: ' + pl.ctx).toBe(true);
  }
  // pause ducks, an emote and a buy make sounds: none may raise an error (the fixture fails on any console error)
  await L(ai, 'hudPause').click(); await ovTitle(lab, 'Paused'); await L(ai, SEL.overlayBtn('resume')).click(); await ovGone(lab);
  await L(lab, 'hudSay').click(); await L(lab, SEL.hudEmote(0)).click();
  const got = await buy(ai, lab); await waitAiOwned(lab, got.id);
  // a reload has no gesture: the game starts its music again without one. That must be silent, not an error.
  await sleep(1200);
  await ai.reload({ waitUntil: 'domcontentloaded' }); await loaded(ai);
  await waitForPlay(ai, { timeout: 40000 }); await bothRunning(ai, lab, 40000);
  const r0 = await audio(ai);
  await ai.mouse.click(5, 5); await sleep(700);
  const r1 = await audio(ai);
  note('AI page after a reload', { beforeTap: r0, afterOneTap: r1 });
  expect(r1.ctx.length ? r1.ctx.every(x => x === 'running') : true, 'audio wakes up on the first tap after a reload: ' + JSON.stringify(r1)).toBe(true);
});

/* ================================================================== 7. iPhone 14, by taps */
/* A real touch on the middle of an element. Not locator.tap(): that waits for the element to hold still, and the drawer and the sheets are rebuilt several
 * times a second (finding WK-2), so it can wait for ever. Still refuses a disabled element, one that is off screen, and one that something else covers. */
async function touch(page, loc) {
  const end = Date.now() + 10000; let why = '', last = '';
  for (;;) {
    const at = await loc.evaluate(e => { e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, top = document.elementFromPoint(x, y);
      return { x, y, why: !r.width ? 'not visible' : e.disabled ? 'disabled' : !top ? 'outside the screen' : e.contains(top) || top.contains(e) && top.tagName === 'LABEL' ? '' : 'covered: ' + (top.id || top.className || top.tagName) + ' intercepts' }; }, null, { timeout: 2000 }).catch(e => ({ why: 'not there: ' + String(e.message).split('\n')[0] }));
    why = at.why; const key = Math.round(at.x) + ',' + Math.round(at.y);
    if (!why && key === last) return page.touchscreen.tap(at.x, at.y);
    last = key; if (Date.now() > end) throw new Error('cannot be tapped (' + why + '): ' + loc);
    await sleep(60);
  }
}
function audit(page) {
  return page.evaluate(() => {
    const vw = window.innerWidth, vh = window.innerHeight, de = document.documentElement, q = s => document.querySelector(s);
    const vis = e => { if (!e.getClientRects().length) return false; const cs = getComputedStyle(e); return !(cs.visibility === 'hidden' || cs.display === 'none' || +cs.opacity === 0 || e.closest('[hidden],[inert]')); };
    const name = e => (e.id ? '#' + e.id : e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).join('.') : '')) +
      (e.dataset && Object.keys(e.dataset).length ? '[' + Object.keys(e.dataset).map(k => k + '=' + e.dataset[k]).join(',') + ']' : '') + ' "' + String(e.textContent || e.value || e.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 28) + '"';
    const ov = q('#vsOv'), mod = q('#mod'), dr = q('#dr'), mn = q('#vsMenu');
    const layer = ov && !ov.hidden ? 'overlay' : mod && !mod.hidden ? 'modal' : dr && !dr.hidden ? 'drawer' : 'game';
    const roots = layer === 'overlay' ? [ov] : layer === 'modal' ? [mod] : layer === 'drawer' ? [dr] : [q('#app'), q('#vsHud'), mn].filter(Boolean);
    const all = roots.flatMap(r => [r, ...r.querySelectorAll('*')]).filter(vis);
    const small = [], inputs = [], over = [], cut = [], covered = [];
    const clipX = e => { for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { if (/(auto|scroll|hidden|clip)/.test(getComputedStyle(p).overflowX)) { const r = p.getBoundingClientRect(); if (r.right <= vw + 1 && r.left >= -1) return true; } } return false; };
    const scrollY = e => { for (let p = e.parentElement; p && p !== document.documentElement; p = p.parentElement) { const cs = getComputedStyle(p); if (/(auto|scroll)/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 1) return true; if (/(hidden|clip)/.test(cs.overflowY) && p !== document.body) { const r = p.getBoundingClientRect(); if (r.bottom <= vh + 1) return true; } } return false; };
    for (const e of all) { const r = e.getBoundingClientRect(); if (!r.width || !r.height) continue;
      if (e.matches('button,a[href],input,select,textarea,[role=button]')) { if (r.width < 40 || r.height < 40) small.push(name(e) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height)); }
      if (layer === 'game' && e.matches('button,a[href],input') && !e.disabled) { const cx = r.left + r.width / 2, cy = r.top + r.height / 2, top = cx >= 0 && cy >= 0 && cx < vw && cy < vh ? document.elementFromPoint(cx, cy) : null;
        if (top && !e.contains(top) && !top.contains(e) && !top.closest('#vsMenu')) covered.push(name(e) + ' is under ' + name(top).slice(0, 40)); }
      if (e.matches('input,select,textarea')) inputs.push({ el: name(e), fontSize: parseFloat(getComputedStyle(e).fontSize) });
      if (e.id === 'cv' || e.closest('#scr') || e.closest('svg')) continue;
      if ((r.right > vw + 1 || r.left < -1) && !clipX(e)) over.push(name(e) + ' x ' + Math.round(r.left) + '..' + Math.round(r.right));
      if (r.bottom > vh + 1 && e.matches('button,a[href],input') && !scrollY(e)) cut.push(name(e) + ' bottom ' + Math.round(r.bottom)); }
    const sc = roots.map(r => r.id === 'mod' ? q('#modc') : r).filter(Boolean).filter(r => r.scrollWidth > r.clientWidth + 1 && /(auto|scroll)/.test(getComputedStyle(r).overflowX)).map(r => name(r) + ' scrolls sideways ' + r.scrollWidth + '>' + r.clientWidth);
    const mc = q('#modc'), app = q('#app');
    return { layer, vw, vh, docW: de.scrollWidth, bodyW: document.body.scrollWidth, pageScrollsX: de.scrollWidth > vw + 1 || document.body.scrollWidth > vw + 1, over: over.slice(0, 15), sideScroll: sc, cut: cut.slice(0, 15), covered, small, inputs,
      mapH: q('#mapw') ? Math.round(q('#mapw').getBoundingClientRect().height) : null, infoBox: q('#info') ? (r => ({ top: Math.round(r.top), bottom: Math.round(r.bottom) }))(q('#info').getBoundingClientRect()) : null, mapTop: q('#mapw') ? Math.round(q('#mapw').getBoundingClientRect().top) : null,
      appH: app ? Math.round(app.getBoundingClientRect().height) : null, cardH: layer === 'modal' && mc ? Math.round(mc.getBoundingClientRect().height) : null, cardMax: layer === 'modal' && mc ? getComputedStyle(mc).maxHeight : null,
      vv: window.visualViewport ? { w: Math.round(visualViewport.width), h: Math.round(visualViewport.height), scale: visualViewport.scale } : null };
  });
}
/* The on-screen keyboard cannot be shown by Playwright. Two stand-ins: where the field sits against the height a keyboard leaves
 * (336 px tall in portrait, 200 px in landscape on an iPhone 14), and whether the page can bring the field into that space by scrolling. */
async function keyboard(page, sel, landscape) {
  const kb = landscape ? 200 : 336;
  return page.evaluate(a => { const e = document.querySelector(a.sel); if (!e) return { sel: a.sel, missing: true };
    e.focus(); const free = window.innerHeight - a.kb, r0 = e.getBoundingClientRect();
    let sc = null; for (let p = e.parentElement; p; p = p.parentElement) { const cs = getComputedStyle(p); if (/(auto|scroll)/.test(cs.overflowY)) { sc = p; break; } }
    const before = { top: Math.round(r0.top), bottom: Math.round(r0.bottom) };
    const top0 = sc ? sc.scrollTop : 0; e.scrollIntoView({ block: 'start' }); const r1 = e.getBoundingClientRect(); const moved = sc ? sc.scrollTop - top0 : 0; if (sc) sc.scrollTop = top0;
    return { sel: a.sel, fontSize: parseFloat(getComputedStyle(e).fontSize), free, at: before, coveredAtRest: r0.bottom > free, canScrollClear: r1.bottom <= free, scroller: sc ? (sc.id ? '#' + sc.id : sc.className) : null, moved: Math.round(moved),
      focused: document.activeElement === e }; }, { sel, kb });
}

test(T + 'iphone portrait: one tap on the map just below "Pause" does one thing, not two', async ({ rig }) => {
  // Was FINDING WK-3 (webkit only), fixed on 16 Dec: the map answers pointerdown at the real point, then the engine moves the click to the button close by. The engine still does that; the button must not act on it.
  const { ai, lab } = await toPlay(rig, { players: { device: 'iPhone 14', orientation: 'portrait' } });
  await bothRunning(ai, lab); await lab.bringToFront(); await sleep(800);
  const at = await lab.evaluate(() => { window.__t = []; for (const k of ['pointerdown', 'click']) document.addEventListener(k, e => window.__t.push(k + ' ' + (e.target.id || e.target.tagName)), true);
    const r = document.querySelector('#vsPause').getBoundingClientRect(), x = r.left + r.width / 2, y = r.bottom + 2; return { x, y, at: document.elementFromPoint(x, y).id }; });
  expect(at.at, 'the point is on the map, not on the button').toBe('cv');
  const pn = await lab.locator('#vsPN').textContent();
  await lab.touchscreen.tap(at.x, at.y); await sleep(700);
  const t = await lab.evaluate(() => window.__t), ov = await ovText(lab);
  note('one tap 2 px below Pause', { events: t, overlay: ov && ov.title });
  expect(ov && ov.title || '', 'the tap on the map did not pause the game: ' + t.join(', ')).not.toMatch(/pause/i);
  expect((await state(lab)).phase === 'paused' || await lab.evaluate(() => window.HTVersus.active && !document.querySelector('#vsOv').hidden), 'no notice is up').toBe(false);
  // a real tap on the button, and the Enter key, still pause
  expect(await lab.locator('#vsPN').textContent(), 'no pause was used up').toBe(pn);
  await lab.locator('#vsPause').focus(); await lab.keyboard.press('Enter'); await expect(lab.locator('#vsOv')).toBeVisible({ timeout: 3000 });
  await lab.locator('#vsOv [data-a="resume"]').tap(); await expect(lab.locator('#vsOv')).toBeHidden({ timeout: 6000 }); await sleep(1500);
  await lab.locator('#vsPause').tap(); await expect(lab.locator('#vsOv')).toBeVisible({ timeout: 3000 });
});

for (const orientation of ['portrait', 'landscape']) {
  test(T + 'iphone ' + orientation + ': the whole flow by taps on an iPhone 14, with screenshots and audits', async ({ rig }) => {
    test.setTimeout(420000);
    const land = orientation === 'landscape';
    const s = await players(rig, { transport: 'local', device: 'iPhone 14', orientation });
    const { a, b } = s, audits = [], kbs = [], problems = [], tag = 'iphone-' + orientation + '-';
    const look = async (page, name) => { await page.bringToFront(); await sleep(1300); await pic(page, tag + name); audits.push(Object.assign({ screen: name }, await audit(page))); };
    const tap = async (page, what) => { await page.bringToFront(); const loc = typeof what === 'string' && /^[#.\[]/.test(what) ? page.locator(what).first() : L(page, what); await touch(page, loc); };
    const flush = () => { save(ENGINE + '-' + tag + 'audit.json', { engine: ENGINE, device: 'iPhone 14 ' + orientation, viewport: a.viewportSize(), audits, keyboard: kbs, problems }); };
    try {
      note('viewport', a.viewportSize());
      await a.goto(s.baseURL + '/?vsnet=local', { waitUntil: 'domcontentloaded' }); await loaded(a);
      note('touch', await a.evaluate(() => ({ maxTouchPoints: navigator.maxTouchPoints, ontouchstart: 'ontouchstart' in window, coarse: matchMedia('(pointer:coarse)').matches, dpr: devicePixelRatio, ua: navigator.userAgent.slice(0, 80) })));
      await L(a, 'menuVersus').waitFor({ state: 'visible' });
      await look(a, '01-menu');
      await tap(a, 'menuVersus');
      await L(a, 'entryCreate').waitFor({ state: 'visible' });
      await look(a, '02-entry');
      kbs.push(Object.assign({ screen: 'entry' }, await keyboard(a, '#vsName', land))); kbs.push(Object.assign({ screen: 'entry' }, await keyboard(a, '#vsCode', land)));
      await tap(a, 'entryName'); await a.keyboard.type('Ada');
      await expect(L(a, 'entryName')).toHaveValue('Ada');
      await tap(a, 'entryCreate');
      await L(a, 'lobbyCode').waitFor({ state: 'visible', timeout: 40000 });
      const code = (await L(a, 'lobbyCode').textContent()).trim();
      await look(a, '03-lobby-alone');
      // B: by link, by taps
      await b.goto(s.baseURL + '/?room=' + code + '&vsnet=local', { waitUntil: 'domcontentloaded' }); await loaded(b);
      await L(b, 'joinConfirm').waitFor({ state: 'visible' });
      await look(b, '04-join-confirm');
      kbs.push(Object.assign({ screen: 'join-confirm' }, await keyboard(b, '#vsName', land)));
      await tap(b, 'joinConfirmName'); await b.keyboard.type('Bob');
      await tap(b, 'joinConfirm');
      await waitLinked(b); await waitLinked(a);
      await expect(L(a, 'lobbyTheirName')).toHaveText('Bob');
      await look(b, '05-lobby-joiner');
      await tap(a, 'roleAi');
      await expect(L(a, 'lobbyMyRole')).toHaveText('The AI'); await expect(L(a, 'aiBox')).toBeVisible();
      await look(a, '06-lobby-creator-ai');
      kbs.push(Object.assign({ screen: 'lobby' }, await keyboard(a, '#vsNm', land))); kbs.push(Object.assign({ screen: 'lobby' }, await keyboard(a, '#vsAiNm', land)));
      await tap(a, 'aiName'); await a.keyboard.type('Pocket'); await sleep(450);
      await expect(b.locator('#vsAiTxt')).toHaveText(/Model: Pocket\./);
      if (process.env.WK_ORIGIN) await aiSetup(a, { origin: process.env.WK_ORIGIN });      // otherwise the game picks the model's home
      await setSettings(a, { pace: 'slow' });        // fewer decisions dropping into the middle of a step
      await tap(a, 'lobbyReady');
      await tap(b, 'lobbyReady');
      await ovTitle(b, 'Get ready', 5000); await look(b, '07-countdown');
      await Promise.all([waitForPlay(a), waitForPlay(b)]);
      const ai = a, lab = b;
      await bothRunning(ai, lab);
      await look(ai, '08-ai-screen'); await look(lab, '09-lab-screen');
      // AI: buy by taps
      const pick = await ai.evaluate(() => { const H = window.HTCore, G = H.G; const c = H.U.filter(u => !G.own[u.id] && (u.q || []).every(q => G.own[q])).sort((x, y) => x.c - y.c)[0]; return { id: c.id, t: c.t, c: c.c }; });
      await waitFn(ai, c => window.HTCore.G.cp >= c, pick.c, 60000);
      await tap(ai, '#upBtn'); await L(ai, 'drawer').waitFor({ state: 'visible' });
      await tap(ai, '#dr .tabs button[data-t="' + pick.t + '"]'); await tap(ai, '#grid [data-u="' + pick.id + '"]');
      await look(ai, '10-ai-drawer');
      await tap(ai, '#buyB');
      await waitAiOwned(lab, pick.id);
      await tap(ai, '#drX'); await L(ai, 'drawer').waitFor({ state: 'hidden' });
      // AI: region by a tap on the map, lie low, world report
      const home = await ai.evaluate(() => { const H = window.HTCore, h = H.ORIG[H.G.origin].home; return h === 'all' ? H.RI.europe : H.RI[h]; });
      await pickRegion(ai, home, true);
      await expect(ai.locator('#info [data-op="push"]')).toBeVisible();
      await look(ai, '11-ai-region');
      await tap(ai, 'aiLieLow'); await expect(L(ai, 'aiLieLow')).toHaveText(/^Lie low: on/, { timeout: 8000 });
      await tap(ai, '#wBtn'); await expect(ai.locator('#vsheet[data-kind="world"]')).toBeVisible();
      await look(ai, '12-ai-world');
      // the sheet is redrawn while it is open (finding WK-2): find the button, and tap the spot; a few goes are allowed here, the loss is measured in its own test
      let goes = 0;
      for (; goes < 6 && await L(ai, 'modal').isVisible(); goes++) { const at = await ai.evaluate(() => { const b = [...document.querySelectorAll('#vsheet [data-esc]')].pop(); b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
        await ai.touchscreen.tap(at.x, at.y); await sleep(300); }
      if (goes > 1) note('AI world report: taps needed to close it', goes);
      await expect(L(ai, 'modal')).toBeHidden();
      // a decision can come up at any moment and cover everything: then it is answered and the step starts again. Anything else is a failure.
      const step = async fn => { for (let i = 0; ; i++) { await settle(lab, ai); try { return await fn(); } catch (e) { if (i >= 2 || !(await lab.evaluate(() => !!window.HTDefend.sim.pending()))) throw e; note('a decision came up in the middle of a step, done again', String(e.message).split('\n')[0]); } } };
      // pause, emotes
      await settle(lab, ai);
      await tap(ai, 'hudPause'); await ovTitle(lab, 'Paused'); await look(ai, '13-paused-me'); await look(lab, '14-paused-them');
      await tap(ai, SEL.overlayBtn('resume')); await ovGone(ai); await ovGone(lab);
      await step(async () => {
      await tap(lab, 'hudSay'); await expect(L(lab, 'hudMenu')).toBeVisible(); await look(lab, '15-emote-menu');
      await tap(lab, SEL.hudEmote(7)); await expect(L(ai, 'hudBubble')).toHaveText('Bob: Good game.');
      });
      await look(ai, '16-emote-bubble');
      // lab: a measure by taps
      await step(async () => {
      const mp = await lab.evaluate(() => { const sim = window.HTDefend.sim; const c = sim.MEAS.map(m => ({ m, q: sim.quote(m.id) })).filter(x => x.q.ok && !x.q.own && !x.q.fatal && !x.q.force && !x.q.mc).sort((x, y) => x.m.cost - y.m.cost)[0]; return c ? { id: c.m.id, t: c.m.tree } : null; });
      expect(mp, 'a plain measure the lab can pay for').not.toBeNull();
      await tap(lab, '#upBtn'); await L(lab, 'drawer').waitFor({ state: 'visible' });
      await tap(lab, '#dr .tabs button[data-t="' + mp.t + '"]'); await tap(lab, '#grid [data-u="' + mp.id + '"]');
      await look(lab, '17-lab-drawer');
      await tap(lab, '#buyB');
      await waitFn(lab, id => !!window.HTCore.G.def.own[id], mp.id, 8000);
      await tap(lab, '#drX'); await L(lab, 'drawer').waitFor({ state: 'hidden' });
      });
      // lab: region by a tap on the map, the sheet, world report. A decision may take the place of an open sheet at any time: it is answered instead.
      const shut = async sel => { if (await lab.locator('#vsDecT').count()) { note('a decision replaced the sheet', sel); await settle(lab, ai); } else await tap(lab, sel); await expect(L(lab, 'modal')).toBeHidden(); };
      await step(async () => {
      const k = await lab.evaluate(() => { const H = window.HTCore, G = H.G; let best = 0; for (let i = 0; i < H.REG.length; i++) if (G.A[i] > G.A[best]) best = i; return best; });
      await lab.evaluate(() => { window.__tap = []; if (!window.__tapOn) { window.__tapOn = 1; for (const t of ['pointerdown', 'click']) document.addEventListener(t, e => window.__tap.push(t + ' ' + (e.target.id || e.target.tagName) + ' ' + Math.round(e.clientX) + ',' + Math.round(e.clientY)), true); } });
      if ((await lab.evaluate(() => window.HTCore.sel)) !== k) await pickRegion(lab, k, true);
      await sleep(400);
      const pressed = await lab.evaluate(() => window.__tap);
      if (pressed.some(x => /click vs/.test(x))) { note('WK-3 in the flow: one tap on region ' + k + ' of the map also pressed a button', pressed.join(' | '));
        if (((await ovText(lab)) || {}).title === 'Paused') { await tap(lab, SEL.overlayBtn('resume')); await ovGone(lab); await ovGone(ai); } }
      await look(lab, '18-lab-region-box');
      const actOk = await touch(lab, L(lab, 'labRegionAct')).then(() => true, e => String(e.message).split('\n').filter(l => /cannot be tapped/.test(l))[0] || 'tap failed');
      if (actOk !== true) {       // the button cannot be tapped on this screen: say so, and go on through the world report so the later screens are still covered
        problems.push('lab region box: "Act here" cannot be tapped: ' + String(actOk).trim());
        await tap(lab, '#wBtn'); await tap(lab, '#modc .wr [data-r="' + k + '"]'); }
      await expect(lab.locator('#modc #rX')).toBeVisible();
      await look(lab, '19-lab-region-sheet');
      await shut('#rX');
      await tap(lab, '#wBtn'); await expect(lab.locator('#modc #wX')).toBeVisible(); await look(lab, '20-lab-world');
      });
      await shut('#wX');
      // a decision, answered by a tap
      await raiseDecision(ai, lab);
      await look(lab, '21-lab-decision'); await look(ai, '22-ai-deciding');
      const ch = lab.locator(SEL.labChoicesOk.css).first(); await touch(lab, ch);
      await ovGone(ai); await expect(L(lab, 'modal')).toBeHidden();
      // rings by a tap, when one is there and nothing lies over it
      const ringTap = async (page, who) => { for (const r of await ringsOf(page)) { const pt = await cellPoint(page, r.x, r.y); if (!pt.ok) { note(who + ' ring under ' + pt.over, { x: Math.round(pt.x), y: Math.round(pt.y) }); continue; }
        await settle(lab, ai); await poke(page, pt, true);
        const gone = await waitFn(page, q => { let c = 0; window.HTCore.dropB(b => { if (b.x === q.x && b.y === q.y) c++; return false; }); return c === 0; }, { x: r.x, y: r.y }, 5000).then(() => true, () => false);
        if (!gone) note(who + ' ring tap had no effect', { at: pt, ring: r, phaseOk: await page.evaluate(() => { const o = document.querySelector('#vsOv'); return !o || o.hidden; }), mod: await page.evaluate(() => window.HTCore.modalOpen) });
        note(who + ' ring tapped by touch', gone); return gone; } return null; };
      await advanceUntil(lab, ai, () => { let n = 0; window.HTCore.dropB(b => { if (b.vs && b.id) n++; return false; }); return n > 0; }, null, { max: 600 });
      await look(ai, '23-ai-ring');
      const rt = await ringTap(ai, 'AI'); if (rt !== null) expect(rt, 'a touch on a ring collects it').toBe(true);
      await labDecide(lab); await ovGone(lab).catch(() => {});
      const rl = await ringTap(lab, 'lab'); if (rl !== null) expect(rl, 'a touch on a lab ring takes it').toBe(true);
      // the end, then a rematch by taps
      await labDecide(lab);
      const { ea, el } = await runOut(ai, lab);
      expectEndsAgree(ea, el);
      await look(ai, '24-end-ai'); await look(lab, '25-end-lab');
      await tap(a, 'endRematch');
      await tap(b, 'endRematch');
      await waitLinked(a); await waitLinked(b);
      await expect(L(a, 'lobbyMyRole')).toHaveText('The lab');
      await look(b, '26-lobby-rematch-ai');
    } finally { flush(); }
    note('problems on the way', problems);
    expect(problems, 'every step of the flow could be done by a tap').toEqual([]);
  });

  /* The three checks below read the audit the flow above wrote (same run, workers=1). */
  const readAudit = () => { const f = path.join(DIR, ENGINE + '-iphone-' + orientation + '-audit.json'); if (!fs.existsSync(f)) throw new Error('run the "iphone ' + orientation + ': the whole flow" test first: ' + f + ' is missing'); return JSON.parse(fs.readFileSync(f, 'utf8')); };
  test(T + 'iphone ' + orientation + ': no input has a font size under 16 px (iOS zooms the page on focus below that)', async () => {
    const A = readAudit(), bad = [];
    for (const s of A.audits) for (const i of s.inputs) if (i.fontSize < 16) bad.push(s.screen + ': ' + i.el + ' ' + i.fontSize + 'px');
    for (const k of A.keyboard) if (k.fontSize < 16) bad.push(k.screen + ': ' + k.sel + ' ' + k.fontSize + 'px');
    note('inputs seen', [...new Set(A.audits.flatMap(s => s.inputs.map(i => i.el.split(' ')[0] + ' ' + i.fontSize + 'px')))].join(', '));
    expect(bad).toEqual([]);
  });
  test(T + 'iphone ' + orientation + ': no screen overflows sideways or hides a control off screen', async () => {
    const A = readAudit(), bad = [];
    for (const s of A.audits) { if (s.pageScrollsX) bad.push(s.screen + ': the page is ' + Math.max(s.docW, s.bodyW) + ' wide in a ' + s.vw + ' viewport'); for (const o of s.over) bad.push(s.screen + ': off the side: ' + o); for (const o of s.sideScroll) bad.push(s.screen + ': ' + o); for (const o of s.cut) bad.push(s.screen + ': below the screen, cannot be scrolled to: ' + o); for (const o of s.covered || []) bad.push(s.screen + ': covered: ' + o);
      if (s.layer === 'game' && s.mapH != null && s.mapH < 120) bad.push(s.screen + ': the map is only ' + s.mapH + ' px tall'); }
    note('map height per game screen', [...new Set(A.audits.filter(s => s.layer === 'game').map(s => s.screen + ' ' + s.mapH + 'px'))].join(', '));
    expect(bad).toEqual([]);
  });
  test(T + 'iphone ' + orientation + ': every tap target is at least 40 px in both directions', async () => {
    const A = readAudit(), bad = [];
    for (const s of A.audits) for (const t of s.small) bad.push(s.screen + ': ' + t);
    note('small targets', bad.length);
    expect([...new Set(bad)]).toEqual([]);
  });
  test(T + 'iphone ' + orientation + ': name and code fields stay reachable above an on-screen keyboard (stand-in)', async () => {
    // Not a verdict: iOS pans the visual viewport to a focused field by itself, which no Playwright engine does. The numbers are kept for someone with a real iPhone.
    test.fixme(!process.env.WK_KEYBOARD, 'needs a real iPhone (WK_KEYBOARD=1 runs the stand-in)');
    const A = readAudit(), bad = [];
    note('keyboard stand-in', A.keyboard);
    for (const k of A.keyboard) if (k.missing || (k.coveredAtRest && !k.canScrollClear)) bad.push(k.screen + ': ' + k.sel + ' sits at ' + JSON.stringify(k.at) + ' with ' + k.free + ' px free and its card cannot scroll it clear');
    expect(bad).toEqual([]);
  });
}

/* ================================================================== 7b. a browser without WebRTC (this WebKit build; also iOS Lockdown Mode) on the real transport */
test(T + 'no WebRTC: creating, joining by code and joining by link each end in a plain message and a way back', async ({ rig }) => {
  const s = await players(rig, { transport: 'peer' });
  // an engine that has WebRTC loses it here, so the same case can be checked on any engine
  for (const c of s.contexts) await c.addInitScript(() => { for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel']) { try { delete window[k]; } catch (e) {} if (window[k]) window[k] = undefined; } });
  const { a, b } = s, said = {};
  const read = (p, how) => waitFn(p, () => { const m = document.querySelector('#vsWM'); return m && m.getAttribute('role') === 'alert' ? { title: document.querySelector('#modc h2').textContent.trim(), text: m.textContent.trim(), buttons: [...document.querySelectorAll('#modc button')].filter(x => x.getClientRects().length).map(x => x.textContent.trim()) } : null; }, null, 20000)
    .then(h => h.jsonValue(), async () => { throw new Error(how + ': no message. Page shows ' + JSON.stringify(await state(p))); });
  const t0 = Date.now();
  await createRoom(a, { name: 'Ada', timeout: 20000 }).then(() => { throw new Error('a room was made without WebRTC'); }, () => {});
  said.create = await read(a, 'create'); said.createMs = Date.now() - t0; await pic(a, 'nowebrtc-create');
  await joinRoom(b, 'ABCDE', { name: 'Bob', timeout: 20000 }).then(() => { throw new Error('joined without WebRTC'); }, () => {});
  said.byCode = await read(b, 'join by code');
  await b.goto(s.baseURL + '/?room=ABCDE', { waitUntil: 'domcontentloaded' }); await loaded(b);
  await L(b, 'joinConfirm').click();
  said.byLink = await read(b, 'join by link'); await pic(b, 'nowebrtc-link');
  note('what the game says', said);
  for (const k of ['create', 'byCode', 'byLink']) { expect(said[k].title).toBe('Browser not supported'); expect(said[k].text).toMatch(/cannot open a direct link/); expect(said[k].buttons.length).toBeGreaterThan(0); }
  // the way back leads to a usable page
  await b.locator('#modc button').last().click(); await sleep(500);
  const st = await state(b); note('after the last button', { modalTitle: st.modalTitle, active: st.active, url: st.url.replace(s.baseURL, '') });
  expect(st.modalTitle).not.toBe('Browser not supported');
});

/* ================================================================== 8. the real connection (public PeerJS broker: keep these few) */
test(T + 'peer: create, join by link, play, buy and measure both ways, pause, emote, AI reload, end, rematch', async ({ rig }) => {
  await needsRtc(rig);
  test.setTimeout(420000);
  const s = await players(rig, { transport: 'peer' });
  const { a, b } = s;
  const code = await createRoom(a, { name: 'Ada', timeout: 60000 });
  await b.goto(s.baseURL + '/?room=' + code, { waitUntil: 'domcontentloaded' }); await loaded(b);
  await expect(b.locator('#modc h2')).toHaveText('Join room ' + code + '?');
  await L(b, 'joinConfirmName').fill('Bob'); await L(b, 'joinConfirm').click();
  await waitLinked(b, 60000); await waitLinked(a, 60000);
  await expect(L(a, 'lobbyTheirName')).toHaveText('Bob');
  await setRole(a, 'ai'); await ready(a); await ready(b);
  await Promise.all([waitForPlay(a), waitForPlay(b)]);
  const ai = a, lab = b;
  await bothRunning(ai, lab);
  const path0 = await icePath(a, { timeout: 10000 }); note('link', path0);
  expect(['direct', 'relayed']).toContain(path0.kind);
  const got = await buy(ai, lab); await waitAiOwned(lab, got.id);
  const meas = await labBuyCheapest(lab); expect(meas).not.toBeNull();
  await L(ai, 'hudPause').click(); await ovTitle(lab, 'Paused'); await L(ai, SEL.overlayBtn('resume')).click(); await ovGone(lab); await ovGone(ai);
  await L(lab, 'hudSay').click(); await L(lab, SEL.hudEmote(0)).click(); await expect(L(ai, 'hudBubble')).toHaveText('Bob: ' + EMO.lab);
  await L(ai, 'aiLieLow').click(); await waitFn(lab, () => window.HTCore.G.def.vsx.low === 1, null, 8000);
  // the AI reloads: a new connection through the broker
  await sleep(1300);
  await ai.reload({ waitUntil: 'domcontentloaded' }); await loaded(ai);
  await waitForPlay(ai, { timeout: 60000 }); await bothRunning(ai, lab, 60000);
  expect(await ai.evaluate(id => !!window.HTCore.G.own[id], got.id)).toBe(true);
  const { ea, el } = await runOut(ai, lab);
  note('ending', { ai: ea.end, lab: el.end }); expectEndsAgree(ea, el);
  await L(a, 'endRematch').click(); await L(b, 'endRematch').click();
  await waitLinked(a); await waitLinked(b);
  await expect(L(a, 'lobbyMyRole')).toHaveText('The lab');
  await ready(a); await ready(b);
  await Promise.all([waitForPlay(a), waitForPlay(b)]);
  await bothRunning(b, a);
  const g2 = await buy(b, a); await waitAiOwned(a, g2.id);
});

test(T + 'peer: the lab reloads mid-match over the real connection and both play on', async ({ rig }) => {
  await needsRtc(rig);
  test.setTimeout(300000);
  const { ai, lab } = await toPlay(rig, { players: { transport: 'peer' } });
  const got = await buy(ai, lab); await waitAiOwned(lab, got.id);
  await speedUp(lab, { days: 20 }); await sleep(1300);
  const d0 = await dayOf(lab);
  await lab.reload({ waitUntil: 'domcontentloaded' }); await loaded(lab);
  await waitForPlay(lab, { timeout: 60000 }); await bothRunning(ai, lab, 70000);
  expect(await dayOf(lab)).toBeGreaterThanOrEqual(d0 - 2);
  expect(await labRead(lab, 'G.own["' + got.id + '"] ? 1 : 0')).toBe(1);
  const g2 = await buy(ai, lab, { timeout: 60000 }); await waitAiOwned(lab, g2.id);
});

/* ================================================================== 9. webkit with chromium, both ways round, a few minutes of play */
for (const arr of [{ ai: 'webkit', lab: 'chromium' }, { ai: 'chromium', lab: 'webkit' }]) {
  test('mixed: peer: ' + arr.ai + ' plays the AI, ' + arr.lab + ' runs the lab, three minutes of buys and measures both ways', async ({ rig }) => {
    test.skip(ENGINE !== 'webkit', 'the mixed pair runs once, with WK_ENGINE unset');
    await needsRtc(rig);
    test.setTimeout(480000);
    const sAi = await players(rig, { browserType: arr.ai, transport: 'peer' }), sLab = await players(rig, { browserType: arr.lab, transport: 'peer' });
    const ai = sAi.a, lab = sLab.a;                    // the AI player creates the room
    const code = await createRoom(ai, { name: 'Ada', timeout: 60000 });
    await joinRoom(lab, code, { name: 'Bob', timeout: 60000 });
    await waitLinked(ai, 60000);
    await setRole(ai, 'ai'); await ready(ai); await ready(lab);
    await Promise.all([waitForPlay(ai), waitForPlay(lab)]);
    await bothRunning(ai, lab);
    note('link', { ai: await icePath(ai, { timeout: 10000 }), lab: await icePath(lab, { timeout: 10000 }) });
    const t0 = Date.now(), buys = [], measures = []; let decisions = 0, lag = 0, n = 0;
    while (Date.now() - t0 < 180000) {
      if ((await state(lab)).over) break;
      const d = await labDecide(lab); if (d) decisions++;
      const can = await ai.evaluate(() => { const H = window.HTCore, G = H.G; if (!G || G.over) return false; const c = H.U.filter(u => !G.own[u.id] && (u.q || []).every(q => G.own[q])).sort((x, y) => x.c - y.c)[0]; return !!c && G.cp >= c.c; });
      if (can && !(await ovText(ai))) { const g = await aiBuyCheapest(ai, { timeout: 8000 }).catch(e => ({ err: e.message })); if (g && g.id) { await waitAiOwned(lab, g.id); buys.push(g.id); } else if (g && g.err && !/deciding|overlay/i.test(g.err)) note('buy problem', g.err); }
      const mq = await lab.evaluate(() => { const sim = window.HTDefend.sim; return !sim.pending() && sim.MEAS.some(m => { const q = sim.quote(m.id); return q.ok && !q.own && !q.fatal && !q.force && !q.mc; }); });
      if (mq && measures.length < 12 && n % 3 === 0) { const m = await labBuyCheapest(lab, { timeout: 5000 }).catch(e => ({ err: e.message })); if (m && m.id) measures.push(m.id); }
      const [da, dl] = [await dayOf(ai), await dayOf(lab)]; if (da != null && dl != null) lag = Math.max(lag, dl - da);
      n++; await sleep(2500);
    }
    const end = { secs: Math.round((Date.now() - t0) / 1000), aiDay: await dayOf(ai), labDay: await dayOf(lab), buys, measures, decisions, maxLagDays: lag, over: (await state(lab)).over };
    note('mixed play', end);
    expect(buys.length, 'the AI bought upgrades and the lab got them').toBeGreaterThan(1);
    expect(measures.length, 'the lab funded measures').toBeGreaterThan(0);
    if (!end.over) { expect(end.labDay, 'about 72 days a minute for three minutes, less the decisions').toBeGreaterThan(90); expect(lag, 'the AI page never fell far behind').toBeLessThan(8);
      // the AI's page knows the measures that are public
      await labDecide(lab); await ovGone(ai, 40000);
      await ai.locator('#wBtn').click(); await expect(ai.locator('#vsheet .vlab')).toBeVisible();
      const total = await ai.locator('#vsheet .vlab .num').allTextContents(); expect(total.reduce((x, y) => x + (+y || 0), 0)).toBe(await lab.evaluate(() => { const D = window.HTCore.G.def; return Object.keys(D.own).filter(k => D.own[k]).length; }));
      await ai.locator('#vsheet [data-esc]').last().click();
      expect((await state(ai)).hud.net).toBe('Connected'); expect((await state(lab)).hud.net).toBe('Connected'); }
  });
}
