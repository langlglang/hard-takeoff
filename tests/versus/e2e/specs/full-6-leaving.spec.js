'use strict';
/* Case 8: leaving. Each role leaves from the lobby, in the middle of a game, and from the end screen. Checked each time:
 * what the player left behind sees, their way back to the menu, and that BOTH players can then start a normal single-player
 * game (as the AI, and Oversight) in the same page life with nothing of versus left: body classes, the small overlay,
 * the game clock (speed buttons work, the pause really stops it), the address, the saved seat. */
const h = require('./full-helpers');
const { test, expect } = h;

const menuUp = p => p.locator('#modc [data-m="vs"]').waitFor({ state: 'visible', timeout: 10000 });
const days = p => p.evaluate(() => (window.HTCore.G ? window.HTCore.G.day : -1));
async function rate(p, ms) { const d0 = await days(p), t0 = Date.now(); await h.sleep(ms); return ((await days(p)) - d0) / ((Date.now() - t0) / 1000); }

/* on the menu after versus: nothing of it is left */
async function cleanMenu(p, who) {
  await menuUp(p);
  const u = await h.ui(p);
  expect(u.body.filter(c => /^vs/.test(c)), who + ': versus body classes on the menu').toEqual([]);
  expect(u.hud, who + ': the small versus overlay is gone').toBe(false); expect(u.ov).toBe(false); expect(u.active).toBe(false); expect(u.vs, who + ': HTCore.vs').toBeNull();
  expect(u.url, who + ': no room in the address').not.toMatch(/room=/); expect(u.snap, who + ': no saved game').toBe(false);
  expect(u.vEnd).toBe(false); expect(u.vLow).toBe(false); expect(u.vmeters).toBe(false);
  expect(await p.evaluate(() => { try { return Object.keys(sessionStorage).filter(k => /^vs\.(snap|seat)/.test(k)); } catch (e) { return []; } }), who + ': versus keys left in sessionStorage').toEqual([]);
  return u;
}
/* start a single-player game from the menu and use it */
async function solo(p, mode, who) {
  await h.front(p);
  const go = mode === 'ai' ? '#go' : '#dgo';
  if (!(await p.locator(go).isVisible())) await p.locator('#modc [data-m="' + mode + '"]').click();
  await p.locator(go).click();
  await h.poll(async () => (await days(p)) >= 2, 15000, who + ': the ' + mode + ' game to run');
  const u = await h.ui(p), tag = who + ' ' + mode;
  expect(u.body, tag + ': body classes').toEqual(mode === 'ai' ? [] : ['def']);
  expect(u.hud).toBe(false); expect(u.ov).toBe(false); expect(u.active).toBe(false); expect(u.vs).toBeNull(); expect(u.gVs, tag + ': the game is not a versus game').toBe(false);
  expect(u.spdShown, tag + ': the speed buttons are back').toBe(true); expect(u.spdPressed).toEqual(['1']);
  expect(u.vEnd).toBe(false); expect(u.vLow).toBe(false); expect(u.vmeters).toBe(false); expect(u.dmeters).toBe(mode === 'def');
  expect(u.tabs).toEqual(mode === 'ai' ? ['cap', 'dep', 'phy', 'str'] : ['detect', 'align', 'govern', 'contain']);
  expect(u.brand).toBe(mode === 'ai' ? 'MIS/ALIGNED' : 'OVER/SIGHT');
  expect(await p.evaluate(() => !!(window.HTCore.G.def)), tag + ': which rules run').toBe(mode === 'def');
  // buy something through the drawer
  let bought = null;
  if (mode === 'ai') { const pk = await h.aiPick(p, [], []); if (pk) { await p.locator('#upBtn').click(); await p.locator('#dr .tabs button[data-t="' + pk.tab + '"]').click(); await p.locator('#grid [data-u="' + pk.id + '"]').click(); await p.locator('#buyB').click();
      await h.poll(() => p.evaluate(id => !!window.HTCore.G.own[id], pk.id), 5000, tag + ': the upgrade to be trained'); bought = pk.id; await p.locator('#drX').click(); } }
  else { const pk = await p.evaluate(() => { const D = window.HTDefend, sim = D.sim; const c = sim.MEAS.map(m => ({ m, q: sim.quote(m.id) })).filter(x => x.q.ok && !x.q.force && !x.q.fatal).sort((a, b) => a.m.cost - b.m.cost)[0]; return c ? { id: c.m.id, tab: c.m.tree } : null; });
    if (pk) { await p.locator('#upBtn').click(); await p.locator('#dr .tabs button[data-t="' + pk.tab + '"]').click(); await p.locator('#grid [data-u="' + pk.id + '"]').click(); await p.locator('#buyB').click();
      await h.poll(() => p.evaluate(id => !!window.HTCore.G.def.own[id], pk.id), 5000, tag + ': the measure to be enacted'); bought = pk.id; await p.locator('#drX').click(); } }
  expect(bought, tag + ': something could be bought through the drawer').toBeTruthy();
  const sheet = () => p.evaluate(() => !!window.HTCore.modalOpen);
  const r1 = await rate(p, 3000); const m1 = await sheet();
  let r4 = null, m4 = m1;
  if (!m1) {
    // the pause button stops the clock (a left-over versus timer would keep stepping it), 4x is faster than 1x
    await p.locator('.spd button[data-s="0"]').click(); await h.sleep(400); const d0 = await days(p); await h.sleep(2500); expect(await days(p), tag + ': paused means paused').toBe(d0);
    await p.locator('.spd button[data-s="3"]').click(); r4 = await rate(p, 1500); m4 = await sheet();
  }
  expect(r1 > 0.4 || m1, tag + ': days a second at 1x: ' + r1).toBe(true);
  if (r4 != null && !m4) expect(r4, tag + ': 4x (' + r4.toFixed(1) + ') is faster than 1x (' + r1.toFixed(1) + ')').toBeGreaterThan(r1 * 1.8);
  else h.log(tag, 'a game sheet opened during the clock check (1x:', m1, ', 4x:', m4, '); the 4x comparison was skipped');
  return { r1, r4, bought, music: u.music };
}
const clockNote = 652;
/* the whole check for one page that has come back to the menu from versus */
async function afterVersus(p, who, first, baseURL) {
  const u = await cleanMenu(p, who);
  const a = await solo(p, first, who + ' (same page life)');
  // a fresh load for comparison, and the other mode
  await p.goto(baseURL + '/?vsnet=local', { waitUntil: 'domcontentloaded', timeout: 60000 }); await menuUp(p);
  const fresh = await h.ui(p);
  expect(fresh.body.filter(c => /^vs/.test(c))).toEqual([]); expect(fresh.active).toBe(false);
  const b = await solo(p, first, who + ' (fresh load)');
  if (a.r1 > 0.4 && b.r1 > 0.4) expect(a.r1 / b.r1, who + ' ' + first + ': the clock after versus (' + a.r1.toFixed(2) + ' days/s) runs as on a fresh page (' + b.r1.toFixed(2) + ')').toBeGreaterThan(0.6); if (a.r1 > 0.4 && b.r1 > 0.4) expect(a.r1 / b.r1).toBeLessThan(1.6);
  await p.goto(baseURL + '/?vsnet=local', { waitUntil: 'domcontentloaded', timeout: 60000 }); await menuUp(p);
  const other = first === 'ai' ? 'def' : 'ai';
  const c = await solo(p, other, who + ' (second load)');
  h.log(who, 'menu music after versus:', u.music, '| fresh menu:', fresh.music, '|', first, 'after versus', a.r1.toFixed(2), 'd/s, fresh', b.r1.toFixed(2), 'd/s; bought', a.bought, '|', other, c.r1.toFixed(2), 'd/s; bought', c.bought);
  void clockNote;
  expect(u.music, who + ': music on the menu after versus is as on a fresh menu').toBe(fresh.music);
}
/* the other way round: Oversight first in the same page life is covered by passing first = 'def' */

/* a real end as fast as the rules allow it: the lab funds a little governance and nothing else, ff() to day 3000 (or whatever comes first) */
async function toTheEnd(m) {
  let over = null, bought = 0;
  for (let i = 0; i < 60 && !over; i++) { const r = await h.advance(m, 150, { answer: 0, batch: 50 }); over = r.over; if (over) break; if (bought < 14) bought += (await h.labBuyAll(m.lab, ['govern'], false, 4)).length; }
  return [await h.waitEnd(m.lab), await h.waitEnd(m.ai)];
}

for (const who of ['creator', 'joiner']) {
  test('8 local lobby: the ' + who + ' leaves the lobby', async ({ rig }) => { test.setTimeout(8 * 60000);
    const m = await h.lobby(rig, { transport: 'local', names: ['Hostname', 'Guestname'] });
    const [gone, stay] = who === 'creator' ? [m.a, m.b] : [m.b, m.a];
    await h.front(gone); await h.L(gone, 'lobbyLeave').click();
    await menuUp(gone);
    await h.front(stay);
    // whoever leaves, the room is closed for the other one: they are told who left and sent on
    const leaver = who === 'creator' ? 'Hostname' : 'Guestname';
    await stay.locator('#vsWM').waitFor({ state: 'visible', timeout: 10000 });
    expect(await stay.locator('#modc h2').innerText()).toBe('Room closed'); expect(await stay.locator('#vsWM').innerText()).toBe(leaver + ' left the room.');
    expect(await stay.locator('#vsNew').isVisible()).toBe(true);
    await h.fshot(stay, 'leave-lobby-' + who + '-other-sees');
    await stay.locator('#vsBack').click();
    await afterVersus(gone, 'the ' + who + ' who left the lobby', who === 'creator' ? 'ai' : 'def', m.s.baseURL);
    await afterVersus(stay, 'the player left in the lobby', who === 'creator' ? 'def' : 'ai', m.s.baseURL);
  });
}

test('8 local mid-game: the AI player leaves; the lab player is offered the bot or the end', async ({ rig }) => { test.setTimeout(8 * 60000);
  const m = await h.match(rig, { transport: 'local', aRole: 'ai', names: ['Aileaver', 'Labstays'], model: 'Quitter', pace: 'std' });
  await h.advance(m, 30, { answer: 0 }); await h.aiBuyAll(m.ai, [], [], 1); await h.labBuyAll(m.lab, ['govern'], false, 1);
  await h.quit(m.ai);
  await menuUp(m.ai);
  const o = await h.waitOverlay(m.lab, /is gone$/, 10000); h.log('mid-game, AI left: the lab sees', JSON.stringify(o)); await h.fshot(m.lab, 'leave-mid-ai-lab-sees');
  expect(o.title).toBe('Aileaver is gone'); expect(o.text).toBe('They left the match, or could not get back in.'); expect(o.buttons).toEqual(['Finish against the bot', 'End the match']);
  expect(o.sub).toBe('You can play on against the bot. The result will not count as a win over Aileaver.');
  const d0 = await h.dayOf(m.lab); await h.sleep(2000); expect(await h.dayOf(m.lab), 'the clock is stopped while the lab player decides').toBe(d0);
  await h.front(m.lab); await m.lab.locator('#vsOvB [data-a="end"]').click();
  await afterVersus(m.ai, 'the AI player who left mid-game', 'ai', m.s.baseURL);
  await afterVersus(m.lab, 'the lab player who ended the match', 'def', m.s.baseURL);
});

test('8 local mid-game: the lab player leaves; the AI player sees the match abandoned', async ({ rig }) => { test.setTimeout(8 * 60000);
  const m = await h.match(rig, { transport: 'local', aRole: 'ai', names: ['Aistays', 'Lableaver'], model: 'Orphan', pace: 'std' });
  await h.advance(m, 30, { answer: 0 }); await h.aiBuyAll(m.ai, [], [], 1); await h.labBuyAll(m.lab, ['govern'], false, 1);
  await h.quit(m.lab);
  await menuUp(m.lab);
  const e = await h.waitEnd(m.ai); h.log('mid-game, lab left: the AI sees', JSON.stringify({ title: e.title, how: e.how, rematch: e.rematchStatus, share: e.hasShare })); await h.fshot(m.ai, 'leave-mid-lab-ai-sees');
  expect(e.title).toBe('Match abandoned'); expect(e.how).toBe('The lab player left before the end.'); expect(e.aiWon).toBe(false); expect(e.labWon).toBe(false);
  expect(e.rematchDisabled).toBe(true); expect(e.rematchStatus).toBe('No rematch after a match that was not finished together.'); expect(e.hasShare, 'nothing to post about an abandoned match').toBe(false);
  expect(e.all).not.toMatch(/\b(won|lost|winner)\b/i);
  await h.front(m.ai); await h.L(m.ai, 'endMenu').click();
  await afterVersus(m.ai, 'the AI player whose lab left', 'def', m.s.baseURL);
  await afterVersus(m.lab, 'the lab player who left mid-game', 'ai', m.s.baseURL);
});

for (const who of ['ai', 'lab']) {
  test('8 local end screen: the ' + (who === 'ai' ? 'AI' : 'lab') + ' player leaves the end screen', async ({ rig }) => { test.setTimeout(12 * 60000);
    const m = await h.match(rig, { transport: 'local', aRole: 'ai', names: ['Aiperson', 'Labperson'], model: 'Finisher', pace: 'fast' });
    const [el, ea] = await toTheEnd(m);
    h.log('end screen leave (' + who + '): the game ended:', el.title, '/', ea.title, '-', el.how);
    expect(el.rematchDisabled).toBe(false); expect(ea.rematchDisabled).toBe(false);
    const [gone, stay] = who === 'ai' ? [m.ai, m.lab] : [m.lab, m.ai];
    // the one who stays has asked for a rematch already: the vote must not hang
    await h.front(stay); await h.L(stay, 'endRematch').click(); await h.sleep(500);
    await h.front(gone); await h.L(gone, 'endMenu').click(); await menuUp(gone);
    await h.poll(async () => (await h.endScreen(stay)).rematchDisabled, 10000, 'the rematch button to switch off on the other page');
    const e = await h.endScreen(stay); h.log('the player who stays sees:', e.rematchStatus, '| title still:', e.title); await h.fshot(stay, 'leave-end-' + who + '-other-sees');
    expect(e.rematchStatus).toBe((who === 'ai' ? 'Aiperson' : 'Labperson') + ' has left.'); expect(e.title).toBe(who === 'ai' ? el.title : ea.title); expect(e.hasShare).toBe(true);
    await h.sleep(1500); expect(await h.endScreen(stay), 'the end screen stays up').toBeTruthy();
    await h.front(stay); await h.L(stay, 'endMenu').click();
    await afterVersus(gone, 'the ' + who + ' player who left the end screen', who === 'ai' ? 'ai' : 'def', m.s.baseURL);
    await afterVersus(stay, 'the player left on the end screen', who === 'ai' ? 'def' : 'ai', m.s.baseURL);
  });
}

test('8 peer mid-game: the AI player leaves, the lab ends the match; both go on to single-player games', async ({ rig }) => { test.setTimeout(8 * 60000);
  const m = await h.match(rig, { transport: 'peer', aRole: 'ai', names: ['Aileaver', 'Labstays'], model: 'Quitter', pace: 'std' });
  await h.advance(m, 30, { answer: 0 });
  await h.quit(m.ai); await menuUp(m.ai);
  const o = await h.waitOverlay(m.lab, /is gone$/, 15000); expect(o.buttons).toEqual(['Finish against the bot', 'End the match']);
  await h.front(m.lab); await m.lab.locator('#vsOvB [data-a="end"]').click();
  const base = m.s.baseURL;
  for (const [p, w, f] of [[m.ai, 'peer: the AI player who left', 'ai'], [m.lab, 'peer: the lab player who ended it', 'def']]) {
    const u = await cleanMenu(p, w); const a = await solo(p, f, w + ' (same page life)'); h.log(w, JSON.stringify(a), 'menu music', u.music); }
});
test('8 peer mid-game: the lab player leaves; the AI player sees the match abandoned', async ({ rig }) => { test.setTimeout(8 * 60000);
  const m = await h.match(rig, { transport: 'peer', aRole: 'ai', names: ['Aistays', 'Lableaver'], model: 'Orphan', pace: 'std' });
  await h.advance(m, 30, { answer: 0 });
  await h.quit(m.lab); await menuUp(m.lab);
  const e = await h.waitEnd(m.ai, 20000);
  expect(e.title).toBe('Match abandoned'); expect(e.how).toBe('The lab player left before the end.'); expect(e.rematchDisabled).toBe(true);
  await h.front(m.ai); await h.L(m.ai, 'endMenu').click();
  for (const [p, w, f] of [[m.ai, 'peer: the AI player whose lab left', 'def'], [m.lab, 'peer: the lab player who left', 'ai']]) {
    const u = await cleanMenu(p, w); const a = await solo(p, f, w + ' (same page life)'); h.log(w, JSON.stringify(a), 'menu music', u.music); }
});
