'use strict';
/* Proves the rig: create -> join -> ready -> both in play -> an AI buy arrives on the lab side -> leave.
 * Once over the same-browser transport, once over the real PeerJS broker with two separate browser contexts. */
const { test, expect, createRoom, joinRoom, waitLinked, setRole, aiSetup, ready, waitForPlay, state, sides,
  aiBuyCheapest, waitAiOwned, aiOwned, leave, icePath, engineInstalled, L } = require('../lib');

async function smoke(rig, opts) {
  const s = await rig.twoPlayers(opts);
  const { a, b } = s;

  const code = await createRoom(a, { name: 'Ada' });
  expect(code).toMatch(/^[A-Z]{5}$/);
  await joinRoom(b, code, { name: 'Bob' });
  await waitLinked(a);

  expect(await setRole(a, 'ai')).toBe('ai');
  await aiSetup(a, { name: 'Rig-1', origin: 'sv' });
  await expect(L(b, 'lobbyTheirName')).toHaveText('Ada');
  await expect(L(a, 'lobbyTheirName')).toHaveText('Bob');

  await ready(a); await ready(b);
  const [sa, sb] = await Promise.all([waitForPlay(a), waitForPlay(b)]);
  expect(sa.vs).toBe('ai'); expect(sb.vs).toBe('lab');
  expect(sa.inGame && sb.inGame).toBe(true);
  expect(sa.body).toContain('vsai'); expect(sb.body).toContain('def');
  const { ai, lab } = await sides(a, b);
  expect(ai).toBe(a); expect(lab).toBe(b);

  const bought = await aiBuyCheapest(ai);
  expect(bought, 'the AI had something to buy').not.toBeNull();
  await waitAiOwned(lab, bought.id);
  expect(await aiOwned(lab)).toContain(bought.id);

  const path = await icePath(a, { timeout: opts.transport === 'peer' ? 10000 : 500 });
  test.info().annotations.push({ type: 'link', description: opts.transport + ': ' + JSON.stringify(path) });
  console.log('  room ' + code + ', AI bought ' + bought.id + ' (' + bought.cost + '), link: ' + JSON.stringify(path));
  if (opts.transport === 'peer') expect(['direct', 'relayed', 'none']).toContain(path.kind); else expect(path.kind).toBe('none');   // 'none' on peer: it went through the relay in versus/ws.js

  await leave(a);
  expect((await state(a)).active).toBe(false);
  // the player left behind is told, and can go on against the bot or end the match
  await expect(L(b, 'overlay')).toBeVisible({ timeout: 15000 });
  await leave(b);
  expect((await state(b)).active).toBe(false);
}

/* VS_ENGINES=chromium,firefox limits the engines (default: all three; one that is not installed is skipped and says so) */
const ENGINES = (process.env.VS_ENGINES || 'chromium,firefox,webkit').split(',').map(s => s.trim()).filter(Boolean);
for (const engine of ENGINES) {
  test('smoke: ' + engine + ', local transport (two pages, one context)', async ({ rig }) => {
    test.skip(!engineInstalled(engine), engine + ' is not installed (npx playwright install ' + engine + ')');
    await smoke(rig, { browserType: engine, transport: 'local' });
  });
  test('smoke: ' + engine + ', PeerJS broker (two separate contexts)', async ({ rig }) => {
    test.skip(!engineInstalled(engine), engine + ' is not installed (npx playwright install ' + engine + ')');
    await smoke(rig, { browserType: engine, transport: 'peer' });
  });
}
