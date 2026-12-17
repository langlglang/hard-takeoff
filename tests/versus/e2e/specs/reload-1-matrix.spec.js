'use strict';
/* Reload matrix: who reloads (AI / lab / both at once) x who created the room (AI player / lab player) x when.
 *
 *   RELOAD_ENGINE=chromium|firefox|webkit   (default chromium)      RELOAD_TRANSPORT=local|peer   (default local)
 *   RELOAD_ONLY=core                          only the core cases (used for the peer transport and the other engines)
 *   npx playwright test specs/reload-1-matrix.spec.js --workers=1 -g "when=mid"
 *
 * Every case asserts on BOTH pages (see reload-lib.js assertSame / assertTimer) and fails on any console error.
 * A case that fails because of a game bug is marked with test.fail() and the bug's number (see BUGS below); it turns red again
 * ("expected to fail, but passed") when the bug is fixed. "fixed": true in reload-bugs.json then takes the mark away: the case must pass.
 */
const fs = require('fs');
const path = require('path');
const R = require('./reload-lib');
const { test, expect, L, SEL, sleep, ui, modeOf, waitMode, snapBoth, fpLab, doReload, joinIfAsked, log } = R;

const ENGINE = process.env.RELOAD_ENGINE || 'chromium', TRANSPORT = process.env.RELOAD_TRANSPORT || 'local', ONLY = process.env.RELOAD_ONLY || '';
const WHO = ['ai', 'lab', 'both'], CREATOR = ['ai', 'lab'];
const WHEN = ['lobby', 'lobby1', 'countdown', 'mid', 'pauseMe', 'pauseOther', 'deciding', 'dropped', 'end', 'game2', 'bot'];
const BAD = [/^(joincard|entry|menu|end|lobby|single)$/, /^message:/];       // screens a page must not land on when it reloads inside a running game
const other = w => w === 'ai' ? 'lab' : 'ai';

/* Game bugs found by this matrix. key: "who/creator/when" (also "*" for any). Filled from real failing runs, never from reading code. */
const BUGS = require('./reload-bugs.json');
function bugFor(o) {
  for (const b of BUGS) { if (b.fixed) continue; if (b.transport && b.transport !== TRANSPORT) continue; if (b.engine && b.engine !== ENGINE) continue;
    if (b.cases.some(k => { const [w, cr, wh] = k.split('/'); return (w === '*' || w === o.who) && (cr === '*' || cr === o.creator) && (wh === '*' || wh === o.when); })) return b; }
  return null;
}

test.afterEach(async ({}, info) => {
  try { fs.mkdirSync(path.join(R.OUTDIR, 'results'), { recursive: true });
    fs.writeFileSync(path.join(R.OUTDIR, 'results', info.title.replace(/[^A-Za-z0-9=._-]+/g, '_') + '.json'), JSON.stringify({ title: info.title, status: info.status, expected: info.expectedStatus,
      ms: info.duration, notes: info.annotations.filter(a => a.type === 'note').map(a => a.description), error: info.error ? String(info.error.message || '').slice(0, 1500) : '' }, null, 1)); } catch (e) {}
});

/* ---------------------------------------------------------------- lobby, lobby with one player ready, countdown */
async function lobbyCase(c, o, note) {
  const reloaders = o.who === 'both' ? ['ai', 'lab'] : [o.who];
  if (o.when === 'lobby1') {                    // the player who stays is ready (both reload: the creator is)
    const p = o.who === 'both' ? c.a : c[other(o.who)], q = p === c.a ? c.b : c.a;
    await R.ready(p); await expect(L(q, 'lobbyTheirReady')).toHaveText('Ready');
  }
  if (o.when === 'countdown') { await R.ready(c.a); await R.ready(c.b); await Promise.all(reloaders.map(r => waitMode(c[r], 'countdown', 6000, r + ' page'))); await sleep(500); }
  const before = { a: await ui(c.a), b: await ui(c.b) };
  await doReload(c, o.who);
  for (const r of reloaders) { const clicked = await joinIfAsked(c[r], 4000); note(r + ' page after the reload: ' + (clicked ? 'the "Join room ' + c.code + '?" card, which the test clicked' : 'shows "' + await modeOf(c[r]) + '"')); }
  let inGame = false;
  if (o.when === 'countdown') {
    // either outcome is fine, as long as both players are in the same place: the lobby again, or the game
    const end = Date.now() + 30000; let ma = '', ml = '', ok = false;
    while (Date.now() < end) { ma = await modeOf(c.ai); ml = await modeOf(c.lab);
      if (ma === 'lobby' && ml === 'lobby' && await L(c.a, 'lobbyReady').isEnabled() && await L(c.b, 'lobbyReady').isEnabled()) { ok = true; break; }
      if (ma === 'play' && ml === 'play') { ok = true; inGame = true; break; }
      await sleep(200); }
    note('after a reload in the countdown: AI page "' + ma + '", lab page "' + ml + '"');
    expect(ok, 'both players end up in the same place after a reload in the countdown (AI page shows "' + ma + '", lab page shows "' + ml + '")').toBe(true);
    if (inGame) c.game = 1;
  } else {
    await Promise.all([waitMode(c.a, 'lobby', 25000, 'creator\'s page after the reload', [/^(entry|menu|single)$/, /^message:/]), waitMode(c.b, 'lobby', 25000, 'joiner\'s page after the reload', [/^(entry|menu|single)$/, /^message:/])]);
    await R.waitLinked(c.a, 25000); await R.waitLinked(c.b, 25000);
  }
  if (!inGame) {
    const A = await ui(c.a), B = await ui(c.b);
    expect(A.lobby.code).toBe(c.code); expect(B.lobby.code).toBe(c.code);
    expect(A.lobby.myRole, 'the creator\'s side is the one picked before').toBe(before.a.lobby.myRole); expect(B.lobby.myRole, 'the joiner\'s side is the one picked before').toBe(before.b.lobby.myRole);
    expect(A.lobby.theirName).toBe('Bob'); expect(B.lobby.theirName).toBe('Ada');
    await expect(c.a.locator('#vsDiff [data-diff="easy"]'), 'the creator\'s setting is kept').toHaveAttribute('aria-pressed', 'true');
    await expect(c.b.locator('#vsSetJ'), 'the joiner sees the creator\'s setting').toContainText('Head start: the lab');
    if (o.when === 'lobby1' && o.who !== 'both') { const stay = c[other(o.who)], re = c[o.who];
      expect((await ui(stay)).lobby.myReady, 'the player who stayed is still ready').toBe(true);
      await expect(L(re, 'lobbyTheirReady'), 'the reloaded page sees the other player as ready').toHaveText('Ready'); }
    for (const p of [c.a, c.b]) expect((await ui(p)).search, 'the address has the room').toMatch(new RegExp('[?&]room=' + c.code + '(&|$)'));
    await R.start(c);
  }
  note('model name after the lobby reload: "' + (await fpLab(c.lab)).name + '" (was set to "Rig-1" before)');
  await R.commandsWork(c);
  await R.runToEnd(c);
}

/* ---------------------------------------------------------------- the end screen */
async function endCase(c, o, note) {
  const reloaders = o.who === 'both' ? ['ai', 'lab'] : [o.who], stay = o.who === 'both' ? null : other(o.who);
  await R.runToEnd(c);
  const before = { ai: await ui(c.ai), lab: await ui(c.lab) };
  await doReload(c, o.who);
  const clicked = {};
  for (const r of reloaders) { clicked[r] = await joinIfAsked(c[r], 3000); }
  await sleep(9000);                           // long enough for the page that stayed to notice a silent link
  let A = await ui(c.ai), B = await ui(c.lab);
  note('reload on the end screen: AI page "' + A.mode + '"' + (clicked.ai ? ' (after the Join card)' : '') + ', lab page "' + B.mode + '"' + (clicked.lab ? ' (after the Join card)' : '') +
    '; rematch status on the page that stayed: "' + (stay ? await c[stay].evaluate(() => { const e = document.querySelector('#vsReS'), b = document.querySelector('#vsRe'); return (e ? e.textContent : '') + (b ? (b.disabled ? ' [Rematch disabled]' : ' [Rematch enabled]') : ''); }) : 'n/a') + '"');
  for (const r of reloaders) { const u = r === 'ai' ? A : B;
    expect(u.vs, r + ' page: no game screen after a reload on the end screen').toBeNull();
    expect(u.single, r + ' page: a reload never starts a single-player game').toBe(false);
    expect(u.mode, r + ' page shows the end screen again').toBe('end');
    for (const k of ['title', 'how', 'winner']) expect(u.end[k], r + ' page: the end screen says the same as before (' + k + ')').toBe(before[r].end[k]);
    expect(u.modalText, r + ' page: the whole card is the same as before').toBe(before[r].modalText);
    expect(u.search, r + ' page: the address still has the room, for the next reload').toMatch(new RegExp('[?&]room=' + c.code + '(&|$)')); }
  if (stay) { const u = stay === 'ai' ? A : B; expect(u.mode).toBe('end'); expect(u.end.title, 'the end screen of the player who stayed is untouched').toBe(before[stay].end.title); }
  // the link is back, so a rematch works. The first vote survives one more reload of the page that gave it.
  for (const p of [c.ai, c.lab]) await expect(p.locator('#vsRe'), 'Rematch can be pressed').toBeEnabled({ timeout: 15000 });
  const first = o.who === 'both' ? 'lab' : o.who, second = other(first);
  await L(c[first], 'endRematch').click();
  await expect(c[second].locator('#vsReS')).toContainText(R.nameOf(c, c[first]) + ' wants a rematch');
  await doReload(c, first);
  await expect(c[first].locator('#vsRe')).toHaveText('Cancel rematch', { timeout: 15000 });
  await expect(c[second].locator('#vsReS')).toContainText(R.nameOf(c, c[first]) + ' wants a rematch', { timeout: 15000 });
  await expect(c[second].locator('#vsRe')).toBeEnabled({ timeout: 15000 });
  await L(c[second], 'endRematch').click();
  await Promise.all([waitMode(c.ai, 'lobby', 20000, 'AI page after the rematch'), waitMode(c.lab, 'lobby', 20000, 'lab page after the rematch')]);
  const t = c.ai; c.ai = c.lab; c.lab = t;
  await expect(L(c.ai, 'lobbyMyRole')).toHaveText('The AI'); await expect(L(c.lab, 'lobbyMyRole')).toHaveText('The lab');
  await R.waitLinked(c.a); await R.waitLinked(c.b);
  await R.start(c);
  await R.commandsWork(c);
  await R.runToEnd(c);
}

/* ---------------------------------------------------------------- the lab finishes against the bot */
async function botCase(c, o, note) {
  await R.leave(c.ai);
  await waitMode(c.lab, 'gone', 15000, 'lab page after the AI player left');
  await L(c.lab, SEL.overlayBtn('bot')).click();
  await waitMode(c.lab, 'play', 8000, 'lab page with the bot');
  c.bot = true;
  await expect(L(c.lab, 'hudOpp')).toHaveText('The bot');
  const d0 = (await fpLab(c.lab)).day; await R.waitDay(c.lab, d0, 8000, 'lab page with the bot');
  await sleep(1200);
  const before = { t: Date.now(), lab: await fpLab(c.lab), labUi: await ui(c.lab), aiUi: await ui(c.ai) };
  expect(before.lab.bot).toBe(true);
  await doReload(c, o.who);
  await waitMode(c.lab, 'play', 30000, 'lab page after the reload (bot game)', BAD);
  const after = { t: Date.now(), lab: await fpLab(c.lab), labUi: await ui(c.lab), aiUi: await ui(c.ai) };
  // the bot keeps buying while the page is away? It must not: only the days that passed
  const own0 = before.lab.own, own1 = after.lab.own;
  expect(own1.filter(x => own0.indexOf(x) < 0).length, 'the bot trained at most a little in the days that passed (before ' + own0 + ', after ' + own1 + ')').toBeLessThanOrEqual(2);
  for (const id of own0) expect(own1, 'an upgrade the AI side had is still there').toContain(id);
  after.lab.own = before.lab.own.slice();       // compared just above
  R.assertSame(c, before, after, { bot: true });
  await expect(L(c.lab, 'hudOpp'), 'the lab still plays the bot').toHaveText('The bot');
  // the AI player left: that page is on the start menu and stays out of everything
  const a = await ui(c.ai);
  expect(a.active, 'the AI player\'s page is in no room').toBe(false); expect(a.vs).toBeNull(); expect(a.single, 'no single-player game was started').toBe(false);
  expect(a.mode).toBe('menu'); expect(a.snap, 'no snapshot is left on the page of the player who left').toBeNull();
  const d = (await fpLab(c.lab)).day; await R.waitDay(c.lab, d, 8000, 'lab page after the reload (bot game)');
  await R.labEnact(c, { seen: false });
  await R.runToEnd(c);
  await expect(L(c.lab, 'endBotNote'), 'the end screen says the bot finished the match').toBeVisible();
  expect((await ui(c.ai)).mode).toBe('menu');
}

/* ---------------------------------------------------------------- inside a game */
async function gameCase(c, o, note) {
  const who = o.who, when = o.when;
  await R.start(c);
  if (when === 'game2') { await R.runToEnd(c); await R.rematch(c); await R.aiSetup(c.ai, { name: 'Rig-2', origin: 'bj' }); await R.start(c);
    note('game 2: the sides are swapped, the AI is now played by ' + R.nameOf(c, c.ai) + (c.ai === c.a ? ' (the creator)' : ' (the joiner)')); }
  if (when === 'end') return endCase(c, o, note);
  await R.prelude(c);
  if (when === 'bot') return botCase(c, o, note);

  let want = { ai: 'play', lab: 'play' }, sameDay = false, pauser = '', maxDays;
  if (when === 'pauseMe' || when === 'pauseOther') {
    pauser = when === 'pauseMe' ? (who === 'both' ? 'ai' : who) : (who === 'both' ? 'lab' : other(who));
    await R.settle(c);
    await c[pauser].bringToFront(); await L(c[pauser], 'hudPause').click();
    await Promise.all([waitMode(c.ai, 'paused', 8000, 'AI page'), waitMode(c.lab, 'paused', 8000, 'lab page')]);
    await R.waitCount(c.lab, 42, 10000);
    want = { ai: 'paused', lab: 'paused' }; sameDay = true;
  }
  if (when === 'deciding') {
    let r = null; for (let i = 0; i < 12 && !(r && r.pending); i++) r = await R.stepDays(c.lab, 100, { decide: false });
    expect(r.pending, 'the rules raised a decision').toBeTruthy();
    await Promise.all([waitMode(c.ai, 'deciding', 8000, 'AI page'), waitMode(c.lab, 'deciding', 8000, 'lab page')]);
    await R.waitCount(c.ai, 27, 10000);
    want = { ai: 'deciding', lab: 'deciding' }; sameDay = true;
  }

  let before, after;
  if (when === 'dropped' && who !== 'both') {
    // the other player's tab is away (same tab, so it keeps its storage); the reloader reloads while it shows "Link lost"; then the other comes back
    const o1 = other(who), url = c[o1].url();
    await R.settle(c);
    before = await snapBoth(c);
    const t0 = Date.now();
    await c[o1].goto('about:blank');
    await waitMode(c[who], 'dropped', 20000, who + ' page while the other player is away');
    note('the ' + who + ' page showed "Link lost" ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s after the other page went away');
    let dayStop = null;
    if (who === 'lab') { dayStop = await R.frozen(c.lab, 2500, 'lab page while the AI player is away'); note('game days that passed before the lab noticed the AI player was gone: ' + (dayStop - before.lab.day)); maxDays = dayStop - before.lab.day + 5; }
    else { await R.frozen(c.ai, 1500, 'AI page while the lab player is away'); maxDays = 4; }
    await doReload(c, who);
    await waitMode(c[who], who === 'lab' ? 'dropped' : [/^wait:Getting back/, 'dropped'], 10000, who + ' page after its reload, the other player still away', BAD);
    if (who === 'lab') { const d = (await fpLab(c.lab)).day; expect(d, 'the lab came back on the day it stopped on').toBe(dayStop); await R.frozen(c.lab, 1500, 'reloaded lab page, AI player still away'); }
    await sleep(1500);
    await c[o1].goto(url, { waitUntil: 'domcontentloaded' }); await R.loaded(c[o1]);
  } else if (when === 'dropped') {
    // both tabs away for 6 s at the same time, then both back
    await R.settle(c);
    before = await snapBoth(c);
    await doReload(c, 'both', { away: 6000 });
    maxDays = 4;
  } else {
    if (!sameDay) await R.settle(c);
    before = await snapBoth(c);
    expect(before.ai, 'AI page has a game before the reload').not.toBeNull();
    await doReload(c, who);
  }
  await Promise.all([waitMode(c.ai, want.ai, 45000, 'AI page after the reload', BAD), waitMode(c.lab, want.lab, 45000, 'lab page after the reload', BAD)]);
  if (sameDay) await sleep(400);
  after = await snapBoth(c);
  log(o.who, o.creator, o.when, 'before', JSON.stringify(before.lab), 'after', JSON.stringify(after.lab), 'ai', JSON.stringify(after.ai));
  // a decision that came up at the very moment of the recovery is not a failure of the reload
  const cmp = R.assertSame(c, before, after, { sameDay });
  if (maxDays != null) expect(cmp.days, 'the clock was stopped while a player was away: ' + cmp.days + ' days passed in ' + cmp.secs.toFixed(1) + ' s').toBeLessThanOrEqual(maxDays);
  note('recovered in ' + cmp.secs.toFixed(1) + ' s, ' + cmp.days + ' game day(s) passed');

  if (pauser) {
    const pu = pauser === 'ai' ? after.aiUi : after.labUi, ou = pauser === 'ai' ? after.labUi : after.aiUi, pn = R.nameOf(c, c[pauser]);
    expect(pu.overlay.text).toBe('You paused the game.'); expect(pu.resumeBtn, 'the player who paused can still resume').toBe(true);
    expect(ou.overlay.text).toBe(pn + ' paused the game.'); expect(ou.resumeBtn, 'the other player cannot resume').toBe(false);
    expect(pu.hud.pauses, 'the pauser has one pause left').toBe('1'); expect(ou.hud.pauses).toBe('2');
    expect(pu.overlay.sub).toContain('Pauses left: you 1, '); expect(ou.overlay.sub).toContain('Pauses left: you 2, ' + pn + ' 1');
    const tm = R.assertTimer(before, after, 'pause'); note('pause count before [AI, lab] ' + tm.before + ', after ' + tm.after + ' (' + tm.secs.toFixed(1) + ' s later)');
    await R.frozen(c.lab, 1200, 'lab page while paused');
    await c[pauser].bringToFront(); await L(c[pauser], SEL.overlayBtn('resume')).click();
    await Promise.all([waitMode(c.ai, ['play', 'deciding'], 8000, 'AI page after Resume'), waitMode(c.lab, ['play', 'deciding'], 8000, 'lab page after Resume')]);
  }
  if (when === 'deciding') {
    expect(after.aiUi.overlay.text, 'the AI page names the same decision').toBe(before.aiUi.overlay.text);
    expect(after.labUi.h2, 'the lab page shows the same decision again').toBe(before.labUi.h2);
    expect(after.labUi.choices, 'the lab can still answer').toBeGreaterThan(0);
    const tm = R.assertTimer(before, after, 'decision'); note('decision count before [AI, lab] ' + tm.before + ', after ' + tm.after + ' (' + tm.secs.toFixed(1) + ' s later)');
    await R.frozen(c.lab, 1200, 'lab page while deciding');
    const label = await R.labDecide(c.lab); expect(label, 'the lab answered by clicking its sheet').toBeTruthy();
    await Promise.all([waitMode(c.ai, 'play', 8000, 'AI page after the decision'), waitMode(c.lab, 'play', 8000, 'lab page after the decision')]);
  }
  // the clock runs again on both pages
  await R.settle(c);
  const d = (await fpLab(c.lab)).day;
  await R.waitDay(c.lab, d, 8000, 'lab page after the recovery'); await R.waitDay(c.ai, d, 8000, 'AI page after the recovery');
  await R.commandsWork(c);
  await R.runToEnd(c);
}

async function scenario(rig, o, note) {
  const c = await R.boot(rig, Object.assign({ diff: 'easy' }, o));
  if (o.when === 'lobby' || o.when === 'lobby1' || o.when === 'countdown') return lobbyCase(c, o, note);
  return gameCase(c, o, note);
}

const CORE = [['ai', 'ai', 'mid'], ['ai', 'lab', 'mid'], ['lab', 'lab', 'mid'], ['lab', 'ai', 'mid'], ['both', 'ai', 'mid'], ['both', 'lab', 'mid'],
  ['lab', 'lab', 'deciding'], ['lab', 'ai', 'deciding'], ['lab', 'lab', 'pauseMe'], ['lab', 'ai', 'pauseOther']];
const cases = [];
if (ONLY === 'core') for (const [who, creator, when] of CORE) cases.push({ who, creator, when });
else for (const when of WHEN) for (const creator of CREATOR) for (const who of WHO) cases.push({ who, creator, when });

for (const k of cases) {
  const o = Object.assign({ browserType: ENGINE, transport: TRANSPORT }, k);
  test('reload [' + ENGINE + ' ' + TRANSPORT + '] who=' + k.who + ' creator=' + k.creator + ' when=' + k.when, async ({ rig }) => {
    test.skip(!R.engineInstalled(ENGINE), ENGINE + ' is not installed');
    const bug = bugFor(k);
    test.fail(!!bug, bug ? bug.id + ': ' + bug.title : '');
    test.setTimeout(TRANSPORT === 'peer' ? 240000 : 150000);
    const note = t => { test.info().annotations.push({ type: 'note', description: t }); log('note:', t); };
    await scenario(rig, o, note);
  });
}
