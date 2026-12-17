'use strict';
/* netw 3: latency, jitter and loss on the data path. See netw-lib.js for what 'delay', 'hold' and 'drop' do.
 * Results: out/netw/cdp.json, delay.json, stall.json, stall70.json */
const { test, expect, startMatch, net, drain, delays, merge, tryBuy, fault, state, sleep, save, waitNet, agree, labDecide, speedUp, L, SEL, icePath } = require('./netw-lib');

const both = (ai, lab, o) => Promise.all([fault(ai, o), fault(lab, o)]);
async function recovered(ai, lab, timeout) {
  const t = Date.now(), end = t + (timeout || 40000); let d0 = null, last = null;
  for (;;) {
    await labDecide(lab).catch(() => {});
    const [x, y] = [await net(ai), await net(lab)]; last = { ai: x, lab: y };
    if (x.result || y.result) return { ms: Date.now() - t, over: x.result || y.result, last };
    if (x.state === 'linked' && y.state === 'linked' && x.phase !== 'dropped' && y.phase !== 'dropped' && x.phase === y.phase) {
      if (d0 == null) d0 = y.gday;
      if (y.gday > d0 && x.day >= y.gday - 3) return { ms: Date.now() - t, last };
    }
    if (Date.now() > end) throw new Error('not recovered after ' + (Date.now() - t) + ' ms: ' + JSON.stringify(last));
    await sleep(200);
  }
}
async function watch(ai, lab, ms, rec) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const [a, b] = await Promise.all([state(ai), state(lab)]);
    for (const [k, s] of [['ai', a], ['lab', b]]) { const r = rec[k] = rec[k] || { hud: {}, ov: {}, end: null };
      if (s.hud) r.hud[s.hud.net] = (r.hud[s.hud.net] || 0) + 1; if (s.overlay) { r.ov[s.overlay.title] = s.overlay.count; r.lastOv = s.overlay; } if (s.end) r.end = s.end; }
    await sleep(400);
  }
}

test('netw cdp: what Network.emulateNetworkConditions and offline emulation touch', async ({ rig }) => {
  test.setTimeout(300000);
  const M = await startMatch(rig, { ignoreErrors: [/WebSocket connection to 'wss:\/\/0\.peerjs\.com/i, /ERR_INTERNET_DISCONNECTED/i, /Failed to load resource/i] });
  const { ai, lab } = M, out = { code: M.code, path: await icePath(ai) };
  const cdp = [await ai.context().newCDPSession(ai), await lab.context().newCDPSession(lab)];
  for (const c of cdp) await c.send('Network.enable');
  const emu = async (list, o) => { const r = []; for (const c of list) { try { await c.send('Network.emulateNetworkConditions', Object.assign({ offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }, o)); r.push('ok'); } catch (e) { r.push(String(e.message).slice(0, 200)); } } return r; };
  const http = p => p.evaluate(async () => { const t = performance.now(); try { const r = await fetch('/versus/net.js?x=' + Math.random(), { cache: 'no-store' }); await r.text(); return { ok: r.ok, ms: Math.round(performance.now() - t) }; } catch (e) { return { ok: false, err: String(e).slice(0, 80), ms: Math.round(performance.now() - t) }; } });
  const phase = async (name, ms) => {
    await drain(ai); await drain(lab); const n0 = [await net(ai), await net(lab)];
    await sleep(ms);
    const n1 = [await net(ai), await net(lab)], la = await drain(ai), ll = await drain(lab);
    out[name] = { rtt: { ai: n1[0].rtt, lab: n1[1].rtt }, state: { ai: n1[0].state, lab: n1[1].state }, online: { ai: n1[0].online, lab: n1[1].online }, brokerOpen: { ai: n1[0].brokerOpen, lab: n1[1].brokerOpen },
      framesGot: { ai: n1[0].dc.got - n0[0].dc.got, lab: n1[1].dc.got - n0[1].dc.got }, days: n1[1].gday - n0[1].gday, delays: delays(ll, la), ev: { ai: la.ev, lab: ll.ev }, ws: { ai: la.ws, lab: ll.ws }, http: { ai: await http(ai), lab: await http(lab) } };
  };
  await phase('baseline', 9000);
  out.latencyCall = await emu(cdp, { latency: 500 });
  await phase('latency500', 11000);
  out.lossCall = await emu(cdp, { packetLoss: 100, packetQueueLength: 0, packetReordering: false });
  await phase('packetLoss100', 10000);
  out.resetCall = await emu(cdp, {});
  out.afterLoss = await recovered(ai, lab, 60000).then(r => ({ ms: r.ms }));
  out.offlineCall = await emu([cdp[0]], { offline: true });         // the AI player's page only
  await phase('offlineAi', 10000);
  await emu(cdp, {});
  out.afterOffline = await recovered(ai, lab, 60000).then(r => ({ ms: r.ms }));
  await phase('after', 6000);
  save('cdp', out);
  console.log('  [cdp] ' + JSON.stringify({ base: out.baseline.rtt, baseHttp: out.baseline.http, lat: out.latency500.rtt, latView: out.latency500.delays.view, latHttp: out.latency500.http, lossCall: out.lossCall, loss: out.packetLoss100.state, lossFrames: out.packetLoss100.framesGot, lossEv: out.packetLoss100.ev,
    off: out.offlineAi.state, offOnline: out.offlineAi.online, offFrames: out.offlineAi.framesGot, offBroker: out.offlineAi.brokerOpen, offHttp: out.offlineAi.http, offWs: out.offlineAi.ws, offEv: out.offlineAi.ev }));
  const a = await agree(ai, lab); expect(a.ok, JSON.stringify(a)).toBe(true);
});

test('netw delay: 100, 300, 1000 ms each way and jitter; commands, order, pause and decision timers', async ({ rig }) => {
  test.setTimeout(420000);
  const M = await startMatch(rig, {});
  const { ai, lab } = M, out = { code: M.code, phases: [] };
  for (const [d, j] of [[0, 0], [100, 0], [300, 0], [100, 400], [1000, 0]]) {
    await both(ai, lab, { delay: d, jitter: j });
    await sleep(2500); await drain(ai); await drain(lab);
    await sleep(9000);
    const r = await tryBuy(ai, lab, 25000);
    await sleep(1500);
    const n = [await net(ai), await net(lab)], dl = delays(await drain(lab), await drain(ai)), ag = await agree(ai, lab, 3 + Math.ceil((d + j) / 500));
    const p = { delay: d, jitter: j, rtt: { ai: n[0].rtt, lab: n[1].rtt }, delays: dl, buy: r, agree: ag.ok, mstats: { ai: n[0].mstats, lab: n[1].mstats } };
    out.phases.push(p); console.log('  [delay ' + d + '+' + j + '] ' + JSON.stringify(p));
    expect(n[0].state).toBe('linked'); expect(n[1].state).toBe('linked');
    expect(dl.ordered, 'views in order').toBe(true);
    expect(r.ai, 'the AI command was answered and the upgrade is on the lab side: ' + r.aiErr).not.toBeNull();
    expect(dl.cmdsAnswered).toBe(dl.cmdsSent);
    expect(ag.ok, JSON.stringify(ag)).toBe(true);
    if (d) { expect(dl.view.p50).toBeGreaterThanOrEqual(d - 30); expect(dl.view.p50).toBeLessThanOrEqual(d + j + 250); expect(n[0].rtt).toBeGreaterThanOrEqual(2 * d * 0.7); }
    expect(n[1].mstats.bad).toBe(0); expect(n[0].mstats.bad).toBe(0);
  }
  // ---- still 1000 ms each way: pause from the AI side, resume; pause from the lab side, resume
  const timers = out.timers = {};
  const pair = async () => { const [x, y] = await Promise.all([net(ai), net(lab)]); return { ai: x, lab: y, diff: x.left - y.left - (x.t - y.t) * 0 }; };
  await labDecide(lab).catch(() => {}); await waitNet(lab, n => n.phase === 'play', 40000, 'lab in play');
  let t = Date.now(); await L(ai, 'hudPause').click();
  await waitNet(lab, n => n.phase === 'paused', 8000, 'lab paused by AI'); timers.aiPauseToLabMs = Date.now() - t;
  await waitNet(ai, n => n.phase === 'paused', 8000, 'AI sees paused'); timers.aiPauseRoundMs = Date.now() - t;
  let p = await pair(); timers.pauseLeft = { ai: p.ai.left, lab: p.lab.left, aiMinusLab: p.ai.left - p.lab.left, pauses: [p.ai.pauses, p.lab.pauses] };
  expect(p.ai.pauses).toEqual(p.lab.pauses); expect(p.ai.pauses.ai).toBe(1);
  expect(Math.abs(p.ai.left - p.lab.left)).toBeLessThan(1500);                    // the AI's count runs one trip (1000 ms) behind the lab's
  const sa = await state(ai), sl = await state(lab);
  expect(sa.overlay.title).toBe('Paused'); expect(sl.overlay.title).toBe('Paused'); expect(sa.overlay.text).toBe('You paused the game.'); expect(sl.overlay.text).toBe('Ada paused the game.'.replace('Ada', 'Bob'));
  timers.pauseCount = { ai: sa.overlay.count, lab: sl.overlay.count };
  const dayP = p.lab.gday; await sleep(4000); expect((await net(lab)).gday, 'the clock is stopped').toBe(dayP);
  t = Date.now(); await L(ai, SEL.overlayBtn('resume')).click();
  await waitNet(lab, n => n.phase === 'play', 8000, 'lab resumed'); await waitNet(ai, n => n.phase === 'play', 8000, 'AI resumed'); timers.resumeRoundMs = Date.now() - t;
  await sleep(1500);
  await L(lab, 'hudPause').click();
  await waitNet(ai, n => n.phase === 'paused', 8000, 'AI sees the lab pause');
  p = await pair(); timers.labPauseLeft = { ai: p.ai.left, lab: p.lab.left, aiMinusLab: p.ai.left - p.lab.left, pauses: [p.ai.pauses, p.lab.pauses] };
  expect(p.ai.pauses).toEqual({ ai: 1, lab: 1 }); expect(p.lab.pauses).toEqual({ ai: 1, lab: 1 });
  expect((await state(ai)).overlay.buttons, 'only the player who paused can resume').toEqual([]);
  await L(lab, SEL.overlayBtn('resume')).click();
  await waitNet(ai, n => n.phase === 'play', 8000, 'AI resumed after lab pause');
  // ---- a decision: run game days forward on the lab until the rules ask something
  const sp = await speedUp(lab, { days: 400, decide: false, batch: 4, gap: 120 });
  timers.speedUp = sp;
  if (!sp.over) {
    const hit = await waitNet(lab, n => n.phase === 'deciding' || !!n.result, 15000, 'lab deciding').catch(() => null);
    if (hit && hit.phase === 'deciding') {
      await waitNet(ai, n => n.phase === 'deciding', 8000, 'AI sees deciding');
      p = await pair(); timers.decideLeft = { ai: p.ai.left, lab: p.lab.left, aiMinusLab: p.ai.left - p.lab.left };
      expect(Math.abs(p.ai.left - p.lab.left)).toBeLessThan(1500);
      const so = await state(ai); expect(so.overlay.title).toBe('The lab is deciding'); timers.decideOverlay = so.overlay;
      const label = await labDecide(lab); expect(label).not.toBeNull();
      await waitNet(lab, n => n.phase === 'play' || n.phase === 'deciding' || !!n.result, 8000, 'lab after choice');
      await waitNet(ai, n => n.phase !== 'deciding' || !!n.result, 12000, 'AI after choice').catch(() => {});
    } else timers.decision = 'none came up in 400 days';
  }
  await both(ai, lab, { delay: 0, jitter: 0 });
  const rec = await recovered(ai, lab, 60000); out.final = rec.last; out.over = rec.over || null;
  save('delay', out); console.log('  [timers] ' + JSON.stringify(timers));
});

test('netw stall: 5 s and 10 s, frames held and frames dropped', async ({ rig }) => {
  test.setTimeout(420000);
  const M = await startMatch(rig, {});
  const { ai, lab } = M, out = { code: M.code, cases: [] };
  for (const [mode, secs, who] of [['hold', 5, 'both'], ['drop', 5, 'ai'], ['hold', 10, 'both'], ['drop', 10, 'ai'], ['drop', 10, 'lab']]) {
    await recovered(ai, lab, 60000); await drain(ai); await drain(lab);
    const pages = who === 'both' ? [ai, lab] : who === 'ai' ? [ai] : [lab], rec = {};
    const d0 = (await net(lab)).gday, t0 = Date.now();
    await Promise.all(pages.map(p => fault(p, { mode })));
    await watch(ai, lab, secs * 1000, rec);
    const mid = [await net(ai), await net(lab)];
    await Promise.all(pages.map(p => fault(p, { mode: '' })));
    const stallMs = Date.now() - t0;
    const r = await recovered(ai, lab, 45000);
    const la = await drain(ai), ll = await drain(lab), dl = delays(ll, la);
    // answer lab decisions while the AI saves up: an open one stops the clock for 30 s, and with it the income
    let saving = true; const answering = (async () => { while (saving) { await labDecide(lab).catch(() => {}); await sleep(500); } })();
    const buy = await tryBuy(ai, lab, 25000); saving = false; await answering; const atBuy = await net(lab); if (!buy.ai) console.log("  [no buy] " + JSON.stringify(atBuy));
    const c = { mode, secs, who, stallMs, recoverMs: r.ms, over: r.over || null, during: rec, midState: { ai: mid[0].state + '/' + mid[0].phase, lab: mid[1].state + '/' + mid[1].phase, leftAi: mid[0].left, leftLab: mid[1].left },
      daysDuring: mid[1].gday - d0, ev: { ai: la.ev.map(e => e.e + '@' + (e.t - t0)), lab: ll.ev.map(e => e.e + '@' + (e.t - t0)) }, ordered: dl.ordered, buy, mstats: { ai: r.last.ai.mstats, lab: r.last.lab.mstats }, path: (await icePath(ai)).kind };
    out.cases.push(c); console.log('  [stall ' + mode + ' ' + secs + 's ' + who + '] ' + JSON.stringify(c));
    save('stall', out);
    if (r.over) break;
    expect(dl.ordered, 'views in order after the stall').toBe(true);
    expect(buy.ai, 'a command is answered after the stall: ' + buy.aiErr).not.toBeNull();
    if (secs >= 10) {                      // both players are told
      expect(Object.keys(rec.ai.ov)).toContain('Link lost'); expect(Object.keys(rec.lab.ov)).toContain('Link lost');
      expect(rec.ai.hud.Reconnecting || 0).toBeGreaterThan(0); expect(rec.lab.hud.Reconnecting || 0).toBeGreaterThan(0);
      expect(c.daysDuring, 'the clock stops while the link is down').toBeLessThanOrEqual(9);
    }
    const s = [await state(ai), await state(lab)];
    expect(s[0].hud.net).toBe('Connected'); expect(s[1].hud.net).toBe('Connected'); for (const x of s) expect(x.overlay === null || x.overlay.title !== 'Link lost', JSON.stringify(x.overlay)).toBe(true);   // a decision or a pause may be up, the lost-link screen may not
  }
});

test('netw stall 70 s: the lab is offered the bot, the AI page ends as abandoned', async ({ rig }) => {
  test.setTimeout(300000);
  const M = await startMatch(rig, {});
  const { ai, lab } = M, out = { code: M.code }, rec = {};
  await sleep(5000); await labDecide(lab).catch(() => {});
  const t0 = Date.now();
  await both(ai, lab, { mode: 'drop' });
  await watch(ai, lab, 30000, rec);
  const mid = [await net(ai), await net(lab)]; out.at30 = { ai: mid[0].state + '/' + mid[0].phase + ' left ' + mid[0].left, lab: mid[1].state + '/' + mid[1].phase + ' left ' + mid[1].left + ' canBot ' + mid[1].canBot };
  expect(mid[0].phase).toBe('dropped'); expect(mid[1].phase).toBe('dropped');
  expect(mid[0].left).toBeGreaterThan(20000); expect(mid[0].left).toBeLessThan(40000); expect(Math.abs(mid[0].left - mid[1].left)).toBeLessThan(3000);
  await watch(ai, lab, 40000, rec);
  await both(ai, lab, { mode: '' });
  out.stallMs = Date.now() - t0;
  await sleep(3000);
  const sa = await state(ai), sl = await state(lab), na = await net(ai), nl = await net(lab);
  out.during = rec; out.ai = { end: sa.end, net: na.state, result: na.result, rematch: await L(ai, 'endRematch').isDisabled().catch(() => null), rematchText: await L(ai, 'endRematchStatus').textContent().catch(() => '') };
  out.lab = { overlay: sl.overlay, net: nl.state, canBot: nl.canBot };
  save('stall70', out); console.log('  [stall70] ' + JSON.stringify(out));
  expect(sa.end && sa.end.result, 'the AI page shows the match as abandoned').toBe('abandoned');
  expect(out.ai.rematch).toBe(true);
  expect(nl.canBot).toBe(true); expect(sl.overlay.title).toMatch(/is gone$/); expect(sl.overlay.buttons).toEqual(['Finish against the bot', 'End the match']);
  const d0 = nl.gday;
  await L(lab, SEL.overlayBtn('bot')).click();
  await waitNet(lab, n => n.bot === true && n.phase !== 'dropped', 8000, 'bot took over');
  for (let i = 0; i < 30 && (await net(lab)).gday <= d0 + 2; i++) { await labDecide(lab).catch(() => {}); await sleep(500); }
  const end = await net(lab), se = await state(lab); out.bot = { days: end.gday - d0, hud: se.hud };
  save('stall70', out);
  expect(end.gday).toBeGreaterThan(d0 + 2); expect(se.hud.opp).toBe('The bot');
});

/* Fixed Dec 16 (the lab sends the time used up with its state). Was: the lab counted the time away over the whole game (match.js onDrop: goneMs - dropMs), the AI page started again from 60 s at every
 * drop. After an earlier outage the AI player is promised more time than there is: the lab is offered the bot while the AI's screen still
 * counts, and if the lab takes it the AI player has lost the match although the link came back within the time shown. */
test('netw stall: a second outage, both countdowns agree and the time promised to the AI player holds', async ({ rig }) => {
  test.setTimeout(300000);
  const M = await startMatch(rig, {});
  const { ai, lab } = M, out = { code: M.code };
  await sleep(3000);
  await both(ai, lab, { mode: 'drop' }); await sleep(36000); await both(ai, lab, { mode: '' });
  await recovered(ai, lab, 30000); await sleep(3000); await labDecide(lab).catch(() => {});
  const t0 = Date.now(); await both(ai, lab, { mode: 'drop' });
  await waitNet(ai, n => n.phase === 'dropped', 12000, 'AI dropped'); await waitNet(lab, n => n.phase === 'dropped', 12000, 'lab dropped'); await sleep(1000);
  const a1 = await net(ai), l1 = await net(lab); out.left = { ai: a1.left, lab: l1.left };
  await waitNet(lab, n => n.canBot === true, 60000, 'the lab is offered the bot'); out.botOfferedAt = Date.now() - t0;
  const sa = await state(ai), sl = await state(lab); out.then = { ai: sa.overlay, lab: sl.overlay };
  await L(lab, SEL.overlayBtn('bot')).click(); await sleep(1000);
  await both(ai, lab, { mode: '' }); const promised = sa.overlay ? +sa.overlay.count : 0;      // since 17 Dec the AI page ends the match when its own count says 0, the moment the lab is offered the bot: it may already show the end
  expect(promised <= 2 || !!sa.end, 'when the lab is offered the bot, the AI page shows 0 or the end, not time it does not have: ' + JSON.stringify(sa.overlay || sa.end)).toBe(true);
  for (let i = 0; i < 100 && !(await state(ai)).end; i++) await sleep(200);
  const se = await state(ai); out.aiEnd = { at: Date.now() - t0, promisedLeftAtOffer: promised, end: se.end };
  save('stall-second', out); console.log('  [second outage] ' + JSON.stringify(out));
  expect(Math.abs(out.left.ai - out.left.lab), 'both countdowns show the same time').toBeLessThan(3000);
});
