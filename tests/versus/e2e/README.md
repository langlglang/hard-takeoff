# Versus: real-browser tests

Two real browser players against the game served from the repo root. Nothing in the game is patched; the rig only clicks, reads the page, and (in `speedUp`) calls `window.HTDefend.sim.step()` from the test side.

## Set up (once)

```
cd tests/versus/e2e
npm install
npx playwright install chromium firefox webkit
```

If a folder `.browsers/` exists here, the rig uses the engines in it instead of Playwright's default place (it sets `PLAYWRIGHT_BROWSERS_PATH` itself). That is needed on a Windows machine where Chromium will not start from `%LOCALAPPDATA%\ms-playwright` ("side-by-side configuration is incorrect"): install as above, then copy the engine folders from `%LOCALAPPDATA%\ms-playwright` into `.browsers/`.

The rig uses `http://localhost:8737` if the game is already served there (`npx http-server . -p 8737 -c-1` from the repo root). Otherwise it serves the repo root itself on a free port. `VS_BASE_URL=http://host:port` points it somewhere else.

## Run

```
npx playwright test                              # all specs
npx playwright test specs/smoke.spec.js          # one spec
npx playwright test -g "local transport"         # one test by name
npx playwright test --headed                     # watch it (two tabs for 'local', two windows for 'peer')
npx playwright test --headed --debug             # step through with the inspector
```

Environment: `VS_ENGINES=chromium,firefox` limits the engines of the smoke spec (an engine that is not installed is skipped), `VS_ENGINE=firefox` picks the engine of `rig-extras.spec.js`, `VS_CHANNEL=chromium|chrome|msedge` picks a Chromium channel, `VS_BASE_URL` the server.

Screenshots of both players on a failure, and any you take with `session.shot(name)` or `shot(page, name)`, go to `out/`. A test fails if either page logs a console error or throws, even when every step passed.

## Write a spec

```js
const { test, expect, createRoom, joinRoom, setRole, ready, waitForPlay, speedUp, icePath } = require('../lib');

test('firefox phone, TURN only', async ({ rig }) => {
  const s = await rig.twoPlayers({ browserType: 'firefox', transport: 'peer', relayOnly: true, device: 'Pixel 7', orientation: 'landscape' });
  const code = await createRoom(s.a, { name: 'Ada' });
  await joinRoom(s.b, code, { name: 'Bob' });
  await setRole(s.a, 'ai');
  await ready(s.a); await ready(s.b);
  await waitForPlay(s.a); await waitForPlay(s.b);
  expect((await icePath(s.a)).kind).toBe('relayed');
  await speedUp(s.b, { days: 60 });                // s.b runs the lab
});
```

- `transport: 'local'` is one browser context with two pages (`?vsnet=local`, BroadcastChannel). `transport: 'peer'` is two separate contexts over the public PeerJS broker and WebRTC, so it needs the internet.
- Every selector is in `sel.js` (id first, visible text as the fallback). If the game renames an id, fix it there.
- The helper signatures are documented above each function in `lib.js`: `twoPlayers`, `createRoom`, `joinRoom` (by code, or `viaLink` through the "Join room CODE?" card), `setRole`, `askSwap`/`answerSwap`, `setSettings`, `aiSetup`, `ready`, `waitForPlay`, `state`, `roleOf`, `sides`, `aiBuyCheapest`, `waitAiOwned`, `labBuyCheapest`, `labDecide`, `speedUp`, `waitForEnd`, `snapshot`, `reloadInGame`, `leave`, `icePath`, `iceProbe`, `phone`, `shot`, `engineInstalled`.
- `relayOnly: true` forces TURN. Call `iceProbe(page)` first: if `turnOk` is false the network gets no relay candidate and no relay-only link can be made.
- A game that runs out of time is a draw: `speedUp(...).over === 'draw'`, `state(page).end.result === 'draw'`.
