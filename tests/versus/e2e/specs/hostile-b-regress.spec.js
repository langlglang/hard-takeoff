'use strict';
/* hostile / job B: single-player regression in a real browser.
 *
 * The versus work edited index.html, defend/defend.js and defend/sim.js. This spec plays the same scripted single-player session
 * (real clicks on the page's own controls) on the tree of the last commit before versus (f21b471, exported with `git archive`
 * into the scratch folder and served from there by this spec) and on today's tree, with the same Math.random seed, and compares
 * the whole game object day by day.
 *
 * What the spec adds to a page, from the test side only (init script, nothing in the game is edited):
 *   - Math.random is a seeded generator while the game's own code runs (its frame, clicks, this spec's evaluate calls) and the
 *     browser's own generator inside setTimeout/setInterval callbacks and inside other modules' animation frames, so cosmetic
 *     code that runs on real time cannot shift the game's numbers.
 *   - requestAnimationFrame can be switched to a queue this spec pumps with a fixed 100 ms step, so "play at 2x for a while"
 *     means the same number of game days on both trees.
 *   - fx/cinema.js and fx/defcinema.js (the optional briefing films) are not loaded: they hold the clock for a real-time span.
 *   - window.claude.hot is emulated in the last test only (see there).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const pw = require('@playwright/test');
const { test, expect, startServer, createRoom, joinRoom, setRole, aiSetup, ready, waitForPlay, sides, speedUp, aiBuyCheapest, labBuyCheapest,
  waitForEnd, leave, state, sleep, L } = require('../lib');

const OLD_ROOT = process.env.VS_OLD_SITE || require('path').join(__dirname, '..', 'out', 'old-site')   // a copy of the site at f21b471: git worktree add tests/versus/e2e/out/old-site f21b471;
const OUT = path.join(__dirname, '..', 'out', 'hostile');
const SEED = 20261216;
const CHAN = fs.existsSync(path.join(__dirname, '..', '.browsers')) && !fs.readdirSync(path.join(__dirname, '..', '.browsers')).some(d => /^chromium_headless_shell/.test(d)) ? { channel: 'chromium' } : {};
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

let oldSrv = null, OLD = '', NEW = '';
test.beforeAll(async () => {
  if (!fs.existsSync(path.join(OLD_ROOT, 'index.html'))) throw new Error('old tree missing at ' + OLD_ROOT);
  fs.mkdirSync(OUT, { recursive: true });
  oldSrv = http.createServer((req, res) => {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
    const f = path.join(OLD_ROOT, p); if (!f.startsWith(OLD_ROOT)) { res.writeHead(403); return res.end(); }
    fs.readFile(f, (e, b) => { if (e) { res.writeHead(404); return res.end('nf'); } res.writeHead(200, { 'content-type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' }); res.end(b); });
  });
  await new Promise(r => oldSrv.listen(0, '127.0.0.1', r));
  OLD = 'http://127.0.0.1:' + oldSrv.address().port;
  NEW = (await startServer()).url;
});
test.afterAll(async () => { if (oldSrv) await new Promise(r => oldSrv.close(r)); });

/* ------------------------------------------------------------------ the init script */
function detInit(cfg) {
  if (window.__det) return;
  const nativeRand = Math.random.bind(Math);
  let s = cfg.seed >>> 0, useSeed = true, calls = 0;
  const seeded = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  Math.random = () => { if (useSeed) { calls++; return seeded(); } return nativeRand(); };
  const withNative = fn => function () { const p = useSeed; useSeed = false; try { return fn.apply(this, arguments); } finally { useSeed = p; } };
  const st = window.setTimeout.bind(window), si = window.setInterval.bind(window);
  window.setTimeout = (fn, ms, ...a) => st(typeof fn === 'function' ? withNative(fn) : fn, ms, ...a);
  window.setInterval = (fn, ms, ...a) => si(typeof fn === 'function' ? withNative(fn) : fn, ms, ...a);
  const nraf = window.requestAnimationFrame.bind(window), ncaf = window.cancelAnimationFrame.bind(window);
  let virtual = false, q = [], idc = 1e7, vt = 5000, lastDay = -1;
  const isGame = cb => /frame1\(/.test(Function.prototype.toString.call(cb));
  window.requestAnimationFrame = cb => { if (!virtual) return nraf(isGame(cb) ? cb : withNative(cb)); q.push({ id: ++idc, cb }); return idc; };
  window.cancelAnimationFrame = id => { q = q.filter(x => x.id !== id); try { ncaf(id); } catch (e) {} };
  const hash = str => { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16); };
  const D = window.__det = { trace: [], full: {}, errors: [] };
  D.G = () => (window.__HT && window.__HT.G) || null;
  D.rec = () => { const G = D.G(); if (!G || G.day === lastDay) return; lastDay = G.day; const j = JSON.stringify(G); D.trace.push([G.day, hash(j), calls]); D.full[G.day] = j; };
  D.virtual = on => { virtual = !!on; if (on) vt = performance.now() + 2000;   // always ahead of the last real frame, so the first pumped step is the capped one
    if (!on) { const cur = q; q = []; for (const x of cur) nraf(x.cb); } };
  D.reseed = n => { s = n >>> 0; calls = 0; lastDay = -1; D.trace = []; D.full = {}; };
  D.calls = () => calls;
  D.queued = () => q.length;
  D.gameQueued = () => q.some(x => isGame(x.cb));
  D.pump = (n, dt) => { for (let i = 0; i < n; i++) { vt += dt; const cur = q; q = [];
    for (const x of cur) { if (isGame(x.cb)) { try { x.cb(vt); } catch (e) { D.errors.push(String(e && e.stack || e)); } D.rec(); } else { try { withNative(x.cb)(vt); } catch (e) { D.errors.push(String(e && e.stack || e)); } } } }
    const G = D.G(); return G ? { day: G.day, over: G.over || null } : { day: -1, over: null }; };
  if (cfg.hot) {   // a stand-in for the host's window.claude.hot: the game hands it a snapshot function and reads the saved game from .data
    let data = {}; try { data = JSON.parse(sessionStorage.getItem('__hot') || '{}'); } catch (e) {}
    window.claude = { hot: { data, snapshot(f) { window.__hotSnap = f; } } };
    window.__hotSave = () => { const d = window.__hotSnap ? window.__hotSnap() : {}; sessionStorage.setItem('__hot', JSON.stringify(d)); return d && d.G ? d.G.day : null; };
  }
}

/* ------------------------------------------------------------------ a page with the init script */
async function newPage(browser, o) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(detInit, { seed: SEED, hot: !!(o && o.hot) });
  await ctx.route(/\/fx\/(cinema|defcinema)\.js(\?|$)/, r => r.abort());
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' && !/fonts\.(googleapis|gstatic)|favicon|ERR_FAILED|net::ERR/i.test(m.text() + ' ' + ((m.location() || {}).url || ''))) errors.push('console.error: ' + m.text()); });
  page.on('pageerror', e => errors.push('pageerror: ' + (e && e.stack || e)));
  return { ctx, page, errors };
}
const STEP_MS = 50;      // one pumped frame while nothing should move (drawer open, paused)
const STEP_BY_SPEED = [50, 250, 150, 80];   // ms per pumped frame at pause, 1x, 2x, 4x (3, 6, 12 days a second): never a whole day in one frame, so every day is seen
const pump = (page, n) => page.evaluate(a => window.__det.pump(a.n, a.dt), { n, dt: STEP_MS });
/* pump n frames, then say in one round trip what there is to do: a decision, rings, something to buy */
const tick = (page, n, mode) => page.evaluate(a => { const D = window.__det, H = window.HTCore, T = window.__HT, r = D.pump(a.n, a.dts[H.speed] || a.dts[0]), g = T.G;
  const out = { day: r.day, over: r.over, modal: !!H.modalOpen, rings: [], buy: null };
  if (!g || g.over) return out;
  const acc = []; for (let b; (b = H.takeB());) acc.push(b); for (const b of acc) H.bubble(b);
  const cr = document.querySelector('#cv').getBoundingClientRect(); out.rings = acc.map(b => ({ kind: b.kind, x: cr.left + b.x * H.cell, y: cr.top + b.y * H.cell }));
  if (a.mode === 'ai') { const c = T.U.filter(u => !g.own[u.id] && (u.q || []).every(q => g.own[q]) && g.cp >= u.c).sort((x, y) => x.c - y.c || (x.id < y.id ? -1 : 1))[0]; out.buy = c ? { id: c.id, t: c.t, n: c.n } : null; }
  else { const sim = window.HTDefend.sim; const c = sim.MEAS.map(m => ({ m, q: sim.quote(m.id) })).filter(x => x.q.ok && !x.q.own && !x.q.force && !x.q.fatal && !(x.q.mc > 0)).sort((x, y) => x.m.cost - y.m.cost || (x.m.id < y.m.id ? -1 : 1))[0]; out.buy = c ? { id: c.m.id, tree: c.m.tree } : null; }
  return out; }, { n, mode, dts: STEP_BY_SPEED });
const G = (page, f) => page.evaluate(f);

/* every ring on the map, without changing their order */
function ringsOf(page) {
  return page.evaluate(() => { const H = window.HTCore, a = []; for (let b; (b = H.takeB());) a.push(b); for (const b of a) H.bubble(b);
    const r = document.querySelector('#cv').getBoundingClientRect();
    return a.map(b => ({ kind: b.kind, x: r.left + b.x * H.cell, y: r.top + b.y * H.cell })); });
}
/* a tap on the map at page coordinates: the real mouse when the canvas is what is under that point, else the same pointerdown sent to the canvas */
async function tapMap(page, x, y) {
  const real = await page.evaluate(p => { const e = document.elementFromPoint(p.x, p.y); return !!e && e.id === 'cv'; }, { x, y });
  if (real) await page.mouse.click(x, y);
  else await page.evaluate(p => document.querySelector('#cv').dispatchEvent(new PointerEvent('pointerdown', { clientX: p.x, clientY: p.y, bubbles: true, pointerId: 1 })), { x, y });
  return real;
}
async function answerDecision(page, log) {
  const ok = page.locator('#modc .ch [data-c]:not([disabled])');
  if (!(await page.locator('#mod').isVisible()) || !(await ok.count())) return false;
  const t = (await ok.first().locator('b').first().textContent()) || '';
  await ok.first().click();
  log.push('decision: ' + t.trim());
  return true;
}

/* ------------------------------------------------------------------ AI mode: one scripted game */
async function aiSession(page, base, origin, o) {
  o = Object.assign({ target: 640 }, o || {});
  const log = [], did = {};
  await page.goto(base + '/', { waitUntil: 'load' });
  await page.locator('#go').waitFor({ state: 'visible', timeout: 15000 });
  await page.evaluate(() => window.__det.virtual(true)); await sleep(250);
  expect(await page.evaluate(() => window.__det.gameQueued()), 'the game frame is in the pumped queue').toBe(true);
  await page.evaluate(seed => window.__det.reseed(seed), SEED);
  await page.locator('#nm').fill('Det One');
  await page.locator('#oo [data-o="' + origin + '"]').click();
  await page.locator('#dd [data-d="norm"]').click();
  await page.locator('#go').click();
  await page.evaluate(() => window.__det.rec());
  expect(await G(page, () => window.__HT.G.origin)).toBe(origin);
  log.push('rings on the map as the game starts: ' + (await ringsOf(page)).map(b => b.kind).join(',')); const tapLog = [];
  let buys = 0, taps = 0, realTaps = 0, guard = 0;
  for (;;) {
    const r = await tick(page, 6, 'ai');
    if (r.over) break;
    if (++guard > 4000) throw new Error('AI session stuck at day ' + r.day);
    if (r.modal) { if (await answerDecision(page, log)) continue; throw new Error('a modal that is not a decision is open at day ' + r.day); }
    // rings
    for (const b of r.rings) { const c0 = await G(page, () => window.__HT.G.cp); const real = await tapMap(page, b.x, b.y); if (real) realTaps++; taps++; if (tapLog.length < 400) tapLog.push('day ' + r.day + ' ' + b.kind + ' @' + Math.round(b.x) + ',' + Math.round(b.y) + (real ? ' mouse' : ' synthetic') + ' cp ' + c0.toFixed(2) + ' -> ' + (await G(page, () => window.__HT.G.cp)).toFixed(2) + ' left ' + (await ringsOf(page)).length); }
    // the cheapest upgrade that can be trained right now, through the drawer
    const u = r.buy;
    if (u) {
      await page.locator('#upBtn').click();
      await page.locator('#dr').waitFor({ state: 'visible' });
      const d0 = (await pump(page, 12)).day;                   // the open drawer stops the clock
      expect(d0, 'no day passes while the drawer is open').toBe(r.day);
      await page.locator('#dr .tabs button[data-t="' + u.t + '"]').click();
      await page.locator('#grid [data-u="' + u.id + '"]').click();
      await page.locator('#buyB').click();
      expect(await G(page, () => Object.keys(window.__HT.G.own).length)).toBeGreaterThan(buys);
      buys++; log.push('day ' + r.day + ': trained ' + u.id);
      if (buys % 3 === 0) await page.keyboard.press('Escape'); else await page.locator('#drX').click();
      await expect(page.locator('#dr')).toBeHidden();
    }
    const once = async (k, day, f) => { if (!did[k] && r.day >= day && !(await page.locator('#mod').isVisible())) { did[k] = 1; await f(); log.push('day ' + r.day + ': ' + k); } };
    await once('2x', 40, () => page.locator('.spd [data-s="2"]').click());
    await once('4x', 120, () => page.locator('.spd [data-s="3"]').click());
    await once('pause', 200, async () => { await page.locator('.spd [data-s="0"]').click(); const d = (await pump(page, 15)).day; expect(d, 'paused: no day passes').toBe(r.day);
      expect(await page.locator('.spd [data-s="0"]').getAttribute('aria-pressed')).toBe('true'); await page.locator('.spd [data-s="1"]').click(); const d2 = (await pump(page, 15)).day; expect(d2).toBeGreaterThan(d); });
    await once('world', 260, async () => { await page.locator('#wBtn').click(); await expect(page.locator('#modc h2')).toHaveText('World report');
      expect(await page.locator('#modc .wr > div').count()).toBe(await G(page, () => window.__HT.REG.length));
      const d = (await pump(page, 10)).day; expect(d, 'world report: no day passes').toBe(r.day); await page.locator('#wX').click(); await expect(page.locator('#mod')).toBeHidden(); });
    await once('hold', 280, async () => { const h = page.locator('#hold'); if (await h.isVisible()) { await h.click(); await h.click(); } });
    await once('space', 300, async () => { await page.locator('#cv').focus().catch(() => {}); await page.evaluate(() => document.activeElement && document.activeElement.blur()); await page.keyboard.press(' '); const d = (await pump(page, 10)).day; expect(d).toBe(r.day); await page.keyboard.press(' '); });
    await once('4x again', 320, () => page.keyboard.press('4'));
    if (r.day >= o.target) break;
  }
  // on to an ending with __HT.step, decisions answered by a click as they come up
  let n = 0;
  for (;;) {
    const r = await page.evaluate(() => { const H = window.__HT, C = window.HTCore; let i = 0; for (; i < 60 && H.G && !H.G.over && !C.modalOpen; i++) { H.step(); window.__det.rec(); } return { day: H.G.day, over: H.G.over || null, modal: C.modalOpen }; });
    if (r.over) break;
    if (r.modal && !(await answerDecision(page, log))) throw new Error('a modal that is not a decision is open at day ' + r.day + ': ' + (await page.locator('#modc').innerText()).slice(0, 200));
    if (++n > 400) throw new Error('no ending by day ' + r.day);
  }
  await page.locator('#mod').waitFor({ state: 'visible', timeout: 10000 });
  await pump(page, 3);
  const end = await page.evaluate(() => ({ over: window.__HT.G.over, day: window.__HT.G.day, title: (document.querySelector('#modc h2,#modc h1') || {}).textContent || '', text: document.querySelector('#modc').innerText.replace(/\s+/g, ' ').trim() }));
  const trace = await page.evaluate(() => window.__det.trace);
  return { trace, end, log, buys, taps, realTaps, tapLog, errs: await page.evaluate(() => window.__det.errors) };
}

/* ------------------------------------------------------------------ Oversight: one scripted game */
async function defSession(page, base, o) {
  o = Object.assign({ target: 640 }, o || {});
  const log = [], did = {};
  await page.goto(base + '/', { waitUntil: 'load' });
  await page.locator('#go').waitFor({ state: 'visible', timeout: 15000 });
  await page.evaluate(() => window.__det.virtual(true)); await sleep(250);
  await page.evaluate(seed => window.__det.reseed(seed), SEED);
  await page.locator('#mm [data-m="def"]').click();
  await page.locator('#dgo').waitFor({ state: 'visible' });
  await page.locator('#dd [data-d="norm"]').click();
  await page.locator('#dgo').click();
  await page.evaluate(() => window.__det.rec());
  expect(await G(page, () => document.body.classList.contains('def') && !!window.HTDefend.active)).toBe(true);
  let buys = 0, acts = 0, taps = 0, guard = 0, decisions = 0;
  const stepTo = async () => {
    for (;;) {
      const r = await tick(page, 6, 'def');
      if (r.over) return r;
      if (++guard > 5000) throw new Error('Oversight session stuck at day ' + r.day);
      if (r.modal) { if (await answerDecision(page, log)) { decisions++; continue; } throw new Error('unexpected sheet at day ' + r.day + ': ' + (await page.locator('#modc').innerText()).slice(0, 200)); }
      for (const b of r.rings) { await tapMap(page, b.x, b.y); taps++; }
      if (r.rings.length && await page.locator('#mod').isVisible()) { if (await answerDecision(page, log)) { decisions++; continue; }          // a red ring may open a sheet
        const x = page.locator('#modc #rX, #modc #wX, #modc #fX'); if (await x.count()) await x.first().click(); }
      // the cheapest measure the rules allow without forcing it
      const m = r.buy;
      if (m && buys < 40) {
        await page.locator('#upBtn').click(); await page.locator('#dr').waitFor({ state: 'visible' });
        expect((await pump(page, 12)).day, 'no day passes while the drawer is open').toBe(r.day);
        await page.locator('#dr .tabs button[data-t="' + m.tree + '"]').click();
        await page.locator('#grid [data-u="' + m.id + '"]').click();
        await page.locator('#buyB').click();
        expect(await G(page, () => { const g = window.__HT.G; return Object.keys(g.def.own).filter(k => g.def.own[k]).length; })).toBeGreaterThan(buys);
        buys++; log.push('day ' + r.day + ': funded ' + m.id);
        await page.locator('#drX').click(); await expect(page.locator('#dr')).toBeHidden();
      }
      const once = async (k, day, f) => { if (!did[k] && r.day >= day && !(await page.locator('#mod').isVisible())) { did[k] = 1; await f(); log.push('day ' + r.day + ': ' + k); } };
      // a regional action: tap the region on the map, "Act here", the first action that is allowed
      const region = async k => { const p = await page.evaluate(k => { const H = window.HTCore, d = H.RD[k][Math.floor(H.RD[k].length / 2)], r = document.querySelector('#cv').getBoundingClientRect(); return { x: r.left + (d.c + .5) * H.cell, y: r.top + (d.r + .5) * H.cell }; }, k);
        await tapMap(page, p.x, p.y);
        const sel = await G(page, () => window.HTCore.sel); if (sel < 0) { log.push('region ' + k + ': tap did not select'); return; }
        const act = page.locator('#iAct'); if (!(await act.isVisible())) { log.push('region ' + sel + ': no Act here'); return; }
        await act.click(); await page.locator('#rX').waitFor({ state: 'visible' });
        const ok = page.locator('#modc [data-a]:not([disabled]):not(.force)');
        if (await ok.count()) { const id = await ok.first().getAttribute('data-a'); await ok.first().click(); acts++; log.push('region ' + sel + ': action ' + id); }
        else log.push('region ' + sel + ': nothing allowed');
        if (await page.locator('#rX').isVisible()) await page.locator('#rX').click();
        await expect(page.locator('#mod')).toBeHidden(); };
      await once('2x', 30, () => page.locator('.spd [data-s="2"]').click());
      await once('act0', 90, () => region(0));
      await once('4x', 120, () => page.locator('.spd [data-s="3"]').click());
      await once('act1', 180, () => region(1));
      await once('pause', 220, async () => { await page.locator('.spd [data-s="0"]').click(); expect((await pump(page, 15)).day).toBe(r.day); await page.locator('.spd [data-s="3"]').click(); });
      await once('world', 260, async () => { await page.locator('#wBtn').click(); await page.locator('#wX').waitFor({ state: 'visible' }); expect((await pump(page, 8)).day).toBe(r.day); await page.keyboard.press('Escape'); await expect(page.locator('#mod')).toBeHidden(); });
      await once('act2', 330, () => region(2));
      await once('act3', 420, () => region(3));
      if (r.day >= o.target) return r;
    }
  };
  await stepTo();
  let n = 0;
  for (;;) {
    const r = await page.evaluate(() => { const H = window.__HT, C = window.HTCore, sim = window.HTDefend.sim; let i = 0; for (; i < 60 && H.G && !H.G.over && !C.modalOpen && !sim.pending(); i++) { sim.step(); window.__det.rec(); } return { day: H.G.day, over: H.G.over || null, modal: C.modalOpen, pend: !!sim.pending() }; });
    if (r.over) break;
    if (r.modal || r.pend) { await pump(page, 1); if (await answerDecision(page, log)) decisions++; else if (r.modal) throw new Error('a sheet that is not a decision is open at day ' + r.day); }
    if (++n > 600) throw new Error('no ending by day ' + r.day);
  }
  await sleep(100);
  await page.locator('#mod').waitFor({ state: 'visible', timeout: 10000 });
  const end = await page.evaluate(() => ({ over: window.__HT.G.over, day: window.__HT.G.day, title: (document.querySelector('#modc h2,#modc h1') || {}).textContent || '', text: document.querySelector('#modc').innerText.replace(/\s+/g, ' ').trim() }));
  const trace = await page.evaluate(() => window.__det.trace);
  return { trace, end, log, buys, acts, taps, decisions, errs: await page.evaluate(() => window.__det.errors) };
}

/* ------------------------------------------------------------------ comparing two runs */
function diffPath(a, b, p, out) {
  if (out.length >= 12) return;
  if (a === b) return;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') { out.push(p + ': old ' + JSON.stringify(a) + ' new ' + JSON.stringify(b)); return; }
  const ks = new Set(Object.keys(a).concat(Object.keys(b)));
  for (const k of ks) { if (!(k in a)) out.push(p + '.' + k + ': only in new = ' + JSON.stringify(b[k]).slice(0, 120)); else if (!(k in b)) out.push(p + '.' + k + ': only in old = ' + JSON.stringify(a[k]).slice(0, 120)); else diffPath(a[k], b[k], p + '.' + k, out); }
}
async function compare(label, oldR, newR, oldPage, newPage, minDays) {
  const n = Math.min(oldR.trace.length, newR.trace.length);
  let bad = -1;
  for (let i = 0; i < n; i++) if (oldR.trace[i][0] !== newR.trace[i][0] || oldR.trace[i][1] !== newR.trace[i][1]) { bad = i; break; }
  const sum = { label, daysOld: oldR.trace.length, daysNew: newR.trace.length, lastDayOld: oldR.end.day, lastDayNew: newR.end.day, endOld: oldR.end.over, endNew: newR.end.over, firstMismatch: bad < 0 ? null : oldR.trace[bad][0] + ' / ' + newR.trace[bad][0],
    rngCallsOld: oldR.trace.length ? oldR.trace[oldR.trace.length - 1][2] : 0, rngCallsNew: newR.trace.length ? newR.trace[newR.trace.length - 1][2] : 0, actionsOld: oldR.log.length, actionsNew: newR.log.length };
  let detail = [];
  if (bad >= 0) {
    const d0 = oldR.trace[bad][0], d1 = newR.trace[bad][0];
    const a = JSON.parse(await oldPage.evaluate(d => window.__det.full[d], d0)), b = JSON.parse(await newPage.evaluate(d => window.__det.full[d], d1));
    diffPath(a, b, 'G', detail);
  }
  fs.writeFileSync(path.join(OUT, 'regress-' + label + '.json'), JSON.stringify({ sum, detail, oldEnd: oldR.end, newEnd: newR.end, oldLog: oldR.log, newLog: newR.log }, null, 1));
  console.log('  ' + JSON.stringify(sum));
  expect(detail, label + ': first day that differs, field by field').toEqual([]);
  expect(bad, label + ': index of the first differing day').toBe(-1);
  expect(newR.trace.length, label + ': same number of days recorded').toBe(oldR.trace.length);
  if (oldR.end.day >= minDays) expect(n, label + ': days compared').toBeGreaterThanOrEqual(minDays);
  else { expect(n, label + ': every day up to the ending was compared').toBe(oldR.end.day + 1); console.log('  NOTE ' + label + ': the game ended on day ' + oldR.end.day + ', so ' + n + ' days were compared, not ' + minDays); }
  expect(newR.log, label + ': same actions taken').toEqual(oldR.log);
  expect(newR.end.over).toBe(oldR.end.over);
  expect(newR.end.day).toBe(oldR.end.day);
  expect(newR.end.title).toBe(oldR.end.title);
  return sum;
}

const baseline = {};   // label -> the old tree's run, kept for the "after a versus match" test

for (const origin of ['sv', 'bj', 'ldn', 'os']) {
  test('B1 chromium: AI mode, origin ' + origin + ', old tree vs new tree, same seed, day by day to an ending', async () => {
    test.setTimeout(600000);
    const browser = await launch();
    try {
      const A = await newPage(browser), B = await newPage(browser);
      const oldR = await aiSession(A.page, OLD, origin);
      const newR = await aiSession(B.page, NEW, origin);
      baseline['ai-' + origin] = oldR;
      expect(oldR.buys, 'upgrades were bought').toBeGreaterThan(5);
      expect(oldR.taps, 'rings were collected').toBeGreaterThan(3);
      console.log('  origin ' + origin + ': ' + oldR.buys + ' upgrades, ' + oldR.taps + ' rings (' + oldR.realTaps + ' by real mouse), decisions ' + oldR.log.filter(x => /^decision/.test(x)).length + ', ended ' + oldR.end.over + ' on day ' + oldR.end.day + ' "' + oldR.end.title + '"');
      await compare('ai-' + origin, oldR, newR, A.page, B.page, 600);
      expect(oldR.errs.concat(newR.errs), 'exceptions inside pumped frames').toEqual([]);
      expect(A.errors, 'old tree console').toEqual([]); expect(B.errors, 'new tree console').toEqual([]);
    } finally { await browser.close(); }
  });
}

test('B2 chromium: Oversight, old tree vs new tree, same seed, day by day to an ending', async () => {
  test.setTimeout(600000);
  const browser = await launch();
  try {
    const A = await newPage(browser), B = await newPage(browser);
    const oldR = await defSession(A.page, OLD);
    const newR = await defSession(B.page, NEW);
    baseline.def = oldR;
    console.log('  Oversight: ' + oldR.buys + ' measures, ' + oldR.acts + ' regional actions, ' + oldR.decisions + ' decisions, ' + oldR.taps + ' rings, ended ' + oldR.end.over + ' on day ' + oldR.end.day + ' "' + oldR.end.title + '"');
    expect(oldR.buys, 'measures were funded').toBeGreaterThan(3);
    expect(oldR.acts, 'regional actions were taken').toBeGreaterThan(0);
    expect(oldR.decisions, 'a decision was answered').toBeGreaterThan(0);
    await compare('oversight', oldR, newR, A.page, B.page, 600);
    expect(oldR.errs.concat(newR.errs)).toEqual([]);
    expect(A.errors, 'old tree console').toEqual([]); expect(B.errors, 'new tree console').toEqual([]);
  } finally { await browser.close(); }
});

/* One whole versus match on this page (it plays one side, a second page the other), then the same single-player sessions on the SAME page
 * without a reload: they must still match the old tree's runs. */
async function versusThenSingle(rig, side) {
  const s = await rig.twoPlayers(Object.assign({ browserType: 'chromium', transport: 'local', ignoreErrors: [/\/fx\/(cinema|defcinema)\.js/] }, CHAN));
  for (const ctx of s.contexts) { await ctx.addInitScript(detInit, { seed: SEED }); await ctx.route(/\/fx\/(cinema|defcinema)\.js(\?|$)/, r => r.abort()); }
  const me = s.a, other = s.b;
  const code = await createRoom(me, { name: 'Solo' });
  await joinRoom(other, code, { name: 'Guest' });
  await setRole(me, side);
  const { ai, lab } = await sides(me, other);
  await aiSetup(ai, { name: 'Vs-1', origin: 'bj' });
  await ready(me); await ready(other);
  await waitForPlay(me); await waitForPlay(other);
  const b = await aiBuyCheapest(ai); expect(b).not.toBeNull();
  await labBuyCheapest(lab).catch(() => null);
  const r = await speedUp(lab, { untilOver: true, maxDays: 3000 });
  expect(r.over, 'the versus match reached an end').toBeTruthy();
  const [ea, eb] = await Promise.all([waitForEnd(me), waitForEnd(other)]);
  expect(ea.end.result).toMatch(/won|lost|draw/); expect(eb.end.result).toMatch(/won|lost|draw/);
  await leave(me);
  await L(me, 'menuVersus').waitFor({ state: 'visible', timeout: 10000 });
  const st = await state(me);
  expect(st.active).toBe(false); expect(st.vs).toBe(null); expect(st.body).not.toContain('vs'); expect(st.body).not.toContain('vsg'); expect(st.body).not.toContain('vsai');
  await other.close();
  return { s, me, versusEnd: ea.end };
}
async function replayOnSamePage(page, kind, origin) {
  // same steps as aiSession / defSession, but the page is not reloaded: the menu is already up after leaving versus
  const orig = page.goto.bind(page);
  page.goto = async () => { if (await page.locator('#dgo').isVisible()) await page.locator('#mm [data-m="ai"]').click(); return null; };
  try { return kind === 'def' ? await defSession(page, '') : await aiSession(page, '', origin); } finally { page.goto = orig; }
}
for (const side of ['ai', 'lab']) {
  test('B3 chromium local: after a versus match as the ' + side + ' and leaving, AI mode and Oversight on the same page still match the old tree', async ({ rig }) => {
    test.setTimeout(900000);
    const browser = await launch();
    try {
      // the old tree's runs (made here if the earlier tests did not run in this process)
      const A = await newPage(browser);
      /* The first purchase on a page builds the noise buffer for the sounds (24,000 Math.random calls, once per page), so the first game on a
         page and any later one draw different numbers, on the old tree too. A game after a versus match is a later game, so it is compared with
         the old tree's later games on one page: AI mode (thrown away), AI mode, Oversight. */
      const backToMenu = async p => { await p.evaluate(() => window.__det.virtual(false)); await p.locator('#modc button', { hasText: /again|menu|new/i }).first().click(); await p.locator('#go, #dgo').first().waitFor({ state: 'visible', timeout: 10000 }); };
      if (!baseline.later) { await aiSession(A.page, OLD, 'bj'); await backToMenu(A.page); const ai = await replayOnSamePage(A.page, 'ai', 'bj'); const full = await A.page.evaluate(() => window.__det.full);
        await backToMenu(A.page); const def = await replayOnSamePage(A.page, 'def'); baseline.later = { ai, def, full, fullDef: await A.page.evaluate(() => window.__det.full) }; }
      const oldAi = baseline.later.ai, oldDef = baseline.later.def;
      const { s, me, versusEnd } = await versusThenSingle(rig, side);
      console.log('  versus match as ' + side + ' ended: ' + versusEnd.title + ' / ' + versusEnd.how);
      const newAi = await replayOnSamePage(me, 'ai', 'bj');
      // compare by trace only (the old page may be gone): hashes of every day
      const cmp = (label, o, n) => { let bad = -1; const k = Math.min(o.trace.length, n.trace.length); for (let i = 0; i < k; i++) if (o.trace[i][0] !== n.trace[i][0] || o.trace[i][1] !== n.trace[i][1]) { bad = i; break; }
        console.log('  ' + label + ': days old ' + o.trace.length + ' new ' + n.trace.length + ', first mismatch index ' + bad + (bad >= 0 ? ' (day ' + o.trace[bad][0] + '/' + n.trace[bad][0] + ')' : '') + ', end ' + o.end.over + '/' + n.end.over);
        return { bad, k }; };
      const c1 = cmp('AI mode after versus (' + side + ')', oldAi, newAi);
      let d1 = [];
      if (c1.bad >= 0) { const near = l => (l.tapLog || []).filter(t => { const d = +t.split(' ')[1]; return d <= oldAi.trace[c1.bad][0] + 1; }).slice(-6); console.log('  old taps: ' + JSON.stringify(near(oldAi)) + '\n  new taps: ' + JSON.stringify(near(newAi)) + '\n  old log: ' + JSON.stringify(oldAi.log.slice(0, 6)) + '\n  new log: ' + JSON.stringify(newAi.log.slice(0, 6))); }
      if (c1.bad >= 0) { const a = JSON.parse(baseline.later.full[oldAi.trace[c1.bad][0]]), b = JSON.parse(await me.evaluate(d => window.__det.full[d], newAi.trace[c1.bad][0])); diffPath(a, b, 'G', d1); }
      expect(d1).toEqual([]); expect(c1.bad).toBe(-1); expect(newAi.trace.length).toBe(oldAi.trace.length); expect(c1.k).toBeGreaterThanOrEqual(600);
      expect(newAi.end.over).toBe(oldAi.end.over); expect(newAi.end.title).toBe(oldAi.end.title); expect(newAi.log).toEqual(oldAi.log);
      // back to the menu from the end screen, then Oversight on the same page
      await me.evaluate(() => window.__det.virtual(false));
      const again = me.locator('#modc button', { hasText: /again|menu|new/i }).first();
      await again.click(); await me.locator('#go, #dgo').first().waitFor({ state: 'visible', timeout: 10000 });
      const newDef = await replayOnSamePage(me, 'def');
      const c2 = cmp('Oversight after versus (' + side + ')', oldDef, newDef);
      const d2 = []; if (c2.bad >= 0) diffPath(JSON.parse(baseline.later.fullDef[oldDef.trace[c2.bad][0]]), JSON.parse(await me.evaluate(d => window.__det.full[d], newDef.trace[c2.bad][0])), 'G', d2);
      expect(d2).toEqual([]); expect(c2.bad).toBe(-1); expect(newDef.trace.length).toBe(oldDef.trace.length); expect(c2.k).toBeGreaterThanOrEqual(600);
      expect(newDef.end.over).toBe(oldDef.end.over); expect(newDef.end.title).toBe(oldDef.end.title); expect(newDef.log).toEqual(oldDef.log);
      expect(newAi.errs.concat(newDef.errs)).toEqual([]);
      s.assertClean();
    } finally { await browser.close(); }
  });
}

/* A single-player game in progress, the versus entry screen, and a ?room= link.
 * In a plain browser the game keeps no save of its own: a game in progress only outlives a page load where the host gives the page
 * window.claude.hot (index.html: snapshot() / data). This test stands in for that host with sessionStorage, so the page's own boot path runs. */
test('B4 chromium: a single-player game in progress survives a ?room= link (good code, bad code) and the versus entry screen', async () => {
  test.setTimeout(240000);
  const browser = await launch();
  try {
    for (const mode of ['ai', 'def']) {
      const { page, errors } = await newPage(browser, { hot: true });
      await page.goto(NEW + '/?vsnet=local', { waitUntil: 'load' });
      await page.locator('#go').waitFor({ state: 'visible' });
      if (mode === 'ai') { await page.locator('#nm').fill('Keeper'); await page.locator('#go').click(); }
      else { await page.locator('#mm [data-m="def"]').click(); await page.locator('#dgo').click(); }
      await page.waitForFunction(() => window.__HT.G && window.__HT.G.day >= 12, null, { polling: 100, timeout: 30000 });
      await page.locator('.spd [data-s="0"]').click();
      /* the game that comes back goes on running, so it is read in the same tick as the click that brings it back, before a day can pass */
      const snapSrc = () => { const g = window.__HT.G; return g ? JSON.stringify({ day: g.day, name: g.name, cp: Math.round(g.cp * 100), own: g.own, A: g.A, C: g.C, mode: g.mode || null, def: g.def ? Object.keys(g.def.own || {}).length : null }) : null; };
      const snap = () => page.evaluate(snapSrc);
      const backAndSnap = () => page.evaluate(f => { document.querySelector('#vsBack').click(); return (0, eval)('(' + f + ')')(); }, snapSrc.toString());
      let before = await snap(); expect(before).not.toBeNull();
      let day0 = JSON.parse(before).day;

      // 1. a link with a good room code: the page asks "Join room?", the game waits, "Not now" brings it back
      expect(await page.evaluate(() => window.__hotSave())).toBe(day0);
      await page.goto(NEW + '/?vsnet=local&room=ABCDE', { waitUntil: 'load' });
      await page.locator('#vsJoinC').waitFor({ state: 'visible', timeout: 10000 });
      await expect(page.locator('#modc h2')).toHaveText('Join room ABCDE?');
      expect(await page.evaluate(() => window.__hotSnap().G && window.__hotSnap().G.day), 'the waiting game is still what the host would save').toBe(day0);
      expect(await backAndSnap(), mode + ': same game after "Not now" on a room link').toBe(before);
      await expect(page.locator('#mod')).toBeHidden({ timeout: 5000 });
      expect(new URL(page.url()).searchParams.has('room')).toBe(false);
      expect(await page.evaluate(() => document.body.classList.contains('def'))).toBe(mode === 'def');

      // 2. the same link, this time joining a room that does not exist, then backing out through the entry screen
      await page.locator('.spd [data-s="0"]').click(); before = await snap(); day0 = JSON.parse(before).day;
      expect(await page.evaluate(() => window.__hotSave())).toBe(day0);
      await page.goto(NEW + '/?vsnet=local&room=ABCDE', { waitUntil: 'load' });
      await page.locator('#vsJoinC').click();
      await expect(page.locator('#modc h2')).toHaveText('Room not found', { timeout: 10000 });
      await page.locator('#vsBack').click();                                   // -> entry screen with the code filled in
      await page.locator('#vsCreate').waitFor({ state: 'visible' });
      expect(await page.evaluate(() => window.__hotSnap().G && window.__hotSnap().G.day), 'still held while the entry screen is up').toBe(day0);
      expect(await backAndSnap(), mode + ': same game after a failed join and the entry screen').toBe(before);      // -> out of versus
      await expect(page.locator('#mod')).toBeHidden({ timeout: 5000 });

      // 3. a link with a bad room code never costs the game: it starts at once, with a note
      await page.locator('.spd [data-s="0"]').click(); before = await snap(); day0 = JSON.parse(before).day;
      expect(await page.evaluate(() => window.__hotSave())).toBe(day0);
      await page.goto(NEW + '/?vsnet=local&room=' + encodeURIComponent('<img src=x onerror=alert(1)>'), { waitUntil: 'load' });
      await expect(page.locator('#toast')).toContainText('bad room code', { timeout: 5000 });
      await expect(page.locator('#mod')).toBeHidden();
      await page.locator('.spd [data-s="0"]').click();
      const after3 = JSON.parse(await snap()); expect(after3.name).toBe(JSON.parse(before).name); expect(after3.day).toBeGreaterThanOrEqual(day0); expect(after3.day).toBeLessThan(day0 + 30);
      expect(await page.locator('img[src="x"]').count()).toBe(0);

      // 4. it goes on playing
      await page.locator('.spd [data-s="3"]').click();
      await page.waitForFunction(d => window.__HT.G.day > d + 5, after3.day, { polling: 100, timeout: 20000 });
      expect(errors, mode + ' console').toEqual([]);
      await page.context().close();
    }
  } finally { await browser.close(); }
});

/* The headless shell may not be installed next to the rig; the full Chromium (channel 'chromium', new headless) is. */
async function launch() {
  const args = ['--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows'];
  try { return await pw.chromium.launch({ headless: true, args }); }
  catch (e) { return await pw.chromium.launch({ headless: true, channel: 'chromium', args }); }
}
