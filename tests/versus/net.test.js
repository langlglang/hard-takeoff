// node tests/versus/net.test.js
// Tests versus/net.js (VSNet) with an in-memory fake transport, a fake PeerJS and node's BroadcastChannel.
// No framework. Exit code 1 on any failure.
'use strict';
const path = require('path');
const VSNet = require(path.join(__dirname, '..', '..', 'versus', 'net.js'));

let passed = 0, failed = 0;
const fails = [];
function ok(cond, name) {
  if (cond) passed++;
  else { failed++; fails.push(name); console.log('  FAIL ' + name); }
}
function eq(a, b, name) {
  const A = JSON.stringify(a), B = JSON.stringify(b);
  ok(A === B, name + (A === B ? '' : '  got ' + A + ' want ' + B));
}

/* ---------- fake clock ---------- */
function makeClock() {
  let t = 1000000, seq = 0, list = [];
  const c = {
    now: () => t,
    setTimeout(fn, ms) { const h = ++seq; list.push({ h, at: t + (ms || 0), fn, every: 0 }); return h; },
    setInterval(fn, ms) { const h = ++seq; list.push({ h, at: t + ms, fn, every: ms }); return h; },
    clearTimeout(h) { list = list.filter(x => x.h !== h); },
    clearInterval(h) { list = list.filter(x => x.h !== h); },
    advance(ms) {
      const end = t + ms;
      for (;;) {
        let best = null;
        for (const x of list) if (x.at <= end && (!best || x.at < best.at || (x.at === best.at && x.h < best.h))) best = x;
        if (!best) break;
        t = Math.max(t, best.at);
        if (best.every) best.at += best.every; else list = list.filter(x => x !== best);
        best.fn();
      }
      t = end;
    },
    pending: () => list.length
  };
  return c;
}

/* ---------- fake transport ---------- */
// hub.transport() returns an object with the interface net.js documents: host, dial, close.
function makeHub(clock) {
  const hub = { rooms: {}, pairs: [], latency: 0, down: false, dials: 0 };
  function pair() {
    const p = { cut: false, closed: false };
    function end(self, other) {
      return {
        ondata: null, onclose: null,
        send(o) {
          if (p.closed) throw new Error('closed');
          const copy = JSON.parse(JSON.stringify(o));   // like a real wire
          clock.setTimeout(() => { if (!p.cut && !p.closed && p[other].ondata) p[other].ondata(copy); }, hub.latency);
        },
        sendRaw(o) { clock.setTimeout(() => { if (!p.cut && !p.closed && p[other].ondata) p[other].ondata(o); }, hub.latency); },
        close() {
          if (p.closed) return; p.closed = true;
          clock.setTimeout(() => { if (!p.cut && p[other].onclose) p[other].onclose(); }, hub.latency);
        }
      };
    }
    p.a = end('a', 'b'); p.b = end('b', 'a');
    hub.pairs.push(p);
    return p;
  }
  hub.cutAll = () => { for (const p of hub.pairs) p.cut = true; };   // silent death, no close event
  hub.transport = function () {
    const mine = [];
    return {
      host(code, cb) {
        if (hub.down) { clock.setTimeout(() => cb.error('broker', 'down'), 0); return; }
        if (hub.rooms[code]) { clock.setTimeout(() => cb.error('taken', 'taken'), 0); return; }
        hub.rooms[code] = cb; mine.push(code);
        clock.setTimeout(() => cb.open(), 0);
      },
      dial(code, cb) {
        hub.dials++;
        let cancelled = false;
        clock.setTimeout(() => {
          if (cancelled) return;
          if (hub.down) return cb.error('broker', 'down');
          const room = hub.rooms[code];
          if (!room) return cb.error('noroom', 'no such room');
          const p = pair();
          room.link(p.a); cb.link(p.b);
        }, 0);
        return { cancel() { cancelled = true; } };
      },
      close() { for (const c of mine) delete hub.rooms[c]; }
    };
  };
  return hub;
}

function makeStore() { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }, m }; }

function session(hub, clock, opts) {
  const o = Object.assign({ transport: hub.transport(), timers: clock, now: clock.now, storage: makeStore() }, opts);
  const s = VSNet.open(o);
  s.log = []; s.msgs = [];
  for (const e of ['open', 'peer', 'drop', 'back', 'close', 'error']) s.on(e, p => s.log.push(e + (e === 'close' ? ':' + p.reason : e === 'error' ? ':' + p.code : '')));
  s.on('msg', m => s.msgs.push(m));
  return s;
}
function linked(code) {
  const clock = makeClock(), hub = makeHub(clock);
  const a = session(hub, clock, { code, create: true });
  clock.advance(10);
  const b = session(hub, clock, { code, create: false });
  clock.advance(10);
  return { clock, hub, a, b };
}
// a bare visitor that speaks the wire protocol by hand
function rawDial(hub, clock, code, hello) {
  const r = { link: null, got: [], closed: false };
  hub.transport().dial(code, {
    link(l) { r.link = l; l.ondata = f => r.got.push(f); l.onclose = () => { r.closed = true; }; if (hello) l.send(hello); },
    error(c) { r.err = c; }
  });
  clock.advance(5);
  return r;
}

const tests = [];
function test(name, fn) { tests.push([name, fn]); }

/* ---------- tests ---------- */

test('codes', () => {
  const seen = {};
  for (let i = 0; i < 300; i++) {
    const c = VSNet.makeCode();
    if (!/^[ABCDEFGHJKMNPQRSTUVWXYZ]{5}$/.test(c)) { ok(false, 'makeCode gave ' + c); return; }
    seen[c] = 1;
  }
  ok(Object.keys(seen).length > 290, 'makeCode varies');
  eq(VSNet.clean(' abc-de '), 'ABCDE', 'clean normalises case, spaces, dashes');
  eq(VSNet.clean('ABCD'), '', 'clean rejects short');
  eq(VSNet.clean('ABCDEF'), '', 'clean rejects long');
  eq(VSNet.clean('ABCDO'), '', 'clean rejects O');
  eq(VSNet.clean('AB1DE'), '', 'clean rejects digits');
  eq(VSNet.clean('<b>AB'), '', 'clean rejects markup');
  eq(VSNet.clean(null), '', 'clean rejects non-strings');
  ok(Number.isInteger(VSNet.V), 'V is an integer');
});

test('link', () => {
  const clock = makeClock(), hub = makeHub(clock);
  const a = session(hub, clock, { code: 'abcde', create: true });
  eq(a.state, 'opening', 'creator starts opening');
  eq(a.log, [], 'nothing is emitted inside open()');
  clock.advance(10);
  eq(a.state, 'waiting', 'creator waits'); eq(a.log, ['open'], 'creator got open');
  eq(a.code, 'ABCDE', 'code is normalised'); ok(a.isCreator === true, 'isCreator');
  const b = session(hub, clock, { code: 'ABCDE', create: false });
  clock.advance(10);
  eq(a.state, 'linked', 'creator linked'); eq(b.state, 'linked', 'joiner linked');
  eq(a.log, ['open', 'peer'], 'creator events'); eq(b.log, ['peer'], 'joiner events');
  ok(b.isCreator === false, 'joiner isCreator false');
  clock.advance(30000);
  eq(a.state, 'linked', 'stays linked on heartbeats'); eq(b.state, 'linked', 'stays linked on heartbeats (joiner)');
  eq(a.log.length + b.log.length, 3, 'no stray events while idle');
});

test('message order both ways', () => {
  const { clock, a, b } = linked('QQQQQ');
  for (let i = 0; i < 200; i++) { a.send('n', { i }); b.send('m', i); }
  clock.advance(10);
  eq(b.msgs.length, 200, 'joiner got all'); eq(a.msgs.length, 200, 'creator got all');
  ok(b.msgs.every((m, i) => m.type === 'n' && m.data.i === i), 'creator to joiner in order');
  ok(a.msgs.every((m, i) => m.type === 'm' && m.data === i), 'joiner to creator in order');
  a.send('nodata'); clock.advance(5);
  eq(b.msgs[200], { type: 'nodata', data: null }, 'missing data arrives as null');
});

test('large messages are chunked and reassembled in order', () => {
  const { clock, hub, a, b } = linked('RRRRR');
  let maxFrame = 0;
  const p = hub.pairs[hub.pairs.length - 1], orig = p.a.send;
  p.a.send = function (o) { maxFrame = Math.max(maxFrame, Buffer.byteLength(JSON.stringify(o))); return orig.call(this, o); };
  const big = { text: 'é😀"\\'.repeat(9000), tail: [1, 2, 3] };   // about 45 KB of JSON text, awkward characters
  ok(a.send('before', 1), 'send before');
  ok(a.send('big', big), 'send big');
  ok(a.send('after', 2), 'send after');
  clock.advance(10);
  eq(b.msgs.map(m => m.type), ['before', 'big', 'after'], 'order kept around a chunked message');
  ok(JSON.stringify(b.msgs[1].data) === JSON.stringify(big), 'big message intact');
  ok(maxFrame > 0 && maxFrame < 16300, 'every frame fits a PeerJS JSON channel (largest ' + maxFrame + ' bytes)');
  ok(a.send('huge', 'x'.repeat(70000)) === false, 'over 64 KB is refused');
  eq(a.stats.rejected, 1, 'refusal counted');
  const circ = {}; circ.self = circ;
  ok(a.send('circ', circ) === false, 'unserialisable data is refused');
  ok(a.send('', 1) === false && a.send(5, 1) === false && a.send('x'.repeat(41), 1) === false, 'bad types are refused');
  clock.advance(10);
  eq(b.msgs.length, 3, 'nothing else arrived');
});

test('queue before link, in order', () => {
  const clock = makeClock(), hub = makeHub(clock);
  const a = session(hub, clock, { code: 'SSSSS', create: true });
  ok(a.send('q', 0), 'queued while opening');
  clock.advance(10);
  ok(a.send('q', 1) && a.send('q', 2), 'queued while waiting');
  const b = session(hub, clock, { code: 'SSSSS', create: false });
  ok(b.send('j', 0), 'joiner queues while opening');
  clock.advance(10);
  a.send('q', 3);
  clock.advance(10);
  eq(b.msgs.map(m => m.data), [0, 1, 2, 3], 'creator queue flushed in order');
  eq(a.msgs.map(m => m.data), [0], 'joiner queue flushed');
});

test('queue is capped', () => {
  const clock = makeClock(), hub = makeHub(clock);
  const a = session(hub, clock, { code: 'TTTTT', create: true });
  clock.advance(10);
  let accepted = 0;
  for (let i = 0; i < 400; i++) if (a.send('q', i)) accepted++;
  eq(accepted, 256, 'queue takes 256');
  const b = session(hub, clock, { code: 'TTTTT', create: false });
  clock.advance(10);
  eq(b.msgs.length, 256, 'queued ones delivered');
  eq(b.msgs[255].data, 255, 'the oldest 256 are the ones kept');
});

test('drop, redial, back, queued messages', () => {
  const { clock, hub, a, b } = linked('UUUUU');
  clock.advance(3000);
  hub.cutAll();
  clock.advance(5000);
  eq(a.state, 'linked', 'not dropped before 6 s of silence');
  clock.advance(3000);
  clock.advance(3000);
  eq(b.log, ['peer', 'drop', 'back'], 'joiner drop then back');
  eq(a.log, ['open', 'peer', 'drop', 'back'], 'creator drop then back, whoever noticed first');
  eq(a.state, 'linked', 'creator linked again'); eq(b.state, 'linked', 'joiner linked again');
  eq(a.log.filter(e => e === 'peer').length, 1, 'no second peer event');
  a.send('after', 1); b.send('after', 2); clock.advance(10);
  eq(b.msgs.pop(), { type: 'after', data: 1 }, 'works after return'); eq(a.msgs.pop(), { type: 'after', data: 2 }, 'works after return (joiner)');
});

test('drop with the network down: queue, then back', () => {
  const { clock, hub, a, b } = linked('VVVVV');
  hub.cutAll(); hub.down = true;
  clock.advance(7000);
  eq(a.state, 'dropped', 'creator dropped'); eq(b.state, 'dropped', 'joiner dropped');
  eq(a.log, ['open', 'peer', 'drop'], 'creator drop event'); eq(b.log, ['peer', 'drop'], 'joiner drop event');
  ok(a.send('held', 1) && a.send('held', 2) && b.send('held', 3), 'sends are queued while dropped');
  const before = hub.dials;
  clock.advance(20000);
  ok(hub.dials - before >= 5, 'joiner keeps redialling (' + (hub.dials - before) + ' attempts in 20 s)');
  eq(b.state, 'dropped', 'still dropped');
  hub.down = false;
  clock.advance(3000);
  eq(a.log, ['open', 'peer', 'drop', 'back'], 'creator back'); eq(b.log, ['peer', 'drop', 'back'], 'joiner back');
  clock.advance(10);
  eq(b.msgs.map(m => m.data), [1, 2], 'creator queue delivered in order after back');
  eq(a.msgs.map(m => m.data), [3], 'joiner queue delivered after back');
});

test('a closed link is noticed at once', () => {
  const { clock, hub, a, b } = linked('WWWWW');
  hub.down = true;
  hub.pairs[0].a.close();     // creator's end closes; joiner gets a close event
  clock.advance(5);
  eq(b.state, 'dropped', 'joiner dropped at once on close');
  clock.advance(7000);
  eq(a.state, 'dropped', 'creator notices by silence');
});

test('lost after 60 s', () => {
  const { clock, hub, a, b } = linked('XXXXX');
  hub.cutAll(); hub.down = true;
  clock.advance(60000);
  ok(a.state === 'dropped' && b.state === 'dropped', 'still trying before 60 s of drop');
  clock.advance(8000);
  eq(a.state, 'closed', 'creator closed'); eq(b.state, 'closed', 'joiner closed');
  eq(a.log.slice(-1), ['close:lost'], 'creator close lost'); eq(b.log.slice(-1), ['close:lost'], 'joiner close lost');
  ok(a.send('x', 1) === false, 'send after close is refused');
  eq(clock.pending(), 0, 'no timers left running');
});

test('third visitor gets full and disturbs nobody', () => {
  const { clock, hub, a, b } = linked('YYYYY');
  const c = session(hub, clock, { code: 'YYYYY', create: false });
  clock.advance(1000);
  eq(c.log, ['error:full', 'close:error'], 'third visitor: full then close');
  eq(c.state, 'closed', 'third visitor closed');
  eq(a.log, ['open', 'peer'], 'creator undisturbed'); eq(b.log, ['peer'], 'joiner undisturbed');
  a.send('still', 1); b.send('still', 2); clock.advance(10);
  eq(b.msgs, [{ type: 'still', data: 1 }], 'creator to joiner still works');
  eq(a.msgs, [{ type: 'still', data: 2 }], 'joiner to creator still works');
  // while the real joiner is dropped the seat stays reserved
  hub.cutAll(); hub.down = true; clock.advance(7000); hub.down = false;
  const before = b.log.length;
  const d = rawDial(hub, clock, 'YYYYY', { k: 'hi', v: VSNet.V, tok: 'someoneelse123', sid: 'zzz' });
  eq(d.got, [{ k: 'no', why: 'full' }], 'seat is reserved while the joiner is away');
  clock.advance(3000);
  eq(b.state, 'linked', 'real joiner gets back in'); ok(b.log.length > before, 'joiner saw back');
});

test('version mismatch', () => {
  const clock = makeClock(), hub = makeHub(clock);
  const a = session(hub, clock, { code: 'ZZZZZ', create: true });
  clock.advance(10);
  const old = rawDial(hub, clock, 'ZZZZZ', { k: 'hi', v: VSNet.V + 1, tok: 'tokentoken12', sid: 's1' });
  eq(old.got, [{ k: 'no', why: 'version', v: VSNet.V }], 'creator refuses another version');
  clock.advance(1000);
  ok(old.closed, 'and closes that link');
  eq(a.state, 'waiting', 'creator still waiting'); eq(a.log, ['open'], 'creator emitted nothing');
  // joiner against a room that speaks another version
  const hub2 = makeHub(clock);
  hub2.transport().host('ZZZZZ', { open() {}, error() {}, link(l) { l.ondata = () => l.send({ k: 'no', why: 'version', v: 99 }); } });
  const b = session(hub2, clock, { code: 'ZZZZZ', create: false });
  clock.advance(100);
  eq(b.log, ['error:version', 'close:error'], 'joiner reports version');
  const hub3 = makeHub(clock);
  hub3.transport().host('ZZZZZ', { open() {}, error() {}, link(l) { l.ondata = () => l.send({ k: 'ok', v: 99, sid: 'x' }); } });
  const c = session(hub3, clock, { code: 'ZZZZZ', create: false });
  clock.advance(100);
  eq(c.log, ['error:version', 'close:error'], 'joiner refuses an ok with another version');
});

test('bad handshakes', () => {
  const clock = makeClock(), hub = makeHub(clock);
  const a = session(hub, clock, { code: 'ABCDE', create: true });
  clock.advance(10);
  const junk = [null, 'hi', 42, [], { k: 'm', t: 'x', d: 1 }, { k: 'hi' }, { k: 'hi', v: VSNet.V, tok: 'short', sid: 's' },
    { k: 'hi', v: VSNet.V, tok: 'x'.repeat(100), sid: 's' }, { k: 'hi', v: VSNet.V, tok: 'longenough12' }];
  for (const j of junk) {
    const r = rawDial(hub, clock, 'ABCDE', null);
    r.link.sendRaw(j); clock.advance(10);
    ok(r.closed && r.got.length === 0, 'junk hello closed without reply: ' + JSON.stringify(j));
  }
  const silent = rawDial(hub, clock, 'ABCDE', null);
  clock.advance(4000); ok(!silent.closed, 'a silent visitor is given a moment');
  clock.advance(2000); ok(silent.closed, 'then closed');
  eq(a.state, 'waiting', 'creator still waiting'); eq(a.log, ['open'], 'no events from junk');
  eq(a.msgs, [], 'no messages from junk'); eq(a.stats.bad, junk.length, 'junk counted');
  const b = session(hub, clock, { code: 'ABCDE', create: false });
  clock.advance(10);
  eq(a.state, 'linked', 'a real joiner still gets in');
  eq(b.state, 'linked', 'joiner linked');
});

test('bad messages are dropped', () => {
  const clock = makeClock(), hub = makeHub(clock);
  const a = session(hub, clock, { code: 'BCDEF', create: true });
  clock.advance(10);
  const r = rawDial(hub, clock, 'BCDEF', { k: 'hi', v: VSNet.V, tok: 'rawtoken1234', sid: 'rawsid' });
  eq(r.got[0].k, 'ok', 'raw visitor accepted'); eq(a.state, 'linked', 'creator linked to raw visitor');
  class Evil { constructor() { this.k = 'm'; this.t = 'x'; this.d = 1; } }
  const proto = JSON.parse('{"k":"m","t":"proto","d":{"__proto__":{"polluted":1}}}');
  const junk = [
    null, undefined, 0, 'text', '<img src=x onerror=alert(1)>', [], [{ k: 'm', t: 'x' }], new Evil(),
    {}, { k: 5 }, { k: 'zz' }, { k: 'm' }, { k: 'm', t: 7, d: 1 }, { k: 'm', t: '', d: 1 }, { k: 'm', t: 'x'.repeat(41), d: 1 },
    { k: 'm', t: 'big', d: 'x'.repeat(70000) },
    { k: 'p' }, { k: 'p', t: 'now' }, { k: 'q', t: null },
    { k: 'c', i: 1, x: 1, n: 3, s: 'abc' },                       // chunk without a start
    { k: 'c', i: 1, x: 0, n: 1, s: 'abc' },                       // n too small
    { k: 'c', i: 1, x: 0, n: 5000, s: 'abc' },                    // n too large
    { k: 'c', i: 1, x: 0, n: 2, s: 'x'.repeat(5000) },            // piece too long
    { k: 'c', i: 1, x: 0, n: 2, s: 7 },
    { k: 'c', i: 1, x: 5, n: 2, s: 'a' }
  ];
  for (const j of junk) r.link.sendRaw(j);
  clock.advance(10);
  eq(a.msgs, [], 'no msg event from any of them'); eq(a.stats.bad, junk.length, 'all ' + junk.length + ' counted as bad');
  // chunk sequences that go wrong
  r.link.sendRaw({ k: 'c', i: 2, x: 0, n: 3, s: '{"k":"m",' }); r.link.sendRaw({ k: 'c', i: 2, x: 2, n: 3, s: '"d":1}' });   // skipped one
  r.link.sendRaw({ k: 'c', i: 3, x: 0, n: 2, s: '{"k":"m","t":"x",' }); r.link.sendRaw({ k: 'c', i: 4, x: 1, n: 2, s: '"d":1}' });   // wrong id
  r.link.sendRaw({ k: 'c', i: 5, x: 0, n: 2, s: 'not json' }); r.link.sendRaw({ k: 'c', i: 5, x: 1, n: 2, s: ' at all' });
  r.link.sendRaw({ k: 'c', i: 6, x: 0, n: 2, s: '{"k":"bye"' }); r.link.sendRaw({ k: 'c', i: 6, x: 1, n: 2, s: '}' });           // only messages may be chunked
  r.link.sendRaw({ k: 'c', i: 7, x: 0, n: 2, s: '[1,' }); r.link.sendRaw({ k: 'c', i: 7, x: 1, n: 2, s: '2]' });
  const n = Math.ceil(70000 / 4000);
  for (let x = 0; x < n; x++) r.link.sendRaw({ k: 'c', i: 8, x, n, s: x === 0 ? '{"k":"m","t":"x","d":"' + 'y'.repeat(3970) : 'y'.repeat(4000) });   // too long in total
  clock.advance(10);
  eq(a.msgs, [], 'no msg event from broken chunk runs'); eq(a.state, 'linked', 'session survives');
  ok(a.stats.bad >= junk.length + 6, 'broken chunk runs counted');
  // good frames still work afterwards, and arrive as plain JSON copies
  r.link.sendRaw(proto);
  const shared = { k: 'm', t: 'good', d: { a: [1, 2], when: new Date(0), fn() {}, u: undefined } };
  r.link.sendRaw(shared);
  r.link.sendRaw({ k: 'c', i: 9, x: 0, n: 2, s: '{"k":"m","t":"chunked",' }); r.link.sendRaw({ k: 'c', i: 9, x: 1, n: 2, s: '"d":[1,2,3]}' });
  clock.advance(10);
  eq(a.msgs.map(m => m.type), ['proto', 'good', 'chunked'], 'good frames still delivered');
  ok(({}).polluted === undefined, 'no prototype pollution');
  ok(a.msgs[1].data !== shared.d && typeof a.msgs[1].data.when === 'string' && !('fn' in a.msgs[1].data), 'data is a JSON copy');
  eq(a.msgs[2].data, [1, 2, 3], 'hand-made chunks reassemble');
  // heartbeat answered
  r.got.length = 0; r.link.sendRaw({ k: 'p', t: 123 }); clock.advance(10);
  ok(r.got.some(f => f.k === 'q' && f.t === 123), 'ping answered with the same stamp');
  // a throwing handler does not break the session
  const err = console.error; console.error = () => {};
  a.on('msg', () => { throw new Error('handler bug'); });
  r.link.sendRaw({ k: 'm', t: 'one', d: 1 }); r.link.sendRaw({ k: 'm', t: 'two', d: 2 }); clock.advance(10);
  console.error = err;
  eq(a.msgs.slice(-2).map(m => m.type), ['one', 'two'], 'a throwing handler does not stop delivery');
});

test('reload and return', () => {
  const clock = makeClock(), hub = makeHub(clock), store = makeStore();
  const a = session(hub, clock, { code: 'CDEFG', create: true });
  clock.advance(10);
  const gone = t => { t.dial = () => ({ cancel() {} }); return t; };   // a page that no longer exists cannot redial
  const t1 = hub.transport(), t2 = hub.transport();
  const b1 = session(hub, clock, { code: 'CDEFG', create: false, storage: store, transport: t1 });
  clock.advance(10);
  const keys = Object.keys(store.m);
  eq(keys, ['vsnet.tok.CDEFG'], 'token stored under the room code only');
  ok(/^[a-z0-9]{20}$/.test(store.m[keys[0]]), 'token is random text');
  a.send('early', 1); clock.advance(10);
  // the page reloads: old session simply stops (its link goes quiet), a new one starts with the same storage
  hub.pairs[0].cut = true; gone(t1);
  a.send('lostinflight', 1);
  const b2 = session(hub, clock, { code: 'CDEFG', create: false, storage: store, transport: t2 });
  clock.advance(100);
  eq(b2.log, [], 'a seat taken a moment ago is not handed over again at once');
  eq(a.stats.busy, 1, 'the room said busy');
  clock.advance(3000);
  eq(b2.log, ['peer'], 'returning joiner is linked on its next try');
  eq(a.log, ['open', 'peer', 'drop', 'back'], 'creator sees drop then back');
  let backPayload = null; a.on('back', p => { backPayload = p; });
  let peerPayload = null;
  const store2 = makeStore();
  const c = session(hub, clock, { code: 'CDEFG', create: false, storage: store2 });
  clock.advance(100);
  eq(c.log, ['error:full', 'close:error'], 'a visitor without the token is still refused');
  a.send('hello', 2); b2.send('hello', 3); clock.advance(10);
  eq(b2.msgs, [{ type: 'hello', data: 2 }], 'creator talks to the new page');
  eq(a.msgs, [{ type: 'hello', data: 3 }], 'new page talks to creator');
  // once more, this time after the creator already noticed the drop
  hub.cutAll(); gone(t2); clock.advance(7000);
  eq(a.state, 'dropped', 'creator dropped');
  const b3 = VSNet.open({ code: 'CDEFG', create: false, storage: store, transport: hub.transport(), timers: clock, now: clock.now });
  b3.on('peer', p => { peerPayload = p; });
  clock.advance(100);
  eq(backPayload, { fresh: true }, 'creator back payload says the other page is fresh');
  eq(peerPayload, { resumed: true }, 'returning joiner peer payload says resumed');
  // leaving for good frees nothing on the creator, but clears the token
  b3.close(); clock.advance(1000);
  eq(Object.keys(store.m), [], 'explicit close forgets the token');
  eq(a.log.slice(-1), ['close:left'], 'creator told the joiner left');
});

test('a duplicated tab takes the seat and the old one is told', () => {
  const clock = makeClock(), hub = makeHub(clock), store = makeStore();
  const a = session(hub, clock, { code: 'DEFGH', create: true });
  clock.advance(10);
  const b1 = session(hub, clock, { code: 'DEFGH', create: false, storage: store });
  clock.advance(10);
  const b2 = session(hub, clock, { code: 'DEFGH', create: false, storage: store });
  clock.advance(3000);
  eq(b1.log, ['peer', 'close:replaced'], 'old tab closed as replaced, no ping-pong');
  eq(b2.state, 'linked', 'new tab linked');
  ok(!!store.m['vsnet.tok.DEFGH'], 'token kept for the new tab');
  clock.advance(20000);
  eq(b2.state, 'linked', 'stable');
  eq(a.log, ['open', 'peer', 'drop', 'back'], 'creator saw one drop and back');
});

test('creator restarts: joiner redials into the new room', () => {
  const { clock, hub, a, b } = linked('EFGHJ');
  let back = null; b.on('back', p => { back = p; });
  hub.cutAll(); delete hub.rooms.EFGHJ;      // creator page gone
  clock.advance(7000);
  eq(b.state, 'dropped', 'joiner dropped');
  const a2 = session(hub, clock, { code: 'EFGHJ', create: true });
  clock.advance(5000);
  eq(a2.log, ['open', 'peer'], 'new creator gets peer');
  eq(back, { fresh: true }, 'joiner back, told the creator is fresh');
});

test('creator reloads: the room comes back for the same guest only', () => {
  const clock = makeClock(), hub = makeHub(clock), storeA = makeStore(), storeB = makeStore();
  const a = session(hub, clock, { code: 'EFGHK', create: true, storage: storeA });
  clock.advance(10);
  eq(Object.keys(storeA.m), [], 'creator stores nothing before it has a guest');
  const b = session(hub, clock, { code: 'EFGHK', create: false, storage: storeB });
  clock.advance(10);
  eq(Object.keys(storeA.m), ['vsnet.host.EFGHK'], 'creator keeps the guest token under the room code');
  eq(storeA.m['vsnet.host.EFGHK'], storeB.m['vsnet.tok.EFGHK'], 'it is the token the guest showed');
  let back = null, peer = null; b.on('back', p => { back = p; });
  b.send('lost', 1);
  hub.cutAll(); delete hub.rooms.EFGHK;      // the creator's page reloads: no goodbye, the room id is free again
  const a2 = VSNet.open({ code: 'EFGHK', create: true, storage: storeA, transport: hub.transport(), timers: clock, now: clock.now });
  a2.log = []; a2.msgs = []; a2.on('peer', p => { peer = p; a2.log.push('peer'); }); a2.on('open', () => a2.log.push('open')); a2.on('msg', m => a2.msgs.push(m));
  clock.advance(10);
  eq(a2.log, ['open'], 'the room is registered again under the same code');
  const x = rawDial(hub, clock, 'EFGHK', { k: 'hi', v: VSNet.V, tok: 'stranger-token-1234', sid: 'stranger' });
  clock.advance(10);
  eq(x.got, [{ k: 'no', why: 'full' }], 'a stranger who gets there first is refused: the seat is kept');
  eq(a2.state, 'waiting', 'and the creator still waits for its guest');
  clock.advance(8000);
  eq(a2.log, ['open', 'peer'], 'the guest redials into the new page');
  eq(peer, { resumed: true }, 'the creator is told it is the guest from before');
  eq(back, { fresh: true }, 'the guest is told the creator page is fresh');
  eq(b.log, ['peer', 'drop', 'back'], 'guest: drop, then back');
  a2.send('sync', 1); b.send('cmd', 2); clock.advance(10);
  eq(b.msgs, [{ type: 'sync', data: 1 }], 'new creator page talks to the guest');
  eq(a2.msgs.slice(-1), [{ type: 'cmd', data: 2 }], 'guest talks to the new creator page');
  a2.close(); clock.advance(1000);
  eq(Object.keys(storeA.m), [], 'closing the room forgets the guest token');
  // a damaged stored token is ignored
  const st = makeStore(); st.setItem('vsnet.host.EFGHM', 'x');
  const a3 = session(hub, clock, { code: 'EFGHM', create: true, storage: st }); clock.advance(10);
  const b3 = session(hub, clock, { code: 'EFGHM', create: false }); clock.advance(10);
  eq(b3.log, ['peer'], 'a stored token of the wrong shape does not lock the room');
  a3.close(); clock.advance(1000);
});

test('a page that comes back to its seat keeps trying for as long as it may', () => {
  // joiner: the room is away for most of a minute (its page is being reloaded, or the tab was closed and opened again)
  let clock = makeClock(), hub = makeHub(clock), st = makeStore(); st.setItem('vsnet.tok.EFGHN', 'guest-token-1234'); const stA = makeStore(); stA.setItem('vsnet.host.EFGHN', 'guest-token-1234');
  let b = session(hub, clock, { code: 'EFGHN', create: false, storage: st, back: 60000 }), tries = 0; b.on('retry', p => { tries++; eq(p, { code: 'noroom' }, 'back: the retry event says why'); });
  clock.advance(55000);
  ok(b.state === 'opening' && b.log.length === 0 && tries >= 20, 'back: 55 s without the room: still trying, no error (' + tries + ' tries)');
  const a = session(hub, clock, { code: 'EFGHN', create: true, storage: stA }); clock.advance(3000);
  eq(b.log, ['peer'], 'back: the room returns: linked'); eq(a.log, ['open', 'peer'], 'back: the creator too');
  a.close(); clock.advance(1000);
  // nobody comes: the error is the one the tries ended with, after the whole minute
  b = session(hub, clock, { code: 'EFGHP', create: false, back: 60000 }); clock.advance(59000); eq(b.state, 'opening', 'back: 59 s: not given up'); clock.advance(2500);
  eq(b.log, ['error:noroom', 'close:error'], 'back: given up after 60 s, with the reason');
  // a new visitor still hears at once
  b = session(hub, clock, { code: 'EFGHP', create: false }); clock.advance(100); eq(b.log, ['error:noroom', 'close:error'], 'without back: at once');
  // creator: the code is still taken by the page that is going away; then the broker is down for a while
  const o = session(hub, clock, { code: 'EFGHQ', create: true }); clock.advance(10);
  let c = session(hub, clock, { code: 'EFGHQ', create: true, back: 60000 }); clock.advance(5000); eq([c.state, c.log.length], ['opening', 0], 'back: the code is taken: waits');
  o.close(); clock.advance(3000); eq(c.log, ['open'], 'back: and gets it when it is free'); c.close(); clock.advance(500);
  hub.down = true; c = session(hub, clock, { code: 'EFGHR', create: true, back: 60000 }); b = session(hub, clock, { code: 'EFGHR', create: false, back: 60000 }); clock.advance(40000); eq([c.state, b.state], ['opening', 'opening'], 'back: no broker for 40 s: both still trying');
  hub.down = false; clock.advance(5000); ok(c.state === 'linked' && b.state === 'linked', 'back: the broker returns: linked'); c.close(); clock.advance(1000);
  hub.down = true; c = session(hub, clock, { code: 'EFGHS', create: true, back: 20000 }); clock.advance(21000); eq(c.log, ['error:broker', 'close:error'], 'back: a shorter time is kept too'); hub.down = false;
  // full and version are final
  const a4 = session(hub, clock, { code: 'EFGHT', create: true }); clock.advance(10); session(hub, clock, { code: 'EFGHT', create: false }); clock.advance(10);
  b = session(hub, clock, { code: 'EFGHT', create: false, back: 60000 }); clock.advance(100); eq(b.log, ['error:full', 'close:error'], 'back: somebody else has the seat: said at once'); a4.close(); clock.advance(1000);
});

test('close("replaced"): another tab takes the seat, the other side only sees a short drop', () => {
  for (const creator of [true, false]) {
    const clock = makeClock(), hub = makeHub(clock), sa = makeStore(), sb = makeStore(), w = creator ? 'creator tab: ' : 'joiner tab: ';
    const a = session(hub, clock, { code: 'EFGHU', create: true, storage: sa }); clock.advance(10); const b = session(hub, clock, { code: 'EFGHU', create: false, storage: sb }); clock.advance(3000);
    const old = creator ? a : b, other = creator ? b : a, copy = makeStore(); Object.assign(copy.m, (creator ? sa : sb).m);
    old.close('replaced'); const n = session(hub, clock, { code: 'EFGHU', create: creator, storage: copy, back: 60000 }); clock.advance(6000);
    eq(old.log.slice(-1), ['close:replaced'], w + 'the old tab is closed'); ok(Object.keys((creator ? sa : sb).m).length === 1, w + 'the seat is not forgotten');
    eq(other.log.filter(x => /^close|^error/.test(x)), [], w + 'the other player hears no goodbye'); eq(other.log.slice(-2), ['drop', 'back'], w + 'only drop, then back');
    ok(n.state === 'linked' && other.state === 'linked', w + 'the new tab has the link'); n.send('x', 1); clock.advance(10); eq(other.msgs.slice(-1), [{ type: 'x', data: 1 }], w + 'and it works');
    n.close(); clock.advance(1000);
  }
});

test('a seat is kept through an error, and given up when nobody comes back to it', () => {
  // the caller closes the session from inside its error handler, as the page does when it puts up a message
  let clock = makeClock(), hub = makeHub(clock), sb = makeStore(), sa = makeStore();
  const a = session(hub, clock, { code: 'EFGHV', create: true, storage: sa }); clock.advance(10); let b = session(hub, clock, { code: 'EFGHV', create: false, storage: sb }); clock.advance(3000); ok(b.state === 'linked', 'linked');
  b.close('replaced'); clock.advance(500); hub.down = true; b = session(hub, clock, { code: 'EFGHV', create: false, storage: sb, back: 20000 }); b.on('error', () => b.close('left')); clock.advance(21000);
  eq(b.state, 'closed', 'given up while the broker is down'); ok(!!sb.getItem('vsnet.tok.EFGHV'), 'the seat token is still there'); hub.down = false;
  b = session(hub, clock, { code: 'EFGHV', create: false, storage: sb }); clock.advance(3000); eq(b.state, 'linked', '"Try again" gets the seat back, not "full"'); b.close(); clock.advance(500); ok(!sb.getItem('vsnet.tok.EFGHV'), 'leaving on purpose still forgets it'); a.close();
  // the creator is away for more than a minute: the joiner gives up, the creator returns, and the joiner can still get into its own room
  clock = makeClock(); hub = makeHub(clock); sb = makeStore(); sa = makeStore();
  let h = session(hub, clock, { code: 'EFGHX', create: true, storage: sa }); clock.advance(10); b = session(hub, clock, { code: 'EFGHX', create: false, storage: sb }); clock.advance(3000); h.close('replaced'); clock.advance(62000);
  eq(b.log.slice(-1), ['close:lost'], 'the joiner gave up'); h = session(hub, clock, { code: 'EFGHX', create: true, storage: sa, back: 60000 }); clock.advance(1000);
  b = session(hub, clock, { code: 'EFGHX', create: false, storage: sb }); clock.advance(3000); eq(b.state, 'linked', 'and gets its seat back when the creator returns'); h.close(); clock.advance(500);
  // the guest closed its tab for good; the creator's page was reloaded; a friend opens the link in a new tab
  for (const hold of [false, true]) {
    clock = makeClock(); hub = makeHub(clock); sa = makeStore(); sa.setItem('vsnet.host.EFGHW', 'guest-token-1234'); const w = hold ? 'a game is running: ' : 'lobby: ';
    const c = session(hub, clock, { code: 'EFGHW', create: true, storage: sa, back: 60000, hold }); clock.advance(50000);
    let n = session(hub, clock, { code: 'EFGHW', create: false }); clock.advance(500); eq(n.log, ['error:full', 'close:error'], w + 'for 60 s the seat is the old guest\'s');
    clock.advance(11000); n = session(hub, clock, { code: 'EFGHW', create: false }); clock.advance(3000);
    if (hold) { eq(n.log, ['error:full', 'close:error'], w + 'nobody else gets the seat later either'); const o = makeStore(); o.setItem('vsnet.tok.EFGHW', 'guest-token-1234'); const g = session(hub, clock, { code: 'EFGHW', create: false, storage: o }); clock.advance(3000); eq(g.state, 'linked', w + 'the old guest still does'); }
    else { eq(n.state, 'linked', w + 'then it is free'); ok(sa.getItem('vsnet.host.EFGHW') && sa.getItem('vsnet.host.EFGHW') !== 'guest-token-1234', w + 'and belongs to the new guest'); }
    c.close(); clock.advance(500);
  }
});

test('limits: hello storms, waiting visitors, floods', () => {
  // a seat cannot change hands faster than once in 2 s, so re-sending hello cannot keep the room in drop/back for ever
  let clock = makeClock(), hub = makeHub(clock), a = session(hub, clock, { code: 'FGHJK', create: true }), b = null;
  clock.advance(10);
  const tok = 'attacker-token-12';                               // a hostile guest: it holds the seat token and says hello by hand
  let v = rawDial(hub, clock, 'FGHJK', { k: 'hi', v: VSNet.V, tok, sid: 's0' });
  eq(a.log, ['open', 'peer'], 'limits: first hello takes the seat');
  let okN = 0, busyN = 0;
  for (let i = 1; i <= 100; i++) { clock.advance(200); const r = rawDial(hub, clock, 'FGHJK', { k: 'hi', v: VSNet.V, tok, sid: 's' + i }); clock.advance(5);
    if (r.got.some(f => f.k === 'ok')) { okN++; v = r; } else if (r.got.some(f => f.k === 'no' && f.why === 'busy')) busyN++;
    if (v.link) v.link.send({ k: 'p', t: clock.now() }); }
  ok(okN >= 8 && okN <= 11 && busyN === 100 - okN, 'limits: 100 hellos in 20 s take the seat about once in 2 s, the rest hear busy (' + okN + ' taken, ' + busyN + ' busy)');
  eq(a.log.filter(x => x === 'drop').length, okN, 'limits: one drop per take-over, not per hello');
  eq(a.stats.busy, busyN, 'limits: counted');
  // visitors that never say hello: at most 4 are kept waiting
  const idle = []; for (let i = 0; i < 12; i++) idle.push(rawDial(hub, clock, 'FGHJK', null));
  clock.advance(50);
  eq(idle.filter(r => r.closed).length, 8, 'limits: only 4 silent visitors are kept, the rest are closed at once');
  clock.advance(6000);
  eq(idle.filter(r => r.closed).length, 12, 'limits: and those 4 are closed after 5 s');
  // a flood of frames costs the sender its link
  ({ clock, hub, a, b } = linked('FGHJM'));
  const link = hub.pairs[hub.pairs.length - 1].b;                 // the joiner's end of the wire, used by hand
  for (let i = 0; i < 1000; i++) link.send({ k: 'm', t: 'n', d: i });
  clock.advance(10);
  eq(a.msgs.length, 1000, 'limits: a burst of 1000 frames is fine (a queue being flushed)');
  eq(a.state, 'linked', 'limits: still linked');
  for (let s = 0; s < 5; s++) { for (let i = 0; i < 150; i++) link.send({ k: 'm', t: 'n', d: i }); clock.advance(1000); }
  ok(a.state === 'linked' && a.msgs.length === 1750 && a.stats.flood === 0, 'limits: 150 frames a second goes on for ever');
  for (let i = 0; i < 5000; i++) link.send({ k: 'm', t: 'lobby', d: {} });
  clock.advance(10);
  ok(a.msgs.length < 1750 + 1300 && a.stats.flood === 1, 'limits: 5000 frames at once: the rest is not delivered (' + (a.msgs.length - 1750) + ' got through)');
  clock.advance(8000);
  ok(a.log.slice(-2).join() === 'drop,back' && a.state === 'linked', 'limits: the link is dropped; a joiner page that redials is let back in');
  a.close(); clock.advance(1000);
});

test('noroom, taken, broker, timeout, bad code, unsupported', () => {
  const clock = makeClock(), hub = makeHub(clock);
  const j = session(hub, clock, { code: 'FGHJK', create: false });
  clock.advance(100);
  eq(j.log, ['error:noroom', 'close:error'], 'join a room that is not there');
  const a = session(hub, clock, { code: 'FGHJK', create: true });
  clock.advance(10);
  const a2 = session(hub, clock, { code: 'FGHJK', create: true });
  clock.advance(10);
  eq(a2.log, ['error:taken', 'close:error'], 'create a code that is taken');
  eq(a.state, 'waiting', 'first creator unaffected');
  hub.down = true;
  const a3 = session(hub, clock, { code: 'GHJKM', create: true });
  const j3 = session(hub, clock, { code: 'GHJKM', create: false });
  clock.advance(10);
  eq(a3.log, ['error:broker', 'close:error'], 'creator cannot reach the broker');
  eq(j3.log, ['error:broker', 'close:error'], 'joiner cannot reach the broker');
  hub.down = false;
  const stuck = { host() {}, dial() { return { cancel() {} }; }, close() {} };
  const a4 = session(hub, clock, { code: 'HJKMN', create: true, transport: stuck });
  const j4 = session(hub, clock, { code: 'HJKMN', create: false, transport: stuck });
  clock.advance(19000);
  ok(a4.state === 'opening' && j4.state === 'opening', 'still opening at 19 s');
  clock.advance(2000);
  eq(a4.log, ['error:timeout', 'close:error'], 'creator times out'); eq(j4.log, ['error:timeout', 'close:error'], 'joiner times out');
  const bad = session(hub, clock, { code: 'nope', create: false });
  clock.advance(10);
  eq(bad.log, ['error:noroom', 'close:error'], 'bad code');
  let errPayload = null, closePayload = null;
  const u = VSNet.open({ code: 'JKMNP', create: true, timers: clock, now: clock.now });   // node: no window.Peer
  u.on('error', p => { errPayload = p; }); u.on('close', p => { closePayload = p; });
  clock.advance(10);
  ok(errPayload && errPayload.code === 'unsupported' && typeof errPayload.msg === 'string', 'no PeerJS, no WebRTC: unsupported');
  eq(closePayload, { reason: 'error', code: 'unsupported' }, 'close payload carries the code');
});

test('close, off, rtt', () => {
  const { clock, hub, a, b } = linked('KMNPQ');
  hub.latency = 40;
  clock.advance(10000);
  ok(a.rtt >= 70 && a.rtt <= 90, 'creator rtt about 80 ms (got ' + a.rtt + ')');
  ok(b.rtt >= 70 && b.rtt <= 90, 'joiner rtt about 80 ms (got ' + b.rtt + ')');
  hub.latency = 0;
  let n = 0; const h = () => { n++; };
  b.on('msg', h); a.send('x', 1); clock.advance(10); b.off('msg', h); a.send('x', 2); clock.advance(10);
  eq(n, 1, 'off removes a handler');
  a.close('done');
  eq(a.state, 'closed', 'closed at once'); eq(a.log.slice(-1), ['close:done'], 'own close reason');
  clock.advance(1000);
  eq(b.log.slice(-1), ['close:left'], 'other side told'); eq(b.state, 'closed', 'other side closed');
  a.close(); eq(a.log.filter(e => e.indexOf('close') === 0).length, 1, 'close is emitted once');
  eq(clock.pending(), 0, 'no timers left running');
  ok(!hub.rooms.KMNPQ, 'room released');
});

/* ---------- the PeerJS transport, against a fake Peer with the API read from peerjs 1.5.5 ---------- */

function makeBroker(clock) {
  const br = { peers: {}, made: [], down: false };
  class Emitter {
    constructor() { this._h = {}; }
    on(e, f) { (this._h[e] = this._h[e] || []).push(f); return this; }
    emit(e, ...a) { for (const f of (this._h[e] || []).slice()) f(...a); }
  }
  class Conn extends Emitter {
    constructor(peer, provider, options) {
      super(); this.peer = peer; this.provider = provider; this.options = options || {};
      this.serialization = this.options.serialization; this.reliable = !!this.options.reliable;
      this.metadata = this.options.metadata; this.open = false; this.other = null;
    }
    send(d) {
      if (!this.open) { this.emit('error', Object.assign(new Error('not open'), { type: 'not-open-yet' })); return; }
      const bytes = Buffer.byteLength(JSON.stringify(d));
      if (bytes >= 16300) { this.emit('error', Object.assign(new Error('too big'), { type: 'message-too-big' })); br.tooBig = true; return; }
      const copy = JSON.parse(JSON.stringify(d)), o = this.other;
      clock.setTimeout(() => { if (o && o.open) o.emit('data', copy); }, 0);
    }
    close() {
      if (!this.open) return;
      this.open = false; this.emit('close');
      const o = this.other; clock.setTimeout(() => { if (o) o.close(); }, 0);
    }
  }
  class Peer extends Emitter {
    constructor(id, options) {
      super(); this.wantId = id; this.id = null; this.options = options; this.open = false;
      this.destroyed = false; this.disconnected = false; this.conns = []; this.everOpen = false;
      br.made.push(this);
      clock.setTimeout(() => this._register(), 0);
    }
    _err(type, msg) { this.emit('error', Object.assign(new Error(msg || type), { type })); }
    _register() {
      if (this.destroyed) return;
      if (br.down) { this._err('network', 'Lost connection to server.'); this.disconnect(); return; }
      if (br.peers[this.wantId] && br.peers[this.wantId] !== this) {
        this._err('unavailable-id', 'ID "' + this.wantId + '" is taken');
        if (this.everOpen) this.disconnect(); else this.destroy();
        return;
      }
      br.peers[this.wantId] = this; this.id = this.wantId; this.open = true; this.everOpen = true;
      this.emit('open', this.id);
    }
    connect(peer, options) {
      if (this.disconnected) { this._err('disconnected', 'Cannot connect to new Peer after disconnecting from server.'); return undefined; }
      const c = new Conn(peer, this, options); this.conns.push(c);
      const pcOf = () => ({ remoteDescription: null, connectionState: 'new', fns: [], addEventListener(t, fn) { if (t === 'connectionstatechange') this.fns.push(fn); }, to(v) { this.connectionState = v; this.fns.forEach(x => x()); } });
      c.peerConnection = pcOf(); br.lastConnect = { peer, options };
      clock.setTimeout(() => {
        const target = br.peers[peer];
        if (!target || !target.open) { if (br.silent) return; this._err('peer-unavailable', 'Could not connect to peer ' + peer); return; }
        const r = new Conn(this.id, target, { serialization: options.serialization, reliable: options.reliable, metadata: options.metadata });
        target.conns.push(r); c.other = r; r.other = c; r.peerConnection = pcOf();
        target.emit('connection', r);
        if (br.nat) {                   // the offer and the answer arrive, but the networks do not let the two browsers at each other
          c.peerConnection.remoteDescription = r.peerConnection.remoteDescription = {};
          if (br.nat === 'chrome') clock.setTimeout(() => { r.peerConnection.to('failed'); c.peerConnection.to('failed'); }, 15500);      // PeerJS itself says nothing
          if (br.nat === 'failed') clock.setTimeout(() => { for (const x of [c, r]) x.emit('error', Object.assign(new Error('Negotiation failed.'), { type: 'negotiation-failed' })); }, 15500);
          return;
        }
        clock.setTimeout(() => { c.open = true; r.open = true; r.emit('open'); c.emit('open'); }, 0);
      }, 0);
      return c;
    }
    disconnect() {
      if (this.disconnected) return;
      this.disconnected = true; this.open = false;
      if (br.peers[this.wantId] === this) delete br.peers[this.wantId];
      this.id = null; this.emit('disconnected', this.wantId);
    }
    reconnect() {
      if (this.disconnected && !this.destroyed) { this.disconnected = false; br.reconnects = (br.reconnects || 0) + 1; clock.setTimeout(() => this._register(), 0); }
      else if (this.destroyed) throw new Error('destroyed');
      else throw new Error('not disconnected');
    }
    destroy() {
      if (this.destroyed) return;
      this.disconnect(); for (const c of this.conns) c.close();
      this.destroyed = true; this.emit('close');
    }
  }
  br.factory = (id, options) => new Peer(id, options);
  br.kickFromBroker = id => { const p = br.peers[id]; if (p) { p._err('network', 'Lost connection to server.'); p.disconnect(); } };
  return br;
}

test('PeerJS transport: the reason a join fails is the true one', () => {
  const clock = makeClock(), br = makeBroker(clock);
  const mk = (code, create, back) => { const s = VSNet.open({ code, create, back, peerFactory: br.factory, timers: clock, now: clock.now, storage: makeStore() }); s.log = [];
    for (const e of ['open', 'peer', 'drop', 'back', 'close', 'error', 'nopath']) s.on(e, p => s.log.push(e + (e === 'close' ? ':' + p.reason : e === 'error' ? ':' + p.code : ''))); return s; };
  // the two networks do not connect: both sides are told, and the room stays open
  const a = mk('MNPQV', true); clock.advance(10); eq(a.service(), true, 'the connection service is there');
  br.nat = 'chrome'; let b = mk('MNPQV', false); clock.advance(16000); eq(b.log, ['error:nopath', 'close:error'], 'joiner: the browser gave up and PeerJS kept quiet: said at once'); eq(a.log, ['open', 'nopath'], 'creator too'); a.log.length = 1;
  br.nat = 'failed'; b = mk('MNPQV', false); clock.advance(15000); eq(b.state, 'opening', 'still looking for a way'); clock.advance(1000);
  eq(b.log, ['error:nopath', 'close:error'], 'joiner: no direct way, said as soon as the browser gives up'); eq(a.log, ['open', 'nopath'], 'creator: hears of it'); eq(a.state, 'waiting', 'and the room stays open');
  br.nat = 'silent'; b = mk('MNPQV', false); clock.advance(21000); eq(b.log, ['error:nopath', 'close:error'], 'a browser that never says that it failed: the same after 20 s'); eq(a.log, ['open', 'nopath', 'nopath'], 'creator too');
  br.nat = 'failed'; b = mk('MNPQV', false, 40000); clock.advance(39000); eq(b.state, 'opening', 'a returning page keeps trying'); clock.advance(3000); eq(b.log, ['error:nopath', 'close:error'], 'and then names the same reason');
  clock.advance(30000); br.nat = ''; b = mk('MNPQV', false); clock.advance(3000); eq([a.state, b.state], ['linked', 'linked'], 'from another network the same room works'); const n = a.log.filter(x => x === 'nopath').length; clock.advance(30000); eq(a.log.filter(x => x === 'nopath').length, n, 'and a link that works raises no false alarm');
  // a code the service says nothing about
  b = mk('ZZZQX', false); clock.advance(100); eq(b.log, ['error:noroom', 'close:error'], 'unknown code, the service says so');
  br.silent = true; b = mk('ZZZQX', false); clock.advance(21000); eq(b.log, ['error:noanswer', 'close:error'], 'unknown code, the service keeps quiet: no answer from that room, not a slow service');
  // the service itself is away
  br.down = true; b = mk('ZZZQX', false); clock.advance(100); eq(b.log, ['error:broker', 'close:error'], 'no service: still said as before');
  br.kickFromBroker('misaligned-vs-MNPQV'); eq(a.service(), false, 'a page that lost the service knows it'); eq(a.state, 'linked', 'though its link lives on'); br.down = false; clock.advance(4000); eq(a.service(), true, 'and that it is back');
  a.close(); clock.advance(1000); eq(a.service(), null, 'a closed session cannot tell');
});

test('PeerJS transport: ids, options, link, messages', () => {
  const clock = makeClock(), br = makeBroker(clock);
  const mk = (code, create, storage) => {
    const s = VSNet.open({ code, create, peerFactory: br.factory, timers: clock, now: clock.now, storage: storage || makeStore() });
    s.log = []; s.msgs = [];
    for (const e of ['open', 'peer', 'drop', 'back', 'close', 'error']) s.on(e, p => s.log.push(e + (e === 'close' ? ':' + p.reason : e === 'error' ? ':' + p.code : '')));
    s.on('msg', m => s.msgs.push(m));
    return s;
  };
  const a = mk('MNPQR', true);
  clock.advance(10);
  eq(a.log, ['open'], 'creator registered with the broker');
  eq(br.made[0].wantId, 'misaligned-vs-MNPQR', 'room peer id');
  eq(br.made[0].options, { debug: 0 }, 'no config override: default broker and ICE servers');
  const b = mk('MNPQR', false);
  clock.advance(10);
  eq(a.state, 'linked', 'creator linked'); eq(b.state, 'linked', 'joiner linked');
  ok(/^misaligned-vsj-[a-z0-9]{14}$/.test(br.made[1].wantId), 'joiner peer id is random: ' + br.made[1].wantId);
  ok(/^[A-Za-z0-9]+(?:[ _-][A-Za-z0-9]+)*$/.test(br.made[1].wantId) && /^[A-Za-z0-9]+(?:[ _-][A-Za-z0-9]+)*$/.test(br.made[0].wantId), 'ids pass PeerJS validateId');
  eq(br.lastConnect, { peer: 'misaligned-vs-MNPQR', options: { reliable: true, serialization: 'json' } }, 'reliable JSON channel, no metadata');
  const big = { s: 'z"'.repeat(20000) };
  a.send('big', big); a.send('small', 1); b.send('up', [1]);
  clock.advance(10);
  ok(!br.tooBig, 'no frame hit the PeerJS JSON size limit');
  eq(b.msgs.map(m => m.type), ['big', 'small'], 'messages over the fake PeerJS');
  ok(JSON.stringify(b.msgs[0].data) === JSON.stringify(big), 'big message intact over the fake PeerJS');
  eq(a.msgs, [{ type: 'up', data: [1] }], 'joiner to creator');
  // third visitor
  const c = mk('MNPQR', false);
  clock.advance(1000);
  eq(c.log, ['error:full', 'close:error'], 'third visitor full');
  eq(a.state, 'linked', 'creator undisturbed');
  // errors
  const n = mk('NPQRS', false); clock.advance(10);
  eq(n.log, ['error:noroom', 'close:error'], 'peer-unavailable maps to noroom');
  const t = mk('MNPQR', true); clock.advance(10);
  eq(t.log, ['error:taken', 'close:error'], 'unavailable-id maps to taken');
  eq(a.state, 'linked', 'creator still linked after a collision attempt');
  br.down = true;
  const d = mk('PQRST', true), e = mk('PQRST', false); clock.advance(10);
  eq(d.log, ['error:broker', 'close:error'], 'network error maps to broker (create)');
  eq(e.log, ['error:broker', 'close:error'], 'network error maps to broker (join)');
  br.down = false;
  // the broker link dies but the data channel lives: the room id is registered again, nobody notices
  br.kickFromBroker('misaligned-vs-MNPQR');
  ok(!br.peers['misaligned-vs-MNPQR'], 'room id gone from the broker');
  clock.advance(4000);
  ok(!!br.peers['misaligned-vs-MNPQR'], 'room id registered again'); ok(br.reconnects >= 1, 'through reconnect()');
  eq(a.log, ['open', 'peer'], 'creator saw nothing'); eq(b.log, ['peer'], 'joiner saw nothing');
  // the data channel closes: joiner redials through the same Peer
  const made = br.made.length;
  br.made[1].conns[0].close();
  clock.advance(3000);
  eq(b.log, ['peer', 'drop', 'back'], 'joiner drop and back over PeerJS');
  eq(a.log, ['open', 'peer', 'drop', 'back'], 'creator drop and back over PeerJS');
  eq(br.made.length, made, 'no new Peer needed for the redial');
  a.send('again', 1); clock.advance(10);
  eq(b.msgs.slice(-1), [{ type: 'again', data: 1 }], 'messages after redial');
  // creator's Peer is destroyed outright (id lost): a new one is made
  br.made[0].destroy();
  clock.advance(8000);
  ok(!!br.peers['misaligned-vs-MNPQR'] && br.peers['misaligned-vs-MNPQR'] !== br.made[0], 'room re-registered with a new Peer');
  eq(a.state, 'linked', 'creator linked again after losing its Peer'); eq(b.state, 'linked', 'joiner linked again');
  a.close(); clock.advance(1000);
  ok(br.made.filter(p => p.wantId === 'misaligned-vs-MNPQR').every(p => p.destroyed), 'close destroys the room Peer');
  eq(b.state, 'closed', 'joiner closed');
  ok(br.made[1].destroyed, 'joiner Peer destroyed');
});

/* ---------- the BroadcastChannel transport, on node's own BroadcastChannel (real time) ---------- */

function wait(ms) { return new Promise(r => setTimeout(r, ms)); }
async function until(fn, ms) { const end = Date.now() + ms; while (Date.now() < end) { if (fn()) return true; await wait(20); } return fn(); }

test('local transport (BroadcastChannel)', async () => {
  if (typeof BroadcastChannel !== 'function') { console.log('  (skipped: no BroadcastChannel in this node)'); return; }
  const code = VSNet.makeCode();
  const mk = (create, storage) => {
    const s = VSNet.open({ code, create, transport: 'local', storage: storage || makeStore() });
    s.log = []; s.msgs = [];
    for (const e of ['open', 'peer', 'drop', 'back', 'close', 'error']) s.on(e, p => s.log.push(e + (e === 'close' ? ':' + p.reason : e === 'error' ? ':' + p.code : '')));
    s.on('msg', m => s.msgs.push(m));
    return s;
  };
  const lone = mk(false);
  ok(await until(() => lone.state === 'closed', 3000), 'join with no room ends');
  eq(lone.log, ['error:noroom', 'close:error'], 'local: noroom');
  const a = mk(true);
  ok(await until(() => a.state === 'waiting', 2000), 'local: creator waiting');
  const dup = mk(true);
  ok(await until(() => dup.state === 'closed', 2000), 'local: second creator ends');
  eq(dup.log, ['error:taken', 'close:error'], 'local: taken');
  const b = mk(false);
  ok(await until(() => a.state === 'linked' && b.state === 'linked', 2000), 'local: linked');
  for (let i = 0; i < 50; i++) { a.send('n', i); b.send('m', { i }); }
  a.send('big', 'w'.repeat(30000));
  ok(await until(() => b.msgs.length === 51 && a.msgs.length === 50, 2000), 'local: all messages arrive');
  ok(b.msgs.slice(0, 50).every((m, i) => m.data === i) && a.msgs.every((m, i) => m.data.i === i), 'local: in order');
  eq(b.msgs[50].data.length, 30000, 'local: big message');
  const c = mk(false);
  ok(await until(() => c.state === 'closed', 3000), 'local: third visitor ends');
  eq(c.log, ['error:full', 'close:error'], 'local: full');
  eq(a.log, ['open', 'peer'], 'local: creator undisturbed');
  b.close();
  ok(await until(() => a.state === 'closed', 2000), 'local: creator told');
  eq(a.log.slice(-1), ['close:left'], 'local: left');
});

/* ---------- run ---------- */
(async () => {
  for (const [name, fn] of tests) {
    const before = failed;
    try { await fn(); }
    catch (e) { failed++; fails.push(name + ': threw ' + (e && e.stack || e)); console.log('  FAIL ' + name + ' threw: ' + (e && e.stack || e)); }
    console.log((failed === before ? 'ok   ' : 'FAIL ') + name);
  }
  console.log('\nnet.test.js: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();
