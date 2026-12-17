'use strict';
/* netw 4: the connection service (0.peerjs.com) fails. HTTP to *.peerjs.com is aborted with context.route (and counted: PeerJS
 * only uses HTTP when it has no id, which this game never does), the WebSocket is failed from an init script (netw-lib.js).
 * 'refuse' = the socket fails after 300 ms. 'hang' = the socket never opens and never fails (a firewall that drops packets).
 * Results: out/netw/broker-*.json */
const { test, expect, waitFn, arm, fault, killBroker, net, drain, startMatch, tryBuy, state, sleep, save, waitNet, agree, labDecide, L, SEL,
  openVersus, createRoom, joinRoom, waitLinked, reloadInGame } = require('./netw-lib');

async function blockHttp(s) { const hits = []; for (const c of [s.contexts[0]]) await c.route(/peerjs\.com/i, r => { hits.push(r.request().url().slice(0, 80)); return r.abort(); }); return hits; }
const card = p => p.evaluate(() => { const q = s => { const e = document.querySelector(s); return e && !e.closest('[hidden]') ? e.textContent.trim() : ''; }; return { title: q('#modc h2'), msg: q('#vsWM'), retry: !!document.querySelector('#vsRetry'), code: q('#vsCodeBig') }; });
async function recovered(ai, lab, timeout) {
  const t = Date.now(), end = t + (timeout || 40000); let d0 = null, last = null;
  for (;;) {
    await labDecide(lab).catch(() => {});
    const [x, y] = [await net(ai), await net(lab)]; last = { ai: x, lab: y };
    if (x && y && (x.result || y.result)) return { ms: Date.now() - t, over: x.result || y.result, last };
    if (x && y && x.state === 'linked' && y.state === 'linked' && x.phase !== 'dropped' && y.phase !== 'dropped' && x.phase === y.phase) { if (d0 == null) d0 = y.gday; if (y.gday > d0 && x.day >= y.gday - 3) return { ms: Date.now() - t, last }; }
    if (Date.now() > end) throw new Error('not recovered after ' + (Date.now() - t) + ' ms: ' + JSON.stringify(last));
    await sleep(200);
  }
}

for (const kind of ['refuse', 'hang']) {
  test('netw broker down at create (' + kind + '): three automatic retries, the message, Try again', async ({ rig }) => {
    test.setTimeout(240000);
    const s = await rig.twoPlayers({ browserType: 'chromium', transport: 'peer' });
    await arm(s, { brokerDown: kind }, {}); const hits = await blockHttp(s);
    const a = s.a, out = { kind, seen: [] };
    await openVersus(a);
    const t0 = Date.now(); await L(a, 'entryCreate').click();
    let last = '', done = null;
    while (Date.now() - t0 < 150000) {
      const c = await card(a); const k = c.title + ' | ' + c.msg;
      if (k !== last) { last = k; out.seen.push({ at: Date.now() - t0, title: c.title, msg: c.msg, retry: c.retry }); }
      if (c.retry) { done = c; break; }
      await sleep(150);
    }
    out.msgAfterMs = Date.now() - t0;
    out.sockets = (await drain(a)).ws.filter(w => w.down).length; out.httpHits = hits.length;
    save('broker-create-' + kind, out); console.log('  [create ' + kind + '] ' + JSON.stringify(out));
    expect(done, 'a message with Try again appears').not.toBeNull();
    expect(done.title).toBe(kind === 'refuse' ? 'Connection service not reached' : 'Connection service too slow');
    expect(out.seen.map(x => x.msg).filter(m => /Trying again \((\d) of 3\)/.test(m)).length).toBe(3);
    expect(out.sockets).toBe(4);
    // Cancel is offered the whole time; nothing else happens until the player acts
    await fault(a, { brokerDown: '' });
    const t1 = Date.now(); await L(a, 'msgRetry').click();
    await waitFn(a, () => { const e = document.querySelector('#vsCodeBig'); return !!e && /^[A-Z]{5}$/.test(e.textContent.trim()); }, null, 40000);
    out.retryMs = Date.now() - t1; save('broker-create-' + kind, out);
    const code = (await card(a)).code;
    // the room really exists: the other player joins it
    await joinRoom(s.b, code, { name: 'Bob', timeout: 60000 }); await waitLinked(a, 30000);
    expect((await state(a)).lobby.status).toMatch(/^Connected/);
  });
}

test('netw broker down at join: message and Try again, no automatic retry', async ({ rig }) => {
  test.setTimeout(180000);
  const s = await rig.twoPlayers({ browserType: 'chromium', transport: 'peer' });
  await arm(s, {}, { brokerDown: 'refuse' });
  const out = {};
  const code = await createRoom(s.a, { name: 'Ada', timeout: 60000 });
  await openVersus(s.b); await L(s.b, 'entryName').fill('Bob'); await L(s.b, 'entryCode').fill(code);
  let t0 = Date.now(); await L(s.b, 'entryJoin').click();
  await L(s.b, 'msgRetry').waitFor({ state: 'visible', timeout: 40000 });
  out.refuse = Object.assign({ ms: Date.now() - t0 }, await card(s.b)); out.refuse.sockets = (await drain(s.b)).ws.filter(w => w.down).length;
  expect(out.refuse.title).toBe('Connection service not reached'); expect(out.refuse.sockets).toBe(1);
  // the service hangs instead of refusing
  await fault(s.b, { brokerDown: 'hang' });
  t0 = Date.now(); await L(s.b, 'msgRetry').click();
  await sleep(1000); out.hangWaiting = await card(s.b);
  await L(s.b, 'msgRetry').waitFor({ state: 'visible', timeout: 60000 });
  out.hang = Object.assign({ ms: Date.now() - t0 }, await card(s.b));
  expect(out.hang.title).toBe('Connection service too slow');
  // the service is back
  await fault(s.b, { brokerDown: '' });
  t0 = Date.now(); await L(s.b, 'msgRetry').click();
  await waitLinked(s.b, 40000); await waitLinked(s.a, 30000); out.joinMs = Date.now() - t0;
  save('broker-join', out); console.log('  [join] ' + JSON.stringify(out));
  expect((await state(s.b)).lobby.code).toBe(code);
  expect((await state(s.a)).lobby.theirName).toBe('Bob');
});

test('netw broker down mid-match: the match goes on; a dropped player gets back only when the broker is back', async ({ rig }) => {
  test.setTimeout(360000);
  const M = await startMatch(rig, {});
  const { ai, lab } = M, out = { code: M.code };
  await sleep(4000);
  // ---- the broker goes away for both players; the data channel is untouched
  await Promise.all([fault(ai, { brokerDown: 'refuse' }), fault(lab, { brokerDown: 'refuse' })]);
  out.killed = [await killBroker(ai), await killBroker(lab)];
  const d0 = (await net(lab)).gday, t0 = Date.now(), buys = [];
  while (Date.now() - t0 < 40000) { buys.push(await tryBuy(ai, lab, 10000)); await sleep(4000); }
  const n1 = [await net(ai), await net(lab)];
  out.noBroker40s = { days: n1[1].gday - d0, state: [n1[0].state, n1[1].state], brokerOpen: [n1[0].brokerOpen, n1[1].brokerOpen], buys: buys.filter(b => b.ai).length, labBuys: buys.filter(b => b.lab).length,
    hud: [(await state(ai)).hud, (await state(lab)).hud], ev: [(await drain(ai)).ev, (await drain(lab)).ev] };
  console.log('  [mid: no broker 40 s] ' + JSON.stringify(out.noBroker40s));
  expect(n1[0].state).toBe('linked'); expect(n1[1].state).toBe('linked'); expect(n1[0].brokerOpen + n1[1].brokerOpen).toBe(0);
  expect(out.noBroker40s.days).toBeGreaterThan(15); expect(out.noBroker40s.buys).toBeGreaterThanOrEqual(1);
  // ---- now the data link dies as well (8 s of dropped frames on the AI page) while the broker is still down
  await recovered(ai, lab, 40000);
  const t1 = Date.now();
  await fault(ai, { mode: 'drop' }); await sleep(8000); await fault(ai, { mode: '' });
  await sleep(17000);                                    // 25 s after the drop began, broker still down
  const n2 = [await net(ai), await net(lab)], s2 = [await state(ai), await state(lab)];
  out.droppedNoBroker = { at: Date.now() - t1, state: [n2[0].state + '/' + n2[0].phase, n2[1].state + '/' + n2[1].phase], left: [n2[0].left, n2[1].left], overlay: [s2[0].overlay, s2[1].overlay], sockets: (await drain(ai)).ws.filter(w => w.down).length };
  console.log('  [mid: dropped, no broker] ' + JSON.stringify(out.droppedNoBroker));
  expect(n2[0].state, 'no way back in without the broker').toBe('dropped'); expect(n2[1].state).toBe('dropped');
  expect(s2[0].overlay.title).toBe('Link lost'); expect(s2[1].overlay.title).toBe('Link lost');
  // ---- the broker comes back 25 s into the 60 s window
  await Promise.all([fault(ai, { brokerDown: '' }), fault(lab, { brokerDown: '' })]);
  const t2 = Date.now(); const r = await recovered(ai, lab, 34000);
  out.backAfterBrokerMs = Date.now() - t2; out.totalDropMs = Date.now() - t1; out.ev = [(await drain(ai)).ev.map(e => e.e + '@' + (e.t - t1) + ' ' + (e.e === 'error' ? e.p : '')), (await drain(lab)).ev.map(e => e.e + '@' + (e.t - t1))];
  save('broker-mid', out); console.log('  [mid: back] ' + JSON.stringify({ ms: out.backAfterBrokerMs, total: out.totalDropMs, ev: out.ev }));
  const b = await tryBuy(ai, lab, 25000); expect(b.ai, b.aiErr).not.toBeNull();
  const ag = await agree(ai, lab); expect(ag.ok, JSON.stringify(ag)).toBe(true);
});

for (const who of ['ai', 'lab']) {
  test('netw broker down, the ' + who + ' player reloads; the broker is back 20 s later', async ({ rig }) => {
    /* Was a bug until 2026-12-16 (the reloading page gave up after about 8 s and the match was lost); net.js now keeps trying for 60 s (opts.back). */
    test.setTimeout(240000);
    const M = await startMatch(rig, {});
    const { ai, lab } = M, me = who === 'ai' ? ai : lab, them = who === 'ai' ? lab : ai, out = { who, code: M.code, seen: [] };
    await sleep(6000); await labDecide(lab).catch(() => {});
    // the reloaded page starts with the broker down (init script), the other page loses it now
    await me.evaluate(() => sessionStorage.setItem('nw.down', 'refuse'));
    await fault(them, { brokerDown: 'refuse' }); await killBroker(them);
    const t0 = Date.now();
    await me.reload({ waitUntil: 'domcontentloaded' });
    let last = '';
    const look = async until => { while (Date.now() - t0 < until) {
      const st = await state(me).catch(() => null), o = await state(them).catch(() => null); if (!st || !o) { await sleep(200); continue; }
      const k = JSON.stringify([st.inGame, st.overlay && st.overlay.title, st.message && st.message.title, st.modalTitle, st.end && st.end.result, o.overlay && o.overlay.title, o.end && o.end.result]);
      if (k !== last) { last = k; out.seen.push({ at: Date.now() - t0, me: { inGame: st.inGame, overlay: st.overlay && st.overlay.title, msg: st.message, modal: st.modalTitle, end: st.end && st.end.result, snap: st.hasSnap }, them: { overlay: o.overlay && o.overlay.title, end: o.end && o.end.result } }); }
      await sleep(250); } };
    await look(20000);
    out.at20 = { me: await net(me).catch(() => null), them: await net(them) };
    // the broker is back for both
    await me.evaluate(() => { sessionStorage.setItem('nw.down', ''); if (window.__nw) window.__nw.brokerDown = ''; });
    await fault(them, { brokerDown: '' });
    await look(50000);
    const sm = await state(me), so = await state(them), nm = await net(me).catch(() => null), no = await net(them);
    out.end = { me: { inGame: sm.inGame, overlay: sm.overlay, msg: sm.message, end: sm.end, net: nm && nm.state, phase: nm && nm.phase, canBot: nm && nm.canBot }, them: { overlay: so.overlay, end: so.end, net: no.state, phase: no.phase, canBot: no.canBot } };
    save('broker-reload-' + who, out); console.log('  [reload ' + who + '] ' + JSON.stringify(out.seen) + ' END ' + JSON.stringify(out.end));
    // what should happen: the other player waits 60 s for a dropped player, the broker was only away for 20 s of them, so both play on
    expect(nm && nm.state, 'the reloaded page is linked again').toBe('linked');
    expect(no.state).toBe('linked');
    const r = await recovered(ai, lab, 30000); expect(r.over || null).toBeNull();
  });
}
