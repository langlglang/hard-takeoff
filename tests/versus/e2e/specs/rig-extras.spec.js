'use strict';
/* Checks of the rig's other tools: TURN-only links, phone emulation, joining by link, speedUp to the end, reload and resume.
 * VS_ENGINE=firefox|webkit runs them on another engine (default chromium). */
const { test, expect, createRoom, joinRoom, waitLinked, setRole, setSettings, ready, waitForPlay, state, sides,
  aiBuyCheapest, waitAiOwned, labBuyCheapest, speedUp, waitForEnd, snapshot, reloadInGame, leave, icePath, iceProbe, L } = require('../lib');
const ENGINE = process.env.VS_ENGINE || 'chromium';

async function toPlay(s, o) {
  o = o || {};
  const code = await createRoom(s.a, { name: 'Ada' });
  await joinRoom(s.b, code, { name: 'Bob', viaLink: !!o.viaLink });
  await waitLinked(s.a);
  await setRole(s.a, o.creatorRole || 'ai');
  if (o.settings) await setSettings(s.a, o.settings);
  await ready(s.a); await ready(s.b);
  await Promise.all([waitForPlay(s.a), waitForPlay(s.b)]);
  return Object.assign({ code }, await sides(s.a, s.b));
}

test('relayOnly: the link goes through TURN', async ({ rig }) => {
  const s = await rig.twoPlayers({ browserType: ENGINE, transport: 'peer', relayOnly: true });
  const probe = await iceProbe(s.a);
  console.log('  ICE probe: ' + JSON.stringify(probe));
  test.skip(!probe.turnOk, 'this network gets no TURN relay candidate from ' + probe.servers.join(', ') + ', so a relay-only link cannot be made');
  const { ai, lab } = await toPlay(s);
  const pa = await icePath(ai), pl = await icePath(lab);
  console.log('  relayOnly link: ' + JSON.stringify(pa));
  expect(pa.policy).toBe('relay');
  expect(pa.kind).toBe('relayed'); expect(pl.kind).toBe('relayed');
  const bought = await aiBuyCheapest(ai);
  await waitAiOwned(lab, bought.id);
  await leave(ai); await leave(lab);
});

test('phones (landscape + portrait), join by link, lab buys, speedUp to the end', async ({ rig }) => {
  const s = await rig.twoPlayers({ browserType: ENGINE, transport: 'peer', device: ['iPhone 13', 'Pixel 7'], orientation: ['landscape', 'portrait'] });
  const { ai, lab } = await toPlay(s, { viaLink: true, settings: { pace: 'fast' } });
  expect(await ai.evaluate(() => navigator.maxTouchPoints)).toBeGreaterThan(0);
  const m = await labBuyCheapest(lab);
  expect(m, 'the lab had a measure it could fund').not.toBeNull();
  const r = await speedUp(lab, { untilOver: true });
  console.log('  lab funded ' + m.id + '; speedUp: ' + JSON.stringify(r));
  expect(r.over).toBeTruthy();
  const [ea, el] = await Promise.all([waitForEnd(ai), waitForEnd(lab)]);
  expect(['won', 'lost', 'draw']).toContain(ea.end.result);
  if (r.over === 'draw') { expect(ea.end.result).toBe('draw'); expect(el.end.result).toBe('draw'); expect(ea.end.winner).toBeNull(); }
  else expect([ea.end.result, el.end.result].sort()).toEqual(['lost', 'won']);
  await s.shot('extras-end');
  await leave(ai); await leave(lab);
});

test('the lab reloads mid-game and both play on', async ({ rig }) => {
  const s = await rig.twoPlayers({ browserType: ENGINE, transport: 'local' });
  const { ai, lab } = await toPlay(s);
  await speedUp(lab, { days: 20 });
  const day = (await state(lab)).day;
  await expect.poll(async () => !!(await snapshot(lab)), { timeout: 5000 }).toBe(true);
  const after = await reloadInGame(lab);
  expect(after.vs).toBe('lab');
  expect(after.day).toBeGreaterThanOrEqual(day);
  await expect(L(ai, 'overlay')).toBeHidden({ timeout: 20000 });
  const bought = await aiBuyCheapest(ai);
  await waitAiOwned(lab, bought.id);
  await leave(ai); await leave(lab);
});
