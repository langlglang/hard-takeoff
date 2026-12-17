'use strict';
/* Case 9: a player's connection goes away without a reload.
 *   peer : context.setOffline(true) on that player's browser. (If that alone does not cut an open WebRTC channel, the test also closes that
 *          page's RTCPeerConnection through the rig's own list, window.__e2e.pcs, while the browser is offline; this is said in the log.)
 *   local: the player's tab goes to about:blank and comes back to the room link (10 s), or the tab is closed (70 s).
 * Checked: the countdown both players are shown, the clock standing still, the return after 10 s, "Finish against the bot" after 60 s
 * and that match played to its end, and the AI player's "Match abandoned" when the lab player is away for 60 s. */
const h = require('./full-helpers');
const { test, expect } = h;

const NETERR = [/net::ERR_/i, /ERR_INTERNET_DISCONNECTED/i, /Failed to load resource/i, /WebSocket/i, /peerjs/i, /ICE/i, /Lost connection to server/i, /Could not connect to peer/i, /Failed to fetch/i];
const ovOf = async p => { try { const o = await h.overlay(p); return o ? { t: o.title, n: o.count === '' || o.count == null ? null : +o.count, text: o.text, sub: o.sub, b: o.buttons } : null; } catch (e) { return { t: 'PAGE GONE' }; } };

/* take one player off the net. Returns how it was done. */
async function cut(m, page, other) {
  if (m.s.transport === 'peer') {
    await page.context().setOffline(true);
    const seen = await h.poll(async () => (await ovOf(other)) || null, 1500, 'x').then(() => true, () => false);
    if (seen) return 'setOffline';
    await page.evaluate(() => { (window.__e2e ? window.__e2e.pcs : []).forEach(pc => { try { pc.close(); } catch (e) {} }); });
    return 'setOffline + RTCPeerConnection.close() (setOffline alone left the open WebRTC channel working; seen for 12 s in an earlier run)';
  }
  await page.goto('about:blank'); return 'tab sent to about:blank';
}
async function back(m, page, code) {
  if (m.s.transport === 'peer') { await page.context().setOffline(false); return; }
  await page.goto(m.s.baseURL + '/?room=' + code + '&vsnet=local', { waitUntil: 'domcontentloaded', timeout: 60000 });
}
/* sample both pages once a second */
async function watch(pages, ms, lab) { const t0 = Date.now(), rows = []; while (Date.now() - t0 < ms) { const r = { s: Math.round((Date.now() - t0) / 1000) }; for (const k of Object.keys(pages)) r[k] = pages[k] ? await ovOf(pages[k]) : null; if (lab) { try { r.day = await h.dayOf(lab); } catch (e) {} } rows.push(r); await h.sleep(1000); } return rows; }
const brief = rows => rows.map(r => r.s + 's ' + Object.keys(r).filter(k => k !== 's' && k !== 'day').map(k => k + ':' + (r[k] ? r[k].t + (r[k].n != null ? ' ' + r[k].n : '') : '-')).join(' ') + (r.day != null ? ' d' + r.day : '')).join(' | ');

/* ---- the AI player is away for about 10 s and comes back */
async function aiShort(rig, transport) {
  const tag = 'drop-ai-10s-' + transport;
  const m = await h.match(rig, { transport, aRole: 'ai', names: ['Aiaway', 'Labhere'], model: 'Dropper', pace: 'std', rigOpts: { ignoreErrors: NETERR } });
  await h.advance(m, 20, { answer: 0 }); const bought = await h.aiBuyAll(m.ai, [], [], 1); expect(bought.length).toBe(1);
  const g0 = await h.labG(m.lab);
  const t0 = Date.now(), how = await cut(m, m.ai, m.lab); h.log(tag, 'cut by:', how);
  const lost = await h.waitOverlay(m.lab, /^Link lost$/, 15000); const tSeen = (Date.now() - t0) / 1000;
  h.log(tag, 'the lab page showed "Link lost" after', tSeen.toFixed(1), 's:', JSON.stringify(lost));
  expect(lost.text).toBe('Trying to reach Aiaway again.'); expect(lost.sub).toBe('If they are not back when the count ends, you can finish the match against the bot.'); expect(lost.buttons).toEqual(['Leave the match']);
  expect(+lost.count).toBeLessThanOrEqual(60); expect(+lost.count).toBeGreaterThan(40);
  const rows = await watch(transport === 'peer' ? { lab: m.lab, ai: m.ai } : { lab: m.lab }, Math.max(4000, 10000 - (Date.now() - t0)), m.lab);
  h.log(tag, brief(rows));
  // the count goes down a second a second, and no game day passes
  const ns = rows.filter(r => r.lab && r.lab.t === 'Link lost').map(r => r.lab.n); expect(ns.length).toBeGreaterThan(1);
  for (let i = 1; i < ns.length; i++) { expect(ns[i]).toBeLessThanOrEqual(ns[i - 1]); expect(ns[i - 1] - ns[i]).toBeLessThanOrEqual(3); }
  const ds = rows.filter(r => r.lab && r.lab.t === 'Link lost' && r.day != null).map(r => r.day); expect(Math.max(...ds) - Math.min(...ds), 'the clock stands still while the link is down').toBe(0);
  if (transport === 'peer') { const a = rows.filter(r => r.ai && r.ai.t === 'Link lost'); expect(a.length, 'the AI player is shown "Link lost" too').toBeGreaterThan(0);
    expect(a[0].ai.text).toBe('Your own internet connection went down. Trying to reach Labhere again.'); expect(a[0].ai.sub).toBe('If the link is not back when the count ends, the match is over.'); expect(a[0].ai.n).toBeLessThanOrEqual(60);
    expect((await h.hudOf(m.lab)).net).toBe('Reconnecting'); }
  const tBack = Date.now(); await back(m, m.ai, m.code);
  await h.poll(async () => !(await ovOf(m.lab)), 60000, 'the lab page to go on after the AI player came back');
  await h.waitForPlay(m.ai, { timeout: 60000, clear: true });
  h.log(tag, 'away', ((tBack - t0) / 1000).toFixed(1), 's; playing again', ((Date.now() - tBack) / 1000).toFixed(1), 's after the return');
  // the same game goes on, on both pages
  const d1 = await h.dayOf(m.lab); await h.poll(async () => (await h.dayOf(m.lab)) > d1, 8000, 'the clock to run again');
  await h.poll(async () => Math.abs((await h.dayOf(m.ai)) - (await h.dayOf(m.lab))) <= 3, 8000, 'the AI page to be on the lab\'s day');
  const a1 = await h.aiG(m.ai), g1 = await h.labG(m.lab);
  expect(a1.own).toEqual(g0.aiOwn); expect(a1.name).toBe('Dropper'); expect(g1.bot).toBeFalsy();
  expect((await h.hudOf(m.lab)).net).toBe('Connected'); expect((await h.hudOf(m.ai)).net).toBe('Connected'); expect((await h.hudOf(m.lab)).bot, 'no bot on offer after a short drop').toBe(false);
  expect((await h.hudOf(m.ai)).pauses).toBe('2');
  // and it can still be played: a second upgrade reaches the lab, a line reaches the AI
  await h.advance(m, 15, { answer: 0 }); const more = await h.aiBuyAll(m.ai, [], [], 1); if (more.length) await h.poll(async () => (await h.labG(m.lab)).aiOwn.indexOf(more[0]) >= 0, 5000, 'the purchase after the return to reach the lab');
  await h.emote(m.lab, 0); await h.poll(async () => /^Labhere: /.test(await h.bubble(m.ai)), 5000, 'a line from the lab to reach the AI page after the return');
  h.note(tag, { how, tSeen, rows });
}

/* ---- the AI player is away for 70 s: the lab player finishes against the bot */
async function aiLong(rig, transport) {
  const tag = 'drop-ai-70s-' + transport;
  const m = await h.match(rig, { transport, aRole: 'ai', names: ['Aigone', 'Labplays'], model: 'Vanisher', pace: 'fast', rigOpts: { ignoreErrors: NETERR } });
  await h.advance(m, 20, { answer: 0 }); await h.aiBuyAll(m.ai, [], [], 1);
  const t0 = Date.now(); let how;
  if (transport === 'peer') how = await cut(m, m.ai, m.lab); else { await m.ai.close(); how = 'tab closed'; }
  h.log(tag, 'cut by:', how);
  const pages = transport === 'peer' ? { lab: m.lab, ai: m.ai } : { lab: m.lab };
  const rows = await watch(pages, 70000 - (Date.now() - t0), m.lab);
  for (let i = 0; i < 30 && !(rows[rows.length - 1].lab && /is gone$/.test(rows[rows.length - 1].lab.t)); i++) { const more = await watch(pages, 1000, m.lab); more.forEach(r => { r.s += rows[rows.length - 1].s + 1; rows.push(r); }); }
  h.log(tag, 'away', ((Date.now() - t0) / 1000).toFixed(0), 's.', brief(rows.filter((r, i) => i % 4 === 0 || (r.lab && /gone/.test(r.lab.t) && !(rows[i - 1].lab && /gone/.test(rows[i - 1].lab.t))))));
  const first = rows.find(r => r.lab && r.lab.t === 'Link lost'), gone = rows.find(r => r.lab && /is gone$/.test(r.lab.t));
  if (transport === 'local') {
    // a closed tab says goodbye: the lab player is offered the bot at once
    expect(gone, 'the lab page offers the bot').toBeTruthy(); h.log(tag, 'the lab page said "' + gone.lab.t + '" ' + gone.s + ' s after the tab was closed');
  } else {
    expect(first, 'the lab page showed "Link lost" with a count').toBeTruthy(); expect(gone, 'after the count the lab page offers the bot').toBeTruthy();
    const tGone = gone.s;
    h.log(tag, '"Link lost" from', first.s, 's (count ' + first.lab.n + '), "' + gone.lab.t + '" from', gone.s, 's into the watch');
    const lastCount = rows.filter(r => r.lab && r.lab.t === 'Link lost').slice(-1)[0]; expect(lastCount.lab.n, 'the count ran down before the bot was offered').toBeLessThanOrEqual(3);
    expect(tGone, 'the bot is not offered before the 60 s are up').toBeGreaterThan(35);
    // the AI player's own page gave the match up when its count ended
    const aiEnd = await h.endScreen(m.ai); h.log(tag, 'the AI page (still offline) shows:', aiEnd ? aiEnd.title + ' - ' + aiEnd.how : JSON.stringify(await ovOf(m.ai)));
    expect(aiEnd, 'the AI page ends the match after its 60 s').toBeTruthy(); expect(aiEnd.title).toBe('Match abandoned'); expect(aiEnd.how).toBe('The link to the lab player could not be restored.'); expect(aiEnd.rematchDisabled).toBe(true);
  }
  const o = await ovOf(m.lab); expect(o.t).toBe('Aigone is gone'); expect(o.b).toEqual(['Finish against the bot', 'End the match']); expect(o.n == null || isNaN(o.n) || o.n === 0, 'no count on the "is gone" screen').toBe(true);
  const dStop = await h.dayOf(m.lab); await h.sleep(1500); expect(await h.dayOf(m.lab)).toBe(dStop);
  await h.fshot(m.lab, tag + '-lab-offer');
  await h.front(m.lab); await m.lab.locator('#vsOvB [data-a="bot"]').click();
  await h.waitNoOverlay(m.lab, 8000);
  const hud = await h.hudOf(m.lab); h.log(tag, 'against the bot, the small overlay says:', JSON.stringify(hud));
  expect(hud.opp).toBe('The bot'); expect(hud.net).toBe('Playing for Aigone'); expect(hud.sayDisabled).toBe(true);
  await h.poll(async () => (await h.dayOf(m.lab)) > dStop, 8000, 'the clock to run against the bot');
  expect((await h.labG(m.lab)).bot).toBeTruthy();
  if (transport === 'peer') { await back(m, m.ai, m.code); await h.sleep(4000); const e = await h.endScreen(m.ai); expect(e && e.title, 'the AI player, back on the net, stays out of the match').toBe('Match abandoned'); }
  // play it to the end against the bot: the lab works on alignment
  const mm = { a: m.a, b: m.b, lab: m.lab, ai: null }; let over = null; const meas = [];
  for (let i = 0; i < 300 && !over; i++) {
    const r = await h.ff(m.lab, 25, {}); if (r.gone) { over = 'ended'; break; } if (r.over) { over = r.over; break; }
    if (r.pending) { await h.poll(() => h.decisionOpen(m.lab), 5000, 'decision sheet'); await h.labAnswer(m.lab, 0); }
    const g = await h.labG(m.lab); if (!g) { over = 'ended'; break; }
    if (i % 8 === 0) h.log(tag, 'vs bot: day', g.day, 'E', g.S.toFixed(0), 'M', g.M.toFixed(0), 'Al', g.Al.toFixed(0), 'wC', g.wC.toFixed(2), 'bot owns', g.aiOwn.length);
    meas.push(...await h.labBuyAll(m.lab, ['align', 'detect', 'govern', 'contain'], false, 3));
  }
  void mm;
  const e = await h.waitEnd(m.lab, 20000); await h.fshot(m.lab, tag + '-lab-end');
  h.log(tag, 'the match against the bot ended:', over, '|', e.title, '-', e.how, '| AI seat:', e.ai, '| bot note shown:', e.bot, '| share:', e.hasShare, '| rematch:', e.rematchStatus);
  expect(e.bot, 'the end screen says it was finished against the bot').toBe(true); expect(e.ai).toBe('The bot for Aigone, as Vanisher'); expect(e.lab).toBe('Labplays');
  expect(e.hasShare, 'nothing to post about a match the bot finished').toBe(false); expect(e.rematchDisabled).toBe(true); expect(e.rematchStatus).toBe('No rematch after a match that was not finished together.');
  expect(['You won', 'You lost', 'Nobody won']).toContain(e.title);
  await h.front(m.lab); await h.L(m.lab, 'endMenu').click(); await m.lab.locator('#modc [data-m="vs"]').waitFor({ state: 'visible', timeout: 8000 });
  h.note(tag, { how, rows, over, end: e });
}

/* ---- the lab player is away: 10 s (comes back), then for good (the AI player's match is abandoned after 60 s) */
async function labAway(rig, transport) {
  const tag = 'drop-lab-' + transport;
  const m = await h.match(rig, { transport, aRole: 'ai', names: ['Aiwaits', 'Labaway'], model: 'Waiter', pace: 'std', rigOpts: { ignoreErrors: NETERR } });
  await h.advance(m, 20, { answer: 0 }); await h.aiBuyAll(m.ai, [], [], 1); await h.labBuyAll(m.lab, ['govern'], false, 1);
  const g0 = await h.labG(m.lab);
  // --- 10 s
  let t0 = Date.now(); const how = await cut(m, m.lab, m.ai); h.log(tag, 'cut by:', how);
  const lost = await h.waitOverlay(m.ai, /^Link lost$/, 15000); h.log(tag, 'the AI page showed "Link lost" after', ((Date.now() - t0) / 1000).toFixed(1), 's:', JSON.stringify(lost));
  expect(lost.text).toBe('Trying to reach Labaway again.'); expect(lost.sub).toBe('If the link is not back when the count ends, the match is over.'); expect(lost.buttons).toEqual(['Leave the match']); expect(+lost.count).toBeLessThanOrEqual(60); expect(+lost.count).toBeGreaterThan(40);
  let rows = await watch(transport === 'peer' ? { ai: m.ai, lab: m.lab } : { ai: m.ai }, Math.max(4000, 10000 - (Date.now() - t0)));
  h.log(tag, '10 s away:', brief(rows));
  await back(m, m.lab, m.code);
  await h.waitForPlay(m.lab, { timeout: 60000, clear: true }); await h.poll(async () => !(await ovOf(m.ai)), 60000, 'the AI page to go on after the lab came back');
  const g1 = await h.labG(m.lab); expect(g1.meas).toEqual(g0.meas); expect(g1.aiOwn).toEqual(g0.aiOwn); expect(g1.day).toBeGreaterThanOrEqual(g0.day); expect(g1.name).toBe('Waiter');
  const d1 = await h.dayOf(m.lab); await h.poll(async () => (await h.dayOf(m.lab)) > d1, 8000, 'the clock to run again'); await h.poll(async () => Math.abs((await h.dayOf(m.ai)) - (await h.dayOf(m.lab))) <= 3, 8000, 'the AI page to follow again');
  h.log(tag, 'the lab came back after 10 s: day', g0.day, '->', g1.day, ', same measures and upgrades, both pages running');
  // --- for good
  await h.sleep(1500); t0 = Date.now();
  if (transport === 'peer') await cut(m, m.lab, m.ai); else await m.lab.goto('about:blank');
  rows = await watch(transport === 'peer' ? { ai: m.ai, lab: m.lab } : { ai: m.ai }, 72000);
  h.log(tag, 'away for good:', brief(rows.filter((r, i) => i % 4 === 0)));
  const counts = rows.filter(r => r.ai && r.ai.t === 'Link lost'); expect(counts.length, 'the AI page counted down').toBeGreaterThan(20);
  for (let i = 1; i < counts.length; i++) expect(counts[i].ai.n).toBeLessThanOrEqual(counts[i - 1].ai.n);
  h.log(tag, 'the AI page counted from', counts[0].ai.n, 'at', counts[0].s, 's down to', counts[counts.length - 1].ai.n, 'at', counts[counts.length - 1].s, 's');
  expect(counts[0].ai.n + counts[0].s, 'the count is the 60 s the rules give (less what the first drop used)').toBeGreaterThan(48); expect(counts[0].ai.n + counts[0].s).toBeLessThanOrEqual(68);
  const e = await h.waitEnd(m.ai, 15000); await h.fshot(m.ai, tag + '-ai-abandoned');
  h.log(tag, 'the AI page ended with:', e.title, '-', e.how, '| rematch:', e.rematchStatus, '| share:', e.hasShare);
  expect(e.title).toBe('Match abandoned'); expect(e.how).toBe('The link to the lab player could not be restored.'); expect(e.aiWon).toBe(false); expect(e.labWon).toBe(false);
  expect(e.rematchDisabled).toBe(true); expect(e.hasShare).toBe(false); expect(e.all).not.toMatch(/\b(won|lost|winner)\b/i);
  if (transport === 'peer') { const l = rows[rows.length - 1].lab; h.log(tag, 'the lab page (offline) at the end of the watch:', JSON.stringify(l)); expect(l && l.t, 'the lab page offers its own player the bot').toBe('Your connection went down'); expect(l.b).toEqual(['Finish against the bot', 'End the match']); await m.lab.context().setOffline(false); }
  await h.front(m.ai); await h.L(m.ai, 'endMenu').click(); await m.ai.locator('#modc [data-m="vs"]').waitFor({ state: 'visible', timeout: 8000 });
  const u = await h.ui(m.ai); expect(u.body.filter(c => /^vs/.test(c))).toEqual([]); expect(u.active).toBe(false);
  h.note(tag, { how, rows });
}

test('9 local: the AI player is away 10 s (tab to about:blank and back) and the game goes on', async ({ rig }) => { test.setTimeout(5 * 60000); await aiShort(rig, 'local'); });
test('9 local: the AI player is gone 70 s (tab closed); the lab finishes against the bot', async ({ rig }) => { test.setTimeout(12 * 60000); await aiLong(rig, 'local'); });
test('9 local: the lab player is away 10 s and comes back; then away for good and the AI page abandons after 60 s', async ({ rig }) => { test.setTimeout(6 * 60000); await labAway(rig, 'local'); });
test('9 peer: the AI player is offline 10 s and comes back', async ({ rig }) => { test.setTimeout(5 * 60000); await aiShort(rig, 'peer'); });
test('9 peer: the AI player is offline 70 s; the lab finishes against the bot', async ({ rig }) => { test.setTimeout(12 * 60000); await aiLong(rig, 'peer'); });
test('9 peer: the lab player is offline 10 s and comes back; then for good and the AI page abandons after 60 s', async ({ rig }) => { test.setTimeout(6 * 60000); await labAway(rig, 'peer'); });

/* The count on the AI page takes off the time the first drop used; the match must end when it says 0. */
/* Only on the real connection: on 'local' a player comes back by loading the page again, and the lab's own reload is not counted as time away. */
test('9c peer: second drop of the lab player: the AI page ends the match when its count reaches 0', async ({ rig }) => { test.setTimeout(5 * 60000);
  const m = await h.match(rig, { transport: 'peer', aRole: 'ai', names: ['Aicount', 'Labtwice'], model: 'Zero', pace: 'std', rigOpts: { ignoreErrors: NETERR } });
  await h.advance(m, 10, { answer: 0 });
  await cut(m, m.lab, m.ai); await h.waitOverlay(m.ai, /^Link lost$/, 15000); await h.sleep(14000); await back(m, m.lab, m.code);
  await h.waitForPlay(m.lab, { timeout: 60000, clear: true }); await h.poll(async () => !(await ovOf(m.ai)), 60000, 'the AI page to go on'); await h.sleep(2500);
  await cut(m, m.lab, m.ai); await h.waitOverlay(m.ai, /^Link lost$/, 15000);
  const t0 = Date.now(), first = (await ovOf(m.ai)).n; let zeroAt = 0, endAt = 0;
  while (Date.now() - t0 < 80000) { if (await h.endScreen(m.ai)) { endAt = Date.now(); break; } const o = await ovOf(m.ai); if (o && o.n === 0 && !zeroAt) zeroAt = Date.now(); await h.sleep(200); }
  const stood = zeroAt ? (endAt - zeroAt) / 1000 : 0;
  h.log('second drop: the AI count began at', first, ', reached 0 after', zeroAt ? ((zeroAt - t0) / 1000).toFixed(1) : '-', 's; the match was abandoned after', ((endAt - t0) / 1000).toFixed(1), 's; stood at 0 for', stood.toFixed(1), 's');
  if (!endAt) throw new Error('the AI page never ended the match');
  expect(stood, 'seconds the AI page stood at "Link lost 0"').toBeLessThan(2);
});
