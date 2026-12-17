/* Misaligned, Versus mode: WebSocket relay.
 *
 * One Durable Object per room code. It passes text frames between the room's host and its guests and never looks
 * inside them. Nothing is logged. The only things stored are a hash of the host's secret and an alarm time, and
 * both are deleted with the room. The client is versus/ws.js.
 *
 * Connect   GET /v1/<CODE>/host    Sec-WebSocket-Protocol: vsrelay1, s.<secret>
 *           GET /v1/<CODE>/guest   Sec-WebSocket-Protocol: vsrelay1
 *           The secret is 16 to 64 letters and digits, made up by the host's page. The first host to name a free code owns it.
 *           It travels as a subprotocol because addresses end up in logs and browsers cannot set other headers.
 * Frames    relay to both   "!ok"            registered (host), or let in (guest)
 *           relay to host   "+<id>"          a guest came       "-<id>" a guest went
 *           host <-> relay  "=<id> <text>"   a frame from or to that guest
 *           host to relay   "-<id>"          close that guest
 *           guest <-> relay "<text>"         the frame itself
 *           any client      "p", answered "q" without waking the object
 * Closing   by the relay: 4001 replaced (same secret registered again), 4008 too many frames, 4009 frame too large or not text,
 *           4010 closed by the host, 4404 no such room, 4409 code taken (wrong secret), 4410 the host is gone, 4429 too many guests.
 *           by the host: 4000 gives the room up at once. Any other end of the host's socket keeps the code for GRACE.
 */
import { DurableObject } from 'cloudflare:workers';

const PROTO = 'vsrelay1';
const PATH = /^\/v1\/([ABCDEFGHJKMNPQRSTUVWXYZ]{5})\/(host|guest)$/;   // the alphabet of VSNet.makeCode()
const FRAME = 65536;                // bytes in one frame from a client
const RATE = 200, BURST = 1200;     // frames a second and at once, per socket (the same numbers as versus/net.js)
const GUESTS = 6;                   // versus/net.js: one linked, up to four saying hello, one being turned away

const enc = new TextEncoder();
const isOpen = ws => ws.readyState === 1;

function allowed(origin, list) {
  if (!origin) return false;
  return String(list || '').split(',').some(x => {
    x = x.trim();
    if (!x.endsWith(':*')) return x !== '' && x === origin;
    const base = x.slice(0, -2);
    return origin === base || (origin.startsWith(base + ':') && /^\d{1,5}$/.test(origin.slice(base.length + 1)));
  });
}

export default {
  async fetch(req, env) {
    const m = PATH.exec(new URL(req.url).pathname);
    if (!m) return new Response('Not found\n', { status: 404 });
    if (!allowed(req.headers.get('Origin'), env.ALLOWED_ORIGINS)) return new Response('Origin not allowed\n', { status: 403 });
    if ((req.headers.get('Upgrade') || '').toLowerCase() !== 'websocket') return new Response('WebSocket only\n', { status: 426 });
    const protos = (req.headers.get('Sec-WebSocket-Protocol') || '').split(',').map(s => s.trim());
    if (!protos.includes(PROTO)) return new Response('Unknown protocol\n', { status: 400 });
    if (m[2] === 'host' && !protos.some(p => /^s\.[A-Za-z0-9]{16,64}$/.test(p))) return new Response('Secret missing\n', { status: 400 });
    return env.ROOMS.get(env.ROOMS.idFromName(m[1])).fetch(req);
  }
};

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const sec = (v, d) => (Number(v) > 0 ? Number(v) : d) * 1000;
    this.grace = sec(env.GRACE_SECONDS, 180);     // a code is kept this long for a host that is away (a page reload)
    this.check = sec(env.CHECK_SECONDS, 900);     // how often a room looks whether its host is still there
    this.silent = sec(env.SILENT_SECONDS, 300);   // a host that sent no "p" for this long is gone (hidden tabs send one a minute)
    this.buckets = new WeakMap();                 // lost in hibernation, which only happens when nothing is being sent
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('p', 'q'));
  }

  async fetch(req) {
    const protos = req.headers.get('Sec-WebSocket-Protocol').split(',').map(s => s.trim());
    const isHost = new URL(req.url).pathname.endsWith('/host');
    let hash = '';
    if (isHost) {
      const d = await crypto.subtle.digest('SHA-256', enc.encode(protos.find(p => p.startsWith('s.'))));
      hash = [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
    }
    // no await from here on: two hosts cannot both find the code free
    const pair = new WebSocketPair(), ws = pair[1];
    const res = new Response(null, { status: 101, webSocket: pair[0], headers: { 'Sec-WebSocket-Protocol': PROTO } });
    // a browser is not told the status of a refused upgrade, so a refusal is a socket that opens and closes with a code
    // (plain accept: a hibernatable socket closed this early reaches some clients only after seconds)
    const refuse = (code, why) => { ws.accept(); ws.close(code, why); return res; };
    const owner = this.ctx.storage.kv.get('owner');

    if (isHost) {
      if (owner !== undefined && owner !== hash) return refuse(4409, 'taken');
      if (owner === undefined) { this.ctx.storage.kv.put('owner', hash); this.ctx.storage.setAlarm(Date.now() + this.check); }
      for (const old of this.open('host')) this.end(old, 4001, 'replaced');
      this.closeGuests(4410, 'the host is gone');           // they were linked to the page that this one replaces
      this.ctx.acceptWebSocket(ws, ['host']);
      ws.serializeAttachment({ host: true, at: Date.now() });
      ws.send('!ok');
      return res;
    }
    const host = this.open('host')[0];
    if (owner === undefined || !host) return refuse(4404, 'no such room');
    if (this.open('guest').length >= GUESTS) return refuse(4429, 'too many guests');
    const id = crypto.randomUUID().slice(0, 8);
    this.ctx.acceptWebSocket(ws, ['guest', 'g' + id]);
    ws.serializeAttachment({ id });
    host.send('+' + id);
    ws.send('!ok');
    return res;
  }

  webSocketMessage(ws, msg) {
    const a = ws.deserializeAttachment();
    if (!a || a.gone || !isOpen(ws)) return;
    if (!this.take(ws)) return this.drop(ws, a, 4008, 'too many frames');
    if (typeof msg !== 'string' || msg.length > FRAME || (msg.length * 3 > FRAME && enc.encode(msg).length > FRAME)) return this.drop(ws, a, 4009, 'frame too large');
    if (!a.host) {
      const host = this.open('host')[0];
      if (host) host.send('=' + a.id + ' ' + msg);
      return;
    }
    const guest = this.open('g' + msg.slice(1, 9))[0];      // it may have left a moment ago
    if (!guest) return;
    if (msg[0] === '=' && msg[9] === ' ') guest.send(msg.slice(10));
    else if (msg[0] === '-' && msg.length === 9) this.end(guest, 4010, 'closed by the host');
  }

  webSocketClose(ws, code) {
    const a = ws.deserializeAttachment();
    try { ws.close(); } catch (e) {}
    if (a && !a.gone) this.left(ws, a, code);
  }
  webSocketError(ws) { this.webSocketClose(ws, 1006); }

  alarm() {
    const host = this.open('host')[0];
    if (host) {
      const t = this.ctx.getWebSocketAutoResponseTimestamp(host);
      if (Date.now() - (t ? t.getTime() : host.deserializeAttachment().at) < this.silent) return this.ctx.storage.setAlarm(Date.now() + this.check);
      this.end(host, 4410, 'silent');
    }
    return this.free();
  }

  /* open sockets with a tag; one that is closing may still be listed by the runtime */
  open(tag) { return this.ctx.getWebSockets(tag).filter(w => isOpen(w) && !(w.deserializeAttachment() || {}).gone); }

  /* close a socket whose end needs no further handling */
  end(ws, code, why) {
    ws.serializeAttachment({ ...ws.deserializeAttachment(), gone: true });
    try { ws.close(code, why); } catch (e) {}
  }
  drop(ws, a, code, why) { this.end(ws, code, why); this.left(ws, a, code); }
  closeGuests(code, why) { for (const g of this.open('guest')) this.end(g, code, why); }

  left(ws, a, code) {
    if (!a.host) { for (const h of this.open('host')) h.send('-' + a.id); return; }
    this.closeGuests(4410, 'the host is gone');
    if (code === 4000) return this.free();
    this.ctx.storage.setAlarm(Date.now() + this.grace);
  }
  async free() {
    this.closeGuests(4404, 'no such room');
    this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  take(ws) {
    const now = Date.now(), b = this.buckets.get(ws) || { n: BURST, at: now };
    b.n = Math.min(BURST, b.n + (now - b.at) * RATE / 1000); b.at = now;
    this.buckets.set(ws, b);
    if (b.n < 1) return false;
    b.n--; return true;
  }
}
