'use strict';
/* netw 5: a player's network goes away. On the entry screen this is context.setOffline alone (what Chromium really does to
 * navigator.onLine and to a new WebSocket). In the lobby and in a match it is outage() from netw-lib.js: setOffline, plus the
 * data channel holding every frame, plus the broker socket closed and refusing, because setOffline alone leaves an open
 * WebRTC link and an open WebSocket working (see the cdp test in netw-3). Results: out/netw/offline-*.json */
const { test, expect, arm, net, drain, startMatch, tryBuy, state, sleep, save, waitNet, agree, recovered, watch, outage, L, SEL, delays,
  openVersus, createRoom, joinRoom, waitLinked, ready, waitForPlay, outcome, joinTry } = require('./netw-lib');
const NOISE = [/WebSocket connection to 'wss:\/\/0\.peerjs\.com/i, /ERR_INTERNET_DISCONNECTED/i, /Failed to load resource/i];
const two = (rig) => rig.twoPlayers({ browserType: 'chromium', transport: 'peer', ignoreErrors: NOISE });

test('netw offline on the entry screen: create and join', async ({ rig }) => {
  test.setTimeout(180000);
  const s = await two(rig); await arm(s, {}); const out = {};
  await openVersus(s.a); await s.a.context().setOffline(true);
  let t = Date.now(); await s.a.locator('#vsCreate').click(); out.create = await outcome(s.a, 60000, false); out.create.sockets = (await drain(s.a)).ws.filter(w => !w.closed && !w.opened && !w.msg).length;
  expect(out.create.kind).toBe('msg'); expect(out.create.title).toBe('You are offline'); expect(out.create.buttons).toEqual(['Try again', 'Back']);
  expect(out.create.sockets, 'no automatic retries while the device says it is offline').toBe(1);
  await s.a.locator('#vsRetry').click(); out.createAgainOffline = await outcome(s.a, 60000, false); expect(out.createAgainOffline.title).toBe('You are offline');
  await s.a.context().setOffline(false);
  await s.a.locator('#vsRetry').click(); out.createOnline = await outcome(s.a, 60000, false); expect(out.createOnline.kind).toBe('lobby');
  const code = out.createOnline.title;
  await openVersus(s.b); await s.b.context().setOffline(true);
  out.join = await joinTry(s.b, code, 'Bob'); expect(out.join.kind).toBe('msg'); expect(out.join.title).toBe('You are offline');
  await s.b.context().setOffline(false);
  await s.b.locator('#vsRetry').click(); out.joinOnline = await outcome(s.b, 60000); expect(out.joinOnline.kind).toBe('linked'); await waitLinked(s.a);
  save('offline-entry', out); console.log('  [offline entry] ' + JSON.stringify(out));
});

test('netw offline in the lobby: creator alone 20 s, then each player 20 s while linked', async ({ rig }) => {
  test.setTimeout(300000);
  const s = await two(rig); await arm(s, {}); const out = {};
  const code = await createRoom(s.a, { name: 'Ada', timeout: 60000 });
  // ---- the creator, alone, is offline for 20 s
  await outage(s.a, true); await sleep(20000);
  out.aloneDuring = { lobby: (await state(s.a)).lobby, net: (await net(s.a)).state, brokerOpen: (await net(s.a)).brokerOpen };
  expect(out.aloneDuring.lobby, 'the creator is still in the lobby').not.toBeNull();
  let t = Date.now(); await outage(s.a, false);
  await waitNet(s.a, n => n.brokerOpen > 0, 20000, 'room registered again'); out.reRegisterMs = Date.now() - t;
  await joinRoom(s.b, code, { name: 'Bob', timeout: 60000 }); await waitLinked(s.a);
  expect((await state(s.a)).lobby.theirName).toBe('Bob');
  // ---- linked; each player in turn is offline for 20 s
  for (const who of ['joiner', 'creator']) {
    const me = who === 'joiner' ? s.b : s.a, them = who === 'joiner' ? s.a : s.b, r = {};
    await drain(me); await drain(them);
    await outage(me, true); t = Date.now();
    const d = await waitNet(them, n => n.state === 'dropped', 15000, 'the other player sees the drop'); r.noticeMs = Date.now() - t;
    await sleep(Math.max(0, 20000 - (Date.now() - t)));
    r.during = { me: (await state(me)).lobby, them: (await state(them)).lobby };
    expect(r.during.them.status).toBe((who === 'joiner' ? 'Bob' : 'Ada') + ' dropped out. Waiting for them to come back.');
    expect(r.during.me.status).toBe((who === 'joiner' ? 'Ada' : 'Bob') + ' dropped out. Waiting for them to come back.');
    expect(r.during.them.readyEnabled).toBe(false);
    t = Date.now(); await outage(me, false);
    await waitNet(them, n => n.state === 'linked', 40000, 'linked again'); await waitNet(me, n => n.state === 'linked', 40000, 'linked again'); r.backMs = Date.now() - t;
    r.ev = { me: (await drain(me)).ev.map(e => e.e), them: (await drain(them)).ev.map(e => e.e) };
    const sa = await state(s.a), sb = await state(s.b); expect(sa.lobby.status).toMatch(/^Connected/); expect(sb.lobby.status).toMatch(/^Connected/);
    out[who] = r;
  }
  // the room still starts a game
  await ready(s.a); await ready(s.b); await Promise.all([waitForPlay(s.a), waitForPlay(s.b)]);
  const r = await recovered(s.b, s.a, 30000); expect(r.over || null).toBeNull();
  save('offline-lobby', out); console.log('  [offline lobby] ' + JSON.stringify(out));
});

test('netw offline mid-match: 5 s and 20 s on each side', async ({ rig }) => {
  test.setTimeout(480000);
  const M = await startMatch(rig, { ignoreErrors: NOISE });
  const { ai, lab } = M, out = { code: M.code, cases: [] };
  for (const [who, secs] of [['ai', 5], ['lab', 5], ['ai', 20], ['lab', 20]]) {
    await recovered(ai, lab, 60000); await drain(ai); await drain(lab);
    const me = who === 'ai' ? ai : lab, rec = {}, d0 = (await net(lab)).gday, t0 = Date.now();
    await outage(me, true);
    await watch(ai, lab, secs * 1000, rec);
    const mid = [await net(ai), await net(lab)];
    await outage(me, false); const stallMs = Date.now() - t0;
    const r = await recovered(ai, lab, 50000);
    const la = await drain(ai), ll = await drain(lab), dl = delays(ll, la), buy = await tryBuy(ai, lab, 25000);
    const c = { who, secs, stallMs, recoverMs: r.ms, over: r.over || null, during: rec, mid: { ai: mid[0].state + '/' + mid[0].phase + ' online ' + mid[0].online, lab: mid[1].state + '/' + mid[1].phase + ' online ' + mid[1].online },
      daysDuring: mid[1].gday - d0, ev: { ai: la.ev.map(e => e.e + '@' + (e.t - t0)), lab: ll.ev.map(e => e.e + '@' + (e.t - t0)) }, ordered: dl.ordered, buy, mstats: { ai: r.last.ai.mstats, lab: r.last.lab.mstats } };
    out.cases.push(c); save('offline-mid', out); console.log('  [offline ' + who + ' ' + secs + ' s] ' + JSON.stringify(c));
    if (r.over) break;
    expect(dl.ordered).toBe(true); expect(buy.ai, buy.aiErr).not.toBeNull();
    if (secs >= 20) { expect(Object.keys(rec.ai.ov)).toContain('Link lost'); expect(Object.keys(rec.lab.ov)).toContain('Link lost'); expect(c.daysDuring).toBeLessThanOrEqual(9); }
    const s2 = [await state(ai), await state(lab)]; expect(s2[0].hud.net).toBe('Connected'); expect(s2[1].hud.net).toBe('Connected');
  }
});

for (const who of ['ai', 'lab']) {
  test('netw offline mid-match: 70 s on the ' + who + ' side', async ({ rig }) => {
    test.setTimeout(300000);
    const M = await startMatch(rig, { ignoreErrors: NOISE });
    const { ai, lab } = M, me = who === 'ai' ? ai : lab, out = { who, code: M.code }, rec = {};
    await sleep(5000); await recovered(ai, lab, 40000);
    const t0 = Date.now(); await outage(me, true);
    await watch(ai, lab, 70000, rec);
    await outage(me, false); out.stallMs = Date.now() - t0;
    await sleep(8000);
    const sa = await state(ai), sl = await state(lab), na = await net(ai), nl = await net(lab);
    out.during = rec; out.ai = { end: sa.end, overlay: sa.overlay, net: na.state, result: na.result, snap: sa.hasSnap, url: sa.url.replace(/^.*\//, '') };
    out.lab = { overlay: sl.overlay, end: sl.end, net: nl.state, canBot: nl.canBot, phase: nl.phase };
    save('offline-70-' + who, out); console.log('  [offline 70 s ' + who + '] ' + JSON.stringify(out));
    // after 60 s without each other the match is over for the AI player, and the lab player may finish against the bot
    expect(sa.end && sa.end.result).toBe('abandoned');
    expect(nl.canBot).toBe(true); expect(sl.overlay && sl.overlay.title).toMatch(who === 'lab' ? /^Your connection went down$/ : /is gone$/);      // the notice says whose connection it was
    expect(sl.overlay.buttons).toEqual(['Finish against the bot', 'End the match']);
    const d0 = nl.gday; await L(lab, SEL.overlayBtn('bot')).click();
    await waitNet(lab, n => n.bot === true && n.phase !== 'dropped', 8000, 'bot took over');
    for (let i = 0; i < 30 && (await net(lab)).gday <= d0 + 2; i++) { await require('./netw-lib').labDecide(lab).catch(() => {}); await sleep(500); }
    expect((await net(lab)).gday).toBeGreaterThan(d0 + 2); expect((await state(lab)).hud.opp).toBe('The bot');
  });
}
