'use strict';
/* Helpers for the reload specs (reload-*.spec.js). Test side only: nothing here patches a game file.
 *
 * Work-arounds for the shared rig (lib.js is not edited):
 *  - lib.speedUp() calls window.HTDefend.sim.step(). During a versus game that object is now a guard whose step/choose
 *    return false ("the match does these"), so speedUp() makes no day pass. stepDays()/runToEnd() below call the real
 *    rules instance instead: Object.getPrototypeOf(window.HTDefend.sim) (the guard is made with Object.create(real)).
 *  - the "Join room CODE?" card of a ?room= link is not known to lib.js: joinIfAsked() clicks #vsJoinC.
 *  - RELOAD_CHANNEL=chromium launches the full Chromium build when the headless shell is not installed.
 */
const fs = require('fs');
const path = require('path');
const lib = require('../lib');
const { expect, L, SEL, state, sleep, createRoom, joinRoom, waitLinked, setRole, aiSetup, ready, waitForPlay,
  aiBuyCheapest, waitAiOwned, labBuyCheapest, labDecide, waitForEnd } = lib;

const OUTDIR = path.join(lib.OUT, 'reload');
const PACE = 1.2;                         // game days a second at the standard pace
const T0 = Date.now();
const DEBUG = !!process.env.RELOAD_DEBUG;
const log = (...a) => { if (DEBUG) console.log('   [' + ((Date.now() - T0) / 1000).toFixed(1) + ']', ...a); };

function browsersDir() { return process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(process.env.LOCALAPPDATA || '', 'ms-playwright'); }
function installed(re) { let names = []; try { names = fs.readdirSync(browsersDir()); } catch (e) {} return names.some(n => re.test(n) && fs.existsSync(path.join(browsersDir(), n, 'INSTALLATION_COMPLETE'))); }
/* the full Chromium build (new headless mode) when the headless shell is not installed, or when RELOAD_CHANNEL / VS_CHANNEL says so */
function launchOptions(bt) { if (bt && bt !== 'chromium') return undefined; const ch = process.env.RELOAD_CHANNEL || process.env.VS_CHANNEL || (!installed(/^chromium_headless_shell-/) && installed(/^chromium-/) ? 'chromium' : ''); return ch ? { channel: ch } : undefined; }
function engineInstalled(bt) { return bt === 'chromium' ? installed(/^chromium(_headless_shell)?-/) : bt === 'firefox' ? installed(/^firefox-/) : installed(/^webkit-/); }

/* ------------------------------------------------------------------ what a page shows */
/* One word for the screen a page is on, read from the DOM only. */
function MODE() {
  const v = e => !!e && !e.hidden && !e.closest('[hidden]'), q = s => document.querySelector(s), t = s => { const e = q(s); return v(e) ? e.textContent.trim() : ''; };
  const H = window.HTCore, V = window.HTVersus; if (!H || !V) return 'loading';
  const ovT = t('#vsOvT');
  if (v(q('#vsOv'))) { if (/Get ready/.test(ovT)) return 'countdown'; if (ovT === 'Paused') return 'paused'; if (/deciding/.test(ovT)) return 'deciding';
    if (ovT === 'Link lost') return 'dropped'; if (/ is gone$/.test(ovT)) return 'gone'; return 'overlay:' + ovT; }
  if (document.body.classList.contains('vsg')) { const d = q('#vsDecT'); if (v(d) && /^Time to decide/.test(d.textContent)) return 'deciding';
    if (v(q('#mod')) && /did not load/.test(t('#modc h2'))) return 'message:' + t('#modc h2'); return 'play'; }
  if (v(q('#vsEHow'))) return 'end';
  if (v(q('#vsCodeBig'))) return 'lobby';
  if (v(q('#vsJoinC'))) return 'joincard';
  if (v(q('#vsCreate'))) return 'entry';
  if (v(q('#vsWM'))) return (q('#vsWM').getAttribute('role') === 'alert' ? 'message:' : 'wait:') + (t('#vsWT') || t('#modc h2'));
  if (v(q('#modc [data-m="vs"]'))) return 'menu';
  if (H.G && !H.vs) return 'single';
  return 'other';
}
async function modeOf(page) { try { return await page.evaluate(MODE); } catch (e) { return 'nav'; } }
const matches = (m, want) => [].concat(want).some(w => typeof w === 'string' ? m === w : w.test(m));
/* waitMode(page, want, timeout, what, bad): want / bad are strings or RegExps. A mode in `bad` that stays for 2 s fails at once. */
async function waitMode(page, want, timeout, what, bad) {
  const end = Date.now() + (timeout || 20000); let m = '', badSince = 0;
  for (;;) {
    m = await modeOf(page);
    if (matches(m, want)) return m;
    if (bad && matches(m, bad)) { if (!badSince) badSince = Date.now(); else if (Date.now() - badSince > 2000) break; } else badSince = 0;
    if (Date.now() > end) break;
    await sleep(100);
  }
  const st = await state(page).catch(() => null);
  throw new Error((what || 'page') + ': wanted ' + [].concat(want).join(' | ') + ', but it shows "' + m + '". ' +
    JSON.stringify(st && { url: st.url, day: st.day, vs: st.vs, modalTitle: st.modalTitle, overlay: st.overlay, lobby: st.lobby, hud: st.hud, end: st.end, message: st.message }));
}
/* ui(page): lib.state() plus the things a reload test needs. */
async function ui(page) {
  const st = await state(page);
  const x = await page.evaluate(() => {
    const v = e => !!e && !e.hidden && !e.closest('[hidden]'), q = s => document.querySelector(s);
    let snap = null; try { const t = sessionStorage.getItem('vs.snap'); snap = t ? ((JSON.parse(t).m || {}).role || '?') : null; } catch (e) { snap = 'bad'; }
    let keys = []; try { keys = Object.keys(sessionStorage).sort(); } catch (e) {}
    const d = q('#vsDecT'), mc = q('#modc');
    return { decT: v(d) ? d.textContent : '', snap, keys, search: location.search, h2: v(q('#mod')) && mc && mc.querySelector('h2') ? mc.querySelector('h2').textContent.trim() : '',
      choices: v(q('#mod')) ? document.querySelectorAll('#modc .ch [data-c]').length : 0, modalText: v(q('#mod')) && mc ? mc.innerText.replace(/\s+/g, ' ').trim().slice(0, 400) : '',
      resumeBtn: v(q('#vsOvB [data-a="resume"]')), single: !!(window.HTCore && window.HTCore.G && !window.HTCore.vs) };
  });
  return Object.assign(st, x, { mode: await modeOf(page) });
}
const secsOf = u => u && u.overlay && /^\d+$/.test(u.overlay.count) ? Number(u.overlay.count) : u && /(\d+) s/.test(u.decT || '') ? Number(/(\d+) s/.exec(u.decT)[1]) : null;

/* The lab's page holds the rules: the truth about the game. */
const fpLab = page => page.evaluate(() => { const H = window.HTCore, G = H && H.G; if (!G || !G.def) return null;
  const ks = o => Object.keys(o || {}).filter(k => o[k]).sort();
  return { day: G.day, own: ks(G.own), meas: ks(G.def.own), budget: G.cp, aicp: G.def.aicp, M: G.def.M, over: G.over || null, bot: !!G.def.bot, name: G.name }; });
/* The AI's page holds a picture built from the last view. */
const fpAi = page => page.evaluate(() => { const H = window.HTCore, G = H && H.G; if (!G || !G.vs || H.vs !== 'ai') return null;
  const ks = o => Object.keys(o || {}).filter(k => o[k]).sort();
  return { day: G.day, own: ks(G.own), cp: G.cp, over: G.over || null, name: G.name }; });
async function snapBoth(c) {
  const [lab, ai, labUi, aiUi] = await Promise.all([fpLab(c.lab), fpAi(c.ai), ui(c.lab), ui(c.ai)]);
  return { t: Date.now(), lab, ai, labUi, aiUi };
}

/* ------------------------------------------------------------------ a room with two players */
async function loaded(page) {
  await page.waitForFunction(() => !!(window.HTCore && window.HTVersus && window.VSNet && window.VSMatch), null, { polling: 100, timeout: 30000 });
}
/* boot(rig, { browserType, transport, creator: 'ai'|'lab', diff }) -> c = { s, a, b, code, ai, lab, creator, transport }
 * a ("Ada") creates the room and takes the side `creator`; b ("Bob") joins. Both sit in the lobby, not ready. */
async function boot(rig, o) {
  const s = await rig.twoPlayers({ browserType: o.browserType || 'chromium', transport: o.transport || 'local', launchOptions: launchOptions(o.browserType || 'chromium'), ignoreErrors: o.ignoreErrors });
  const a = s.a, b = s.b;
  const code = await createRoom(a, { name: 'Ada', timeout: 60000 });
  await joinRoom(b, code, { name: 'Bob', timeout: 60000 });
  await waitLinked(a, 60000);
  expect(await setRole(a, o.creator)).toBe(o.creator);
  const c = { s, a, b, code, creator: o.creator, transport: o.transport || 'local', ai: o.creator === 'ai' ? a : b, lab: o.creator === 'ai' ? b : a, game: 0 };
  if (o.diff) { await lib.setSettings(a, { diff: o.diff }); await sleep(200); }
  await aiSetup(c.ai, { name: 'Rig-1', origin: 'sv' });
  return c;
}
const nameOf = (c, page) => page === c.a ? 'Ada' : 'Bob';
async function start(c) {
  await ready(c.a); await ready(c.b);
  const [x, y] = await Promise.all([waitForPlay(c.a, { timeout: 30000 }), waitForPlay(c.b, { timeout: 30000 })]);
  c.game++;
  expect(await fpLab(c.lab), 'the lab page runs the rules').not.toBeNull();
  expect((await state(c.ai)).vs).toBe('ai'); expect((await state(c.lab)).vs).toBe('lab');
  return [x, y];
}

/* ------------------------------------------------------------------ making game time pass (the real rules instance, see the top comment) */
async function stepDays(lab, n, o) {
  const decide = !o || o.decide !== false;
  return lab.evaluate(a => { const D = window.HTDefend, G = window.HTCore.G; if (!D || !D.vs || !G || !G.def) return { n: 0, gone: true };
    const real = Object.getPrototypeOf(D.sim); let n = 0, guard = 0;
    while (n < a.n && !G.over && guard++ < 10000) { const e = real.pending();
      if (e) { if (!a.decide) break; const k = e.choices.findIndex(ch => { const ok = real.choiceOk(ch); return ok && ok.tree && ok.cost; }); if (k < 0 || !real.choose(e, k)) G.def.pend = ''; continue; }
      real.step(); n++; }
    const e = real.pending();
    return { n, day: G.day, over: G.over || null, pending: e ? String(e.title || e.id) : '' }; }, { n, decide });
}
/* both pages in 'play': answers an open lab decision by clicking its sheet */
async function settle(c, timeout) {
  const end = Date.now() + (timeout || 20000);
  for (;;) {
    const ml = await modeOf(c.lab), ma = c.bot ? 'play' : await modeOf(c.ai);
    if (ml === 'play' && ma === 'play') {
      const pend = await c.lab.evaluate(() => { const D = window.HTDefend; try { return !!(D && D.vs && D.sim.pending()); } catch (e) { return false; } });
      if (!pend) return;
    }
    if (ml === 'deciding') await labDecide(c.lab).catch(() => null);
    if (Date.now() > end) throw new Error('settle: the game is not running. lab shows "' + ml + '", AI shows "' + ma + '"');
    await sleep(150);
  }
}
async function waitDay(page, above, timeout, what) {
  await page.waitForFunction(d => { const H = window.HTCore, G = H && H.G; return !!G && G.day > d; }, above, { polling: 100, timeout: timeout || 8000 })
    .catch(() => { throw new Error((what || 'page') + ': the clock is not running (still day ' + above + ' after ' + (timeout || 8000) + ' ms)'); });
}
/* the day on this page does not move for ms */
async function frozen(page, ms, what) {
  const d0 = await page.evaluate(() => window.HTCore.G.day); await sleep(ms);
  const d1 = await page.evaluate(() => window.HTCore.G.day);
  expect(d1, (what || 'page') + ': the clock must be stopped (day ' + d0 + ' -> ' + d1 + ' in ' + ms + ' ms)').toBe(d0);
  return d1;
}

/* ------------------------------------------------------------------ commands */
/* The AI trains its cheapest upgrade through its own drawer; the lab's rules must have it, and the AI's page must show it. */
async function aiBuy(c) {
  let err = null;
  for (let tries = 0; tries < 3; tries++) {
    try {
      for (let i = 0; i < 80; i++) {
        await settle(c);
        const p = await c.ai.evaluate(() => { const H = window.HTCore, G = H.G; const u = H.U.filter(u => !G.own[u.id] && (u.q || []).every(q => G.own[q])).sort((a, b) => a.c - b.c)[0]; return u ? { id: u.id, c: u.c, cp: G.cp } : null; });
        if (!p) return null;
        if (p.cp >= p.c + .5) break;
        await stepDays(c.lab, 4); await sleep(350);
      }
      await settle(c);
      const b = await aiBuyCheapest(c.ai, { timeout: 15000 });
      if (!b) return null;
      await waitAiOwned(c.lab, b.id);
      expect((await fpLab(c.lab)).own, 'the lab rules hold the upgrade the AI trained').toContain(b.id);
      await expect.poll(async () => ((await fpAi(c.ai)) || { own: [] }).own, { timeout: 5000, message: 'the AI page shows the upgrade as trained' }).toContain(b.id);
      return b;
    } catch (e) { err = e; log('aiBuy retry:', String(e.message).split('\n')[0]); await c.ai.keyboard.press('Escape').catch(() => {}); await lib.L(c.ai, 'drawerClose').click({ timeout: 800 }).catch(() => {}); await sleep(400); }
  }
  throw err;
}
const TREE = { govern: 'Governance', contain: 'Containment', detect: 'Detection', align: 'Alignment' };
/* What the AI's World report says the lab has done: { govern: { text, n }, ... } */
async function aiReport(c) {
  let err = null;
  for (let tries = 0; tries < 4; tries++) {
    try {
      await settle(c);
      await c.ai.bringToFront().catch(() => {});
      await c.ai.locator('#wBtn').click({ timeout: 4000 });
      await c.ai.locator('#vsheet[data-kind="world"] .vlab').waitFor({ state: 'visible', timeout: 3000 });
      const rows = await c.ai.evaluate(() => { const o = {}; document.querySelectorAll('#vsheet .vlab > div').forEach(d => { const b = d.querySelector('b'), n = d.querySelector('.num');
        if (b) o[b.textContent.trim()] = { text: d.firstElementChild.textContent.replace(b.textContent, '').trim(), n: Number(n ? n.textContent : NaN) }; }); return o; });
      await c.ai.locator('#vsheet [data-esc]').first().click({ timeout: 3000 });
      const out = {}; for (const k of Object.keys(TREE)) out[k] = rows[TREE[k]] || null;
      return out;
    } catch (e) { err = e; log('aiReport retry:', String(e.message).split('\n')[0]); await c.ai.keyboard.press('Escape').catch(() => {}); await sleep(400); }
  }
  throw err;
}
/* The lab funds its cheapest measure through its own drawer. With seen (default), the AI's World report must show what the AI may know:
 * one more measure in that tree; its name only for laws and containment (or when the AI has trained "aware"). */
async function labEnact(c, o) {
  const seen = !(o && o.seen === false) && !c.bot;
  let err = null;
  for (let tries = 0; tries < 3; tries++) {
    try {
      for (let i = 0; i < 80; i++) {
        await settle(c);
        const ok = await c.lab.evaluate(() => { const sim = window.HTDefend.sim; return sim.MEAS.some(m => { const q = sim.quote(m.id); return q.ok && !q.own && !q.fatal; }); });
        if (ok) break;
        await stepDays(c.lab, 4); await sleep(200);
      }
      const before = seen ? await aiReport(c) : null;
      await settle(c);
      const u = await labBuyCheapest(c.lab, { timeout: 10000 });
      if (!u) throw new Error('the lab had nothing to fund');
      const fl = await fpLab(c.lab);
      expect(fl.meas, 'the lab rules hold the measure').toContain(u.id);
      if (seen) {
        const tree = u.tab, aware = fl.own.indexOf('aware') >= 0, open = tree === 'govern' || tree === 'contain' || aware;
        let rep = null;
        await expect.poll(async () => { rep = await aiReport(c); return rep[tree] ? rep[tree].n : -1; }, { timeout: 12000, intervals: [300, 600, 1000],
          message: 'the AI\'s World report counts the new ' + tree + ' measure "' + u.name + '"' }).toBe((before[tree] ? before[tree].n : 0) + 1);
        if (open) expect(rep[tree].text, 'a public measure is named on the AI\'s page').toContain(u.name);
        else { expect(rep[tree].text, 'a secret measure is not named on the AI\'s page').not.toContain(u.name); expect(rep[tree].text).toContain('You cannot tell which'); }
      }
      return u;
    } catch (e) { err = e; log('labEnact retry:', String(e.message).split('\n')[0]); await lib.L(c.lab, 'drawerClose').click({ timeout: 800 }).catch(() => {}); await sleep(400); }
  }
  throw err;
}
/* a little play before the reload: one AI upgrade, one lab measure, a few days */
async function prelude(c) {
  const b = await aiBuy(c);
  const m = await labEnact(c, { seen: false });
  await stepDays(c.lab, 5); await settle(c); await sleep(450);
  return { b, m };
}
async function commandsWork(c) {
  const b = c.bot ? null : await aiBuy(c);
  const m = await labEnact(c);
  return { b, m };
}

/* ------------------------------------------------------------------ the end */
async function runToEnd(c) {
  await settle(c);
  const r = await c.lab.evaluate(() => { const real = Object.getPrototypeOf(window.HTDefend.sim), G = window.HTCore.G; let n = 0, guard = 0;
    while (!G.over && n < 3600 && guard++ < 30000) { const e = real.pending();
      if (e) { const k = e.choices.findIndex(ch => { const ok = real.choiceOk(ch); return ok && ok.tree && ok.cost; }); if (k < 0 || !real.choose(e, k)) G.def.pend = ''; continue; }
      real.step(); n++; }
    return { n, day: G.day, over: G.over || null }; });
  expect(r.over, 'the rules reach an ending').toBeTruthy();
  const el = await waitForEnd(c.lab, { timeout: 20000 });
  expect(['You won', 'You lost', 'Nobody won']).toContain(el.end.title);
  let ea = null;
  if (!c.bot) {
    ea = await waitForEnd(c.ai, { timeout: 20000 });
    const flip = { 'You won': 'You lost', 'You lost': 'You won', 'Nobody won': 'Nobody won' };
    expect(ea.end.title, 'both end screens tell the same result').toBe(flip[el.end.title]);
    const d = p => p.evaluate(() => { const e = document.querySelector('#vsS1'); return e ? e.textContent : ''; });
    expect(await d(c.ai), 'both end screens show the same game time').toBe(await d(c.lab));
    const top = p => p.evaluate(() => document.querySelector('#vsETop').textContent);
    expect(await top(c.lab)).toContain('game ' + c.game); expect(await top(c.ai)).toContain('game ' + c.game);
  }
  for (const p of c.bot ? [c.lab] : [c.ai, c.lab]) { const st = await state(p); expect(st.vs, 'the game screen is off the page at the end').toBeNull(); expect(st.inGame).toBe(false); }
  return { rules: r, lab: el.end, ai: ea && ea.end };
}
/* both press Rematch; back in the lobby with the sides swapped */
async function rematch(c) {
  await lib.L(c.ai, 'endRematch').click(); await lib.L(c.lab, 'endRematch').click();
  await Promise.all([waitMode(c.ai, 'lobby', 15000, 'AI page after the rematch'), waitMode(c.lab, 'lobby', 15000, 'lab page after the rematch')]);
  const t = c.ai; c.ai = c.lab; c.lab = t;
  await expect(L(c.ai, 'lobbyMyRole')).toHaveText('The AI'); await expect(L(c.lab, 'lobbyMyRole')).toHaveText('The lab');
  await waitLinked(c.a); await waitLinked(c.b);
}

/* ------------------------------------------------------------------ reloading */
/* doReload(c, who, how): who 'ai' | 'lab' | 'both'.
 *   how 'reload' (default): page.reload(), both at once for 'both'.
 *   how { away: ms }: the tab goes to about:blank, stays there for ms, then opens the same address again (same tab, so the same sessionStorage).
 * Returns { pages, ms }. */
async function doReload(c, who, how) {
  const pages = who === 'both' ? [c.ai, c.lab] : [c[who]];
  const t = Date.now();
  if (how && how.away != null) {
    const urls = pages.map(p => p.url());
    await Promise.all(pages.map(p => p.goto('about:blank')));
    await sleep(how.away);
    await Promise.all(pages.map((p, i) => p.goto(urls[i], { waitUntil: 'domcontentloaded' })));
  } else await Promise.all(pages.map(p => p.reload({ waitUntil: 'domcontentloaded' })));
  await Promise.all(pages.map(loaded));
  return { pages, ms: Date.now() - t };
}
async function joinIfAsked(page, timeout) {
  const end = Date.now() + (timeout || 2500);
  for (;;) { const m = await modeOf(page);
    if (m === 'joincard') { await page.bringToFront().catch(() => {}); await page.locator('#vsJoinC').click({ timeout: 5000 }); return true; }
    if (m !== 'loading' && m !== 'nav' && m !== 'other') return false;
    if (Date.now() > end) return false; await sleep(100); }
}
/* A page made by the test itself (context.newPage(), a popup): console errors count like on the rig's own pages. */
function adopt(s, page, label) {
  const push = (kind, text) => { const line = '[' + label + '] ' + kind + ': ' + text; s.log.push(line);
    if (kind !== 'console.warning' && !s.ignore.some(re => re.test(text))) s.errors.push(line); };
  page.on('console', m => { const t = m.type(); if (t === 'error' || t === 'warning') push('console.' + t, m.text() + ' (' + ((m.location() || {}).url || '') + ')'); });
  page.on('pageerror', e => push('pageerror', (e && (e.stack || e.message)) || String(e)));
  s.pages.push(page);
  return page;
}

/* ------------------------------------------------------------------ the comparison after a recovery */
/* before / after: snapBoth(). o: { sameDay: the clock was stopped all the while (pause, decision), bot }
 * Asserts on both pages: the day (only the days that can have passed), AI upgrades, lab measures and budget, pause counts, the address, the stored snapshot. */
function assertSame(c, before, after, o) {
  o = o || {};
  const el = (after.t - before.t) / 1000, B = before.lab, A = after.lab;
  expect(A, 'the lab page has the game after the reload').not.toBeNull();
  const dd = A.day - B.day, maxDays = o.sameDay ? 1 : Math.ceil(el * PACE) + 2;
  expect(dd, 'the game day never goes back (was ' + B.day + ', now ' + A.day + ')').toBeGreaterThanOrEqual(0);
  expect(dd, 'only the days that can have passed in ' + el.toFixed(1) + ' s (was ' + B.day + ', now ' + A.day + ')').toBeLessThanOrEqual(maxDays);
  expect(A.own, 'the AI\'s upgrades, as the lab rules hold them').toEqual(B.own);
  expect(A.meas, 'the lab\'s enacted measures').toEqual(B.meas);
  expect(A.name, 'the model\'s name').toBe(B.name);
  expect(A.bot).toBe(B.bot);
  if (dd === 0) expect(Math.abs(A.budget - B.budget), 'the lab budget on the same day (was ' + B.budget + ', now ' + A.budget + ')').toBeLessThan(.01);
  else { expect(A.budget, 'the lab budget does not shrink (was ' + B.budget + ')').toBeGreaterThanOrEqual(B.budget - .01); expect(A.budget, 'the lab budget only grows by a few days of income (was ' + B.budget + ')').toBeLessThanOrEqual(B.budget + 4 * (dd + 1)); }
  expect(A.M, 'the mandate (was ' + B.M + ')').toBeGreaterThan(B.M - 2 * (dd + 1)); expect(A.M).toBeLessThan(B.M + 2 * (dd + 1));
  if (dd === 0) expect(Math.abs(A.aicp - B.aicp), 'the AI\'s compute on the same day').toBeLessThan(.01);
  else expect(A.aicp, 'the AI\'s compute does not shrink').toBeGreaterThanOrEqual(B.aicp - .01);
  expect(after.labUi.hud, 'the lab page has its match bar').not.toBeNull();
  expect(after.labUi.hud.pauses, 'the lab\'s pauses left').toBe(before.labUi.hud.pauses);
  expect(after.labUi.vs).toBe('lab');
  const room = new RegExp('[?&]room=' + c.code + '(&|$)'), loc = /[?&]vsnet=local(&|$)/;
  expect(after.labUi.search, 'the lab\'s address has the room, for the next reload').toMatch(room);
  if (c.transport === 'local') expect(after.labUi.search).toMatch(loc);
  expect(after.labUi.snap, 'the lab\'s page has its snapshot stored again').toBe('lab');
  if (!o.bot) {
    const a = after.ai;
    expect(a, 'the AI page has the game after the reload').not.toBeNull();
    expect(Math.abs(a.day - A.day), 'the AI page shows the lab\'s day (AI ' + a.day + ', lab ' + A.day + ')').toBeLessThanOrEqual(2);
    expect(a.own, 'the AI page shows the upgrades the lab rules hold').toEqual(A.own);
    expect(a.name).toBe(A.name);
    expect(Math.abs(a.cp - A.aicp), 'the AI page shows its compute (AI page ' + a.cp + ', rules ' + A.aicp + ')').toBeLessThanOrEqual(6);
    expect(after.aiUi.hud, 'the AI page has its match bar').not.toBeNull();
    expect(after.aiUi.hud.pauses, 'the AI\'s pauses left').toBe(before.aiUi.hud.pauses);
    expect(after.aiUi.vs).toBe('ai');
    expect(after.aiUi.search, 'the AI\'s address has the room, for the next reload').toMatch(room);
    if (c.transport === 'local') expect(after.aiUi.search).toMatch(loc);
    expect(after.aiUi.snap, 'the AI\'s page has its seat stored again').toBe('ai');
  }
  return { days: dd, secs: el };
}
/* The count on a stopped clock (pause, decision): never more than before, never less than the time that has passed allows, and the two pages agree. */
function assertTimer(before, after, what) {
  const el = (after.t - before.t) / 1000;
  const bA = secsOf(before.aiUi), bL = secsOf(before.labUi), aA = secsOf(after.aiUi), aL = secsOf(after.labUi);
  expect(aA, what + ': the AI page shows a count').not.toBeNull(); expect(aL, what + ': the lab page shows a count').not.toBeNull();
  expect(Math.abs(aA - aL), what + ': both pages show the same time left (AI ' + aA + ' s, lab ' + aL + ' s)').toBeLessThanOrEqual(2);
  for (const [b, a, w] of [[bA, aA, 'AI'], [bL, aL, 'lab']]) {
    expect(a, what + ': time left on the ' + w + ' page does not go back up (was ' + b + ' s, now ' + a + ' s)').toBeLessThanOrEqual(b + 1);
    expect(a, what + ': time left on the ' + w + ' page lost no more than the ' + el.toFixed(1) + ' s that passed (was ' + b + ' s, now ' + a + ' s)').toBeGreaterThanOrEqual(Math.floor(b - el - 2));
  }
  return { before: [bA, bL], after: [aA, aL], secs: el };
}
/* wait until the count on a page is at or below n (so a count that starts over is noticed) */
async function waitCount(page, n, timeout) {
  const end = Date.now() + (timeout || 10000);
  for (;;) { const s = secsOf(await ui(page)); if (s != null && s <= n) return s; if (Date.now() > end) throw new Error('the count never came down to ' + n + ' (it shows ' + s + ')'); await sleep(150); }
}

module.exports = Object.assign({}, lib, { OUTDIR, PACE, log, launchOptions, engineInstalled, MODE, modeOf, waitMode, ui, secsOf, fpLab, fpAi, snapBoth, loaded, boot, nameOf, start,
  stepDays, settle, waitDay, frozen, aiBuy, aiReport, labEnact, prelude, commandsWork, runToEnd, rematch, doReload, joinIfAsked, adopt, assertSame, assertTimer, waitCount });
