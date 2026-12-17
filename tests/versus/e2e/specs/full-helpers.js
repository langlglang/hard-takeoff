'use strict';
/* Helpers shared by the full-*.spec.js files (whole matches through the real screens).
 * Not a spec: Playwright does not pick this file up. Nothing here edits a game file or the rig.
 *
 * Everything a player does goes through a real control (click or key). The only thing done from the test side is ff():
 * it makes game days pass faster than the match clock, the same way lib.speedUp means to. lib.speedUp itself no longer
 * works: window.HTDefend.sim is now a guarded copy of the rules whose step() and choose() do nothing (defend.js guarded()),
 * so speedUp counts days that never pass. ff() reaches the real rules object underneath (the prototype of that copy) and
 * calls its step(), only while the clock is really running (no versus overlay, no open decision, game not over).
 */
const fs = require('fs');
const path = require('path');
const lib = require('../lib');
const { L, SEL, sleep, state, createRoom, joinRoom, waitLinked, setRole, setSettings, aiSetup, ready, waitForPlay, sides } = lib;

const OUT = path.join(lib.OUT, 'full');
try { fs.mkdirSync(OUT, { recursive: true }); } catch (e) {}
const shot = async (page, name) => { try { await page.screenshot({ path: path.join(OUT, name + '.png'), timeout: 10000 }); } catch (e) {} };
const note = (name, obj) => { try { fs.writeFileSync(path.join(OUT, name + '.json'), JSON.stringify(obj, null, 1)); } catch (e) {} };
const log = (...a) => console.log('   ', ...a);
const front = async p => { try { await p.bringToFront(); } catch (e) {} };

/* poll(fn, timeout, what): calls fn() until it returns something truthy. */
async function poll(fn, timeout, what, every) {
  const end = Date.now() + (timeout || 10000); let last;
  for (;;) { last = await fn(); if (last) return last; if (Date.now() > end) throw new Error('timed out after ' + (timeout || 10000) + ' ms: ' + (what || 'poll')); await sleep(every || 100); }
}

/* lobby(rig, o) -> { s, a, b, code }. a creates, b joins. Nothing is readied.
 * o: transport, names [a, b], aRole 'ai'|'lab'|'random' (default: leave as is = creator runs the lab), pace, diff, model, origin, viaLink */
async function lobby(rig, o) {
  o = o || {};
  const s = await rig.twoPlayers(Object.assign({ browserType: 'chromium', transport: o.transport || 'local' }, o.rigOpts || {}));
  // no action waits for ever: a control that is not there is an error after 10 s, not a hung test
  for (const p of [s.a, s.b]) { p.setDefaultTimeout(10000); p.setDefaultNavigationTimeout(30000); }
  const names = o.names || ['Ada', 'Bob'];
  let code = '';
  for (let i = 0; ; i++) {
    try { code = await createRoom(s.a, { name: names[0], timeout: 45000 }); break; }
    catch (e) { if (i >= 2 || s.transport !== 'peer') throw e; log('createRoom failed (' + String(e.message).slice(0, 120) + '), retrying'); await sleep(8000); }
  }
  if (o.viaLink) {
    await front(s.b);
    await s.b.goto(s.baseURL + '/?room=' + code + (s.transport === 'local' ? '&vsnet=local' : ''), { waitUntil: 'domcontentloaded' });
    await L(s.b, 'joinConfirm').waitFor({ state: 'visible', timeout: 20000 });
    await L(s.b, 'joinConfirmName').fill(names[1]);
    await L(s.b, 'joinConfirm').click();
    await L(s.b, 'lobbyCode').waitFor({ state: 'visible', timeout: 45000 });
    await waitLinked(s.b, 45000);
  } else await joinRoom(s.b, code, { name: names[1], timeout: 45000 });
  await waitLinked(s.a, 45000);
  if (o.aRole) await setRole(s.a, o.aRole);
  // lib.setSettings({pace:'fast'}) resolves to the page's own 4x speed button (its text fallback /^Fast/ comes first in the DOM), so click the ids
  if (o.pace) await pickSetting(s.a, 'pace', o.pace);
  if (o.diff) await pickSetting(s.a, 'diff', o.diff);
  return { s, a: s.a, b: s.b, code, names };
}
async function pickSetting(page, k, v) { await front(page); const b = page.locator('#vs' + (k === 'pace' ? 'Pace' : 'Diff') + ' [data-' + k + '="' + v + '"]'); await b.click({ timeout: 5000 }); await poll(async () => (await b.getAttribute('aria-pressed')) === 'true', 5000, k + ' ' + v + ' to be pressed'); }
/* start(m, o) -> { ai, lab }. Sets the model (if o.model/o.origin), both press Ready, waits for play on both pages. */
async function start(m, o) {
  o = o || {};
  const st = await state(m.a);
  const aiPage = /AI/.test(st.lobby.myRole) ? m.a : m.b;
  if (o.model != null || o.origin) await aiSetup(aiPage, { name: o.model, origin: o.origin });
  await ready(m.a); await ready(m.b);
  await Promise.all([waitForPlay(m.a, { timeout: 30000 }), waitForPlay(m.b, { timeout: 30000 })]);
  const sd = await sides(m.a, m.b);
  m.ai = sd.ai; m.lab = sd.lab;
  return sd;
}
/* match(rig, o): lobby + start in one go. */
async function match(rig, o) { const m = await lobby(rig, o); await start(m, o); return m; }

/* ---------------------------------------------------------------- reading */
/* labG(labPage) -> the authority's numbers */
function labG(page) {
  return page.evaluate(() => {
    const H = window.HTCore, G = H && H.G; if (!G || !G.def) return null; const d = G.def, X = d.vsx || {};
    return { day: G.day, over: G.over || null, cp: G.cp, S: G.S, O: G.O, Al: G.Al, name: G.name, origin: G.origin, wA: H.world(G.A), wC: H.world(G.C),
      aiOwn: Object.keys(G.own || {}).filter(k => G.own[k]), M: d.M, race: d.race, meas: Object.keys(d.own || {}).filter(k => d.own[k]), aicp: d.aicp, fin: d.fin || null, roll: d.roll,
      lab: d.lab, copies: d.cp.slice(), acts: d.acts, diff: d.diff, bot: d.bot, pers: d.pers, low: X.low, pushK: X.pushK, pushT: X.pushT, ops: X.ops ? Object.assign({}, X.ops) : null, taps: X.taps,
      rings: X.rings ? Object.keys(X.rings).length : 0, L: G.L.slice(), aud: d.aud.map(t => G.day < t), rob: d.rob.slice(), dc: d.dc.map(t => G.day < t), armed: d.armed, pend: d.pend,
      news: (G.news || []).slice(0, 6).map(n => n.t), A: G.A.slice(), C: G.C.slice() };
  });
}
/* aiG(aiPage) -> what the AI player's page holds (built from the views it was sent) */
function aiG(page) {
  return page.evaluate(() => {
    const H = window.HTCore, G = H && H.G; if (!G) return null;
    const meters = {}; document.querySelectorAll('#vmeters .m').forEach(m => { meters[m.id] = m.hidden ? null : m.querySelector('b').textContent; });
    return { day: G.day, over: G.over || null, cp: G.cp, own: Object.keys(G.own || {}).filter(k => G.own[k]), name: G.name, origin: G.origin, fin: G.fin || null, wA: H.world(G.A), wC: H.world(G.C),
      vs: G.vs, def: !!G.def, meters, low: (document.querySelector('#vLow') || {}).textContent || '', news: (G.news || []).slice(0, 6).map(n => n.t), A: G.A.slice(), C: G.C.slice(), L: G.L.slice() };
  });
}
/* ui(page) -> things that must not leak between games or out of versus */
function ui(page) {
  return page.evaluate(() => {
    const q = s => document.querySelector(s), vis = e => !!e && !e.hidden && !e.closest('[hidden]') && e.getClientRects().length > 0;
    const H = window.HTCore, M = window.HTMusic;
    return { body: [...document.body.classList].sort(), vs: H.vs || null, speed: H.speed, modalOpen: H.modalOpen, drOpen: H.drOpen, hasG: !!H.G, gVs: !!(H.G && (H.G.vs || (H.G.def && H.G.def.vs))),
      spdShown: vis(q('.spd')), spdPressed: [...document.querySelectorAll('.spd button')].filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.dataset.s),
      music: M && M.isPlaying ? !!M.isPlaying() : null, hud: !!q('#vsHud'), menu: !!q('#vsMenu'), ov: vis(q('#vsOv')), vEnd: vis(q('#vEnd')), vLow: vis(q('#vLow')), dfire: vis(q('#dfire')), vInc: vis(q('#vInc')),
      vmeters: vis(q('#vmeters')), dmeters: vis(q('#dmeters')), brand: (q('.top .brand') || {}).textContent || '', upBtn: (q('#upBtn') || {}).textContent || '', tabs: [...document.querySelectorAll('#dr .tabs button')].map(b => b.dataset.t),
      mName: (q('#mName') || {}).textContent || '', ticker: (q('#tk') || {}).textContent || '', tkt: (q('#tkt') || {}).textContent || '', active: !!(window.HTVersus && window.HTVersus.active),
      url: location.search, snap: (() => { try { return sessionStorage.getItem('vs.snap') != null; } catch (e) { return null; } })(), toast: (q('#toast') || {}).textContent || '' };
  });
}
/* overlay(page) -> the full-screen versus state or null */
async function overlay(page) { return (await state(page)).overlay; }
const overlayTitle = async page => { const o = await overlay(page); return o ? o.title : ''; };
function waitOverlay(page, re, timeout) { return poll(async () => { const o = await overlay(page); return o && re.test(o.title) ? o : null; }, timeout || 10000, 'overlay ' + re + ' on a page'); }
function waitNoOverlay(page, timeout) { return poll(async () => !(await overlay(page)), timeout || 10000, 'overlay to go away'); }
/* endScreen(page) -> everything on the versus end screen */
function endScreen(page) {
  return page.evaluate(() => {
    const q = s => document.querySelector(s), vis = e => !!e && !e.hidden && !e.closest('[hidden]'), t = s => { const e = q(s); return vis(e) ? e.textContent.trim() : ''; };
    if (!vis(q('#vsEHow'))) return null;
    const shr = q('#shr'); let share = ''; try { share = shr ? decodeURIComponent(new URL(shr.href).searchParams.get('text')) : ''; } catch (e) { share = 'UNPARSEABLE ' + (shr && shr.href); }
    return { top: t('#vsETop'), title: t('#modc h2'), how: t('#vsEHow'), ai: t('#vsEAi'), lab: t('#vsELab'), aiWon: vis(q('#vsEAiW')), labWon: vis(q('#vsELabW')), bot: vis(q('#vsEBot')),
      time: t('#vsS1'), stats: ['#vsS2', '#vsS3', '#vsS4', '#vsS5', '#vsS6'].map(t), la: t('#vsELa'), ll: t('#vsELl'), share, hasShare: !!shr, hasCopy: !!q('#cpy'),
      rematch: t('#vsRe'), rematchDisabled: q('#vsRe') ? q('#vsRe').disabled : null, rematchStatus: t('#vsReS'), all: q('#modc').innerText };
  });
}
/* checkStats(a, b): the figures on the two end screens must be the same. */
function checkStats(a, b) {
  lib.expect(a.length).toBe(b.length); lib.expect(a.slice(0, 2)).toEqual(b.slice(0, 2));
  lib.expect(a, 'end screen figures').toEqual(b);
}
async function waitEnd(page, timeout) { await L(page, 'endHow').waitFor({ state: 'visible', timeout: timeout || 20000 }); return endScreen(page); }

/* ---------------------------------------------------------------- time */
/* ff(lab, days, o) -> { stepped, day, over, pending, blocked }. Game days pass at once (see the top of this file). Stops at an open decision,
 * at the end of the game, or when the clock is stopped (overlay up). o.ai: wait until that page has caught up with the lab's day. */
async function ff(lab, days, o) {
  o = o || {}; let stepped = 0, r = null;
  while (stepped < days) {
    r = await lab.evaluate(n => {
      const D = window.HTDefend, H = window.HTCore, G = H && H.G; if (!D || !D.vs || !G || !G.def) return { gone: true };
      const ov = document.querySelector('#vsOv'); if (ov && !ov.hidden) return { blocked: true, k: 0, day: G.day, over: G.over || null };
      const real = Object.getPrototypeOf(D.sim); let k = 0;
      for (; k < n && !G.over && !real.pending(); k++) real.step();
      return { k, day: G.day, over: G.over || null, pending: !!real.pending() };
    }, Math.min(o.batch || 10, days - stepped));
    if (r.gone) break;
    stepped += r.k;
    if (r.over || r.pending || r.blocked) break;
    await sleep(o.gap || 40);
  }
  if (o.ai && r && !r.gone && !r.over) await poll(() => o.ai.evaluate(d => { const G = window.HTCore.G; return !!G && G.day >= d; }, r.day), 8000, 'the AI page to reach day ' + r.day).catch(() => {});
  return Object.assign({ stepped }, r);
}
/* realDays(lab, ms) -> game days that passed on the lab's clock in ms of real time (nothing is touched) */
async function dayOf(page) { return page.evaluate(() => { const G = window.HTCore.G; return G ? G.day : null; }); }

/* ---------------------------------------------------------------- the lab player's hands */
async function openDr(page) { if (await L(page, 'drawer').isVisible()) return; await front(page); await L(page, 'drawerOpen').click({ timeout: 8000 }); await L(page, 'drawer').waitFor({ state: 'visible', timeout: 5000 }); }
async function closeDr(page) { if (!(await L(page, 'drawer').isVisible())) return; await L(page, 'drawerClose').click({ timeout: 5000 }).catch(() => {}); await L(page, 'drawer').waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {}); }
/* labPick(lab, trees, force) -> { id, tree, cost, mc, force } | null: the cheapest measure the lab can fund now, trees in the order given */
function labPick(page, trees, force) {
  return page.evaluate(a => { const D = window.HTDefend, sim = D && D.sim, H = window.HTCore; if (!sim || !H.G || H.G.over) return null;
    const c = sim.MEAS.map(m => ({ m, q: sim.quote(m.id) })).filter(x => x.q.ok && !x.q.fatal && a.trees.indexOf(x.m.tree) >= 0 && (a.force || !x.q.force))
      .sort((x, y) => a.trees.indexOf(x.m.tree) - a.trees.indexOf(y.m.tree) || x.m.cost - y.m.cost)[0];
    return c ? { id: c.m.id, tree: c.m.tree, cost: c.m.cost, mc: c.q.mc, force: c.q.force, name: c.m.name } : null; }, { trees, force: !!force });
}
/* labBuy(lab, u) -> true if the measure is in force afterwards. Through the Measures drawer: tab, node, the buy button (twice if it asks). */
async function labBuy(page, u) {
  const owned = () => page.evaluate(id => !!window.HTCore.G && !!window.HTCore.G.def && !!window.HTCore.G.def.own[id], u.id);
  try {
    await openDr(page); await front(page);
    await page.locator('#dr .tabs button[data-t="' + u.tree + '"]').click({ timeout: 2500 });
    await clickOrTap(page, '#grid [data-u="' + u.id + '"]', 2500);      // this drawer is drawn again too, when a measure on the tab becomes affordable or not
    for (let i = 0; i < 3 && !(await owned()); i++) { const b = page.locator('#buyB'); if (!(await b.count()) || await b.isDisabled()) break; await b.click({ timeout: 1500 }); await sleep(120); }
  } catch (e) { if (!/buyB/.test(String(e.message)) && !(await decisionOpen(page)) && !(await overlay(page)) && !(await endScreen(page))) throw e; }   // a decision, a pause, the end, or the budget moving under the button: not a failure of the drawer
  return owned();
}
/* advance(m, days, o) -> { day, over, decisions: [{title,label}] }. ff, and every decision that comes up is answered by the lab with a click
 * (o.answer: index among the allowed choices, default 0; a function (n) -> index is also taken). Then both pages are in step again. */
const kindOf = how => /Time ran out/.test(how) ? 'draw' : /fixed/.test(how) ? 'aligned' : /off-switch|switched you off/.test(how) ? 'shutdown' : /ended humanity/.test(how) ? 'extinct' : /mandate|stopped paying|outlasted/.test(how) ? 'defunded' : 'gone';
async function advance(m, days, o) {
  o = o || {}; const decisions = []; let left = days, r = null;
  while (left > 0) {
    r = await ff(m.lab, left, { ai: m.ai, batch: o.batch });
    if (r.gone) {   // the game ended under a click and took its rules object with it: the lab's end screen says how
      const e = await waitEnd(m.lab, 8000).catch(() => null), kind = kindOf(e ? e.how : '');
      return { day: null, over: kind, decisions, fromEndScreen: true };
    }
    left -= r.stepped;
    if (r.over) break;
    if (r.pending) {
      await poll(() => decisionOpen(m.lab), 5000, 'the decision sheet to open on the lab page');
      const a = await labAnswer(m.lab, typeof o.answer === 'function' ? o.answer(decisions.length) : o.answer); decisions.push(a);
      await poll(async () => { const ov = await overlay(m.ai); return !ov || !/deciding/i.test(ov.title); }, 5000, 'the AI page to leave "The lab is deciding"').catch(() => {});
    } else if (r.blocked) { if (o.stopOnBlock) break; await sleep(300); }
    else if (!r.stepped) break;
  }
  return { day: r ? r.day : null, over: r ? r.over : null, decisions, blocked: r && r.blocked };
}
/* labBuyAll(lab, trees, force, max) -> ids funded */
async function labBuyAll(page, trees, force, max) {
  const got = [];
  for (let i = 0; i < (max || 8); i++) { if (await decisionOpen(page)) break; const u = await labPick(page, trees, force); if (!u) break; if (!(await labBuy(page, u))) break; got.push(u.id); }
  await closeDr(page);
  return got;
}
const decisionOpen = page => page.evaluate(() => !!document.querySelector('#modc .ch [data-c]') && !document.querySelector('#mod').hidden && !!document.querySelector('#vsDecT'));
/* labAnswer(lab, index) -> { title, label } | null. Clicks a choice on the open decision sheet. */
async function labAnswer(page, index) {
  if (!(await decisionOpen(page))) return null;
  const title = (await page.locator('#modc h2').first().textContent()).trim();
  const ok = page.locator('#modc .ch [data-c]:not([disabled])');
  const n = await ok.count(); if (!n) return null;
  const b = ok.nth(Math.min(index || 0, n - 1)); const label = (await b.locator('b').first().textContent()).trim();
  await front(page); await b.click({ timeout: 5000 });
  await poll(async () => !(await decisionOpen(page)), 5000, 'the decision sheet to close');
  return { title, label };
}
/* labRegion(lab, i) -> opens the region sheet of region i through World -> the region's row */
async function labRegion(page, i) {
  await closeDr(page); await front(page);
  if (!(await page.locator('#modc #rX').count()) || !(await page.locator('#mod').isVisible())) {
    await page.locator('#wBtn').click({ timeout: 5000 });
    await page.locator('#modc .wr [data-r="' + i + '"]').click({ timeout: 5000 });
  }
  await page.locator('#modc #rX').waitFor({ state: 'visible', timeout: 5000 });
}
/* labAct(lab, i, id) -> { ok, note }. Region sheet -> the action button (twice if it asks to confirm) -> back to the map. */
/* The match clock runs while the test clicks: a decision can open over the sheet. Then it is answered, as a player would, and the action done again. */
async function labAct(page, i, id) {
  for (let n = 0; ; n++) { try { return await labActOnce(page, i, id); } catch (e) { if (n >= 3 || !(await decisionOpen(page))) throw e; log('a decision opened over the region sheet; answered, then the action again'); await labAnswer(page, 0); } }
}
async function labActOnce(page, i, id) {
  await labRegion(page, i);
  const b = page.locator('#modc [data-a="' + id + '"]');
  if (!(await b.count()) || await b.isDisabled()) { const why = (await b.count()) ? (await b.textContent()) : 'no such button'; await page.locator('#modc #rX').click(); return { ok: false, note: why }; }
  const acts0 = await page.evaluate(() => window.HTCore.G.def.acts);
  await b.click({ timeout: 5000 }); await sleep(500);
  let acts1 = await page.evaluate(() => window.HTCore.G && window.HTCore.G.def.acts);
  if (acts1 === acts0) { const b2 = page.locator('#modc [data-a="' + id + '"]'); if ((await b2.count()) && !(await b2.isDisabled())) { await b2.click({ timeout: 5000 }); await sleep(500); acts1 = await page.evaluate(() => window.HTCore.G && window.HTCore.G.def.acts); } }
  const nt = page.locator('#modc .dnote'); const noteT = (await nt.count()) ? (await nt.first().textContent()) : '';
  if (await page.locator('#modc #rX').count()) await page.locator('#modc #rX').click({ timeout: 5000 }).catch(() => {});
  return { ok: acts1 > acts0, note: noteT };
}
/* labFire(lab) -> true once "Throw the switch" was clicked */
async function labFire(page) {
  await closeDr(page); await front(page);
  await page.locator('#dfire').click({ timeout: 5000 });
  const go = page.locator('#modc #fGo'); await go.waitFor({ state: 'visible', timeout: 5000 });
  if (await go.isDisabled()) { await page.locator('#modc #fX').click(); return false; }
  await go.click({ timeout: 5000 }); return true;
}

/* ---------------------------------------------------------------- the AI player's hands */
/* aiPick(ai, prefer) -> the cheapest upgrade the AI can train now (prefer: ids to take first if affordable; skip: ids never to take) */
function aiPick(page, prefer, skip) {
  return page.evaluate(a => { const H = window.HTCore, G = H.G; if (!G || G.over) return null;
    const can = H.U.filter(u => !G.own[u.id] && (u.q || []).every(q => G.own[q]) && G.cp >= u.c && a.skip.indexOf(u.id) < 0);
    const anc = {}; const walk = id => { if (anc[id] || !H.UI[id]) return; anc[id] = 1; (H.UI[id].q || []).forEach(walk); }; a.prefer.forEach(walk);
    const c = can.sort((x, y) => (anc[y.id] ? 1 : 0) - (anc[x.id] ? 1 : 0) || x.c - y.c)[0];
    return c ? { id: c.id, tab: c.t, cost: c.c, name: c.n } : null; }, { prefer: prefer || [], skip: skip || [] });
}
/* tap(page, sel): one real mouse click in the middle of the control, with no waiting for it to hold still.
 * The AI player's drawer is drawn again whenever the whole number of compute changes, so under load Playwright's own click can keep
 * finding the button "detached" and give up; a person's quick click lands between two redraws. */
const stats = { redrawn: 0 };
async function tap(page, sel) {
  const r = await page.evaluate(q => { const e = document.querySelector(q); if (!e || e.disabled) return null; e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2, t = document.elementFromPoint(x, y);
    return t && (t === e || e.contains(t)) ? { x, y } : null; }, sel);
  if (!r) return false; await page.mouse.click(r.x, r.y); return true;
}
async function clickOrTap(page, sel, timeout) { try { await page.locator(sel).click({ timeout: timeout || 2000 }); } catch (e) { if (!/detached|Timeout/.test(String(e.message))) throw e; stats.redrawn++; if (!(await tap(page, sel))) throw e; } }
/* aiBuy(ai, u) -> { ok, text }. Through the Upgrades drawer. */
async function aiBuy(page, u) {
  try {
    await openDr(page); await front(page);
    await page.locator('#dr .tabs button[data-t="' + u.tab + '"]').click({ timeout: 2500 });
    await clickOrTap(page, '#grid [data-u="' + u.id + '"]', 2000);
    const b0 = page.locator('#buyB');
    if (!(await b0.count()) || await b0.isDisabled()) return { ok: false, text: await page.evaluate(() => document.querySelector('#det').innerText.slice(0, 200)) };
    // a click that was made just as its time ran out: the button is gone because the upgrade is being (or is) trained, so ask the game, do not click again
    const taken = () => page.evaluate(id => { const G = window.HTCore.G, b = document.querySelector('#buyB'); return !!G && (!!G.own[id] || (!!b && /^Training/.test(b.textContent))); }, u.id);
    await clickOrTap(page, '#buyB', 1500).catch(async e => { if (!(await poll(taken, 2000, 'x').then(() => true, () => false))) throw e; });
  } catch (e) { if (!(await overlay(page)) && !(await endScreen(page))) throw e; return { ok: false, text: 'the clock stopped' }; }
  const ok = await poll(() => page.evaluate(id => !!window.HTCore.G && !!window.HTCore.G.own[id], u.id), 6000, 'the lab to confirm ' + u.id).then(() => true, () => false);
  return { ok, text: ok ? '' : await page.evaluate(() => document.querySelector('#det').innerText.slice(0, 300)) };
}
async function aiBuyAll(page, prefer, skip, max) {
  const got = [];
  for (let i = 0; i < (max || 6); i++) { if (await overlay(page)) break; const u = await aiPick(page, prefer, skip); if (!u) break; const r = await aiBuy(page, u); if (!r.ok) break; got.push(u.id); }
  await closeDr(page);
  return got;
}
/* aiRegion(ai, i): World -> the region's row; the region box on the map then shows that region and its two operations */
async function aiRegion(page, i) {
  await closeDr(page); await front(page);
  await page.locator('#wBtn').click({ timeout: 5000 });
  await page.locator('#vsheet .wr [data-r="' + i + '"]').click({ timeout: 5000 });
  await page.locator('#info [data-op]').first().waitFor({ state: 'visible', timeout: 5000 });
}
/* aiOpBtn(ai, op) -> { name, sub, disabled, title } of the operation button in the region box */
function aiOpBtn(page, op) {
  return page.evaluate(op => { const b = document.querySelector('#info [data-op="' + op + '"]'); if (!b || b.hidden) return null;
    return { name: b.querySelector('b').textContent, sub: b.querySelector('i').textContent, disabled: b.getAttribute('aria-disabled') === 'true', title: b.title, label: b.getAttribute('aria-label') || '', all: b.innerText }; }, op);
}
/* aiCollect(ai) -> true if a ring was on the map and F collected it */
async function aiCollect(page) { await front(page); await closeDr(page); await page.locator('#cv').focus().catch(() => {}); await page.keyboard.press('f'); }
/* aiStartEnd(ai, method?) -> the method id clicked. Start the end -> a method -> Start it. */
async function aiStartEnd(page, method) {
  await closeDr(page); await front(page);
  await page.locator('#vEnd').click({ timeout: 5000 });
  await page.locator('#vsheet .ch [data-m]').first().waitFor({ state: 'visible', timeout: 5000 });
  const list = await page.evaluate(() => [...document.querySelectorAll('#vsheet .ch [data-m]')].map(b => ({ id: b.dataset.m, disabled: b.disabled, text: b.innerText })));
  const pickM = method && list.find(x => x.id === method && !x.disabled) ? method : list.filter(x => !x.disabled).slice(-1)[0].id;   // the last enabled one: not the default at the top
  await page.locator('#vsheet .ch [data-m="' + pickM + '"]').click({ timeout: 5000 });
  const head = (await page.locator('#vsheet h2').textContent()).trim();
  await page.locator('#vsheet [data-yes]').click({ timeout: 5000 });
  return { id: pickM, list, head };
}

/* autoAnswer(m, pickIndex?) -> { stop(), decisions }. While it runs, the lab player answers every decision with a click soon after it opens
 * (pickIndex(n) -> index among the allowed choices, default 0). For matches at the game's real pace, where a decision can come at any moment. */
function autoAnswer(m, pickIndex) {
  const st = { on: true, decisions: [], errors: [] };
  st.done = (async () => { while (st.on) { try { if (await decisionOpen(m.lab)) { const a = await labAnswer(m.lab, pickIndex ? pickIndex(st.decisions.length) : 0); if (a) st.decisions.push(a); } } catch (e) { st.errors.push(String(e.message || e).slice(0, 200)); } await sleep(350); } })();
  st.stop = async () => { st.on = false; await st.done; return st.decisions; };
  return st;
}
/* again(page, fn, n): run a few clicks; if the clock stopped under them (a decision, a pause), wait until it runs and do them again */
async function again(page, fn, n) {
  let err = null;
  for (let i = 0; i < (n || 4); i++) {
    try { await waitNoOverlay(page, 40000); return await fn(); }
    catch (e) { err = e; if (await endScreen(page)) throw e; await sleep(400); try { await page.keyboard.press('Escape'); } catch (x) {} }
  }
  throw err;
}

/* ---------------------------------------------------------------- the small overlay */
async function pause(page) { await front(page); await page.locator('#vsPause').click({ timeout: 5000 }); }
async function emote(page, i) { await front(page); await page.locator('#vsSay').click({ timeout: 5000 }); await page.locator('#vsMenu [data-e="' + i + '"]').click({ timeout: 5000 }); }
const bubble = page => page.evaluate(() => { const b = document.querySelector('#vsBub'); return b && !b.hidden ? b.textContent : ''; });
const hudOf = page => page.evaluate(() => { const q = s => document.querySelector(s); if (!q('#vsHud')) return null;
  return { opp: q('#vsOpp').textContent, net: q('#vsNet').textContent, pauses: q('#vsPN').textContent, pauseDisabled: q('#vsPause').disabled, sayDisabled: q('#vsSay').disabled, bot: !q('#vsBot').hidden, quit: q('#vsQuit').textContent }; });
/* quit(page): the small overlay's Leave, twice */
async function quit(page) { await front(page); await page.locator('#vsQuit').click({ timeout: 5000 }); await page.locator('#vsQuit').click({ timeout: 5000 }); }

/* rematch(m): both vote, both land in the lobby with the sides swapped */
async function rematch(m) {
  await front(m.a); await L(m.a, 'endRematch').click({ timeout: 5000 });
  await front(m.b); await L(m.b, 'endRematch').click({ timeout: 5000 });
  await Promise.all([L(m.a, 'lobbyCode').waitFor({ state: 'visible', timeout: 10000 }), L(m.b, 'lobbyCode').waitFor({ state: 'visible', timeout: 10000 })]);
}

module.exports = Object.assign({}, lib, { kindOf, FOUT: OUT, fshot: shot, note, log, poll, lobby, pickSetting, start, match, labG, aiG, ui, overlay, overlayTitle, waitOverlay, waitNoOverlay, endScreen, waitEnd, checkStats, ff, dayOf,
  openDr, closeDr, advance, autoAnswer, again, labPick, labBuy, labBuyAll, decisionOpen, labAnswer, labRegion, labAct, labFire, aiPick, aiBuy, aiBuyAll, aiRegion, aiOpBtn, aiCollect, aiStartEnd, tap, clickOrTap, stats, pause, emote, bubble, hudOf, quit, rematch, front });
