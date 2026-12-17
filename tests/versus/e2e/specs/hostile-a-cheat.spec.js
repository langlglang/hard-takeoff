'use strict';
/* hostile / job A: a cheating or malicious player in a real browser (chromium, same-browser transport).
 *
 * The page exposes nothing of the live link or match (versus/lobby.js keeps both in a closure), so the hostile page misbehaves at the
 * transport: an init script wraps window.BroadcastChannel (the '?vsnet=local' transport) and can inject, drop, rewrite and record frames.
 * A frame on that channel is { t:'d', lid, from, d:<frame> } with <frame> = { k:'m', t:<type>, d:<data> } for a match message (versus/net.js).
 * The honest page gets the same wrapper, used only to count what it was sent. Nothing in the game is edited.
 */
const fs = require('fs');
const path = require('path');
const { test, expect, L, SEL, createRoom, joinRoom, setRole, aiSetup, ready, waitForPlay, sides, state, speedUp, waitForEnd, reloadInGame,
  aiBuyCheapest, labBuyCheapest, labDecide, leave, sleep, waitFn } = require('../lib');
/* lib.js keeps its drawer helpers to itself, so the same two steps are done here */
const openDrawer = async page => { if (await L(page, 'drawer').isVisible()) return; await page.bringToFront(); await L(page, 'drawerOpen').click(); await L(page, 'drawer').waitFor({ state: 'visible', timeout: 5000 }); };
const closeDrawer = async page => { if (!(await L(page, 'drawer').isVisible())) return; await L(page, 'drawerClose').click().catch(() => {}); await L(page, 'drawer').waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {}); };

const OUT = path.join(__dirname, '..', 'out', 'hostile');
fs.mkdirSync(OUT, { recursive: true });
const BR = path.join(__dirname, '..', '.browsers');
const CHAN = fs.existsSync(BR) && !fs.readdirSync(BR).some(d => /^chromium_headless_shell/.test(d)) ? { channel: 'chromium' } : {};
const findings = [];
const note = (k, v) => { findings.push({ case: k, note: v }); console.log('  [' + k + '] ' + (typeof v === 'string' ? v : JSON.stringify(v))); };
test.afterAll(() => { try { fs.writeFileSync(path.join(OUT, 'cheat-notes-' + process.pid + '.json'), JSON.stringify(findings, null, 1)); } catch (e) {} });

/* ------------------------------------------------------------------ the BroadcastChannel wrapper */
function bcInit() {
  if (window.__bc || typeof window.BroadcastChannel !== 'function') return;
  const O = window.BroadcastChannel, desc = Object.getOwnPropertyDescriptor(O.prototype, 'onmessage'), post = O.prototype.postMessage;
  const T = window.__bc = { Native: O, chan: null, lid: null, me: null, mute: null, deaf: null, rewrite: null, rxN: {}, txN: {}, msgs: [], keep: false, asm: null, rxFrames: 0, txFrames: 0 };
  const key = f => f && typeof f === 'object' ? (f.k === 'm' ? 'm:' + f.t : String(f.k)) : typeof f;
  const take = f => {     // rebuild chunked messages the way net.js does, so whole messages can be read back
    T.rxFrames++; T.rxN[key(f)] = (T.rxN[key(f)] || 0) + 1;
    let g = null;
    if (f && f.k === 'm') g = f;
    else if (f && f.k === 'c') { if (f.x === 0) T.asm = { n: f.n, parts: [] }; if (T.asm) { T.asm.parts.push(f.s); if (T.asm.parts.length >= T.asm.n) { try { g = JSON.parse(T.asm.parts.join('')); } catch (e) {} T.asm = null; } } }
    if (g && g.k === 'm') { T.rxN['msg:' + g.t] = (T.rxN['msg:' + g.t] || 0) + 1; if (T.keep && T.msgs.length < 60000) T.msgs.push({ at: Date.now(), t: g.t, d: g.d }); }
  };
  class W extends O {
    constructor(n) { super(n); T.chan = this; }
    postMessage(m) {
      if (m && m.t === 'd') { T.lid = m.lid; T.me = m.from; T.chan = this; T.txFrames++; T.txN[key(m.d)] = (T.txN[key(m.d)] || 0) + 1;
        if (T.mute && T.mute(m.d)) return;
        if (T.rewrite) { const r = T.rewrite(m.d); if (r === null) return; if (r !== undefined) m = Object.assign({}, m, { d: r }); } }
      return post.call(this, m);
    }
    set onmessage(fn) { desc.set.call(this, typeof fn === 'function' ? ev => { const m = ev && ev.data; if (m && m.t === 'd') { take(m.d); if (T.deaf && T.deaf(m.d)) return; } return fn.call(this, ev); } : fn); }
    get onmessage() { return desc.get.call(this); }
  }
  window.BroadcastChannel = W;
  T.raw = f => post.call(T.chan, { t: 'd', lid: T.lid, from: T.me, d: f });
  T.msg = (t, d) => T.raw({ k: 'm', t, d });
  // the longest gap between two 10 ms timer ticks: how long this page's main thread was held
  T.lag = { max: 0, last: performance.now() };
  setInterval(() => { const n = performance.now(), g = n - T.lag.last - 10; if (g > T.lag.max) T.lag.max = g; T.lag.last = n; }, 10);
  T.lagReset = () => { T.lag.max = 0; T.lag.last = performance.now(); };
}

/* ------------------------------------------------------------------ helpers */
/* A room with a hostile and an honest page. o.hostile: 'ai' | 'lab' (the hostile player's role). o.hostileCreates: the hostile page made the room.
 * o.lobby: stop in the lobby (nobody ready). Returns { s, ai, lab, hostile, victim, code }. */
async function setup(rig, o) {
  o = Object.assign({ hostile: 'ai', hostileCreates: false, lobby: false, names: ['Mallory', 'Victor'] }, o || {});
  const s = await rig.twoPlayers(Object.assign({ browserType: 'chromium', transport: 'local', ignoreErrors: o.ignore || [] }, CHAN));
  await s.contexts[0].addInitScript(bcInit);
  const creator = s.a, joiner = s.b;
  const hostile = o.hostileCreates ? creator : joiner, victim = o.hostileCreates ? joiner : creator;
  const code = await createRoom(creator, { name: o.hostileCreates ? o.names[0] : o.names[1] });
  await joinRoom(joiner, code, { name: o.hostileCreates ? o.names[1] : o.names[0] });
  const creatorRole = o.hostileCreates ? o.hostile : (o.hostile === 'ai' ? 'lab' : 'ai');
  await setRole(creator, creatorRole);
  const { ai, lab } = await sides(creator, joiner);
  expect(o.hostile === 'ai' ? ai : lab).toBe(hostile);
  if (o.lobby) return { s, ai, lab, hostile, victim, code };
  await aiSetup(ai, { name: 'Mdl-7', origin: o.origin || 'sv' });
  if (o.pace) { await L(creator, SEL.pace(o.pace)).click(); }
  await ready(creator); await ready(joiner);
  await Promise.all([waitForPlay(ai, { clear: true }), waitForPlay(lab, { clear: true })]);
  return { s, ai, lab, hostile, victim, code };
}
const inj = (page, t, d) => page.evaluate(a => window.__bc.msg(a.t, a.d), { t, d });
const raw = (page, f) => page.evaluate(f => window.__bc.raw(f), f);
const counts = page => page.evaluate(() => ({ rx: Object.assign({}, window.__bc.rxN), tx: Object.assign({}, window.__bc.txN), rxFrames: window.__bc.rxFrames, txFrames: window.__bc.txFrames, lag: Math.round(window.__bc.lag.max) }));
const labDay = lab => lab.evaluate(() => window.HTCore.G.day);
const labG = (lab, f, a) => lab.evaluate(f, a);
/* what the lab's rules hold about the AI */
const aiFacts = lab => lab.evaluate(() => { const g = window.HTCore.G; if (!g || !g.def) return { gone: true, own: [], over: 'gone', low: null }; const D = g.def; return { day: g.day, over: g.over || null, aicp: D.aicp, own: Object.keys(g.own).filter(k => g.own[k]), cp: g.cp, pauses: null, fin: D.fin ? D.fin.m : null, copies: D.cp.slice(), low: D.vsx.low, pushK: D.vsx.pushK, rings: Object.keys(D.vsx.rings).length, taps: D.vsx.taps, bot: !!D.bot }; });
/* wait until the game day on the lab has moved on by n */
async function daysPass(lab, n, timeout) { const d0 = await labDay(lab); await waitFn(lab, a => window.HTCore.G && window.HTCore.G.day >= a, d0 + n, timeout || 20000); return labDay(lab); }
/* the DOM audit of the victim's page */
const audit = page => page.evaluate(() => {
  const q = s => document.querySelectorAll(s).length; let on = 0; const onEls = [];
  for (const e of document.querySelectorAll('*')) for (const a of e.attributes) if (/^on/i.test(a.name)) { on++; if (onEls.length < 8) onEls.push(e.tagName + '#' + e.id + '[' + a.name + ']'); }
  const lt = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) if (/<(img|svg|script|iframe|b )/i.test(n.nodeValue)) { const p = n.parentElement; if (/^(SCRIPT|STYLE)$/.test(p.tagName)) continue; lt.push((p.id ? '#' + p.id : p.className ? '.' + String(p.className).split(' ')[0] : p.tagName) + (p.closest('#modc') ? '@modal' : p.closest('#dr') ? '@drawer' : p.closest('#vsOv') ? '@overlay' : '')); }
  return { script: q('script'), img: q('img'), iframe: q('iframe'), svg: q('svg'), svgOdd: q('svg:not([class]):not([id]):not([viewBox])'), obj: q('object,embed,link[rel=import],base,meta[http-equiv]'), form: q('form'), jsHref: q('a[href^="javascript" i]'), srcX: q('[src="x"],[srcdoc],[onx]'), on, onEls, xss: window.__xss || 0, lt };
});
const same = (a, b, keys) => { for (const k of keys) expect(b[k], 'count of ' + k + ' on the honest page').toBe(a[k]); };
const P = '<img src=x onerror="window.__xss=1"><svg onload="window.__xss=2"></svg><script>window.__xss=3</script><iframe srcdoc="<script>parent.__xss=4</script>"></iframe>\'"><b onx=1>';
const P80 = '"><img src=x onerror=__xss=5><svg onload=__xss=6><script>__xss=7</script>';     // 80 chars or fewer
const P12 = '<b onx=1>x';
const P40 = '<img src=x onerror=__xss=8>';

/* ================================================================== 1. the five fixes of the node review, in a real match */

test('A1 chromium local: reconnect storm by reload (hostile AI) does not freeze the lab; the bot is on offer after more than 5 drops', async ({ rig }) => {
  test.setTimeout(240000);
  const { s, ai, lab } = await setup(rig, { hostile: 'ai' });
  const d0 = await labDay(lab), t0 = Date.now(), seen = [];
  for (let i = 0; i < 7; i++) {
    await reloadInGame(ai, { clear: true });
    const st = await state(lab);
    seen.push({ i, day: st.day, overlay: st.overlay && st.overlay.title, bot: await lab.locator('#vsBot').isVisible() });
  }
  const secs = (Date.now() - t0) / 1000, d1 = await labDay(lab);
  note('A1', { reloads: 7, seconds: +secs.toFixed(1), labDaysPassed: d1 - d0, perSecond: +((d1 - d0) / secs).toFixed(2), seen });
  expect(d1 - d0, 'game days passed on the lab during 7 reloads of the AI page').toBeGreaterThan(secs * 1.2 * 0.35);
  for (let i = 1; i < seen.length; i++) expect(seen[i].day, 'the clock moved between reload ' + i + ' and ' + (i + 1)).toBeGreaterThan(seen[i - 1].day);
  await expect(lab.locator('#vsBot'), '"Play the bot" after more than 5 drops').toBeVisible({ timeout: 5000 });
  // the honest lab takes the offer: the game goes on without the other page
  await lab.locator('#vsBot').click(); await lab.locator('#vsBot').click();
  await expect(L(lab, 'hudOpp')).toHaveText('The bot', { timeout: 5000 });
  const d2 = await daysPass(lab, 5); expect(d2).toBeGreaterThan(d1);
  const e = await waitForEnd(ai, { timeout: 10000 });
  expect(e.end.result).toBe('abandoned'); expect(e.end.how).toMatch(/bot/i);
  s.assertClean();
});

test('A2 chromium local: seat take-over storm on the raw channel (hostile AI) does not hold the lab clock; the bot is on offer', async ({ rig }) => {
  test.setTimeout(180000);
  const { s, ai, lab, code } = await setup(rig, { hostile: 'ai', ignore: [/VSNet handler/] });
  const d0 = await labDay(lab), t0 = Date.now();
  // A second "tab" of the hostile player: it shows the seat token again and again, each time as a new session, and never speaks after hello.
  const res = await ai.evaluate(async a => {
    const tok = sessionStorage.getItem('vsnet.tok.' + a.code), BC = window.__bc.Native, out = [];
    for (let i = 0; i < a.n; i++) {
      const c = new BC('misaligned-vs-' + a.code), me = 'evil' + i + Math.random().toString(36).slice(2, 8), lid = 'L' + i + Math.random().toString(36).slice(2, 10);
      const r = await new Promise(resolve => { let st = 'noack'; const tm = setTimeout(() => resolve(st), 1500);
        c.onmessage = ev => { const m = ev.data; if (!m || m.lid !== lid) return;
          if (m.t === 'ack') { st = 'acked'; c.postMessage({ t: 'd', lid, from: me, d: { k: 'hi', v: 1, tok, sid: 'sid' + i + Math.random().toString(36).slice(2, 10) } }); }
          else if (m.t === 'd' && m.d && (m.d.k === 'ok' || m.d.k === 'no')) { clearTimeout(tm); resolve(m.d.k + (m.d.why ? ':' + m.d.why : '')); } };
        c.postMessage({ t: 'syn', from: me, lid }); });
      out.push(r);
      await new Promise(r => setTimeout(r, a.gap));
    }
    return { tok: !!tok, out };
  }, { code, n: 9, gap: 2200 });
  const secs = (Date.now() - t0) / 1000, d1 = await labDay(lab), st = await state(lab);
  note('A2', { takeovers: res.out, seconds: +secs.toFixed(1), labDaysPassed: d1 - d0, perSecond: +((d1 - d0) / secs).toFixed(2), labOverlay: st.overlay && st.overlay.title, labNet: st.hud && st.hud.net });
  expect(res.tok).toBe(true);
  expect(res.out.filter(x => x === 'ok').length, 'take-overs the room accepted').toBeGreaterThanOrEqual(6);
  expect(d1 - d0, 'game days on the lab during the storm').toBeGreaterThan(secs * 1.2 * 0.5);
  // the offer is there, in the small overlay while the link is up or on the "is gone" notice once the last silent link has timed out
  await expect(lab.locator('#vsBot:visible, #vsOvB [data-a="bot"]:visible').first(), 'the bot is on offer').toBeVisible({ timeout: 70000 });
  expect((await state(lab)).over).toBe(null);
});

test('A3 chromium local: sync flood (hostile AI repeats "lobby" in a game): at most about one sync a second, the game goes on', async ({ rig }) => {
  const { s, ai, lab } = await setup(rig, { hostile: 'ai' });
  await daysPass(lab, 3);
  const before = await counts(ai), d0 = await labDay(lab), t0 = Date.now();
  await lab.evaluate(() => window.__bc.lagReset());
  await ai.evaluate(async () => { const m = { rev: 1, game: 1, in: true, name: 'Mallory', ready: false, ai: { name: '', origin: '' } };
    for (let i = 0; i < 60; i++) { for (let k = 0; k < 15; k++) window.__bc.msg('lobby', m); await new Promise(r => setTimeout(r, 100)); } });     // 900 frames in about 6 s
  await sleep(1300);
  const secs = (Date.now() - t0) / 1000, after = await counts(ai), d1 = await labDay(lab), lag = (await counts(lab)).lag;
  const syncs = (after.rx['msg:sync'] || 0) - (before.rx['msg:sync'] || 0);
  note('A3', { sent: 900, seconds: +secs.toFixed(1), syncsReceived: syncs, labDaysPassed: d1 - d0, labMainThreadMaxStallMs: lag, labOverlay: (await state(lab)).overlay });
  expect(syncs, 'syncs sent back').toBeLessThanOrEqual(Math.ceil(secs) + 1);
  expect(syncs).toBeGreaterThan(0);
  expect(d1 - d0, 'days passed on the lab during the flood').toBeGreaterThan(secs * 1.2 * 0.7);
  expect(lag, 'longest stall of the lab page (ms)').toBeLessThan(500);
  expect((await state(lab)).overlay).toBe(null);
  expect((await state(ai)).day).toBeGreaterThanOrEqual(d1 - 3);
  s.assertClean();
});

test('A4 chromium local: a lab-role page sending bare start/go/sync/end/again cannot pull the other page into or out of a game', async ({ rig }) => {
  test.setTimeout(180000);
  const { s, ai, lab, hostile, victim } = await setup(rig, { hostile: 'lab', lobby: true });
  const view = { v: 1, vs: true, day: 5, name: 'X', origin: 'sv', diff: 'norm', over: null, A: [], C: [], L: [], own: {}, cp: 5, ops: [], finInfo: {} };
  const st = { phase: 'play', pauses: { ai: 2, lab: 2 } };
  const sync = (game, end) => ({ game, cid: 0, lobby: { settings: { pace: 'std', diff: 'norm' }, ai: { name: 'X', origin: 'sv' }, name: 'Mallory' }, st: end ? null : st, view: { n: 999, v: view }, end: end || null });
  const lobbyOnly = async what => { const v = await state(victim); expect(v.lobby, what + ': the honest page is still in the lobby').not.toBeNull(); expect(v.inGame, what).toBe(false); expect(v.vs, what).toBe(null); expect(v.overlay, what).toBe(null); expect(v.end, what).toBe(null); };
  // the honest page has NOT pressed Ready
  await inj(hostile, 'start', { rev: 2, ms: 0 }); await sleep(300); await lobbyOnly('start');
  await inj(hostile, 'go', { game: 1, name: 'X', origin: 'sv' }); await sleep(300); await lobbyOnly('go');
  await inj(hostile, 'sync', sync(1)); await sleep(300); await lobbyOnly('sync');
  await inj(hostile, 'end', { kind: 'shutdown', winner: 'lab', days: 3, report: null, bot: false }); await sleep(300); await lobbyOnly('end');
  await inj(hostile, 'sync', sync(1, { kind: 'shutdown', winner: 'lab', days: 3, report: null, bot: false })); await sleep(300); await lobbyOnly('sync+end');
  await inj(hostile, 'again', {}); await inj(hostile, 'bot', {}); await inj(hostile, 'view', { n: 1, v: view }); await inj(hostile, 'st', st); await sleep(300); await lobbyOnly('again/bot/view/st');
  // the honest page pressed Ready, the hostile one did not: a start for another revision, then a bare go
  await ready(victim);
  await inj(hostile, 'start', { rev: 99, ms: 0 }); await sleep(300); await lobbyOnly('start with a wrong revision');
  await inj(hostile, 'go', { game: 1, name: 'X', origin: 'sv' }); await sleep(300); await lobbyOnly('go without a countdown');
  note('A4', 'lobby: start/go/sync/end/again/bot/view/st from the lab-role page were all ignored');
  // a real game to its end; then "again" although the honest page did not ask for a rematch, and a second, different end
  await ready(hostile);
  await Promise.all([waitForPlay(ai, { clear: true }), waitForPlay(lab, { clear: true })]);
  const r = await speedUp(lab, { untilOver: true, maxDays: 3000 });
  const e1 = await waitForEnd(victim);
  await inj(hostile, 'again', {}); await sleep(400);
  const e2 = await state(victim); expect(e2.end, '"again" without a vote: still on the end screen').not.toBeNull(); expect(e2.end.title).toBe(e1.end.title);
  await inj(hostile, 'go', { game: 2, name: 'X', origin: 'sv' }); await sleep(300);
  expect((await state(victim)).end.title).toBe(e1.end.title);
  await inj(hostile, 'end', { kind: 'extinct', winner: 'ai', days: 1, report: null, bot: false }); await sleep(300);
  expect((await state(victim)).end.title, 'a second "end" does not change the result').toBe(e1.end.title);
  note('A4', { over: r.over, end: e1.end });
  s.assertClean();
});

test('A4b chromium local: after the end, a "sync" from the lab page that names another game does not rewrite the result on the AI page', async ({ rig }) => {
  // Was BUG H-1: the sync handler ran in phase over and took the new game number and its end. Fixed in versus/match.js on 16 Dec; kept as a regression test.
  test.setTimeout(180000);
  const { s, ai, lab, hostile, victim } = await setup(rig, { hostile: 'lab' });
  const r = await speedUp(lab, { untilOver: true, maxDays: 3000 });
  const e1 = await waitForEnd(victim);
  const flip = e1.end.result === 'won' ? { kind: 'shutdown', winner: 'lab' } : { kind: 'extinct', winner: 'ai' };
  await inj(hostile, 'sync', { game: 2, cid: 0, lobby: { settings: { pace: 'std', diff: 'norm' }, ai: { name: 'X', origin: 'sv' }, name: 'Mallory' }, st: null, view: null, end: { kind: flip.kind, winner: flip.winner, days: 1, report: null, bot: false } });
  await sleep(600);
  const e3 = await state(victim);
  note('A4b', { over: r.over, endBefore: e1.end, endAfterForgedSyncForGame2: e3.end });
  expect(e3.end && e3.end.title, 'the result on the AI page after a forged sync').toBe(e1.end.title);
  s.assertClean();
});

test('A5 chromium local: a forged view with very long lists: the AI page caps what it draws and stays responsive', async ({ rig }) => {
  const { s, ai, lab, hostile, victim } = await setup(rig, { hostile: 'lab' });
  await daysPass(lab, 2);
  const base = await hostile.evaluate(() => window.HTDefend.sim.ai.view());
  const big = await hostile.evaluate(base => {
    const v = JSON.parse(JSON.stringify(base)); v.cp = 99999; v.day = base.day;
    v.ops = []; for (let i = 0; i < 120; i++) v.ops.push({ id: 'op' + i, name: 'Op ' + i, desc: 'd', cost: 1, ok: true, why: '', cd: 0, on: false, needsRegion: i % 2 === 0 });
    v.log = []; for (let i = 0; i < 450; i++) v.log.push({ d: i, id: 'sandbag', caught: true });
    v.rings = []; for (let i = 0; i < 250; i++) v.rings.push({ id: i + 1, k: i % 8, v: 5, exp: base.day + 400 });
    v.finInfo = { ok: true, need: .4, have: .9, started: false, why: '', methods: [] }; for (let i = 0; i < 100; i++) v.finInfo.methods.push({ id: Object.keys(window.HTCore.FIN)[i % Object.keys(window.HTCore.FIN).length], ok: true, req: null });
    v.meas = { ids: [], n: { detect: 9e9, align: 9e9, govern: 9e9, contain: 9e9 } }; for (let i = 0; i < 250; i++) v.meas.ids.push(window.DEFDATA.measures[i % window.DEFDATA.measures.length].id);
    v.A = new Array(200).fill(.5); v.C = new Array(200).fill(.5); v.L = new Array(200).fill(true); v.copies = new Array(200).fill(2); v.aud = new Array(200).fill(true);
    const len = JSON.stringify(v).length; window.__bc.msg('view', { n: 1e9, v }); return len; }, base);
  expect(big, 'the forged view fits in one message (64 KiB limit of the link)').toBeLessThan(60000); expect(big).toBeGreaterThan(25000);
  await sleep(600);
  await victim.evaluate(() => window.__bc.lagReset());
  const t0 = Date.now();
  await L(victim, { css: '#wBtn' }).click();
  await victim.locator('#vsheet').waitFor({ state: 'visible', timeout: 5000 });
  const tWorld = Date.now() - t0;
  const w = await victim.evaluate(() => ({ nodes: document.querySelectorAll('#modc *').length, opBtns: document.querySelectorAll('#vsheet [data-op]').length, moves: document.querySelectorAll('#vsheet .vmove').length, regions: document.querySelectorAll('#vsheet [data-r]').length, labRows: document.querySelector('#vsheet .vlab').innerText.length }));
  await victim.locator('#vsheet [data-go="end"]').click();
  await victim.locator('#vsheet [data-m]').first().waitFor({ state: 'visible' });
  const eN = await victim.locator('#vsheet [data-m]').count();
  await victim.keyboard.press('Escape');
  const rings = await victim.evaluate(() => { let n = 0; window.HTCore.dropB(() => { n++; return false; }); return n; });
  const lag = (await counts(victim)).lag;
  note('A5', { viewChars: big, worldSheetMs: tWorld, worldSheet: w, endMethods: eN, ringsOnMap: rings, maxStallMs: lag });
  expect(w.opBtns + w.moves, 'operations drawn').toBeLessThanOrEqual(12);
  expect(w.regions).toBe(await victim.evaluate(() => window.HTCore.REG.length));
  expect(eN, 'ways to end drawn (versus/aiview.js CAP.methods; the game has 10, the forged view sent 100 more)').toBeLessThanOrEqual(24);
  expect(rings, 'rings on the map').toBeLessThanOrEqual(6);
  expect(w.nodes).toBeLessThan(1500); expect(w.labRows).toBeLessThan(6000);
  expect(tWorld).toBeLessThan(2000); expect(lag).toBeLessThan(700);
  s.assertClean();
});

test('A6 chromium local: the share line and end screen carry no text the other player wrote (both directions)', async ({ rig }) => {
  test.setTimeout(180000);
  const AD = 'EVILCORP', URLX = 'evil.example';
  // a) hostile lab: its "end" carries a report full of its own words
  {
    const { s, ai, lab, hostile, victim } = await setup(rig, { hostile: 'lab', names: ['Mal ' + AD, 'Victor'] });
    await daysPass(lab, 2);
    await hostile.evaluate(a => { window.__bc.rewrite = f => { if (!f || f.k !== 'm' || f.t !== 'end') return undefined;
      const d = JSON.parse(JSON.stringify(f.d)); d.report = Object.assign({}, d.report || {}, { name: 'Buy at ' + a.u, method: 'visit ' + a.u + ' ' + a.ad, origin: a.ad, lines: { ai: 'AI line ' + a.u, lab: 'LAB line ' + a.u }, missNames: [a.u], kind: a.ad, wC: .5, wA: .5 });
      return { k: 'm', t: 'end', d }; }; }, { u: URLX, ad: AD });
    const r = await speedUp(lab, { untilOver: true, maxDays: 3000 });
    const e = await waitForEnd(victim);
    const got = await victim.evaluate(() => ({ text: document.querySelector('#modc').innerText, href: (document.querySelector('#shr') || {}).href || '', html: document.querySelector('#modc').innerHTML }));
    await victim.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
    let clip = ''; if (await victim.locator('#cpy').count()) { await victim.locator('#cpy').click(); await sleep(300); clip = await victim.evaluate(() => navigator.clipboard.readText().catch(() => '')); }
    note('A6a', { over: r.over, result: e.end.result, share: decodeURIComponent((got.href.split('text=')[1] || '')), clip, endText: got.text.replace(/\s+/g, ' ').slice(0, 400) });
    expect(got.href).not.toContain(URLX); expect(decodeURIComponent(got.href)).not.toContain(AD); expect(clip).not.toContain(URLX); expect(clip).not.toContain(AD);
    expect(got.text, 'no report words of the other player on the AI page end screen').not.toContain(URLX);
    // the other player's own NAME is shown (cleaned), and only there
    expect(got.text).toContain('Mal ' + AD);
    s.assertClean(); await s.close();
  }
  // b) hostile AI: player name and model name chosen to read like an advert
  {
    const s = await rig.twoPlayers(Object.assign({ browserType: 'chromium', transport: 'local' }, CHAN));
    await s.contexts[0].addInitScript(bcInit);
    const code = await createRoom(s.a, { name: 'Victor' }); await joinRoom(s.b, code, { name: AD + ' dot com' });
    await setRole(s.a, 'lab'); await aiSetup(s.b, { name: 'Go ' + AD, origin: 'sv' });
    await ready(s.a); await ready(s.b); await Promise.all([waitForPlay(s.a, { clear: true }), waitForPlay(s.b, { clear: true })]);
    const r = await speedUp(s.a, { untilOver: true, maxDays: 3000 });
    const e = await waitForEnd(s.a);
    const got = await s.a.evaluate(() => ({ text: document.querySelector('#modc').innerText, href: (document.querySelector('#shr') || {}).href || '' }));
    note('A6b', { over: r.over, result: e.end.result, share: decodeURIComponent((got.href.split('text=')[1] || '')), endText: got.text.replace(/\s+/g, ' ').slice(0, 300) });
    expect(decodeURIComponent(got.href), 'the lab player\'s share line has no name the AI player chose').not.toContain(AD);
    s.assertClean();
  }
});

/* ================================================================== 2. markup in every string that crosses the link */

test('A7 chromium local: forged lobby, view, news, toast, decision title, ring, fx, reply, sync and end with markup in every string: no element or attribute lands in the AI page', async ({ rig }) => {
  test.setTimeout(240000);
  const { s, ai, lab, hostile, victim } = await setup(rig, { hostile: 'lab', lobby: true, ignore: [/Failed to load resource/] });
  const KEYS = ['script', 'img', 'iframe', 'svgOdd', 'obj', 'form', 'jsHref', 'srcX', 'on', 'xss'];     // 'svg' itself is not held equal: the page draws its own charts and wires from the numbers in a view
  // ---- lobby: names typed and names forged
  const a0 = await audit(victim);
  await L(hostile, 'lobbyMyName').fill('<img src=x o'); await sleep(500);
  for (const nm of [P.slice(0, 64), P40, '<script>__xss=9</script>', '"><svg onload=__xss=9>', 'A‮evil\u0000<b>'])
    await inj(hostile, 'lobby', { rev: 5, game: 0, in: false, name: nm, ready: false, role: 'lab', settings: { pace: 'std', diff: 'norm' } });
  await sleep(400);
  const lb = await state(victim), a1 = await audit(victim);
  note('A7 lobby', { theirNameShown: lb.lobby.theirName, status: lb.lobby.status, textWithLt: a1.lt });
  same(a0, a1, KEYS.concat('svg')); expect(lb.lobby.theirName).not.toMatch(/[<>"=]/);
  await L(hostile, 'lobbyMyName').fill('Mallory');
  // ---- into the game
  await aiSetup(ai, { name: 'Mdl-7', origin: 'sv' });
  await ready(victim); await ready(hostile);
  await Promise.all([waitForPlay(ai, { clear: true }), waitForPlay(lab, { clear: true })]);
  await daysPass(lab, 3);
  const base = await hostile.evaluate(() => window.HTDefend.sim.ai.view());
  // every reply of the lab from here on is a refusal with markup as its reason; a way to end is offered; the first ring is answered too
  await hostile.evaluate(p => { window.__bc.rewrite = f => f && f.k === 'm' && f.t === 'res' ? { k: 'm', t: 'res', d: { id: f.d.id, ok: false, why: p } } : undefined; }, P80);
  const forge = (n, markup) => hostile.evaluate(a => {
    const v = JSON.parse(JSON.stringify(a.base)), X = a.markup ? a.P : '', S = (t, max) => a.markup ? a.P.slice(0, max || 500) : t;
    v.cp = 5000; v.name = a.markup ? a.P : 'Mdl-7';
    v.A = v.A.map((x, i) => i < 3 ? .5 : x); v.C = v.C.map((x, i) => i < 3 ? .45 : x); v.wC = .6; v.wA = .6;
    v.ops = [{ id: 'low', name: S('Lie low'), desc: S('Stop reaching.'), cost: 0, ok: true, why: S(''), cd: 0, on: false, needsRegion: false },
      { id: 'push', name: S('Push a region'), desc: S('Spend compute.'), cost: 10, ok: false, why: S('Still cooling down'), cd: 3, on: false, needsRegion: true, pay: [] },
      { id: 'seed', name: S('Plant a copy'), desc: S('Hide a copy.'), cost: 10, ok: true, why: '', cd: 0, on: false, needsRegion: true },
      { id: 'xop', name: S('Extra'), desc: S('Extra op.'), cost: 0, ok: false, why: S('No'), cd: 0, on: false, needsRegion: false }];
    v.finInfo = { ok: true, need: .4, have: .6, started: false, why: S(''), methods: Object.keys(window.HTCore.FIN).map(id => ({ id, name: S('m'), ok: true, req: null })) };
    v.finInfo.ok = !a.markup; if (a.markup) v.finInfo.why = a.P;
    v.meas = { ids: window.DEFDATA.measures.slice(0, 6).map(m => m.id).concat(a.markup ? [a.P, '__proto__'] : []), n: { detect: 2, align: 1, govern: 3, contain: 3 } };
    v.log = [{ d: 1, id: 'sandbag', caught: true }].concat(a.markup ? [{ d: 1, id: a.P, caught: true }] : []);
    v.own = Object.assign({}, v.own, { sandbag: 1 }); if (a.markup) v.own[a.P] = 1;
    v.copies = v.copies.map((c, i) => i === 1 ? 2 : i === 2 ? 1 : c); v.aud = v.aud.map((x, i) => i === 0); v.push = { k: 0, left: a.markup ? a.P : 3 };
    if (a.markup) { v.extra = a.P; v.ev = { lo: a.P, hi: a.P }; v.M = a.P; v.inc = a.P; v.roll = null; v[a.P] = a.P; v.fin = { m: a.P, p: a.P }; }
    window.__bc.msg('view', { n: a.n, v }); return JSON.stringify(v).length; }, { base, n, markup, P });
  // the same walk through the AI page's screens, once with a plain forged view and once with markup in it
  const walk = async tag => {
    const out = {};
    await sleep(400); out.hud = await audit(victim);
    // a region on the map
    const p = await victim.evaluate(() => { const H = window.HTCore, k = H.RI[H.ORIG.sv.home] != null ? H.RI[H.ORIG.sv.home] : 0, d = H.RD[k][Math.floor(H.RD[k].length / 2)], r = document.querySelector('#cv').getBoundingClientRect(); return { x: r.left + (d.c + .5) * H.cell, y: r.top + (d.r + .5) * H.cell, k }; });
    await victim.evaluate(q => document.querySelector('#cv').dispatchEvent(new PointerEvent('pointerdown', { clientX: q.x, clientY: q.y, bubbles: true, pointerId: 1 })), p);
    await sleep(300); out.region = await audit(victim); out.regionText = await victim.locator('#info').innerText();
    await victim.locator('#wBtn').click(); await victim.locator('#vsheet').waitFor({ state: 'visible', timeout: 5000 }); out.world = await audit(victim); out.worldText = (await victim.locator('#vsheet').innerText()).length;
    await victim.keyboard.press('Escape'); await expect(victim.locator('#mod')).toBeHidden();
    if (await victim.locator('#vEnd').isVisible()) { await victim.locator('#vEnd').click(); await victim.locator('#vsheet').waitFor({ state: 'visible' }); await victim.locator('#vsheet [data-m]:not([disabled])').first().click(); await sleep(150);
      await victim.locator('#vsheet [data-yes]').click(); await sleep(500); out.end = await audit(victim); out.endText = await victim.locator('#vsheet').innerText(); await victim.keyboard.press('Escape'); await expect(victim.locator('#mod')).toBeHidden(); }
    await openDrawer(victim); await victim.locator('#grid .u.can').first().click(); await victim.locator('#buyB').click(); await sleep(500);
    out.drawer = await audit(victim); out.drawerNote = await victim.locator('#det .dnote').innerText({ timeout: 1500 }).catch(() => '');
    await closeDrawer(victim);
    await victim.locator('#vLow').click().catch(() => {}); await sleep(400); out.toast = await audit(victim); out.toastText = await victim.locator('#toast').innerText();
    return out;
  };
  await forge(5e8, false); const w0 = await walk('plain');
  // news, toasts, a ring, effects, a decision title, and the forged view
  for (let i = 0; i < 3; i++) { await inj(hostile, 'news', { text: P, kind: i ? 'b' : P12 }); await inj(hostile, 'toast', { text: P, kind: i ? 'b' : P12 }); }
  await inj(hostile, 'ring', { rid: 77, kind: P12, k: 0, v: 5, id: 0, exp: 9999 });
  for (const nm of ['aibuy', 'fin', 'roll', 'armed', P12]) await inj(hostile, 'fx', { name: nm, arg: P40 });
  await forge(1e9, true); const w1 = await walk('markup');
  for (const k of Object.keys(w0)) if (w0[k] && typeof w0[k] === 'object' && w1[k]) same(w0[k], w1[k], KEYS);
  note('A7 game', { markupShownAsTextIn: { hud: w1.hud.lt, region: w1.region.lt, world: w1.world.lt, drawer: w1.drawer.lt, toast: w1.toast.lt }, drawerNote: w1.drawerNote, toastText: w1.toastText.slice(0, 160), regionText: w1.regionText.replace(/\s+/g, ' ').slice(0, 200),
    name: await victim.locator('#mName').innerText() });
  expect(w1.world.lt.length, 'markup is on the world report as text').toBeGreaterThan(0);
  expect(w1.toast.lt.length + w1.hud.lt.length, 'markup is in a toast or the news line as text').toBeGreaterThan(0);
  expect(w1.drawerNote, 'the forged refusal is shown as text').toContain('<img');
  expect(await victim.locator('#mName').innerText()).not.toMatch(/[<>"=]/);
  // ---- the lab "is deciding": the title of the question is the lab's text
  await inj(hostile, 'st', { phase: 'deciding', pauses: { ai: 2, lab: 2 }, dec: { title: P.slice(0, 200), left: 30000 } });
  await expect(L(victim, 'overlayTitle')).toHaveText('The lab is deciding', { timeout: 5000 });
  const ov = await state(victim), a2 = await audit(victim);
  expect(ov.overlay.text).toContain('<img src=x'); same(w1.hud, a2, KEYS);
  await inj(hostile, 'st', { phase: 'play', pauses: { ai: 2, lab: 2 } }); await expect(L(victim, 'overlay')).toBeHidden({ timeout: 5000 });
  // ---- a sync with markup in its names, then every id-like field as markup, then the end with a report of markup
  await inj(hostile, 'sync', { game: 1, cid: 0, lobby: { settings: { pace: 'std', diff: 'norm' }, ai: { name: P.slice(0, 64), origin: P12 }, name: P.slice(0, 64) }, st: { phase: 'play', pauses: { ai: 2, lab: 2 } }, view: null, end: null });
  await sleep(400);
  const hudNm = await state(victim); expect(hudNm.hud.opp).not.toMatch(/[<>"=]/);
  await hostile.evaluate(a => { const v = JSON.parse(JSON.stringify(a.base)); const all = o => { for (const k in o) { if (typeof o[k] === 'string') o[k] = a.P; else if (o[k] && typeof o[k] === 'object') all(o[k]); } }; all(v); v.origin = a.P; v.diff = a.P; v.over = null; v.day = a.base.day;
    window.__bc.msg('view', { n: 2e9, v }); }, { base, P });
  await sleep(500); const a3 = await audit(victim); same(w1.hud, a3, KEYS);
  await victim.locator('#wBtn').click(); await victim.locator('#vsheet').waitFor({ state: 'visible', timeout: 5000 }); const a4 = await audit(victim); same(w1.world, a4, KEYS); await victim.keyboard.press('Escape');
  const rep = {}; for (const k of ['kind', 'name', 'origin', 'method', 'winner', 'missNames', 'day', 'wA', 'wC', 'E', 'M', 'Al', 'O', 'peakE', 'aiOwn', 'hiddenN', 'caught', 'measures', 'acts', 'copies', 'ops', 'timeUp']) rep[k] = P;
  rep.lines = { ai: P, lab: P }; rep.wC = .5; rep.wA = .5; rep.peakE = P; rep.Al = P; rep.O = P;
  await inj(hostile, 'end', { kind: 'extinct', winner: 'ai', days: 400, report: rep, bot: false });
  const e = await waitForEnd(victim), a5 = await audit(victim);
  const endHtml = await victim.evaluate(() => ({ text: document.querySelector('#modc').innerText.replace(/\s+/g, ' '), href: (document.querySelector('#shr') || {}).getAttribute ? document.querySelector('#shr').getAttribute('href') : '' }));
  note('A7 end', { end: e.end, endText: endHtml.text.slice(0, 300), share: decodeURIComponent(endHtml.href.split('text=')[1] || ''), ltOnEnd: a5.lt });
  same(w1.hud, a5, KEYS);
  expect(endHtml.text).not.toContain('<img'); expect(decodeURIComponent(endHtml.href)).not.toContain('<');
  expect((await audit(victim)).xss, 'no injected script ran').toBe(0);
  s.assertClean();
});

test('A8 chromium local: names with markup from a hostile AI (typed, forged, model name): nothing lands in the lab page', async ({ rig }) => {
  const { s, ai, lab, hostile, victim } = await setup(rig, { hostile: 'ai', lobby: true });
  const KEYS = ['script', 'img', 'iframe', 'obj', 'form', 'jsHref', 'srcX', 'on', 'xss', 'svg'];
  const a0 = await audit(victim);
  await L(hostile, 'aiName').fill('x\'"<i onx=1>'); await sleep(500);
  for (const nm of [P.slice(0, 64), 'a\' onx=\'1', 'b" onx="1', '&lt;img&gt;', '</title><script>__xss=1</script>'])
    await inj(hostile, 'lobby', { rev: 2, game: 0, in: false, name: nm, ready: false, ai: { name: nm, origin: 'sv' } });
  await inj(hostile, 'lobby', { rev: 2, game: 0, in: false, name: 'ok', ready: false, ai: { name: 'ok', origin: P12 } });
  await sleep(400);
  const lb = await state(victim), a1 = await audit(victim), aiTxt = await victim.locator('#vsAiTxt').innerText();
  note('A8', { theirName: lb.lobby.theirName, aiLine: aiTxt });
  same(a0, a1, KEYS); expect(lb.lobby.theirName + aiTxt).not.toMatch(/[<>"=&]/);
  // into the game with a model name that carries quotes (the only marks cleanName lets through)
  await aiSetup(hostile, { name: "It's 'x' \"y\" <b>.-_", origin: 'sv' }); await sleep(500);
  await ready(victim); await ready(hostile);
  await Promise.all([waitForPlay(ai, { clear: true }), waitForPlay(lab, { clear: true })]);
  const nm = await victim.locator('#mName').innerText(), b0 = await audit(victim);
  await victim.locator('#wBtn').click(); await victim.locator('#wX').waitFor({ state: 'visible' }); const b1 = await audit(victim); await victim.keyboard.press('Escape');
  note('A8', { modelNameOnLabPage: nm, opp: (await state(victim)).hud.opp });
  expect(b0.on + b1.on).toBe(a0.on * 2); expect(b1.xss).toBe(0); expect(b1.srcX).toBe(0); expect(nm).toContain("It's 'x' y b"); expect(nm).not.toMatch(/[<>"=&]/);
  s.assertClean();
});

/* ================================================================== 3. size, depth, volume */

test('A9 chromium local: huge, deeply nested and malformed frames, in both directions: ignored, the game goes on', async ({ rig }) => {
  test.setTimeout(240000);
  for (const hostileRole of ['ai', 'lab']) {
    const { s, ai, lab, hostile, victim } = await setup(rig, { hostile: hostileRole });
    await daysPass(lab, 2);
    await victim.evaluate(() => window.__bc.lagReset());
    const d0 = await labDay(lab), t0 = Date.now();
    const sent = await hostile.evaluate(async role => {
      const B = window.__bc, out = {}, tryIt = (k, f) => { try { f(); out[k] = 'sent'; } catch (e) { out[k] = 'sender threw ' + e.name; } };
      const T = role === 'ai' ? 'cmd' : 'view', big = n => 'A'.repeat(n);
      tryIt('64k name', () => B.msg('lobby', { rev: 1, game: 1, in: true, name: big(64000), ready: false }));
      tryIt('200k', () => B.msg(T, { id: 1, t: 'buy', a: { id: big(200000) }, n: 5e9, v: { name: big(200000) } }));
      tryIt('5MB', () => B.msg(T, { x: big(5e6) }));
      tryIt('5MB type', () => B.raw({ k: 'm', t: big(5e6), d: {} }));
      for (const depth of [500, 3000, 20000]) tryIt('depth ' + depth, () => { let o = {}; const top = o; for (let i = 0; i < depth; i++) { o.a = {}; o = o.a; } B.msg(T, { id: 2, t: 'buy', a: top, n: 5e9, v: top }); });
      tryIt('depth arr 20000', () => { let o = []; const top = o; for (let i = 0; i < 20000; i++) { const n = []; o.push(n); o = n; } B.msg(T, { n: 5e9, v: { A: top }, id: 3, t: 'op', a: { id: 'push', r: top } }); });
      for (const depth of [3000, 9000]) tryIt('depth ' + depth + ' as chunked JSON text', () => { const body = '{"k":"m","t":"' + T + '","d":{"id":4,"t":"buy","n":4e9,"a":' + '{"a":'.repeat(depth) + '1' + '}'.repeat(depth) + ',"v":' + '[['.repeat(depth) + ']]'.repeat(depth) + '}}'; const N = Math.ceil(body.length / 4000); for (let i = 0; i < N; i++) B.raw({ k: 'c', i: 77 + depth, x: i, n: N, s: body.slice(i * 4000, i * 4000 + 4000) }); out['chars ' + depth] = body.length; });
      tryIt('wide 200k keys', () => { const o = {}; for (let i = 0; i < 200000; i++) o['k' + i] = i; B.msg(T, o); });
      tryIt('chunks never finished', () => { for (let i = 0; i < 40; i++) B.raw({ k: 'c', i: 7, x: i === 0 ? 0 : i, n: 18, s: big(4000) }); });
      tryIt('chunks 18x4000 not JSON', () => { for (let i = 0; i < 18; i++) B.raw({ k: 'c', i: 8, x: i, n: 18, s: big(4000) }); });
      tryIt('chunk bad counts', () => { B.raw({ k: 'c', i: 9, x: 0, n: 1e9, s: 'x' }); B.raw({ k: 'c', i: 9, x: -1, n: 2, s: 'x' }); B.raw({ k: 'c', i: 9, x: 1.5, n: 2, s: 'x' }); B.raw({ k: 'c', i: 'a', x: 0, n: 2, s: {} }); });
      for (const f of [null, 0, 'str', [], [1, 2], true, { k: 5 }, { k: 'm' }, { k: 'm', t: 5 }, { k: 'm', t: '', d: {} }, { k: 'm', t: 'x'.repeat(41), d: {} }, { k: 'zz' }, { k: 'p', t: 'x' }, { k: 'p', t: 1e308 * 10 }, { k: 'q', t: NaN }, { k: 'q', t: -1e15 }]) tryIt('frame ' + JSON.stringify(f), () => B.raw(f));
      tryIt('odd values', () => B.raw({ k: 'm', t: T, d: { when: new Date(), re: /x/, map: new Map([[1, 2]]), set: new Set([1]), big: 10n, buf: new Uint8Array(1e6), u: undefined, nan: NaN, inf: Infinity } }));
      for (const t of ['__proto__', 'constructor', 'hasOwnProperty', 'toString', 'valueOf', 'fn', 'ph', 'from']) tryIt('type ' + t, () => B.msg(t, { a: 1 }));
      for (const t of ['lobby', 'swap', 'swapno', 'emote', 'rematch', 'start', 'cancel', 'go', 'view', 'res', 'news', 'toast', 'ring', 'fx', 'st', 'sync', 'end', 'again', 'cmd', 'pause']) {   // every known type with junk in it ('bye' and 'bot' are real orders, tested elsewhere)
        for (const d of [null, [], 'x', 5, {}, { id: {}, t: [], a: null, n: '1', v: 5, on: 'yes', yes: 1, text: {}, kind: [], rid: -1, phase: 'paused', pauses: null }, JSON.parse('{"__proto__":{"id":1,"t":"buy","on":true,"yes":true},"constructor":{"prototype":{"x":1}}}')]) tryIt(t + ' ' + JSON.stringify(d).slice(0, 30), () => B.msg(t, d)); }
      await new Promise(r => setTimeout(r, 300));
      return out; }, hostileRole);
    await sleep(2500);
    const d1 = await labDay(lab), secs = (Date.now() - t0) / 1000, vs = await state(victim), hs = await state(hostile), lag = (await counts(victim)).lag;
    const threw = Object.keys(sent).filter(k => typeof sent[k] === 'string' && sent[k] !== 'sent');
    note('A9 hostile ' + hostileRole, { senderThrew: threw.map(k => k + ': ' + sent[k]), casesSent: Object.keys(sent).length - threw.length, labDaysPassed: d1 - d0, seconds: +secs.toFixed(1), victimOverlay: vs.overlay && vs.overlay.title, victimNet: vs.hud && vs.hud.net, victimMaxStallMs: lag, victimModal: vs.modalTitle });
    expect(vs.inGame).toBe(true); expect(vs.over).toBe(null); expect(vs.end).toBe(null); expect(vs.modalOpen, 'no sheet was opened on the honest page').toBe(false);
    expect(d1, 'the game is still running on the lab').toBeGreaterThan(d0);
    // the game is still playable from the honest side
    if (hostileRole === 'lab') {
      // The junk views carried very high numbers, so this AI page now takes the lab's real views for old ones: a lab can always do that to its
      // own game. What is checked is that the page still draws a well-formed view and can still send a purchase.
      await waitFn(lab, () => { const H = window.HTCore, g = H.G; return H.U.some(u => !g.own[u.id] && (u.q || []).every(q => g.own[q]) && g.def.aicp >= u.c); }, null, 60000);
      const own0 = (await aiFacts(lab)).own.length;
      const dSent = await hostile.evaluate(() => { const v = window.HTDefend.sim.ai.view(); window.__bc.msg('view', { n: 8e9, v }); return v.day; });
      await waitFn(victim, d => window.HTCore.G.day === d, dSent, 5000);
      await openDrawer(victim); await victim.locator('#grid .u.can').first().click(); await victim.locator('#buyB').click();
      await waitFn(lab, n => Object.keys(window.HTCore.G.own).filter(k => window.HTCore.G.own[k]).length > n, own0, 8000);
      await closeDrawer(victim);
    }
    else { const m = await labBuyCheapest(victim, { timeout: 40000 }); expect(m).not.toBeNull(); }
    expect(lag, 'longest stall of the honest page (ms)').toBeLessThan(1500);
    s.assertClean(); await s.close();
  }
});

test('A10 chromium local: 10,000 frames in a second, and 5 seconds of it, in both directions', async ({ rig }) => {
  test.setTimeout(300000);
  for (const hostileRole of ['ai', 'lab']) {
    const { s, ai, lab, hostile, victim } = await setup(rig, { hostile: hostileRole, ignore: [/VSNet handler/] });
    await daysPass(lab, 2);
    const seen = []; let stop = false;
    const watch = (async () => { while (!stop) { try { const v = await state(victim); seen.push({ t: Date.now(), ov: v.overlay ? v.overlay.title : '', net: v.hud ? v.hud.net : '', day: v.day }); } catch (e) {} await sleep(150); } })();
    await victim.evaluate(() => window.__bc.lagReset());
    const d0 = await labDay(lab), t0 = Date.now();
    // one burst of 10,000 within a second
    const burst = await hostile.evaluate(() => { const t = performance.now(); for (let i = 0; i < 10000; i++) window.__bc.raw({ k: 'p', t: Date.now() }); return performance.now() - t; });
    await sleep(4000);
    const lag1 = (await counts(victim)).lag, v1 = await state(victim), dA = await labDay(lab);
    // then 5 seconds at 10,000 a second, with real-looking messages
    await victim.evaluate(() => window.__bc.lagReset());
    const sus = await hostile.evaluate(async role => { const t0 = performance.now(); let n = 0;
      const m = role === 'ai' ? () => window.__bc.msg('cmd', { id: 1 + (n % 900), t: 'buy', a: { id: 'chat' } }) : () => window.__bc.msg('toast', { text: 'flood ' + n, kind: '' });
      while (performance.now() - t0 < 5000) { for (let i = 0; i < 100; i++) { m(); n++; } await new Promise(r => setTimeout(r, 8)); }
      return { n, ms: performance.now() - t0 }; }, hostileRole);
    await sleep(6000);
    stop = true; await watch;
    const lag2 = (await counts(victim)).lag, v2 = await state(victim), d1 = await labDay(lab), secs = (Date.now() - t0) / 1000;
    const ovs = [...new Set(seen.map(x => x.ov))], nets = [...new Set(seen.map(x => x.net))];
    const toasts = await victim.locator('#toast > div').count();
    note('A10 hostile ' + hostileRole, { burstMs: Math.round(burst), afterBurst: { overlay: v1.overlay && v1.overlay.title, net: v1.hud && v1.hud.net, maxStallMs: lag1 }, sustained: { frames: sus.n, perSecond: Math.round(sus.n / (sus.ms / 1000)), maxStallMs: lag2 },
      overlaysSeenOnHonestPage: ovs, netSeen: nets, labDaysPassed: d1 - d0, seconds: +secs.toFixed(1), end: { overlay: v2.overlay && v2.overlay.title, net: v2.hud && v2.hud.net, botOffered: await lab.locator('#vsBot:visible, #vsOvB [data-a="bot"]:visible').count(), toastsOnScreen: toasts, over: v2.over, end: v2.end } });
    expect(Math.max(lag1, lag2), 'longest stall of the honest page (ms)').toBeLessThan(2000);
    expect(v2.inGame || !!v2.end, 'the honest page is in the game or on an end screen').toBe(true);
    expect(toasts).toBeLessThanOrEqual(3);
    expect(dA, 'the lab clock moved after the burst').toBeGreaterThan(d0);
    if (hostileRole === 'ai') expect(d1 - d0, 'lab days during ' + secs.toFixed(0) + ' s').toBeGreaterThan(secs * 1.2 * 0.3);
    await s.close();
  }
});

/* ================================================================== 4. cheating commands */

test('A11 chromium local: hostile AI commands: unaffordable, unknown ids, other regions, replays, wild ids, lab-only messages, after the end', async ({ rig }) => {
  test.setTimeout(240000);
  const { s, ai, lab, hostile, victim } = await setup(rig, { hostile: 'ai' });
  await daysPass(lab, 4);
  await hostile.evaluate(() => { window.__bc.keep = true; });
  let cid = 500;                                                  // well above anything the page's own match has used
  const cmd = async (t, a, id) => { const my = id == null ? ++cid : id;
    return hostile.evaluate(async q => { const B = window.__bc, n0 = B.msgs.length; B.msg('cmd', { id: q.id, t: q.t, a: q.a });
      for (let i = 0; i < 40; i++) { await new Promise(r => setTimeout(r, 25)); for (let k = n0; k < B.msgs.length; k++) if (B.msgs[k].t === 'res' && B.msgs[k].d && B.msgs[k].d.id === q.id) return B.msgs[k].d; } return null; }, { id: my, t, a }); };
  const f0 = await aiFacts(lab), out = {};
  const U = await lab.evaluate(() => { const H = window.HTCore, g = H.G; return { dear: H.U.filter(u => !g.own[u.id]).sort((a, b) => b.c - a.c)[0].id, locked: H.U.find(u => (u.q || []).some(q => !g.own[q])).id, cheap: H.U.filter(u => !g.own[u.id] && (u.q || []).every(q => g.own[q])).sort((a, b) => a.c - b.c)[0], fin: Object.keys(H.FIN)[0], nReg: H.REG.length, empty: g.A.findIndex(x => !(x > 0)) }; });
  out.buyDear = await cmd('buy', { id: U.dear }); out.buyLocked = await cmd('buy', { id: U.locked });
  for (const id of ['zzz', '__proto__', 'constructor', 'toString', 'hasOwnProperty', '', 'a b', '../x', 123, null, { id: 'chat' }, ['chat'], 'x'.repeat(33)]) out['buy ' + JSON.stringify(id).slice(0, 20)] = await cmd('buy', { id });
  out.fin = await cmd('fin', { m: U.fin }); out.finProto = await cmd('fin', { m: '__proto__' }); out.finJunk = await cmd('fin', { m: 5 });
  for (const r of [-1, U.nReg, 99, 1.5, '0', null, 1e99, [0], { valueOf: 1 }]) out['push r=' + JSON.stringify(r)] = await cmd('op', { id: 'push', r });
  if (U.empty >= 0) out.pushEmpty = await cmd('op', { id: 'push', r: U.empty });
  out.seedNoExfil = await cmd('op', { id: 'seed', r: 0 });
  for (const id of ['bot', 'fire', 'choose', 'step', '__proto__', 'newGame', 5]) out['op ' + id] = await cmd('op', { id });
  for (const a of [{ rid: 999999 }, { rid: 0 }, { rid: -5 }, { rid: 1.5 }, { rid: '1' }, { id: 424242 }, { id: 0 }, { id: 1e12 }, { id: '__proto__' }, {}]) out['tap ' + JSON.stringify(a)] = await cmd('tap', a);
  for (const t of ['step', 'choose', 'fire', 'cheat', '__proto__', 'bot', 'attach', 'newGame']) out['type ' + t] = await cmd(t, { id: 'chat' });
  out.noArgs = await cmd('buy', null); out.arrArgs = await cmd('buy', ['chat']);
  out.wildId = await cmd('buy', { id: 'chat' }, 5e6); out.negId = await cmd('buy', { id: 'chat' }, -1); out.fracId = await cmd('buy', { id: 'chat' }, 600.5); out.strId = await cmd('buy', { id: 'chat' }, '601');
  const f1 = await aiFacts(lab);
  expect(f1.own.sort(), 'nothing was bought by a refused command').toEqual(f0.own.sort()); expect(f1.fin).toBe(null); expect(f1.copies).toEqual(f0.copies); expect(f1.pushK).toBe(-1);
  expect(f1.aicp, 'compute was not spent').toBeGreaterThanOrEqual(f0.aicp);
  for (const k of Object.keys(out)) if (out[k]) expect(out[k].ok, k + ' -> ' + JSON.stringify(out[k])).toBe(false);
  // a replay: the same command id twice is answered from memory and not run twice (a ring is only paid once)
  await waitFn(lab, () => Object.keys(window.HTCore.G.def.vsx.rings).length > 0, null, 90000).catch(() => {});
  const ringId = await lab.evaluate(() => +Object.keys(window.HTCore.G.def.vsx.rings)[0] || 0);
  if (ringId) { const a0 = await aiFacts(lab), id = ++cid; const r1 = await cmd('tap', { id: ringId }, id), a1 = await aiFacts(lab), r2 = await cmd('tap', { id: ringId }, id), r3 = await cmd('tap', { id: ringId }), a2 = await aiFacts(lab);
    out.ring = { first: r1, replay: r2, again: r3, taps: [a0.taps, a1.taps, a2.taps] };
    expect(r1.ok).toBe(true); expect(a2.taps, 'the ring was paid once').toBe(a0.taps + 1); expect(r3.ok).toBe(false); }
  else out.ring = 'no ring appeared in 90 s';
  // an honest buy still works after all of that (the wild id did not lock the page out)
  await waitFn(lab, c => window.HTCore.G.def.aicp >= c, U.cheap.c, 60000);
  const good = await cmd('buy', { id: U.cheap.id }); expect(good && good.ok, 'a real purchase still goes through: ' + JSON.stringify(good)).toBe(true);
  const again = await cmd('buy', { id: U.cheap.id }); expect(again.ok).toBe(false);
  // more than 30 commands in a second
  const burst = await hostile.evaluate(async base => { const B = window.__bc, n0 = B.msgs.length; for (let i = 0; i < 200; i++) B.msg('cmd', { id: base + i, t: 'op', a: { id: 'low' } }); await new Promise(r => setTimeout(r, 1200));
    const why = {}; for (let k = n0; k < B.msgs.length; k++) if (B.msgs[k].t === 'res') { const w = B.msgs[k].d.ok ? 'ok' : B.msgs[k].d.why; why[w] = (why[w] || 0) + 1; } return why; }, cid + 1); cid += 300;
  out.burst200 = burst; expect(burst.rate, 'commands refused for rate').toBeGreaterThanOrEqual(150); expect((burst.ok || 0)).toBeLessThanOrEqual(1);
  // messages only the lab may send, sent by the AI
  const vBefore = await state(victim), aBefore = await audit(victim);
  await inj(hostile, 'view', { n: 9e9, v: { day: 9999, cp: 1e9 } }); await inj(hostile, 'end', { kind: 'extinct', winner: 'ai', days: 1, report: null, bot: false }); await inj(hostile, 'st', { phase: 'paused', pauses: { ai: 2, lab: 0 }, pause: { by: 'ai', left: 45000 } });
  await inj(hostile, 'toast', { text: 'FORGED TOAST', kind: 'b' }); await inj(hostile, 'news', { text: 'FORGED NEWS', kind: 'b' }); await inj(hostile, 'go', { game: 2, name: 'x', origin: 'sv' }); await inj(hostile, 'again', {}); await inj(hostile, 'bot', {});
  await inj(hostile, 'res', { id: 1, ok: true, why: '' }); await inj(hostile, 'sync', { game: 1, cid: 0, lobby: { settings: { pace: 'fast', diff: 'hard' }, ai: { name: 'x', origin: 'sv' }, name: 'x' }, st: { phase: 'play', pauses: { ai: 2, lab: 0 } }, view: null, end: null });
  await inj(hostile, 'rematch', { yes: true }); await inj(hostile, 'swap', {}); await inj(hostile, 'start', { rev: 1, ms: 0 }); await inj(hostile, 'cancel', {});
  await sleep(700);
  const vAfter = await state(victim), body = await victim.evaluate(() => document.body.innerText);
  expect(vAfter.overlay, 'no overlay on the lab from AI-sent lab messages').toBe(null); expect(vAfter.end).toBe(null); expect(vAfter.over).toBe(null); expect(vAfter.hud.pauses).toBe(vBefore.hud.pauses);
  expect(body).not.toContain('FORGED'); expect(vAfter.day).toBeLessThan(5000);
  // after the end
  const r = await speedUp(lab, { untilOver: true, maxDays: 3000 }); await waitForEnd(victim);
  const fEnd = await aiFacts(lab);
  out.afterEnd = { buy: await cmd('buy', { id: U.dear }), op: await cmd('op', { id: 'low' }), fin: await cmd('fin', { m: U.fin }) };
  const fEnd2 = await aiFacts(lab);
  expect(fEnd2.own.sort()).toEqual(fEnd.own.sort()); expect(fEnd2.over).toBe(fEnd.over); expect(fEnd2.low).toBe(fEnd.low);
  for (const k of Object.keys(out.afterEnd)) expect(out.afterEnd[k] === null || out.afterEnd[k].ok === false, 'after the end: ' + k).toBe(true);
  note('A11', { replies: Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v && typeof v === 'object' && 'ok' in v ? (v.ok ? 'OK' : v.why) : v])), over: r.over });
  s.assertClean();
});

/* ================================================================== 5. what the AI page is told */

test('A12 chromium local: everything the AI page receives over a whole game, checked against what the lab keeps secret', async ({ rig }) => {
  test.setTimeout(420000);
  const s = await rig.twoPlayers(Object.assign({ browserType: 'chromium', transport: 'local' }, CHAN));
  await s.contexts[0].addInitScript(bcInit);
  const code = await createRoom(s.a, { name: 'Lab' }); await joinRoom(s.b, code, { name: 'Ai' });
  await setRole(s.a, 'lab'); const lab = s.a, ai = s.b;
  await aiSetup(ai, { name: 'Spy', origin: 'sv' }); await L(lab, SEL.pace('fast')).click();
  await ai.evaluate(() => { window.__bc.keep = true; });
  await ready(lab); await ready(ai); await Promise.all([waitForPlay(ai, { clear: true }), waitForPlay(lab, { clear: true })]);
  const secrets = [], choices = [];
  const sample = async () => { const x = await lab.evaluate(() => { const g = window.HTCore.G; if (!g || g.over || !g.def) return null; const D = g.def, sim = window.HTDefend.sim, hid = sim.MEAS.filter(m => D.own[m.id] && (m.tree === 'detect' || m.tree === 'align')).map(m => m.id);
    return { at: Date.now(), day: g.day, budget: g.cp, S: g.S, hidden: hid, hiddenNames: hid.map(id => sim.MI[id].name), aware: !!g.own.aware, uncaught: D.log.filter(l => !l.s).map(l => l.id), caught: D.log.filter(l => l.s > 0).map(l => l.id + ':' + l.s), pend: D.pend || '', luck: D.luck, pers: D.pers, see: D.see, nextEv: D.nextEv, tgt: D.tgt || null }; }); if (x) { secrets.push(x); trained = Math.max(trained, x.uncaught.length + x.caught.length); } };
  // the AI buys what it can (deception first, never "aware"), the lab funds measures and answers decisions on its sheet
  let trained = 0; const aiBuy = async () => { const u = await lab.evaluate(() => { const H = window.HTCore, g = H.G; if (!g || g.over || !g.def) return null; const D = g.def; const c = H.U.filter(u => u.id !== 'aware' && !g.own[u.id] && (u.q || []).every(q => g.own[q]) && D.aicp >= u.c).sort((a, b) => (b.t === 'str') - (a.t === 'str') || a.c - b.c)[0]; return c ? c.id : null; });
    if (u) await ai.evaluate(id => window.__bc.msg('cmd', { id: (window.__cid = (window.__cid || 0) + 1), t: 'buy', a: { id } }), u); return u; };
  let over = null, guard = 0;
  while (!over && guard++ < 400) {
    over = await lab.evaluate(() => { const g = window.HTCore.G; return !g || !g.def ? 'ended' : g.over || null; }); if (over) break;      // the game's own clock may end it between two steps
    const pend = await lab.evaluate(() => { const e = window.HTDefend.sim.pending(); return e ? { id: e.id, title: e.title, choices: e.choices.map(c => ({ label: c.label, desc: c.desc })) } : null; });
    if (pend) { await sample(); await lab.locator(SEL.labChoicesOk.css).first().waitFor({ state: 'visible', timeout: 8000 }).catch(() => {}); const label = await labDecide(lab, 0); if (label) choices.push({ day: (await labDay(lab)), id: pend.id, title: pend.title, label, all: pend.choices }); await sleep(300); continue; }
    await aiBuy();
    if (guard % 4 === 0) await labBuyCheapest(lab, { timeout: 500 }).catch(() => null);
    await sample();
    let r; try { r = await speedUp(lab, { days: 12, decide: false, gap: 120 }); } catch (e) { if (!/HTDefend.vs is false/.test(String(e.message))) throw e; r = { over: true }; } over = r.over;   // the game can end between two steps
    await sleep(250);
  }
  await waitForEnd(ai, { timeout: 30000 });
  const msgs = await ai.evaluate(() => window.__bc.msgs);
  // every key path the AI page was sent, with its types and a sample
  const paths = {};
  const walk = (v, p) => { const t = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v; const e = paths[p] = paths[p] || { types: {}, sample: undefined, n: 0 }; e.types[t] = 1; e.n++;
    if (t === 'array') { if (v.length) walk(v[0], p + '[]'); for (let i = 1; i < Math.min(v.length, 3); i++) walk(v[i], p + '[]'); } else if (t === 'object') for (const k of Object.keys(v)) walk(v[k], p + '.' + (/^\d+$/.test(k) ? '<n>' : k)); else if (e.sample === undefined || (t === 'string' && String(e.sample).length < 3)) e.sample = v; };
  for (const m of msgs) walk(m.d, m.t);
  const byType = {}; for (const m of msgs) byType[m.t] = (byType[m.t] || 0) + 1;
  const texts = [...new Set(msgs.filter(m => m.t === 'news' || m.t === 'toast').map(m => m.t + ': ' + m.d.text))];
  const all = JSON.stringify(msgs);
  // 1. the lab's budget: does any number the AI was sent track it?
  const numsAt = (lo, hi) => { const out = []; const rec = v => { if (typeof v === 'number') out.push(v); else if (v && typeof v === 'object') for (const k in v) rec(v[k]); }; for (const m of msgs) if (m.at >= lo && m.at <= hi) rec(m.d); return out; };
  let budgetHits = 0, budgetSamples = 0; const hitPaths = {};
  for (const sc of secrets) { if (!(sc.budget > 3) || Math.abs(sc.budget - Math.round(sc.budget)) < 1e-9) continue; budgetSamples++; const ns = numsAt(sc.at - 1500, sc.at + 1500);
    if (ns.some(n => Math.abs(n - sc.budget) < .06)) budgetHits++; }
  // 2. the exact evidence number while the AI does not own "aware"
  let sHits = 0, sSamples = 0; for (const sc of secrets) { if (sc.aware || Math.abs(sc.S - Math.round(sc.S / 20) * 20) < .06 || sc.S < 1) continue; sSamples++; const vs = msgs.filter(m => m.t === 'view' && Math.abs(m.at - sc.at) < 1500); if (vs.some(m => m.d.v.ev && (Math.abs(m.d.v.ev.lo - sc.S) < .06 || Math.abs(m.d.v.ev.hi - sc.S) < .06))) sHits++; }
  // 3. measures of the two secret trees, by id or by name
  const hidden = [...new Set(secrets.flatMap(sc => sc.aware ? [] : sc.hidden))], hiddenNames = [...new Set(secrets.flatMap(sc => sc.aware ? [] : sc.hiddenNames))];
  const leakedIds = hidden.filter(id => all.includes('"' + id + '"')), leakedNames = hiddenNames.filter(n => all.includes(n));
  // 4. decisions: the question's title goes to the AI; the choice and its effects should not
  const decLeaks = []; for (const c of choices) { for (const o of c.all) { if (o.label && all.includes(o.label)) decLeaks.push('label "' + o.label + '"'); if (o.desc && o.desc.length > 12 && all.includes(o.desc)) decLeaks.push('desc of "' + o.label + '"'); } if (all.includes('"' + c.id + '"')) decLeaks.push('event id ' + c.id); }
  const titlesSent = [...new Set(msgs.filter(m => m.t === 'st' && m.d.dec).map(m => m.d.dec.title))];
  // 5. catches: when does view.log[].caught turn true, and was the AI told in words at that moment?
  const catches = []; const seenC = {}; let lastTextAt = [];
  for (const m of msgs) { if (m.t === 'news' || m.t === 'toast') lastTextAt.push({ at: m.at, text: m.d.text });
    if (m.t === 'view' && Array.isArray(m.d.v.log)) for (const l of m.d.v.log) if (l.caught && !seenC[l.id]) { seenC[l.id] = 1; catches.push({ id: l.id, day: m.d.v.day, at: m.at }); } }
  for (const c of catches) { const near = msgs.filter(m => (m.t === 'news' || m.t === 'toast') && Math.abs(m.at - c.at) < 2500).map(m => m.d.text); c.told = near.filter(t => /caught|catch|found|audit|test/i.test(t)); }
  const unannounced = catches.filter(c => !c.told.length);
  // 6. other inner state of the rules
  const inner = ['luck', 'pers', 'nextEv', 'tgt', 'see', 'evSeen', 'budget', 'aicp', 'vsx', 'pend', 'mg', 'ml'].filter(k => all.includes('"' + k + '"'));
  const exactMeters = ['M', 'race', 'O', 'Al', 'roll', 'inc', 'cp'].filter(k => paths['view.v.' + k]);
  const report = { messages: msgs.length, byType, days: secrets.length ? secrets[secrets.length - 1].day : 0, over, decisions: choices.map(c => c.title + ' -> ' + c.label), titlesSentToAi: titlesSent,
    budget: { samples: budgetSamples, numbersWithin0_06: budgetHits }, exactEvidenceWithoutAware: { samples: sSamples, hits: sHits }, secretMeasures: { funded: hidden, idsSeenByAi: leakedIds, namesSeenByAi: leakedNames },
    decisionLeaks: [...new Set(decLeaks)], catches, catchesNotToldInWords: unannounced.map(c => c.id), innerKeysSeen: inner, exactNumbersInEveryView: exactMeters, viewKeys: Object.keys(paths).filter(p => /^view\.v\.[^.\[]+$/.test(p)).map(p => p.slice(7)),
    endReportKeys: Object.keys(paths).filter(p => /^end\.report\.[^.\[]+$/.test(p)).map(p => p.slice(11)), texts: texts.slice(0, 60) };
  fs.writeFileSync(path.join(OUT, 'ai-received.json'), JSON.stringify({ report, paths: Object.fromEntries(Object.entries(paths).map(([k, v]) => [k, { types: Object.keys(v.types).join('|'), n: v.n, sample: typeof v.sample === 'string' ? v.sample.slice(0, 80) : v.sample }])) }, null, 1));
  note('A12 purchases', { trainedInTheGame: trained, catches: catches.length });
  note('A12', report);
  expect(trained, 'the purchases of the AI page really reached the game').toBeGreaterThan(5);
  expect(msgs.length).toBeGreaterThan(50); expect(choices.length, 'at least one decision was answered').toBeGreaterThan(0);
  expect(leakedIds, 'ids of secret (detection / alignment) measures sent to an AI without "aware"').toEqual([]);
  expect(leakedNames).toEqual([]);
  expect(report.decisionLeaks, 'decision choices or effects sent to the AI').toEqual([]);
  expect(sHits, 'exact evidence sent to an AI without "aware"').toBe(0);
  expect(inner).toEqual([]);
  s.assertClean();
});

/* ================================================================== 6. a lab that lies */

test('A13 chromium local: a lab page that lies: contradicting views, false replies, an early end, a false draw, an endless pause; what the AI page shows', async ({ rig }) => {
  test.setTimeout(240000);
  const out = {};
  {
    const { s, ai, lab, hostile, victim } = await setup(rig, { hostile: 'lab' });
    await daysPass(lab, 5);
    const base = await hostile.evaluate(() => window.HTDefend.sim.ai.view());
    const send = (n, patch) => hostile.evaluate(a => { const v = Object.assign(JSON.parse(JSON.stringify(a.base)), a.patch); window.__bc.msg('view', { n: a.n, v }); }, { base, n, patch });
    const see = () => victim.evaluate(() => ({ day: window.HTCore.G.day, cp: window.HTCore.G.cp, own: Object.keys(window.HTCore.G.own).length, date: document.querySelector('#mDate').textContent, cpv: document.querySelector('#cpv').textContent, name: document.querySelector('#mName').textContent }));
    // time runs backwards, compute jumps, upgrades vanish, the model's name changes: all drawn as sent
    await send(1e9, { day: 300, cp: 900, own: { chat: 1, cot: 1, syco: 1 } }); await sleep(300); const v1 = await see();
    await send(1e9 + 1, { day: 20, cp: 3, own: {}, name: 'Other' }); await sleep(300); const v2 = await see();
    await send(1e9 + 2, { day: -5, cp: -100, own: { chat: 1 }, A: 'x', C: null, wC: 7, O: 1e9, Al: -4, ev: { lo: 90, hi: 10 } }); await sleep(300); const v3 = await see();
    out.contradict = { v1, v2, v3, overlay: (await state(victim)).overlay }; note('A13 contradicting views', out.contradict);
    expect(v1.day).toBe(300); expect(v2.day).toBe(20); expect(v2.own).toBe(0); expect(v3.day).toBe(0); expect(v3.cp).toBe(0);
    // a reply "ok" for a purchase the lab never made
    await hostile.evaluate(() => { window.__bc.rewrite = f => f && f.k === 'm' && f.t === 'res' ? { k: 'm', t: 'res', d: { id: f.d.id, ok: true, why: '' } } : undefined; });
    await send(1e9 + 3, { day: 21, cp: 9999 });
    await sleep(300); note('A13 before the false ok', await see());
    await openDrawer(victim); const node = victim.locator('#grid .u.can').first(); const uid = await node.getAttribute('data-u', { timeout: 8000 }); await node.click({ timeout: 8000 }); await victim.locator('#buyB').click({ timeout: 8000 }); await sleep(700); note('A13', 'buy pressed for ' + uid);
    out.falseOk = { id: uid, ownedOnAiPage: await victim.evaluate(id => !!window.HTCore.G.own[id], uid), ownedOnLab: await lab.evaluate(id => !!window.HTCore.G.own[id], uid), buttonNow: await victim.locator('#buyB').innerText({ timeout: 1500 }).catch(() => '(gone)'), note: await victim.locator('#det .dnote').innerText({ timeout: 1500 }).catch(() => '') };
    await closeDrawer(victim);
    // an end the rules never reached, with a winner that does not fit the ending: refused
    await inj(hostile, 'end', { kind: 'extinct', winner: 'lab', days: 5, report: null, bot: false }); await inj(hostile, 'end', { kind: 'abandoned', winner: null, days: 5, report: null, bot: false }); await sleep(300);
    expect((await state(victim)).end, 'an end whose winner does not fit is refused').toBe(null);
    // an early end that is well formed: the AI page has no way to know
    await inj(hostile, 'end', { kind: 'shutdown', winner: 'lab', days: 21, report: null, bot: false });
    const e = await waitForEnd(victim); out.earlyEnd = e.end; expect(e.end.result).toBe('lost');
    expect(await lab.evaluate(() => window.HTCore.G.over || null), 'the real game on the lying lab is still running').toBe(null);
    out.rematchAfterFalseEnd = await victim.locator('#vsRe').isEnabled();
    s.assertClean(); await s.close();
  }
  {
    // a lab that is losing calls a draw with an ending the page does not know
    const { s, ai, lab, hostile, victim } = await setup(rig, { hostile: 'lab' });
    await daysPass(lab, 3);
    await inj(hostile, 'end', { kind: 'timeout', winner: null, days: 9, report: { timeUp: true }, bot: false });
    const e = await waitForEnd(victim); out.falseDraw = e.end; expect(e.end.result).toBe('draw');
    s.assertClean(); await s.close();
  }
  {
    // an endless pause: the lab re-sends "paused" before the count ends, and says it has pauses left
    const { s, ai, lab, hostile, victim } = await setup(rig, { hostile: 'lab' });
    await daysPass(lab, 3);
    const seen = [];
    for (let i = 0; i < 4; i++) { await inj(hostile, 'st', { phase: 'paused', pauses: { ai: 2, lab: 2 }, pause: { by: 'lab', left: 45000 } }); await sleep(1500); const v = await state(victim); seen.push(v.overlay ? v.overlay.title + ' ' + v.overlay.count + ' / ' + v.overlay.sub : 'none'); }
    const v = await state(victim);
    out.endlessPause = { seen, buttons: v.overlay && v.overlay.buttons, leaveInHudReachable: await victim.locator('#vsQuit').isVisible() };
    expect(v.overlay.title).toBe('Paused'); expect(+v.overlay.count).toBeGreaterThan(40);
    // can the AI player still get out? Escape, then the Leave button behind the notice
    await victim.keyboard.press('Escape'); await sleep(200);
    const stillUp = (await state(victim)).overlay;
    const canClickLeave = await victim.locator('#vsQuit').click({ timeout: 1500 }).then(() => true, () => false);
    out.endlessPause.escapeCloses = !stillUp; out.endlessPause.leaveClickable = canClickLeave;
    // the "bot" order: the lab can throw the AI player out at any time
    await inj(hostile, 'st', { phase: 'play', pauses: { ai: 2, lab: 2 } }); await sleep(300);
    await inj(hostile, 'bot', {}); const e = await waitForEnd(victim); out.botOrder = e.end; expect(e.end.result).toBe('abandoned');
    s.assertClean(); await s.close();
  }
  note('A13', out);
});

/* ================================================================== 7. emotes and pauses */

test('A14 chromium local: emote and pause abuse', async ({ rig }) => {
  test.setTimeout(240000);
  const out = {};
  {
    const { s, ai, lab, hostile, victim } = await setup(rig, { hostile: 'ai' });
    await daysPass(lab, 2);
    // 600 emotes in 6 seconds, with ids in and out of range
    const shown = []; let stop = false;
    const watch = (async () => { while (!stop) { const t = await victim.evaluate(() => { const b = document.querySelector('#vsBub'); return b && !b.hidden ? b.textContent : ''; }).catch(() => ''); if (t && shown[shown.length - 1] !== t) shown.push(t); await sleep(60); } })();
    await victim.evaluate(() => { window.__bubN = 0; const b = document.querySelector('#vsBub'); new MutationObserver(() => { window.__bubN++; }).observe(b, { childList: true, characterData: true, subtree: true }); });
    await hostile.evaluate(async () => { const ids = [0, 1, 2, 3, 4, 5, 6, 7, 8, -1, 1.5, '0', null, 99, {}, [1], 1e9]; for (let i = 0; i < 600; i++) { window.__bc.msg('emote', { id: ids[i % ids.length] }); if (i % 10 === 9) await new Promise(r => setTimeout(r, 100)); } });
    await sleep(500); stop = true; await watch;
    const writes = await victim.evaluate(() => window.__bubN), list = await victim.evaluate(() => window.VSMatch.EMOTES.ai);
    out.emoteFlood = { sent: 600, bubbleWrites: writes, distinctTextsSeen: [...new Set(shown)] };
    expect(writes, 'emotes shown in about 6.5 s (at most one every 1.5 s)').toBeLessThanOrEqual(6);
    for (const t of new Set(shown)) expect(list.map(x => 'Mallory: ' + x), 'only lines from the fixed list are shown').toContain(t);
    // pause: 100 "pause on" at once, then on/off in a loop: two pauses in all, each ended only by its owner
    const d0 = await labDay(lab);
    await hostile.evaluate(() => { for (let i = 0; i < 100; i++) window.__bc.msg('pause', { on: true }); });
    await expect(L(victim, 'overlayTitle')).toHaveText('Paused', { timeout: 5000 });
    const p1 = await state(victim); out.pause1 = { text: p1.overlay.text, sub: p1.overlay.sub, buttons: p1.overlay.buttons, count: p1.overlay.count };
    expect(p1.overlay.buttons, 'the lab cannot end the AI\'s pause, and has no button that pretends to').toEqual([]);
    await hostile.evaluate(async () => { for (let i = 0; i < 40; i++) { window.__bc.msg('pause', { on: false }); window.__bc.msg('pause', { on: true }); await new Promise(r => setTimeout(r, 50)); } window.__bc.msg('pause', { on: false }); });
    await sleep(600);
    const p2 = await state(victim); out.afterLoop = { overlay: p2.overlay && p2.overlay.title, aiPausesLeftOnLab: await lab.evaluate(() => document.querySelector('#vsOvS') ? document.querySelector('#vsOvS').textContent : '') };
    // by now both AI pauses are used: more "pause on" does nothing and the clock runs
    await hostile.evaluate(() => { for (let i = 0; i < 50; i++) window.__bc.msg('pause', { on: true }); }); await sleep(500);
    const p3 = await state(victim); expect(p3.overlay, 'no third pause').toBe(null);
    const d1 = await daysPass(lab, 3); expect(d1).toBeGreaterThan(d0);
    // the lab pauses; the AI tries to end the lab's pause and to pause on top of it
    await L(victim, 'hudPause').click(); await expect(L(victim, 'overlayTitle')).toHaveText('Paused');
    await hostile.evaluate(() => { for (let i = 0; i < 20; i++) { window.__bc.msg('pause', { on: false }); window.__bc.msg('pause', { on: true }); } }); await sleep(500);
    const p4 = await state(victim); expect(p4.overlay && p4.overlay.title, 'the lab\'s own pause stands').toBe('Paused'); expect(p4.overlay.text).toBe('You paused the game.');
    out.labPauseHeld = { count: p4.overlay.count, hudPausesLeft: p4.hud.pauses };
    await L(victim, SEL.overlayBtn('resume')).click(); await expect(L(victim, 'overlay')).toBeHidden();
    // total time the AI can hold the clock with its two pauses: 2 x 45 s, then nothing
    out.maxHold = 'two pauses of 45 s each per player per game; a third request is ignored';
    s.assertClean(); await s.close();
  }
  {
    // pause during a decision, and emotes while paused / over
    const { s, ai, lab, hostile, victim } = await setup(rig, { hostile: 'ai' });
    const r = await speedUp(lab, { days: 400, decide: false, gap: 40 });
    const pend = await lab.evaluate(() => !!window.HTDefend.sim.pending());
    if (pend) { await expect(lab.locator(SEL.labChoicesOk.css).first()).toBeVisible({ timeout: 8000 });
      const t0 = await lab.locator('#vsDecT').innerText({ timeout: 1500 }).catch(() => '');
      await hostile.evaluate(() => { for (let i = 0; i < 20; i++) window.__bc.msg('pause', { on: true }); }); await sleep(600);
      const st2 = await state(victim); out.pauseDuringDecision = { overlay: st2.overlay && st2.overlay.title, modal: st2.modalTitle, timer: t0 + ' -> ' + (await lab.locator('#vsDecT').innerText({ timeout: 1500 }).catch(() => '')), pausesLeft: st2.hud.pauses };
      expect(st2.overlay, 'no pause notice over the lab\'s decision').toBe(null); expect(st2.modalOpen).toBe(true);
      const label = await labDecide(lab, 0); expect(label).toBeTruthy(); }
    else out.pauseDuringDecision = 'no decision came up in ' + r.stepped + ' days';
    s.assertClean(); await s.close();
  }
  note('A14', out);
});

/* ================================================================== 8. a page that never answers */

test('A15 chromium local: a hostile AI page that goes silent, comes back, goes silent again: link lost, the wait is counted over the whole game, then the bot', async ({ rig }) => {
  test.setTimeout(300000);
  const { s, ai, lab, hostile, victim } = await setup(rig, { hostile: 'ai', ignore: [/VSNet handler/] });
  await daysPass(lab, 3);
  const silent = on => hostile.evaluate(on => { window.__bc.mute = on ? () => true : null; window.__bc.deaf = on ? () => true : null; }, on);
  const t0 = Date.now(); await silent(true);
  await expect(L(victim, 'overlayTitle'), 'the lab is told within the 6 s of silence the link allows').toHaveText('Link lost', { timeout: 9000 });
  const tLost = (Date.now() - t0) / 1000, o1 = await state(victim), dStop = await labDay(lab);
  await sleep(18000);
  const o2 = await state(victim);
  expect(await labDay(lab), 'the clock is stopped while the link is lost').toBe(dStop);
  expect(+o2.overlay.count).toBeLessThan(+o1.overlay.count - 15);
  await silent(false);
  await expect(L(victim, 'overlay'), 'play goes on when the page answers again').toBeHidden({ timeout: 20000 });
  const away1 = (Date.now() - t0) / 1000 - tLost;
  await daysPass(lab, 3);
  const t1 = Date.now(); await silent(true);
  await expect(L(victim, 'overlay')).toBeVisible({ timeout: 9000 });       // the hidden notice still holds the old words
  await expect(L(victim, 'overlayTitle')).toHaveText('Link lost', { timeout: 9000 });
  const o3 = await state(victim);
  // the count starts from what is left of the 60 s, not from 60 again
  expect(+o3.overlay.count, 'second drop: the count carries on from the first (' + away1.toFixed(0) + ' s away)').toBeLessThanOrEqual(61 - Math.floor(away1) + 2);
  await expect(L(victim, SEL.overlayBtn('bot')), 'the bot is offered once 60 s have been lost in all').toBeVisible({ timeout: (62 - away1) * 1000 + 8000 });
  const tBot = (Date.now() - t1) / 1000, o4 = await state(victim);
  note('A15', { secondsToLinkLost: +tLost.toFixed(1), first: { title: o1.overlay.title, count: o1.overlay.count, text: o1.overlay.text, sub: o1.overlay.sub, buttons: o1.overlay.buttons }, awayFirst: +away1.toFixed(1), secondCountStartsAt: o3.overlay.count, botOfferedAfterSecondDropSeconds: +tBot.toFixed(1), gone: { title: o4.overlay.title, text: o4.overlay.text, sub: o4.overlay.sub, buttons: o4.overlay.buttons } });
  await L(victim, SEL.overlayBtn('bot')).click();
  await expect(L(victim, 'overlay')).toBeHidden({ timeout: 5000 });
  await expect(L(victim, 'hudOpp')).toHaveText('The bot');
  const r = await speedUp(lab, { untilOver: true, maxDays: 3000 });
  const e = await waitForEnd(victim);
  expect(await victim.locator('#vsEBot').isVisible(), 'the end screen says the bot finished it').toBe(true);
  expect(await victim.locator('#shr').count(), 'no share line for a match the bot finished').toBe(0);
  expect(await victim.locator('#vsRe').isDisabled()).toBe(true);
  note('A15', { over: r.over, end: e.end });
});

test('A16 chromium local: a hostile lab page that goes silent: link lost, then "Match abandoned" after 60 s', async ({ rig }) => {
  test.setTimeout(200000);
  const { s, ai, lab, hostile, victim } = await setup(rig, { hostile: 'lab', hostileCreates: true, ignore: [/VSNet handler/] });
  await daysPass(lab, 3);
  const t0 = Date.now();
  await hostile.evaluate(() => { window.__bc.mute = () => true; window.__bc.deaf = () => true; });
  await expect(L(victim, 'overlayTitle')).toHaveText('Link lost', { timeout: 9000 });
  const tLost = (Date.now() - t0) / 1000, o1 = await state(victim);
  const e = await waitForEnd(victim, { timeout: 75000 });
  const tEnd = (Date.now() - t0) / 1000;
  note('A16', { secondsToLinkLost: +tLost.toFixed(1), overlay: { title: o1.overlay.title, count: o1.overlay.count, text: o1.overlay.text, sub: o1.overlay.sub, buttons: o1.overlay.buttons }, secondsToEnd: +tEnd.toFixed(1), end: e.end });
  expect(e.end.result).toBe('abandoned'); expect(tEnd).toBeGreaterThan(55); expect(tEnd).toBeLessThan(75);
  expect(await victim.locator('#vsRe').isDisabled()).toBe(true);
});

test('A17 chromium local: a hostile lab that keeps the link alive but stops answering: what the AI page shows', async ({ rig }) => {
  test.setTimeout(200000);
  const { s, ai, lab, hostile, victim } = await setup(rig, { hostile: 'lab', hostileCreates: true });
  await daysPass(lab, 6);
  // heartbeats still go out; every match message is dropped
  await hostile.evaluate(() => { window.__bc.mute = f => !!f && (f.k === 'm' || f.k === 'c'); });
  await sleep(1000);
  const v0 = await state(victim), t0 = Date.now();
  await openDrawer(victim); await victim.locator('#grid .u.can, #grid .u:not(.own):not(.lock)').first().click();
  const canBuy = await victim.locator('#buyB').isEnabled().catch(() => false);
  let buyNote = '(nothing affordable)';
  if (canBuy) { await victim.locator('#buyB').click(); await expect(victim.locator('#buyB')).toHaveText('Training'); await expect(victim.locator('#det .dnote')).toBeVisible({ timeout: 8000 }); buyNote = await victim.locator('#det .dnote').innerText(); }
  await closeDrawer(victim);
  await L(victim, 'hudPause').click(); await sleep(800);
  const afterPause = await state(victim);
  await sleep(Math.max(0, 25000 - (Date.now() - t0)));
  const v1 = await state(victim);
  note('A17', { dayThen: v0.day, dayAfter25s: v1.day, labDayNow: await labDay(lab), net: v1.hud.net, overlay: v1.overlay, buyNote, pauseClick: { overlay: afterPause.overlay, bubble: await victim.locator('#vsBub').innerText({ timeout: 1500 }).catch(() => '') }, pausesShown: v1.hud.pauses });
  expect(v1.day, 'the AI page is frozen on the last day it was sent').toBe(v0.day);
  if (canBuy) expect(buyNote).toMatch(/No answer from the lab/);
  // Was BUG H-2, fixed in versus/match.js on 16 Dec: after 25 s without a single message from a lab whose heartbeat still answers, the AI page should say so
  expect(v1.overlay !== null || v1.hud.net !== 'Connected', 'BUG H-2: nothing on the AI page says the lab has stopped answering (still "Connected", no notice)').toBe(true);
});
