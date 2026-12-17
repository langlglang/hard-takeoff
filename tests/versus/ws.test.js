// node tests/versus/ws.test.js
// Tests versus/ws.js (VSWs) and the relay (server/src/index.js) together: real VSNet sessions over the real Worker, running in
// Cloudflare's local runtime with server/wrangler.toml (wrangler's test harness, "npm install" in server/ once). Nothing leaves this machine.
// Without that install the test says so and is skipped. Real time, about a minute. Exit code 1 on any failure.
'use strict';
const path = require('path'), fs = require('fs');
const ROOT = path.join(__dirname, '..', '..'), SERVER = path.join(ROOT, 'server');
const VSNet = require(path.join(ROOT, 'versus', 'net.js')), VSWs = require(path.join(ROOT, 'versus', 'ws.js'));

const ORIGIN = 'http://localhost:5000';
let BASE = '', relay = null;                          // set when the relay is up
let passed = 0, failed = 0;
function ok(c, name) { if (c) passed++; else { failed++; console.log('  FAIL ' + name); } }
function eq(a, b, name) { const A = JSON.stringify(a), B = JSON.stringify(b); ok(A === B, name + (A === B ? '' : '  got ' + String(A).slice(0, 300) + ' want ' + String(B).slice(0, 300))); }
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms) { const end = Date.now() + (ms || 5000); while (Date.now() < end) { if (fn()) return true; await wait(10); } return !!fn(); }
function makeStore(from) { const m = Object.assign({}, from && from.m); return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }, m }; }
const sock = (u, p, origin) => new WebSocket(u, { protocols: p, headers: origin === null ? {} : { origin: origin || ORIGIN } });   // node's WebSocket takes headers

// a session as a page has it. vanish() is what a reload does to a page: its sockets go, no goodbye, and it does nothing more
function session(code, create, o) {
  o = o || {};
  const store = o.store || makeStore(), mine = [], live = { on: true }, gate = f => () => { if (live.on) f(); };
  const timers = { setTimeout: (f, ms) => setTimeout(gate(f), ms), clearTimeout, setInterval: (f, ms) => setInterval(gate(f), ms), clearInterval };
  const tr = VSWs.make(o.url || BASE, { storage: store, timers, socket(u, p) { const w = sock(u, p); mine.push(w); return w; } });
  const s = VSNet.open({ code, create, transport: tr, storage: store, timers, back: o.back });
  s.store = store; s.log = []; s.msgs = []; s.pay = {}; s.sockets = mine;
  for (const e of ['open', 'peer', 'drop', 'back', 'close', 'error']) s.on(e, p => { s.pay[e] = p; s.log.push(e + (e === 'close' ? ':' + p.reason : e === 'error' ? ':' + p.code : '')); });
  s.on('msg', m => s.msgs.push(m));
  s.vanish = () => { live.on = false; for (const w of mine) { w.onclose = w.onmessage = null; try { w.close(); } catch (e) {} } };
  return s;
}
async function linked(code) {
  const a = session(code, true); await until(() => a.state === 'waiting');
  const b = session(code, false); await until(() => a.state === 'linked' && b.state === 'linked');
  return { a, b };
}
// a bare socket that speaks the relay's protocol by hand
function raw(p, protos, origin) {
  const w = sock(BASE + p, protos || ['vsrelay1'], origin), r = { w, got: [], code: 0, opened: false, q: 0 };
  // the first 'p' is for node: its WebSocket reports a close about 10 s late while it has sent nothing itself (the close frame is on the wire at once)
  w.onopen = () => { r.opened = true; w.send('p'); }; w.onmessage = e => { if (e.data === 'q') r.q++; else r.got.push(e.data); }; w.onerror = () => {}; w.onclose = e => { r.code = e.code; };
  return r;
}
const SEC = 's.' + 'a1'.repeat(16), SEC2 = 's.' + 'b2'.repeat(16);
const rawHost = (code, sec) => raw('/v1/' + code + '/host', ['vsrelay1', sec || SEC]), rawGuest = code => raw('/v1/' + code + '/guest');

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('link, order, 50 KB messages', async () => {
  const { a, b } = await linked('AAAAA');
  eq(a.log, ['open', 'peer'], 'creator events'); eq(b.log, ['peer'], 'joiner events');
  const big = { text: 'é😀"\\'.repeat(8000), tail: [1, 2, 3] };
  ok(JSON.stringify(big).length > 50000, 'the big message is over 50 KB');
  for (let i = 0; i < 100; i++) { a.send('n', i); b.send('m', { i }); }
  ok(a.send('big', big) && b.send('big', big), 'big messages are accepted');
  for (let i = 100; i < 200; i++) { a.send('n', i); b.send('m', { i }); }
  ok(await until(() => a.msgs.length === 201 && b.msgs.length === 201), 'all messages arrive');
  ok(b.msgs[100] && b.msgs[100].type === 'big' && JSON.stringify(b.msgs[100].data) === JSON.stringify(big), 'big message intact and in its place');
  ok(a.msgs[100] && JSON.stringify(a.msgs[100].data) === JSON.stringify(big), 'the other way too');
  ok(b.msgs.filter(m => m.type === 'n').every((m, i) => m.data === i) && a.msgs.filter(m => m.type === 'm').every((m, i) => m.data.i === i), 'in order both ways');
  await wait(8000); eq([a.log, b.log], [['open', 'peer'], ['peer']], 'heartbeats keep an idle link up');
  a.close(); ok(await until(() => b.state === 'closed', 2000), 'goodbye arrives'); eq(b.log.slice(-1), ['close:left'], 'as left');
  await wait(500); eq(Object.keys(a.store.m), [], 'nothing is left in the creator\'s storage');
  const c = session('AAAAA', true); ok(await until(() => c.state === 'waiting'), 'the code is free again at once'); c.close();
});

test('third visitor gets full and disturbs nobody', async () => {
  const { a, b } = await linked('BBBBB'), more = [0, 1, 2].map(() => session('BBBBB', false));
  ok(await until(() => more.every(c => c.state === 'closed')), 'the others are turned away');
  for (const c of more) eq(c.log, ['error:full', 'close:error'], 'with full');
  a.send('x', 1); b.send('x', 2); ok(await until(() => a.msgs.length && b.msgs.length), 'the two still talk');
  eq([a.log, b.log], [['open', 'peer'], ['peer']], 'and noticed nothing'); a.close();
});

test('host reload', async () => {
  const { a, b } = await linked('CCCCC');
  a.vanish(); ok(await until(() => b.state === 'dropped', 3000), 'the guest hears of it at once');
  const thief = session('CCCCC', true); await until(() => thief.state === 'closed');
  eq(thief.log, ['error:taken', 'close:error'], 'nobody else can claim the code meanwhile');
  const a2 = session('CCCCC', true, { store: makeStore(a.store), back: 60000 });
  ok(await until(() => a2.state === 'linked' && b.state === 'linked', 8000), 'linked again');
  eq(a2.log, ['open', 'peer'], 'new page: open, peer'); eq(a2.pay.peer, { resumed: true }, 'the same guest');
  eq(b.log, ['peer', 'drop', 'back'], 'guest: drop, back'); eq(b.pay.back, { fresh: true }, 'the guest knows the page is new');
  a2.send('x', 1); b.send('x', 2); ok(await until(() => a2.msgs.length && b.msgs.length), 'messages flow');
  // the new page is there before the relay has noticed that the old one is gone
  const a3 = session('CCCCC', true, { store: makeStore(a2.store), back: 60000 });
  ok(await until(() => a3.state === 'linked' && b.state === 'linked', 8000), 'a page with the same secret takes the room over');
  await wait(4000); ok(a3.state === 'linked' && a2.state === 'dropped', 'and the old one does not fight for it');
  a2.close('replaced'); a3.send('x', 3); ok(await until(() => b.msgs.length === 2), 'its leaving does not end the room'); a3.close();
});

test('guest reload', async () => {
  const { a, b } = await linked('DDDDD');
  b.vanish(); ok(await until(() => a.state === 'dropped', 3000), 'the host hears of it at once');
  const c = session('DDDDD', false); await until(() => c.state === 'closed'); eq(c.log, ['error:full', 'close:error'], 'the seat is kept');
  const b2 = session('DDDDD', false, { store: makeStore(b.store), back: 60000 });
  ok(await until(() => a.state === 'linked' && b2.state === 'linked', 8000), 'linked again');
  eq(a.log, ['open', 'peer', 'drop', 'back'], 'host: drop, back'); eq(a.pay.back, { fresh: true }, 'the host knows the page is new'); eq(b2.pay.peer, { resumed: true }, 'resumed');
  a.send('x', 1); b2.send('x', 2); ok(await until(() => a.msgs.length && b2.msgs.length), 'messages flow'); a.close();
});

test('a lost socket repairs itself on either side', async () => {
  const { a, b } = await linked('EEEEE');
  const backs = () => b.log.filter(x => x === 'back').length, last = s => s.sockets[s.sockets.length - 1];
  last(b).close(); ok(await until(() => a.state === 'linked' && b.state === 'linked' && backs() === 1, 8000), 'guest redials');
  await wait(2100);
  last(a).close(); await until(() => a.state === 'dropped'); a.send('q', 2);
  ok(await until(() => a.state === 'linked' && b.state === 'linked' && backs() === 2, 10000), 'host registers again by itself, guest redials');
  eq(a.log.filter(x => x === 'open').length, 1, 'one open event'); eq(b.pay.back, { fresh: false }, 'same page as before');
  ok(await until(() => b.msgs.some(m => m.data === 2)), 'a message queued while dropped arrives'); a.close();
});

test('unknown room, wrong secret, relay not there', async () => {
  const j = session('FFFFF', false); await until(() => j.state === 'closed'); eq(j.log, ['error:noroom', 'close:error'], 'unknown room');
  const r = rawGuest('FFFFF'); await until(() => r.code); eq([r.code, r.got], [4404, []], 'unknown room on the wire');
  const a = session('FFFFF', true); await until(() => a.state === 'waiting');
  const t = session('FFFFF', true); await until(() => t.state === 'closed'); eq(t.log, ['error:taken', 'close:error'], 'wrong secret: taken');
  const w = rawHost('FFFFF'); await until(() => w.code); eq([w.code, w.got], [4409, []], 'wrong secret on the wire');
  eq(a.state, 'waiting', 'the room is not disturbed'); a.close();
  for (const create of [true, false]) { const d = session('GGGGG', create, { url: 'ws://127.0.0.1:8799' }); await until(() => d.state === 'closed', 12000); eq(d.log, ['error:broker', 'close:error'], 'no relay: broker'); }
  for (const create of [true, false]) { const u = session('GGGGG', create, { url: 'nonsense://' }); await until(() => u.state === 'closed'); eq(u.log, ['error:unsupported', 'close:error'], 'bad address: unsupported'); }
});

test('size cap and binary frames', async () => {
  const h = rawHost('HHHHH'); await until(() => h.got.length); eq(h.got, ['!ok'], 'registered');
  const g = rawGuest('HHHHH'); await until(() => g.got.length && h.got.length > 1); eq(g.got, ['!ok'], 'let in');
  const id = h.got[1].slice(1); ok(/^\+[0-9a-f]{8}$/.test(h.got[1]), 'the host hears of the visitor');
  g.w.send('x'.repeat(65536)); ok(await until(() => h.got.length === 3), '64 KB passes'); eq(h.got[2].length, 65536 + 10, 'whole');
  g.w.send('é'.repeat(40000)); ok(await until(() => g.code), 'over 64 KB in bytes, under it in characters: closed'); eq(g.code, 4009, 'with 4009');
  ok(await until(() => h.got.length === 4), 'the host is told'); eq(h.got[3], '-' + id, 'that this visitor went, and gets no part of the frame');
  const b = rawGuest('HHHHH'); await until(() => b.got.length); b.w.send(new Uint8Array(10)); await until(() => b.code); eq(b.code, 4009, 'binary: closed');
  h.w.send('=' + id + ' ' + 'x'.repeat(70000)); await until(() => h.code); eq(h.code, 4009, 'the host has the same cap');
});

test('rate limit', async () => {
  const h = rawHost('JJJJJ'); await until(() => h.got.length); const n = () => h.got.filter(x => x[0] === '=').length;
  const calm = rawGuest('JJJJJ'); await until(() => calm.got.length); const g = rawGuest('JJJJJ'); await until(() => g.got.length);
  for (let i = 0; i < 1000; i++) g.w.send('b' + i);
  ok(await until(() => n() === 1000), 'a burst of 1000 passes'); eq(g.code, 0, 'still open');
  for (let i = 0; i < 4000; i++) g.w.send('f');
  ok(await until(() => g.code), 'a flood is cut off'); eq(g.code, 4008, 'with 4008'); ok(n() < 3000, 'most of it is not delivered (' + (n() - 1000) + ' passed)');
  calm.w.send('still here'); ok(await until(() => h.got.some(x => x.endsWith(' still here'))), 'the other visitor is not affected');
  h.w.close(4000); ok(await until(() => calm.code), 'and is closed with the room'); ok(calm.code === 4410 || calm.code === 4404, 'the host is gone (either code: both mean noroom to the page), got ' + calm.code);
});

test('visitors: at most 6, no crosstalk, the host can close one', async () => {
  const h = rawHost('KKKKK'); await until(() => h.got.length); const gs = [];
  for (let i = 0; i < 6; i++) { const g = rawGuest('KKKKK'); gs.push(g); await until(() => g.got.length && h.got.length === i + 2); }
  const x = rawGuest('KKKKK'); await until(() => x.code); eq(x.code, 4429, 'the seventh is refused');
  const ids = h.got.slice(1).map(s => s.slice(1)); h.w.send('=' + ids[2] + ' only you'); h.w.send('-' + ids[4]); h.w.send('=nobody00 hi'); h.w.send('junk');
  await until(() => gs[4].code && gs[2].got.length > 1); await wait(100);
  eq(gs[4].code, 4010, 'closed by the host'); eq(gs.map(g => g.got.length), [1, 1, 2, 1, 1, 1], 'only the addressed visitor gets the frame'); eq(h.code, 0, 'frames to nobody are ignored');
  const y = rawGuest('KKKKK'); ok(await until(() => y.got.length), 'the place is free again');
  h.w.send('p'); ok(await until(() => h.q === 2), 'ping is answered'); ok(!h.got.some(x => x.endsWith(' p')), 'and not passed on'); h.w.close(4000);
});

test('rooms expire', async () => {                     // this relay runs with a grace of 3 s, a check every 2 s, silence of 5 s
  const h = rawHost('MMMMM'); await until(() => h.got.length); h.w.close();
  await wait(1000); let o = rawHost('MMMMM', SEC2); await until(() => o.code); eq(o.code, 4409, 'the code is kept for a host that is away');
  await wait(4000); o = rawHost('MMMMM', SEC2); await until(() => o.got.length || o.code); eq(o.got, ['!ok'], 'and free after the grace');
  const g = rawGuest('MMMMM'); await until(() => g.got.length);
  ok(await until(() => o.code, 10000), 'a host that is silent is closed'); eq(o.code, 4410, 'with 4410'); await until(() => g.code); eq(g.code, 4404, 'its visitor too');
  const p = rawHost('NNNNN'); await until(() => p.got.length); const iv = setInterval(() => p.w.send('p'), 1000); await wait(9000); clearInterval(iv); eq(p.code, 0, 'a host that pings stays'); p.w.close(4000);
});

test('hibernation, and what is stored', async () => {
  const { a, b } = await linked('QQQQQ'), worker = relay.getWorker();
  for (let i = 0; i < 3; i++) { await worker.evictDurableObject('Room', { name: 'QQQQQ', webSockets: 'hibernate' }); a.send('n', i); b.send('n', i); await until(() => a.msgs.length > i && b.msgs.length > i); }
  eq([a.msgs.map(m => m.data), b.msgs.map(m => m.data)], [[0, 1, 2], [0, 1, 2]], 'frames get through an object that was asleep'); eq([a.log, b.log], [['open', 'peer'], ['peer']], 'and nobody noticed');
  const c = session('QQQQQ', false); await until(() => c.state === 'closed'); eq(c.log, ['error:full', 'close:error'], 'a visitor after waking');
  const db = await worker.getDurableObjectStorage('Room', { name: 'QQQQQ' }), tables = async () => (await db.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE '\\_%' ESCAPE '\\'")).map(x => x.name);
  eq(await tables(), [], 'no tables of its own (the runtime has some, with a leading _)');
  a.close(); await wait(1000); eq(relay.getLogs().filter(l => !/^NOSENTRY /.test(l.message) && (l.level !== 'error' || !/WebSocket/.test(l.message))), [], 'the Worker logs nothing');
});

test('origin, path, protocol', async () => {
  const no = async (r, name) => { await until(() => r.code); ok(!r.opened && r.code === 1006, name); };
  const host = origin => raw('/v1/PPPPP/host', ['vsrelay1', SEC], origin);
  await no(host('https://evil.example'), 'another site is refused');
  await no(host('http://localhost:80.evil.example'), 'a lookalike of localhost is refused');
  await no(host('https://misaligned.online.evil.example'), 'a lookalike of the site is refused');
  await no(raw('/v1/PPPPP/host', ['vsrelay1']), 'a host without a secret is refused');
  await no(raw('/v1/PPPPP/host', ['vsrelay1', 's.short']), 'a short secret is refused');
  await no(raw('/v1/ppppp/guest'), 'a code of another shape is refused'); await no(raw('/'), 'another path is refused');
  const st = async (p, h) => (await fetch(BASE.replace('ws', 'http') + p, { headers: h || {} })).status;
  eq([await st('/'), await st('/v1/PPPPP/host'), await st('/v1/PPPPP/host', { origin: ORIGIN })], [404, 403, 426], 'plain requests: not found, no origin, not a WebSocket');
  const g = host('https://misaligned.online'); ok(await until(() => g.got.length), 'the site itself is let in'); g.w.close(4000);
});

test('pick', async () => {
  const was = VSWs.URL; eq(was, fs.readFileSync(path.join(ROOT, 'versus', 'ws.js'), 'utf8').match(/var RELAY = '(.*?)'/)[1], 'URL comes from one line');
  VSWs.URL = ''; eq(VSWs.pick(), 'peer', 'no URL: PeerJS as before');
  VSWs.URL = BASE; const a = VSWs.pick(), b = VSWs.pick(); ok(a !== b && typeof a.dial === 'function', 'URL: a new relay transport each time'); VSWs.URL = was;
});

(async () => {
  const lib = path.join(SERVER, 'node_modules', 'wrangler');
  if (!fs.existsSync(lib)) { console.log('SKIPPED: the local Workers runtime is not installed (cd server, npm install)\n\nws.test.js: 0 passed, 0 failed'); process.exit(0); }
  process.env.WRANGLER_SEND_METRICS = 'false'; process.chdir(SERVER);   // .wrangler/ goes there
  relay = require(lib).createTestHarness({ root: SERVER, workers: [{ configPath: './wrangler.toml', vars: { GRACE_SECONDS: '3', CHECK_SECONDS: '2', SILENT_SECONDS: '5' } }] });
  VSWs.T.ping = 1000;                                  // rooms expire faster here, so sessions ping faster
  try {
    BASE = String((await relay.listen()).url).replace(/^http/, 'ws').replace(/\/$/, '');
    for (const [name, fn] of tests) { const was = failed; try { await fn(); } catch (e) { failed++; console.log('  FAIL ' + name + ' threw: ' + (e && e.stack || e)); } console.log((failed === was ? 'ok   ' : 'FAIL ') + name); }
  } catch (e) { failed++; console.log('FAIL the relay did not start: ' + (e && e.stack || e)); }
  await relay.close();
  console.log('\nws.test.js: ' + passed + ' passed, ' + failed + ' failed (real Worker in workerd)');
  process.exit(failed ? 1 : 0);
})();
