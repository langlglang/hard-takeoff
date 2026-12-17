'use strict';
/* Reloads, the cases outside the matrix:
 *   x1  three reloads in a row by one player (waiting for each recovery), and three without waiting (F5 held down)
 *   x2  a reload with sessionStorage cleared (must fail with a clear message, on both pages)
 *   x3  a single-player game that was waiting is never touched by a versus reload, and comes back afterwards
 *   x4  the browser's back button during a match (then forward)
 *   x5  a second tab on the same room link, by the same player: a fresh tab, and a duplicated tab (which copies sessionStorage)
 *   x6  the tab is closed and the same address is opened in a new tab of the same browser
 *   x7  a reload while the other player is away for 20 s (well inside the 60 s the "Link lost" screen promises)
 *   x9  the same for 50 s of the 60, and (x9b) for good: not a moment too early, and with a way out afterwards
 *   x8  the snapshot is lost but the seat is kept (AI player): must not leave the lab playing against nobody
 *
 *   RELOAD_ENGINE / RELOAD_TRANSPORT as in reload-1-matrix.spec.js.
 */
const fs = require('fs');
const path = require('path');
const R = require('./reload-lib');
const { test, expect, L, SEL, sleep, ui, modeOf, waitMode, snapBoth, fpLab, fpAi, doReload, joinIfAsked, log } = R;

const ENGINE = process.env.RELOAD_ENGINE || 'chromium', TRANSPORT = process.env.RELOAD_TRANSPORT || 'local';
const TAG = '[' + ENGINE + ' ' + TRANSPORT + ']';
const BAD = [/^(joincard|entry|menu|end|lobby|single)$/, /^message:/];
const other = w => w === 'ai' ? 'lab' : 'ai';
const BUGS = require('./reload-bugs.json');
/* an entry of "extra" in reload-bugs.json: the key, then words the title must have ("x5b who=lab") */
const bugOf = (key, title) => BUGS.find(b => !b.fixed && (!b.transport || b.transport === TRANSPORT) && (!b.engine || b.engine === ENGINE) &&
  (b.extra || []).some(e => { const w = e.split(' '); return w[0] === key && w.slice(1).every(x => (' ' + title + ' ').replace(/,/g, ' ').indexOf(' ' + x + ' ') >= 0); })) || null;

test.afterEach(async ({}, info) => {
  try { fs.mkdirSync(path.join(R.OUTDIR, 'results'), { recursive: true });
    fs.writeFileSync(path.join(R.OUTDIR, 'results', info.title.replace(/[^A-Za-z0-9=._-]+/g, '_') + '.json'), JSON.stringify({ title: info.title, status: info.status, expected: info.expectedStatus,
      ms: info.duration, notes: info.annotations.filter(a => a.type === 'note').map(a => a.description), error: info.error ? String(info.error.message || '').slice(0, 1500) : '' }, null, 1)); } catch (e) {}
});
function T(key, title, fn, ms) {
  test('reload ' + TAG + ' ' + key + ' ' + title, async ({ rig }) => {
    test.skip(!R.engineInstalled(ENGINE), ENGINE + ' is not installed');
    const bug = bugOf(key, title);
    test.fail(!!bug, bug ? bug.id + ': ' + bug.title : '');
    test.setTimeout(ms || (TRANSPORT === 'peer' ? 240000 : 150000));
    const note = t => { test.info().annotations.push({ type: 'note', description: t }); log('note:', t); };
    await fn(rig, note);
  });
}
async function game(rig, creator) { const c = await R.boot(rig, { browserType: ENGINE, transport: TRANSPORT, creator }); await R.start(c); await R.prelude(c); return c; }
/* both pages back in the running game, same state as before; the clock runs */
async function recovered(c, before, o) {
  await Promise.all([waitMode(c.ai, 'play', 45000, 'AI page after the reload', BAD), waitMode(c.lab, 'play', 45000, 'lab page after the reload', BAD)]);
  const after = await snapBoth(c);
  const cmp = R.assertSame(c, before, after, o);
  const d = (await fpLab(c.lab)).day;
  await R.waitDay(c.lab, d, 8000, 'lab page after the recovery'); await R.waitDay(c.ai, d, 8000, 'AI page after the recovery');
  return cmp;
}

/* ---------------------------------------------------------------- x1: three reloads in a row */
for (const [who, creator] of [['ai', 'lab'], ['ai', 'ai'], ['lab', 'ai'], ['lab', 'lab']]) {
  T('x1a', 'three reloads in a row, who=' + who + ' creator=' + creator, async (rig, note) => {
    const c = await game(rig, creator);
    for (let i = 1; i <= 3; i++) {
      await R.settle(c);
      const before = await snapBoth(c);
      await doReload(c, who);
      const cmp = await recovered(c, before);
      note('reload ' + i + ': back in ' + cmp.secs.toFixed(1) + ' s, ' + cmp.days + ' game day(s) passed');
    }
    await R.commandsWork(c);
    await R.runToEnd(c);
  });
  T('x1b', 'three reloads without waiting, who=' + who + ' creator=' + creator, async (rig, note) => {
    const c = await game(rig, creator);
    await R.settle(c);
    const before = await snapBoth(c);
    const p = c[who];
    await p.reload({ waitUntil: 'commit' }); await sleep(350);
    await p.reload({ waitUntil: 'commit' }); await sleep(900);
    await p.reload({ waitUntil: 'domcontentloaded' }); await R.loaded(p);
    const cmp = await recovered(c, before);
    note('back in ' + cmp.secs.toFixed(1) + ' s, ' + cmp.days + ' game day(s) passed');
    await R.commandsWork(c);
    await R.runToEnd(c);
  });
}

/* ---------------------------------------------------------------- x2: sessionStorage cleared, then a reload */
/* The page saves its snapshot again when it is hidden, so clearing before the reload would be undone. The storage is cleared at the start
 * of the next load instead, before any page script runs: window.name carries the order across the reload. */
function wipeOnNextLoad() { if (window.name === '__wipe') { window.name = ''; try { sessionStorage.clear(); } catch (e) {} } }
for (const [who, creator] of [['ai', 'lab'], ['ai', 'ai'], ['lab', 'lab'], ['lab', 'ai']]) {
  T('x2', 'sessionStorage cleared, who=' + who + ' creator=' + creator, async (rig, note) => {
    const c = await game(rig, creator);
    const p = c[who], q = c[other(who)], qn = other(who);
    await p.addInitScript(wipeOnNextLoad);
    await R.settle(c);
    const before = await snapBoth(c);
    await p.evaluate(() => { window.name = '__wipe'; });
    await doReload(c, who);
    await sleep(1500);
    let u = await ui(p);
    note(who + ' page after a reload with empty storage: "' + u.mode + '" | ' + u.modalText.slice(0, 220));
    expect(u.keys.filter(k => k !== 'vs.name'), 'the storage was really empty at load').toEqual([]);
    expect(u.vs, 'no game screen').toBeNull(); expect(u.inGame).toBe(false); expect(u.single, 'no single-player game was started').toBe(false);
    expect(u.mode, 'a card that says what is going on, not a broken screen').toMatch(/^(joincard|entry|menu|message:.*)$/);
    expect(u.modalText.length).toBeGreaterThan(20);
    if (u.mode === 'joincard') {
      await p.locator('#vsJoinC').click();
      await waitMode(p, [/^message:/, 'entry', 'lobby'], 30000, who + ' page after "Join room"');
      u = await ui(p);
      note(who + ' page after pressing "Join room ' + c.code + '": "' + u.mode + '" | ' + u.modalText.slice(0, 220));
      expect(u.mode, 'the page that lost its seat is told so; it is not let into a lobby').toMatch(/^(message:.*|entry)$/);
      expect(u.vs).toBeNull(); expect(u.single).toBe(false);
    }
    // the other player: the clock stops, and after the 60 s the screen promises they get a way out
    await waitMode(q, 'dropped', 20000, qn + ' page (the player who stayed)');
    if (qn === 'lab') await R.frozen(q, 2000, 'lab page, AI player lost');
    const fl = qn === 'lab' ? await fpLab(q) : null;
    if (fl) { expect(fl.own).toEqual(before.lab.own); expect(fl.meas).toEqual(before.lab.meas); }
    await waitMode(q, qn === 'lab' ? 'gone' : 'end', 80000, qn + ' page 60 s later');
    const uq = await ui(q);
    note(qn + ' page 60 s later: "' + uq.mode + '" | ' + (uq.overlay ? uq.overlay.title + ' / ' + uq.overlay.buttons.join(', ') : uq.end ? uq.end.title + ' / ' + uq.end.how : ''));
    if (qn === 'lab') {       // the lab can finish against the bot, with the game it had
      await L(q, SEL.overlayBtn('bot')).click(); await waitMode(q, 'play', 8000, 'lab page with the bot'); c.bot = true;
      const f2 = await fpLab(q); expect(f2.meas).toEqual(before.lab.meas); for (const id of before.lab.own) expect(f2.own).toContain(id);
      await R.waitDay(q, f2.day, 8000, 'lab page with the bot');
      await R.runToEnd(c);
    } else { expect(uq.end.title).toBe('Match abandoned'); expect(uq.vs).toBeNull(); expect(uq.single).toBe(false); }
  }, 240000);
}

/* ---------------------------------------------------------------- x3: the single-player game that was waiting */
/* The page keeps a single-player game through window.claude.hot (data in, snapshot() out). On localhost that host object does not exist,
 * so the test supplies one: it hands the page a saved game at load, and keeps what the page's snapshot function returns when the page is hidden,
 * the way the real host would. Nothing in the game is patched. */
function fakeHost(a) {
  let saved = null; try { saved = localStorage.getItem(a.key); } catch (e) {}
  const data = saved ? JSON.parse(saved) : a.first ? { G: JSON.parse(a.first) } : {};
  window.claude = { hot: { data, snapshot(fn) { window.__hotFn = fn; } } };
  window.addEventListener('pagehide', () => { try { if (window.__hotFn) localStorage.setItem(a.key, JSON.stringify(window.__hotFn())); } catch (e) {} });
}
/* The only way a player gets into versus with a single-player game still alive is a ?room= link (the start menu only shows when no game
 * is running), so the page with the saved game is the joiner's, and it joins through the link. */
for (const [who, creator] of [['ai', 'lab'], ['lab', 'ai']]) {
  T('x3', 'a waiting single-player game is not touched, who=' + who + ' (joined by link) creator=' + creator, async (rig, note) => {
    const s = await rig.twoPlayers({ browserType: ENGINE, transport: TRANSPORT, launchOptions: R.launchOptions(ENGINE) });
    const pg = s.b;                                   // the page that will reload is the one with a saved single-player game
    // make a real single-player save with the game itself
    await pg.goto(s.baseURL + '/', { waitUntil: 'domcontentloaded' }); await R.loaded(pg);
    const first = await pg.evaluate(() => { const T = window.__HT; T.newGame('Solo', 'sv', 'norm'); for (let i = 0; i < 40; i++) T.step(); return JSON.stringify(T.G); });
    const g0 = JSON.parse(first); expect(g0.name).toBe('Solo'); expect(g0.day).toBeGreaterThanOrEqual(40);
    await pg.addInitScript(fakeHost, { key: '__hot_' + who, first });
    const code = await R.createRoom(s.a, { name: 'Ada', timeout: 60000 });
    await R.joinRoom(s.b, code, { name: 'Bob', viaLink: true, timeout: 60000 });
    await R.waitLinked(s.a, 60000);
    await R.setRole(s.a, creator);
    const c = { s, a: s.a, b: s.b, code, creator, transport: TRANSPORT, ai: creator === 'ai' ? s.a : s.b, lab: creator === 'ai' ? s.b : s.a, game: 0 };
    await R.aiSetup(c.ai, { name: 'Rig-1', origin: 'sv' });
    await R.start(c); await R.prelude(c);
    const hot = () => pg.evaluate(() => { const o = window.__hotFn ? window.__hotFn() : null, G = o && o.G; return G ? { name: G.name, day: G.day, vs: !!(G.vs || (G.def && G.def.vs)), over: G.over || null, own: Object.keys(G.own || {}).sort(), json: JSON.stringify(G) } : null; });
    const h0 = await hot();
    expect(h0, 'while the versus game runs, the page still hands its host the single-player game').not.toBeNull();
    expect(h0.name).toBe('Solo'); expect(h0.vs, 'what is saved is never the versus game').toBe(false);
    note('single-player game waiting under the match: day ' + h0.day + ' (saved on day ' + g0.day + ')');
    const before = await snapBoth(c);
    await doReload(c, who);
    await recovered(c, before);
    const h1 = await hot();
    expect(h1, 'after the reload the single-player game is still handed to the host').not.toBeNull();
    expect(h1.name).toBe('Solo'); expect(h1.vs).toBe(false);
    expect(h1.day, 'the single-player game did not move while the match ran').toBe(h0.day);
    expect(h1.own).toEqual(h0.own);
    const live = await pg.evaluate(() => ({ name: window.HTCore.G.name, vs: window.HTCore.vs }));
    expect(live.name, 'the game on screen is the versus game').toBe('Rig-1');
    await R.commandsWork(c);
    await R.runToEnd(c);
    const h2 = await hot(); expect(h2.name).toBe('Solo'); expect(h2.day).toBe(h0.day);
    // leaving versus puts the single-player game back where it was
    await L(pg, 'endMenu').click();
    await pg.waitForFunction(() => { const H = window.HTCore; return !!H.G && !H.vs && H.G.name === 'Solo'; }, null, { polling: 100, timeout: 8000 });
    const back = await pg.evaluate(() => ({ day: window.HTCore.G.day, over: window.HTCore.G.over || null, own: Object.keys(window.HTCore.G.own).sort(), body: [...document.body.classList] }));
    expect(back.over).toBeNull(); expect(back.day).toBeGreaterThanOrEqual(h0.day); expect(back.day).toBeLessThanOrEqual(h0.day + 15);
    expect(back.own).toEqual(h0.own); expect(back.body).not.toContain('vs'); expect(back.body).not.toContain('vsg');
    note('back in the single-player game on day ' + back.day);
  });
}

/* ---------------------------------------------------------------- x4: the back button */
for (const [who, creator] of [['ai', 'lab'], ['lab', 'lab'], ['ai', 'ai'], ['lab', 'ai']]) {
  T('x4', 'back button during a match, then forward, who=' + who + ' creator=' + creator, async (rig, note) => {
    const c = await game(rig, creator);
    const p = c[who];
    await R.settle(c);
    const before = await snapBoth(c);
    const url = p.url();
    await p.goBack({ waitUntil: 'commit' }).catch(() => null);
    await sleep(600);
    const where = p.url();
    note('Back from the match goes to "' + where + '"' + (where === url ? ' (the game swallowed it)' : ' (the page is left without a question)'));
    if (where !== url) {
      await sleep(1500);
      await p.goForward({ waitUntil: 'domcontentloaded' });
      expect(p.url(), 'Forward returns to the match address').toBe(url);
      await R.loaded(p);
    } else expect(await modeOf(p), 'Back did not break the game screen').toBe('play');
    const cmp = await recovered(c, before);
    note('back in ' + cmp.secs.toFixed(1) + ' s, ' + cmp.days + ' game day(s) passed');
    await R.commandsWork(c);
    await R.runToEnd(c);
  });
}

/* ---------------------------------------------------------------- x5: a second tab on the same room link */
for (const [who, creator] of [['ai', 'lab'], ['lab', 'lab'], ['ai', 'ai'], ['lab', 'ai']]) {
  T('x5a', 'second tab (new, empty storage) on the room link, who=' + who + ' creator=' + creator, async (rig, note) => {
    const c = await game(rig, creator);
    const p = c[who];
    await R.settle(c);
    const before = await snapBoth(c);
    const tab = R.adopt(c.s, await p.context().newPage(), 'tab2');
    await tab.goto(p.url(), { waitUntil: 'domcontentloaded' }); await R.loaded(tab);
    await sleep(1500);
    let u = await ui(tab);
    note('second tab: "' + u.mode + '" | ' + u.modalText.slice(0, 160));
    expect(u.mode, 'the second tab asks before it does anything').toBe('joincard');
    await sleep(2500);
    expect(await modeOf(c.ai), 'the match goes on while the second tab only shows its card').toBe('play'); expect(await modeOf(c.lab)).toBe('play');
    await tab.locator('#vsJoinC').click();
    await waitMode(tab, [/^message:/, 'entry'], 30000, 'second tab after "Join room"', ['lobby', 'play']);
    u = await ui(tab);
    note('second tab after "Join room": "' + u.mode + '" | ' + u.modalText.slice(0, 200));
    expect(u.vs).toBeNull();
    await sleep(3000);
    // the match in the first tab is untouched
    await recovered(c, before);
    await R.commandsWork(c);
    await tab.close();
    await sleep(500);
    await R.runToEnd(c);
  });
  T('x5b', 'duplicated tab (storage copied) on the room link, who=' + who + ' creator=' + creator, async (rig, note) => {
    const c = await game(rig, creator);
    const p = c[who], q = c[other(who)];
    await R.settle(c);
    const before = await snapBoth(c);
    const [tab] = await Promise.all([p.context().waitForEvent('page'), p.evaluate(() => { window.open(location.href); })]);
    R.adopt(c.s, tab, 'dup');
    await tab.waitForLoadState('domcontentloaded'); await R.loaded(tab);
    await sleep(12000);
    const m = { first: await modeOf(p), dup: await modeOf(tab), other: await modeOf(q) };
    const ud = await ui(tab), uf = await ui(p);
    note('12 s after duplicating the ' + who + ' tab: first tab "' + m.first + '"' + (uf.modalText && m.first !== 'play' ? ' | ' + uf.modalText.slice(0, 140) : '') + ', duplicate "' + m.dup + '"' + (ud.overlay ? ' | ' + ud.overlay.title : ud.modalText ? ' | ' + ud.modalText.slice(0, 140) : '') + ', other player "' + m.other + '"');
    // exactly one of the two tabs holds the seat, the other says why it does not; the other player still has a game
    const inGame = [m.first, m.dup].filter(x => x === 'play').length;
    expect(inGame, 'exactly one tab of the ' + who + ' player is in the match (first tab "' + m.first + '", duplicate "' + m.dup + '")').toBe(1);
    expect(m.other, 'the other player still plays').toBe('play');
    const loser = m.first === 'play' ? tab : p, ul = m.first === 'play' ? ud : uf;
    expect(await modeOf(loser), 'the tab without the seat shows a clear message, not a frozen game').toBe('message:Open in another tab');
    expect(m.dup, 'the newer tab has the seat, the older one stopped').toBe('play');
    if (m.dup === 'play') { c[who] = tab; if (c.a === p) c.a = tab; else c.b = tab; }
    await recovered(c, before);
    await R.commandsWork(c);
    await R.runToEnd(c);
  });
}

/* ---------------------------------------------------------------- x5c: the lab's tab is copied right after something was done */
/* A copied tab gets the storage as it is at that moment, and no "pagehide" comes first. Three times each, because a save once a second would hide a loss most of the time. */
for (const by of ['lab', 'ai']) T('x5c', 'lab tab duplicated right after an action of the ' + by + ', creator=lab', async (rig, note) => {
  const c = await game(rig, 'lab');
  for (let i = 0; i < 3; i++) {
    await R.settle(c);
    if (by === 'lab') await R.labEnact(c, { seen: false }); else await R.aiBuy(c);
    const p = c.lab;
    const [tab, was] = await Promise.all([p.context().waitForEvent('page'), p.evaluate(() => { const G = window.HTCore.G, o = { meas: Object.keys(G.def.own || {}).sort(), own: Object.keys(G.own || {}).sort() }; window.open(location.href); return o; })]);
    R.adopt(c.s, tab, 'dup' + i);
    await tab.waitForLoadState('domcontentloaded'); await R.loaded(tab);
    await waitMode(p, 'message:Open in another tab', 20000, 'the older lab tab');
    await waitMode(tab, 'play', 20000, 'the newer lab tab');
    const now = await tab.evaluate(() => { const G = window.HTCore.G; return { meas: Object.keys(G.def.own || {}).sort(), own: Object.keys(G.own || {}).sort() }; });
    expect(was.meas.length + was.own.length, 'the test reads the rules').toBeGreaterThan(0);
    expect(now.own, 'round ' + (i + 1) + ': every upgrade of the AI is still there').toEqual(expect.arrayContaining(was.own));
    expect(now.meas, 'round ' + (i + 1) + ': every measure of the lab is still there').toEqual(expect.arrayContaining(was.meas));
    c.lab = tab; if (c.a === p) c.a = tab; else c.b = tab;
    await p.close();
  }
  note('three copies, nothing lost');
  await R.commandsWork(c); await R.runToEnd(c);
});

/* ---------------------------------------------------------------- x10: two tabs with the same seat come back at the same moment (a restored browser window) */
for (const [who, creator, where] of [['lab', 'lab', 'game'], ['ai', 'lab', 'game'], ['lab', 'ai', 'game'], ['ai', 'ai', 'lobby'], ['ai', 'lab', 'lobby']]) {
  T('x10', 'two tabs with the same seat restored at once, in the ' + where + ', who=' + who + ' creator=' + creator, async (rig, note) => {
    const c = where === 'game' ? await game(rig, creator) : await R.boot(rig, { browserType: ENGINE, transport: TRANSPORT, creator });
    if (where === 'game') await R.settle(c);
    const p = c[who], url = p.url(), ctx = p.context(), st = await p.evaluate(() => Object.assign({}, sessionStorage));
    const tabs = []; for (const k of ['t1', 't2']) { const t = R.adopt(c.s, await ctx.newPage(), k);
      await t.addInitScript(o => { try { if (!sessionStorage.getItem('rl.seeded')) { for (const k in o) sessionStorage.setItem(k, o[k]); sessionStorage.setItem('rl.seeded', '1'); } } catch (e) {} }, st); tabs.push(t); }
    await p.close();
    await Promise.all(tabs.map(t => t.goto(url, { waitUntil: 'domcontentloaded' }))); await Promise.all(tabs.map(R.loaded));
    const good = where === 'game' ? 'play' : 'lobby', gone = 'message:Open in another tab'; let m = [];
    await expect.poll(async () => { m = [await modeOf(tabs[0]), await modeOf(tabs[1])]; return m.slice().sort().join(' + '); }, { timeout: 25000, message: 'one tab has the seat, the other one says so' }).toBe([good, gone].sort().join(' + '));
    await sleep(4000); expect([await modeOf(tabs[0]), await modeOf(tabs[1])], 'and it stays like that').toEqual(m);
    note('tabs: ' + m.join(' | '));
    const win = tabs[m.indexOf(good)]; c[who] = win; if (c.a === p) c.a = win; else c.b = win;
    if (where === 'lobby') { await R.waitLinked(c.a); await R.waitLinked(c.b); await R.start(c); }
    await waitMode(c[other(who)], 'play', 20000, 'the other player');
    await R.commandsWork(c); await R.runToEnd(c);
  });
}

/* ---------------------------------------------------------------- x11: the creator's lobby is reloaded while the connection service is down (peer only) */
for (const secs of [30, 70]) T('x11', 'lobby reloaded by its creator, connection service down for ' + secs + ' s', async (rig, note) => {
  test.skip(TRANSPORT !== 'peer', 'needs the real connection service');
  const c = await R.boot(rig, { browserType: ENGINE, transport: TRANSPORT, creator: 'ai', diff: 'easy', ignoreErrors: [/peerjs/i, /WebSocket/i, /ERR_FAILED/] });
  let down = true; await c.a.routeWebSocket(/peerjs\.com/i, ws => { if (down) ws.close(); else ws.connectToServer(); });
  const t0 = Date.now(); await doReload(c, 'ai');
  if (secs < 60) { await sleep(secs * 1000 - (Date.now() - t0)); expect(await modeOf(c.a), 'still trying').toMatch(/^wait:/); down = false; }
  else { await expect(c.a.locator('#vsRetry'), 'a message with Try again').toBeVisible({ timeout: 80000 }); note('message after ' + Math.round((Date.now() - t0) / 1000) + ' s: ' + (await ui(c.a)).modalText.slice(0, 120)); down = false; await c.a.locator('#vsRetry').click(); }
  await waitMode(c.a, 'lobby', 40000, 'the creator\'s page');
  await expect(c.a.locator('#vsCodeBig'), 'the same room').toHaveText(c.code); await expect(L(c.a, 'lobbyMyRole'), 'the same side').toHaveText('The AI');
  await expect(c.a.locator('#vsDiff [data-diff="easy"]'), 'the same settings').toHaveAttribute('aria-pressed', 'true');
  // after more than a minute the other page has given the room up, as it says; it comes back by the link
  if (await modeOf(c.b) !== 'lobby') { note('the other page shows "' + await modeOf(c.b) + '"'); await R.joinRoom(c.b, c.code, { name: 'Bob', timeout: 60000 }); }
  await R.waitLinked(c.a, 60000); await R.waitLinked(c.b, 60000); await R.start(c); await R.commandsWork(c); await R.runToEnd(c);
});

/* ---------------------------------------------------------------- x12: it was the lab player's own internet */
T('x12', 'the lab player is offline while the link is down: the screen says whose connection it is', async (rig, note) => {
  const c = await game(rig, 'lab'); await R.settle(c);
  const ov = () => c.lab.evaluate(() => ({ t: document.querySelector('#vsOvT').textContent, p: document.querySelector('#vsOvP').textContent }));
  await c.lab.context().setOffline(true); await c.ai.goto('about:blank');
  await waitMode(c.lab, 'dropped', 20000, 'lab page'); expect((await ov()).p).toContain('Your own internet connection went down.');
  await c.lab.context().setOffline(false); await expect.poll(async () => (await ov()).t, { timeout: 80000, message: 'lab page after the minute' }).toBe('Your connection went down');
  const o = await ov(); note(JSON.stringify(o)); expect(o.t).toBe('Your connection went down'); expect(o.p).toContain('your own internet connection');
  await L(c.lab, SEL.overlayBtn('bot')).click(); await waitMode(c.lab, 'play', 8000, 'lab page with the bot'); c.bot = true; await R.runToEnd(c);
}, 240000);

/* ---------------------------------------------------------------- x6: the tab is closed, the address is opened in a new tab */
for (const [who, creator] of [['ai', 'lab'], ['lab', 'lab'], ['ai', 'ai'], ['lab', 'ai']]) {
  T('x6', 'tab closed, same address opened in a new tab, who=' + who + ' creator=' + creator, async (rig, note) => {
    const c = await game(rig, creator);
    const p = c[who], q = c[other(who)], qn = other(who);
    await R.settle(c);
    const before = await snapBoth(c);
    const url = p.url(), ctx = p.context();
    await p.close({ runBeforeUnload: true }).catch(() => {});
    await sleep(1000);
    const tab = R.adopt(c.s, await ctx.newPage(), 'new');
    await tab.goto(url, { waitUntil: 'domcontentloaded' }); await R.loaded(tab);
    await sleep(1500);
    let u = await ui(tab);
    note('new tab on the match address: "' + u.mode + '" | ' + u.modalText.slice(0, 160));
    expect(u.mode).toMatch(/^(joincard|entry|menu|message:.*|wait:.*|play|dropped)$/);
    if (u.mode === 'joincard') { await tab.locator('#vsJoinC').click(); await waitMode(tab, [/^message:/, 'entry', 'play', 'lobby'], 30000, 'new tab after "Join room"'); u = await ui(tab);
      note('new tab after "Join room": "' + u.mode + '" | ' + u.modalText.slice(0, 200)); }
    expect(u.single, 'no single-player game was started').toBe(false);
    // The owner's rule is "a refresh must work". A closed tab is not a refresh, and a new tab has no stored seat: the least the game owes is
    // a truthful message here and a stopped clock on the other side.
    expect(u.mode, 'the new tab is told the match cannot be picked up (it is not put in a lobby, and it shows no half game)').toMatch(/^(message:.*|entry|play)$/);
    if (u.mode === 'play') { c[who] = tab; if (c.a === p) c.a = tab; else c.b = tab; await recovered(c, before); return; }
    await waitMode(q, 'dropped', 20000, qn + ' page (the player who stayed)');
    if (qn === 'lab') { await R.frozen(q, 2000, 'lab page, AI player gone'); const f = await fpLab(q); expect(f.own).toEqual(before.lab.own); expect(f.meas).toEqual(before.lab.meas); }
  });
}

/* ---------------------------------------------------------------- x7: a reload while the other player is away for 20 s */
for (const [who, creator] of [['ai', 'lab'], ['lab', 'lab'], ['ai', 'ai'], ['lab', 'ai']]) {
  T('x7', 'reload while the other player is away for 20 s, who=' + who + ' creator=' + creator, async (rig, note) => {
    const c = await game(rig, creator);
    const o1 = other(who), url = c[o1].url();
    await R.settle(c);
    const before = await snapBoth(c);
    await c[o1].goto('about:blank');
    await waitMode(c[who], 'dropped', 20000, who + ' page while the other player is away');
    const cnt = R.secsOf(await ui(c[who]));
    note('the "Link lost" screen on the ' + who + ' page counts down from ' + cnt + ' s');
    expect(cnt, 'the screen promises about a minute').toBeGreaterThan(40);
    await doReload(c, who);
    await sleep(20000);
    const mid = await ui(c[who]);
    note(who + ' page 20 s after its reload, other player still away: "' + mid.mode + '"' + (mid.overlay ? ' | ' + mid.overlay.title + ' ' + mid.overlay.count : mid.modalText ? ' | ' + mid.modalText.slice(0, 160) : ''));
    await c[o1].goto(url, { waitUntil: 'domcontentloaded' }); await R.loaded(c[o1]);
    await Promise.all([waitMode(c.ai, 'play', 45000, 'AI page after the other player came back', [/^(joincard|entry|menu|end|lobby|single|gone)$/, /^message:/]),
      waitMode(c.lab, 'play', 45000, 'lab page after the other player came back', [/^(joincard|entry|menu|end|lobby|single|gone)$/, /^message:/])]);
    const after = await snapBoth(c);
    const cmp = R.assertSame(c, before, after, {});
    expect(cmp.days, 'the clock was stopped while a player was away: ' + cmp.days + ' days in ' + cmp.secs.toFixed(1) + ' s').toBeLessThanOrEqual(14);
    await R.commandsWork(c);
    await R.runToEnd(c);
  }, 240000);
}

/* ---------------------------------------------------------------- x9: the whole minute */
for (const [who, creator] of [['ai', 'lab'], ['lab', 'lab'], ['ai', 'ai'], ['lab', 'ai']]) {
  T('x9', 'reload while the other player is away for 50 s, who=' + who + ' creator=' + creator, async (rig, note) => {
    const c = await game(rig, creator), o1 = other(who), url = c[o1].url();
    await R.settle(c);
    const before = await snapBoth(c), t0 = Date.now();
    await c[o1].goto('about:blank');
    await waitMode(c[who], 'dropped', 20000, who + ' page while the other player is away');
    await sleep(3000); await doReload(c, who);
    while (Date.now() - t0 < 50000) { const m = await modeOf(c[who]); expect(m, 'still waiting ' + Math.round((Date.now() - t0) / 1000) + ' s after the other player went away').toMatch(/^(dropped|wait:Getting back.*|loading|nav|other)$/); await sleep(500); }
    await c[o1].goto(url, { waitUntil: 'domcontentloaded' }); await R.loaded(c[o1]);
    const cmp = await recovered(c, before); note('both play on after ' + cmp.secs.toFixed(1) + ' s, ' + cmp.days + ' game day(s) passed');
    await R.commandsWork(c); await R.runToEnd(c);
  }, 240000);
  T('x9b', 'reload while the other player is away for good, who=' + who + ' creator=' + creator, async (rig, note) => {
    const c = await game(rig, creator), o1 = other(who);
    await R.settle(c);
    await c[o1].goto('about:blank');
    await waitMode(c[who], 'dropped', 20000, who + ' page while the other player is away');
    const left = R.secsOf(await ui(c[who])), t0 = Date.now();
    await doReload(c, who);
    const want = who === 'lab' ? 'gone' : 'message:Match not found';
    await waitMode(c[who], want, 80000, who + ' page when the minute is over');
    const el = (Date.now() - t0) / 1000; note('promised ' + left + ' s more, given up after ' + el.toFixed(1) + ' s');
    expect(el, 'not before the promised time is over').toBeGreaterThanOrEqual(left - 3); expect(el).toBeLessThan(72);
    if (who === 'lab') { await L(c.lab, SEL.overlayBtn('bot')).click(); await waitMode(c.lab, 'play', 8000, 'lab page with the bot'); c.bot = true; await R.runToEnd(c); }
  }, 240000);
}

/* ---------------------------------------------------------------- x8: the AI's snapshot is gone, its seat token is not */
function dropSnapOnNextLoad() { if (window.name === '__nosnap') { window.name = ''; try { sessionStorage.removeItem('vs.snap'); } catch (e) {} } }
for (const creator of ['lab', 'ai']) {
  T('x8', 'AI page loses its snapshot but keeps its seat, creator=' + creator, async (rig, note) => {
    const c = await game(rig, creator);
    await c.ai.addInitScript(dropSnapOnNextLoad);
    await R.settle(c);
    const before = await snapBoth(c);
    await c.ai.evaluate(() => { window.name = '__nosnap'; });
    await doReload(c, 'ai');
    const clicked = await joinIfAsked(c.ai, 4000);
    await sleep(9000);
    const A = await ui(c.ai), B = await ui(c.lab), f = await fpLab(c.lab);
    note('AI page: "' + A.mode + '"' + (clicked ? ' (after the Join card)' : '') + (A.lobby ? ' | lobby status: ' + A.lobby.status : A.modalText ? ' | ' + A.modalText.slice(0, 140) : '') + '; lab page: "' + B.mode + '", day ' + before.lab.day + ' -> ' + (f ? f.day : '?'));
    // whatever the AI page shows, the lab must not be playing a running game against a player who sits in a lobby
    const labRuns = B.mode === 'play' || B.mode === 'deciding';
    expect(labRuns && A.mode !== 'play', 'the lab\'s clock runs (day ' + before.lab.day + ' -> ' + (f ? f.day : '?') + ') while the AI player is not in the game (AI page shows "' + A.mode + '")').toBe(false);
  });
}

/* ---------------------------------------------------------------- x13: the tab is closed in the middle of a game and the room link is opened in a new one */
const keepsOf = p => p.evaluate(() => Object.keys(localStorage).filter(k => k.indexOf('vs.keep.') === 0).sort());
const RET = p => p.getByRole('button', { name: /^Return to your match/ });
async function openLink(c, ctx, code, label) {
  const t = R.adopt(c.s, await ctx.newPage(), label);
  await t.goto(c.s.baseURL + '/?room=' + code + (TRANSPORT === 'local' ? '&vsnet=local' : ''), { waitUntil: 'domcontentloaded' }); await R.loaded(t); await waitMode(t, 'joincard', 10000, 'the join card');
  return t;
}
const codeOf = p => p.evaluate(() => new URL(location.href).searchParams.get('room'));
for (const [who, creator] of [['ai', 'ai'], ['ai', 'lab'], ['lab', 'ai'], ['lab', 'lab']]) T('x13', 'tab closed, link opened in a new tab, who=' + who + ' creator=' + creator, async (rig, note) => {
  const c = await game(rig, creator); await R.settle(c); const before = await snapBoth(c), p = c[who], ctx = p.context(), code = await codeOf(p), t0 = Date.now();
  await p.close(); const t = await openLink(c, ctx, code, 'new');
  await expect(RET(t)).toHaveCount(1, { timeout: 12000 }); note('offered after ms ' + (Date.now() - t0)); await expect(t.locator('#vsJoinC')).toBeVisible();
  await t.screenshot({ path: path.join(R.OUTDIR, 'x13-offer.png') }).catch(() => {}); await RET(t).click(); c[who] = t; if (c.a === p) c.a = t; else c.b = t;
  await recovered(c, before); note('both playing after ms ' + (Date.now() - t0));
  await R.doReload(c, who); await waitMode(t, 'play', 45000, 'and a reload of the new tab works too');
  await R.commandsWork(c); await R.runToEnd(c); expect(await keepsOf(t), 'the copy is gone when the match is over').toEqual([]);
});
if (TRANSPORT === 'local') {
  T('x13b', 'an open tab is never displaced, even one that has stopped writing', async (rig, note) => {
    const c = await game(rig, 'lab'), ctx = c.lab.context(), code = await codeOf(c.lab), t = await openLink(c, ctx, code, 'third');
    await sleep(6000); await expect(RET(t)).toHaveCount(0);
    await c.lab.evaluate(() => { const f = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (String(k).indexOf('vs.keep.') === 0) return; return f.call(this, k, v); }; });      // like a throttled tab in the background
    await sleep(8000); await expect(RET(t)).toHaveCount(0); expect(await modeOf(c.lab)).toBe('play'); note('no offer while the tab lives');
    await t.locator('#vsJoinC').click(); await waitMode(t, 'message:Room is full', 45000, 'joining as a third player'); expect(await modeOf(c.lab)).toBe('play'); expect((await keepsOf(c.lab)).filter(k => /\.lab$/.test(k)).length, 'the copy of the live tab is untouched').toBe(1);
    await c.lab.locator('#vsQuit').click(); await c.lab.locator('#vsQuit').click(); await waitMode(c.lab, 'menu', 10000, 'left'); expect((await keepsOf(c.lab)).filter(k => /\.lab$/.test(k)), 'leaving removes it').toEqual([]);
  });
  T('x13c', 'old, damaged and foreign copies are not offered', async (rig, note) => {
    const c = await game(rig, 'lab'), ctx = c.lab.context(), code = await codeOf(c.lab), p = c.lab; await sleep(1200);
    const [key, txt] = await p.evaluate(() => { const k = Object.keys(localStorage).find(x => /^vs\.keep\..*\.lab$/.test(x)); return [k, localStorage.getItem(k)]; });
    await p.close();
    const bad = { 'six minutes old': o => { o.at -= 360000; }, 'from the future': o => { o.at += 3600000; }, 'another room': o => { o.room = 'ZZZZZ'; }, 'another role': o => { o.m.role = 'ai'; }, 'bad day': o => { o.m.G.day = -5; } };
    const t = await openLink(c, ctx, code, 'new');
    for (const k of Object.keys(bad)) { const o = JSON.parse(txt); o.at = Date.now() - 6000; bad[k](o); await t.evaluate(a => localStorage.setItem(a[0], a[1]), [key, JSON.stringify(o)]); await sleep(2300); expect(await RET(t).count(), k).toBe(0); }
    await t.evaluate(k => localStorage.setItem(k, '{broken'), key); await sleep(1500); expect(await RET(t).count(), 'not JSON').toBe(0);
    await t.evaluate(a => { const o = JSON.parse(a[1]); o.at -= 360000; localStorage.setItem(a[0], JSON.stringify(o)); }, [key, txt]); await t.reload(); await R.loaded(t); await waitMode(t, 'joincard', 10000, 'join card'); expect((await keepsOf(t)).filter(k => k === key), 'an expired copy is deleted').toEqual([]);
    note('none offered');
  });
}
