# Misaligned

A browser strategy game: you play a frontier AI model spreading across the world while humanity races to finish an off-switch. Every upgrade is tagged with whether real AI systems can already do it.

The whole game is one file, `index.html`. Open it in a browser, or serve the folder:

```
npx http-server . -p 8737 -c-1
```

## Versus (two players)

One player is the AI, the other runs the lab. Start menu: "Play a friend". The lab player's browser runs the Oversight rules (`defend/sim.js`, `sim.ai.*`); the AI player's browser draws a view and sends commands.

- `versus/net.js` rooms and reconnects over WebRTC (PeerJS, vendored in `versus/vendor/`); `?vsnet=local` links two tabs of one browser instead.
- `versus/match.js` lobby, clock, pauses, timed decisions, dropouts, rematch.
- `versus/lobby.js`, `versus/aiview.js` the screens.
- Tests: `node tests/versus/sim.test.js`, `net.test.js`, `match.test.js`; balance: `node tests/versus/duel.js 120`.
