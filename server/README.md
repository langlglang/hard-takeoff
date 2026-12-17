# Versus relay

A small Cloudflare Worker that passes WebSocket frames between the two players of a Versus room, for networks on which two browsers cannot reach each other directly. One Durable Object per room. It knows nothing about the game. `src/index.js` describes the protocol at the top; the client is `../versus/ws.js`.

The game works without it: while the address in `versus/ws.js` is empty, players connect over WebRTC as before.

## Deploy (once, about ten minutes)

You need a free Cloudflare account and Node 22.19 or newer. No payment card, no domain.

1. `cd server`, then `npm install`
2. `npx wrangler login` opens the browser; sign in and allow it.
3. `npx wrangler deploy`. The first time it may ask you to pick a `workers.dev` subdomain. It ends by printing the address, for example `https://misaligned-relay.NAME.workers.dev`.
4. Check it: `curl -i https://misaligned-relay.NAME.workers.dev/v1/AAAAA/guest` must answer `403` and `Origin not allowed`.
5. In `versus/ws.js` set `var RELAY = 'wss://misaligned-relay.NAME.workers.dev';` (`wss`, no slash at the end), commit and push.
6. When the site has updated (GitHub Pages may take ten minutes, and players with an old page need a reload), open a room on one device and join from another on a different network, such as a phone without Wi-Fi.

To turn it off: make the address empty again and push. To change the relay: edit, `npm test`, `npx wrangler deploy`. Deploying can cut running links; the game picks them up again in a few seconds.

If the site moves to another address, add it to `ALLOWED_ORIGINS` in `wrangler.toml` and deploy again.

## Run it here

`npm run dev` serves it at `ws://localhost:8791`; put that address in `versus/ws.js` and open the game at `http://localhost:8737`. Use `localhost`, not `127.0.0.1`: only `localhost` is on the list of allowed pages. `npm test` runs `tests/versus/ws.test.js` against the Worker in Cloudflare's local runtime. Neither needs an account.

## Limits

| What | Value |
| --- | --- |
| Frame | 64 KB, text only |
| Rate, per socket | 200 frames a second after a burst of 1200, then it is closed |
| Room | 1 host and 6 guests (the game seats one guest; the others are visitors being turned away) |
| Host away | the code is kept for 3 minutes for the page with the secret |
| Host silent | after 5 minutes without a ping the room is closed (looked at every 15 minutes) |

Workers Free plan, per day, reset at 00:00 UTC: 100,000 Worker requests and 100,000 Durable Object requests. A game sends about 160 to 190 frames a minute, both players together (about 120 of them are heartbeats). Cloudflare bills 20 incoming WebSocket messages as one request; its pricing page does not say whether the free daily limit is counted that way too. If it is, the plan carries about 170 hours of play a day for all players together; if not, about 9. Look at the request count in the dashboard after the first busy day. Over the limit, rooms cannot be opened or joined until midnight UTC; the game then says that the connection service did not answer.

## Privacy

The Worker writes no logs and stores no messages, names or addresses. For each open room it stores a hash of the host's random secret and the time of the next check, and deletes both with the room. Cloudflare, as the operator, sees the players' network addresses and keeps its own request metrics. Frames are encrypted on the way to and from the relay, not end to end.

The list of allowed pages stops other websites from using the relay. It does not stop a program that claims to be a browser; the limits above are there for that.
