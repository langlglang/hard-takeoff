'use strict';
/* netw 7: how many rooms the public broker lets this machine make. Gentle on purpose: the broker is shared.
 * Part 1: one page creates a room, leaves, creates the next, one every ~3 s, at most NETW_SEQ (default 30).
 * Part 2: rooms held open at the same time, one page each, at most NETW_HOLD (default 10).
 * It stops at the first refusal and records what the player saw. Results: out/netw/limits.json */
const { test, expect, arm, drain, sleep, save, openVersus, outcome, visitor, enter, L } = require('./netw-lib');

test('netw limits: rooms in a row, then rooms at once, until the broker refuses', async ({ rig }) => {
  const SEQ = +(process.env.NETW_SEQ || 30), HOLD = +(process.env.NETW_HOLD || 10);
  test.setTimeout(600000);
  const s = await rig.twoPlayers({ browserType: 'chromium', transport: 'peer' }); await arm(s, {});
  const out = { seq: [], hold: [], refusal: null };
  await openVersus(s.a);
  const t0 = Date.now();
  for (let i = 0; i < SEQ; i++) {
    await s.a.locator('#vsCreate').click(); const o = await outcome(s.a, 100000, false);
    const log = await drain(s.a); o.at = Math.round((Date.now() - t0) / 1000); o.ws = log.ws.filter(w => w.msg || w.closed).map(w => w.msg ? w.msg + ' ' + w.payload : 'closed ' + w.closed); o.err = log.ev.filter(e => e.e === 'error').map(e => e.p);
    out.seq.push(o); save('limits', out);
    if (o.kind !== 'lobby') { out.refusal = { part: 'in a row', n: i + 1, seen: o }; break; }
    await s.a.locator('#vsLeave').click(); await s.a.locator('#modc [data-m="vs"]').click({ timeout: 8000 }); await s.a.locator('#vsCreate').waitFor({ state: 'visible' });
    await sleep(2000);
  }
  out.seqSummary = { made: out.seq.filter(o => o.kind === 'lobby').length, seconds: Math.round((Date.now() - t0) / 1000), ms: out.seq.filter(o => o.kind === 'lobby').map(o => o.ms) };
  if (!out.refusal) {
    for (let i = 0; i < HOLD; i++) {
      const p = await visitor(s); await enter(p, s.baseURL); await p.locator('#vsCreate').click(); const o = await outcome(p, 100000, false);
      const log = await drain(p); o.ws = log.ws.filter(w => w.msg || w.closed).map(w => w.msg ? w.msg + ' ' + w.payload : 'closed ' + w.closed); o.err = log.ev.filter(e => e.e === 'error').map(e => e.p);
      out.hold.push(o); save('limits', out);
      if (o.kind !== 'lobby') { out.refusal = { part: 'at once', n: i + 1, seen: o }; break; }
      await sleep(1500);
    }
    out.holdSummary = { open: out.hold.filter(o => o.kind === 'lobby').length };
  }
  save('limits', out); console.log('  [limits] ' + JSON.stringify({ seq: out.seqSummary, hold: out.holdSummary, refusal: out.refusal }));
  expect(out.seqSummary.made).toBeGreaterThan(0);
});
