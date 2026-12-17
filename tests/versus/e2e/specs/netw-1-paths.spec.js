'use strict';
/* netw 1 + 2: a whole match over TURN only (relay) and over the direct path, with measurements.
 * 5 minutes of play, purchases both ways, one reload of each player. Numbers go to out/netw/path-<kind>.json.
 * What this proves: the PeerJS default TURN servers accept the built-in credentials and carry the game's data from this
 * machine's network today. What it does not prove: that a player behind a real symmetric NAT or a UDP-blocking firewall gets
 * through (the TURN urls have no ?transport=tcp and no turns: entry, so there is no TCP/TLS fallback to test from here). */
const { test, expect, arm, createRoom, openVersus, L, startMatch, net, drain, delays, merge, tryBuy, icePath, reloadInGame, state, sleep, save, aiOwned, waitNet, leave } = require('./netw-lib');

const PLAY_MS = +(process.env.NETW_PLAY_MS || 300000);

async function fullMatch(rig, relayOnly, turn) {
  const tag = turn ? 'relay-own-turn' : relayOnly ? 'relay' : 'direct';
  const M = await startMatch(rig, { relayOnly, iceServers: turn ? turn.iceServers : null });
  const { ai, lab, s } = M;
  const out = { tag, code: M.code, times: M.times, rtt: { ai: [], lab: [] }, buys: [], reloads: [], path: {} };

  out.path.ai = await icePath(ai); out.path.lab = await icePath(lab);
  if (relayOnly) { expect(out.path.ai.policy).toBe('relay'); expect(out.path.ai.kind).toBe('relayed'); expect(out.path.lab.kind).toBe('relayed');
    expect(out.path.ai.local.type).toBe('relay'); expect(out.path.lab.local.type).toBe('relay'); }
  else expect(out.path.ai.kind).toBe('direct');

  let logs = { ai: await drain(ai), lab: await drain(lab) };
  const grab = async () => { const x = await drain(ai), y = await drain(lab); logs = { ai: merge(logs.ai, x), lab: merge(logs.lab, y) }; };
  const t0 = Date.now(), el = () => Date.now() - t0;
  let reloadedAi = false, reloadedLab = false, lastBuy = -1e9, over = null;
  const day0 = (await net(lab)).gday;

  while (el() < PLAY_MS) {
    const [x, y] = [await net(ai), await net(lab)];
    if (x.rtt) out.rtt.ai.push(x.rtt); if (y.rtt) out.rtt.lab.push(y.rtt);
    if (x.result || y.result) { over = x.result || y.result; break; }
    if (el() - lastBuy > 15000) { lastBuy = el(); const r = await tryBuy(ai, lab); r.at = el(); out.buys.push(r); }
    if (!reloadedAi && el() > PLAY_MS * 0.35) {
      reloadedAi = true; await grab(); const d0 = (await net(lab)).gday, t = Date.now();
      await reloadInGame(ai, { timeout: 60000 });
      const n = await waitNet(ai, n => n.state === 'linked' && n.phase !== 'dropped' && n.day != null && n.day >= d0, 30000, 'AI back after reload');
      out.reloads.push({ who: 'ai', ms: Date.now() - t, dayBefore: d0, dayAfter: n.day, path: (await icePath(ai)).kind });
    }
    if (!reloadedLab && el() > PLAY_MS * 0.65) {
      reloadedLab = true; await grab(); const d0 = (await net(lab)).gday, own0 = (await aiOwned(lab)).length, t = Date.now();
      await reloadInGame(lab, { timeout: 60000 });
      const n = await waitNet(lab, n => n.state === 'linked' && n.phase !== 'dropped' && n.gday >= d0, 30000, 'lab back after reload');
      await waitNet(ai, n => n.state === 'linked' && n.phase !== 'dropped', 30000, 'AI sees the lab back');
      expect((await aiOwned(lab)).length, 'the AI upgrades survive the lab reload').toBeGreaterThanOrEqual(own0);
      out.reloads.push({ who: 'lab', ms: Date.now() - t, dayBefore: d0, dayAfter: n.gday, path: (await icePath(lab)).kind });
    }
    await sleep(3000);
  }
  await grab();
  const end = { ai: await net(ai), lab: await net(lab) };
  out.end = end; out.over = over; if (turn) out.turn = turn.stats; out.playedMs = el(); out.days = end.lab.gday - day0;
  out.delays = delays(logs.lab, logs.ai);
  out.netEvents = { ai: logs.ai.ev, lab: logs.lab.ev };
  out.ice = { ai: logs.ai.ice, lab: logs.lab.ice };
  const R = a => a.length ? { n: a.length, min: Math.min(...a), max: Math.max(...a), mean: Math.round(a.reduce((p, c) => p + c, 0) / a.length) } : { n: 0 };
  out.rttSummary = { ai: R(out.rtt.ai), lab: R(out.rtt.lab) };
  out.pathEnd = { ai: await icePath(ai), lab: await icePath(lab) };
  save('path-' + tag, out);
  console.log('  [' + tag + '] times ' + JSON.stringify(out.times) + ' rtt ' + JSON.stringify(out.rttSummary) + ' delays ' + JSON.stringify(out.delays) + ' reloads ' + JSON.stringify(out.reloads) +
    ' days ' + out.days + ' over ' + JSON.stringify(over) + ' path ' + JSON.stringify(out.path.ai));

  // earned: real purchases crossed both ways, the days moved on both pages, both reloads came back, the views never went backwards
  expect(out.buys.filter(b => b.ai).length, 'AI purchases that reached the lab').toBeGreaterThanOrEqual(2);
  expect(out.buys.filter(b => b.lab).length, 'lab measures funded').toBeGreaterThanOrEqual(1);
  expect(out.delays.ordered, 'views arrive in order').toBe(true);
  expect(out.delays.cmdsAnswered).toBeGreaterThanOrEqual(2);
  if (!over) {
    expect(reloadedAi && reloadedLab).toBe(true);
    expect(out.reloads.length).toBe(2);
    expect(end.ai.state).toBe('linked'); expect(end.lab.state).toBe('linked');
    expect(out.days).toBeGreaterThan(PLAY_MS / 1000 * 0.5);          // std pace is 1.2 days a second; decisions and reloads stop the clock
    expect(Math.abs(end.ai.day - end.lab.gday)).toBeLessThanOrEqual(3);
    if (relayOnly) expect(out.pathEnd.ai.kind).toBe('relayed');
    const sa = await state(ai), sb = await state(lab);
    expect(sa.hud && sa.hud.net).toBe('Connected'); expect(sb.hud && sb.hud.net).toBe('Connected');
  }
  await leave(ai).catch(() => {}); await leave(lab).catch(() => {});
}

/* BUG (major): the TURN servers PeerJS ships by default (turn:eu-0.turn.peerjs.com:3478, turn:us-0.turn.peerjs.com:3478, user "peerjs")
 * have no DNS record any more, and versus/net.js passes no ICE servers of its own ("default host, key and ICE servers").
 * A player who needs a relay cannot link at all. This test is the match that should work; it is expected to fail until the game
 * ships working TURN servers. Remove test.fail() then. */
test('netw relay: TURN only, 5 minutes, buys both ways, a reload each', async ({ rig }) => { test.fail(true, 'BUG: PeerJS default TURN hosts do not resolve; no relay path exists'); test.setTimeout(PLAY_MS + 240000); await fullMatch(rig, true); });

/* What a player who needs the relay sees today, and what ICE reports. Passes while the bug is there (it asserts the failure), so it will
 * start failing when TURN works: then delete it. relayOnly on BOTH pages, then on the joiner only (the other player has an open network).
 * 'unreachable': nothing is forced; both pages gather host and public addresses as usual, but every address they hear about is replaced by one
 * that swallows packets (192.0.2.x, reserved for documentation). That is what two NATs that do not let each other in look like to ICE. */
for (const mode of ['both', 'joiner only', 'unreachable']) {
  test('netw relay diag (' + mode + '): what ICE reports and what the players are told', async ({ rig }) => {
    test.setTimeout(180000);
    const s = await rig.twoPlayers({ browserType: 'chromium', transport: 'peer', relayOnly: mode !== 'unreachable' });
    await arm(s, {});
    if (mode === 'unreachable') for (const c of s.contexts) await c.addInitScript(() => { const P = RTCPeerConnection.prototype, add = P.addIceCandidate; let n = 9;
      P.addIceCandidate = function (c, ...r) { if (c && c.candidate) { const p = c.candidate.split(' '); p[4] = '192.0.2.' + (++n % 200 + 10); c = new RTCIceCandidate({ candidate: p.join(' '), sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex }); } return add.call(this, c, ...r); }; });
    if (mode === 'joiner only') await s.contexts[0].addInitScript(() => { if (window.__e2e) window.__e2e.relayOnly = false; });
    const out = { mode, tries: [] };
    const code = await createRoom(s.a, { name: 'Ada', timeout: 60000 });
    await openVersus(s.b); await L(s.b, 'entryCode').fill(code);
    for (let i = 0; i < 2; i++) {
      const t0 = Date.now(); await L(s.b, i ? 'msgRetry' : 'entryJoin').click();
      await sleep(1500); const waitCard = await s.b.evaluate(() => ({ title: (document.querySelector('#modc h2') || {}).textContent || '', msg: (document.querySelector('#vsWM') || {}).textContent || '' }));
      await L(s.b, 'msgRetry').waitFor({ state: 'visible', timeout: 60000 });
      const card = await s.b.evaluate(() => ({ title: (document.querySelector('#modc h2') || {}).textContent || '', msg: (document.querySelector('#vsWM') || {}).textContent || '' }));
      out.tries.push({ ms: Date.now() - t0, waitCard, card, creator: (await state(s.a)).lobby });
    }
    const ice = async p => (await p.evaluate(() => window.__nw.ice)).map(r => ({ servers: r.servers, policy: r.policy, cands: r.cands.map(c => c.type + (c.proto ? '/' + c.proto : '') + '@' + c.t), errors: r.errors, states: r.states }));
    out.ice = { creator: await ice(s.a), joiner: await ice(s.b) };
    out.ev = { creator: (await drain(s.a)).ev, joiner: (await drain(s.b)).ev };
    save('relay-diag-' + mode.replace(/ /g, '-'), out); console.log('  [relay diag ' + mode + '] ' + JSON.stringify(out));
    for (const t of out.tries) { expect(t.card.title).toBe('No direct link'); expect(t.card.msg).toBe('Your two networks would not connect directly. Try another network or a phone hotspot.'); expect(t.creator.status).toMatch(/^Someone tried to join, but your two networks would not connect directly/); }
    const relayCands = out.ice.joiner.reduce((n, r) => n + r.cands.filter(c => /^relay/.test(c)).length, 0);
    expect(relayCands, 'no relay candidate was ever gathered').toBe(0);
    expect(out.ice.joiner.some(r => r.errors.length > 0), 'ICE reported errors for the TURN servers').toBe(true);
  });
}
/* Positive control for the two above: the same TURN-only match with the ICE servers swapped, from the test side, for a small TURN server
 * that runs inside this test (netw-turn.js). It shows that the game itself is fine over a relay and only lacks one that exists. */
test('netw relay with a TURN server that works: the same match, TURN only', async ({ rig }) => {
  test.setTimeout(PLAY_MS + 240000); const turn = await require('./netw-turn').startTurn();
  try { await fullMatch(rig, true, turn); console.log('  [turn] ' + JSON.stringify(turn.stats)); expect(turn.stats.relayed).toBeGreaterThan(500); } finally { turn.close(); }
});
test('netw direct: same match without relayOnly', async ({ rig }) => { test.setTimeout(PLAY_MS + 240000); await fullMatch(rig, false); });
