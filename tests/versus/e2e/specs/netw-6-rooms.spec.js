'use strict';
/* netw 6: rooms. Third visitors, codes that do not exist, two creators on one code, versions, how codes may be typed,
 * a room nobody joins, a creator who leaves first. Results: out/netw/rooms-*.json */
const { test, expect, arm, fault, killBroker, net, drain, startMatch, tryBuy, state, sleep, save, waitNet, agree, recovered, L, SEL, waitFn,
  openVersus, createRoom, joinRoom, waitLinked, ready, waitForPlay, leave, visitor, enter, outcome, joinTry } = require('./netw-lib');

const two = (rig, o) => rig.twoPlayers(Object.assign({ browserType: 'chromium', transport: 'peer' }, o || {}));
const back = async p => { await p.locator('#vsBack').click(); await p.locator('#vsCreate').waitFor({ state: 'visible', timeout: 5000 }); };

test('netw rooms: a third visitor while two are linked, in the lobby and in a game', async ({ rig }) => {
  test.setTimeout(200000);
  const s = await two(rig); await arm(s, {}); const out = {};
  const code = await createRoom(s.a, { name: 'Ada', timeout: 60000 }); await joinRoom(s.b, code, { name: 'Bob', timeout: 60000 }); await waitLinked(s.a);
  const c = await visitor(s); await enter(c, s.baseURL);
  out.lobby = await joinTry(c, code, 'Eve');
  expect(out.lobby.kind).toBe('msg'); expect(out.lobby.title).toBe('Room is full'); expect(out.lobby.buttons).toEqual(['Back']);
  let sa = await state(s.a), sb = await state(s.b);
  expect(sa.lobby.status).toMatch(/^Connected/); expect(sb.lobby.status).toMatch(/^Connected/); expect(sa.lobby.theirName).toBe('Bob');
  await ready(s.a); await ready(s.b); await Promise.all([waitForPlay(s.a), waitForPlay(s.b)]);
  await sleep(3000);
  await back(c); out.game = await joinTry(c, code, 'Eve');
  expect(out.game.kind).toBe('msg'); expect(out.game.title).toBe('Room is full');
  // by link as well
  await enter(c, s.baseURL, 'room=' + code); await c.locator('#vsJoinC').click(); out.link = await outcome(c, 45000);
  expect(out.link.title).toBe('Room is full');
  const r = await recovered(s.b, s.a, 30000); out.undisturbed = { ms: r.ms, drops: (await drain(s.a)).ev.filter(e => e.e === 'drop').length + (await drain(s.b)).ev.filter(e => e.e === 'drop').length };
  expect(out.undisturbed.drops, 'the two players never lost their link').toBe(0);
  save('rooms-third-linked', out); console.log('  [third/linked] ' + JSON.stringify(out));
});

test('netw rooms: a third visitor while the joiner is dropped (lobby, then game)', async ({ rig }) => {
  test.setTimeout(240000);
  const s = await two(rig); await arm(s, {}); const out = {};
  const code = await createRoom(s.a, { name: 'Ada', timeout: 60000 }); await joinRoom(s.b, code, { name: 'Bob', timeout: 60000 }); await waitLinked(s.a);
  const c = await visitor(s); await enter(c, s.baseURL);
  const dropB = async on => { await fault(s.b, on ? { mode: 'drop', brokerDown: 'refuse' } : { mode: '', brokerDown: '' }); if (on) await killBroker(s.b); };
  // lobby
  await dropB(true);
  await waitNet(s.a, n => n.state === 'dropped', 15000, 'creator sees the joiner drop');
  out.lobbyStatus = (await state(s.a)).lobby.status; expect(out.lobbyStatus).toBe('Bob dropped out. Waiting for them to come back.');
  out.lobby = await joinTry(c, code, 'Eve');
  expect(out.lobby.kind, 'the seat is kept for the dropped player: ' + JSON.stringify(out.lobby)).toBe('msg'); expect(out.lobby.title).toBe('Room is full');
  let t = Date.now(); await dropB(false);
  await waitNet(s.a, n => n.state === 'linked', 30000, 'joiner back in the lobby'); await waitNet(s.b, n => n.state === 'linked', 30000, 'joiner linked'); out.lobbyBackMs = Date.now() - t;
  expect((await state(s.a)).lobby.theirName).toBe('Bob');
  // game
  await ready(s.a); await ready(s.b); await Promise.all([waitForPlay(s.a), waitForPlay(s.b)]); await sleep(3000);
  await dropB(true);
  await waitNet(s.a, n => n.phase === 'dropped', 15000, 'lab sees the AI drop');
  await back(c); out.game = await joinTry(c, code, 'Eve');
  expect(out.game.kind).toBe('msg'); expect(out.game.title).toBe('Room is full');
  expect((await net(s.a)).phase, 'the visitor did not take the seat').toBe('dropped');
  t = Date.now(); await dropB(false);
  const r = await recovered(s.b, s.a, 40000); out.gameBackMs = Date.now() - t;
  expect(r.over || null).toBeNull();
  save('rooms-third-dropped', out); console.log('  [third/dropped] ' + JSON.stringify(out));
});

test('netw rooms: a stranger arrives before the friend: who gets the seat, and what is left of the room', async ({ rig }) => {
  test.setTimeout(300000);
  const s = await two(rig); await arm(s, {}); const out = {};
  // ---- 1. the stranger joins first and stays
  let code = await createRoom(s.a, { name: 'Ada', timeout: 60000 });
  const c = await visitor(s); await enter(c, s.baseURL);
  out.stranger = await joinTry(c, code, 'Eve'); expect(out.stranger.kind).toBe('linked');
  await waitLinked(s.a); expect((await state(s.a)).lobby.theirName).toBe('Eve');
  await openVersus(s.b); out.friend = await joinTry(s.b, code, 'Bob');
  expect(out.friend.kind).toBe('msg'); expect(out.friend.title).toBe('Room is full');
  // ---- 2. the stranger leaves politely: the room is closed for good, the creator has to make a new one and send a new link
  await c.locator('#vsLeave').click();
  await L(s.a, 'waitMsg').waitFor({ state: 'visible', timeout: 15000 });
  const sa = await state(s.a); out.creatorAfterLeave = sa.message; expect(sa.message.title).toBe('Room closed'); expect(sa.message.text).toBe('Eve left the room.');
  await back(s.b); out.friendAfterLeave = await joinTry(s.b, code, 'Bob');
  expect(out.friendAfterLeave.kind).toBe('msg'); expect(out.friendAfterLeave.title).toBe('Room not found');
  // ---- 3. a new room; the stranger joins and closes the tab without leaving
  await s.a.locator('#vsNew').click(); const o2 = await outcome(s.a, 45000, false); code = o2.title; expect(o2.kind).toBe('lobby');
  await enter(c, s.baseURL); expect((await joinTry(c, code, 'Eve')).kind).toBe('linked'); await waitLinked(s.a);
  const t0 = Date.now(); await c.context().close();
  await waitNet(s.a, n => n.state === 'dropped', 15000, 'creator notices'); out.noticeMs = Date.now() - t0;
  out.creatorWaiting = (await state(s.a)).lobby.status;
  await back(s.b); out.friendWhileDropped = await joinTry(s.b, code, 'Bob'); out.friendWhileDropped.at = Date.now() - t0;
  expect(out.friendWhileDropped.title, 'the seat is held for the stranger who is gone').toBe('Room is full');
  await L(s.a, 'waitMsg').waitFor({ state: 'visible', timeout: 80000 }); out.roomDeadMs = Date.now() - t0;
  out.creatorEnd = (await state(s.a)).message; expect(out.creatorEnd.title).toBe('Link lost');
  await back(s.b); out.friendAfterDead = await joinTry(s.b, code, 'Bob'); expect(out.friendAfterDead.title).toBe('Room not found');
  save('rooms-stranger-first', out); console.log('  [stranger first] ' + JSON.stringify(out));
});

test('netw rooms: codes that do not exist, bad codes, lowercase and spaced codes, a creator who left', async ({ rig }) => {
  test.setTimeout(240000);
  const s = await two(rig); await arm(s, {}); const out = { typed: [] };
  await openVersus(s.b);
  // not a code at all: answered on the spot, nothing goes to the service
  for (const bad of ['ABC', 'ABCDEF', 'AB1DE', 'ABCDI', 'ABLDE', '']) { await s.b.locator('#vsCode').fill(bad); await s.b.locator('#vsJoin').click(); const o = await outcome(s.b, 3000); out.typed.push({ bad, kind: o.kind, msg: o.msg }); expect(o.kind).toBe('inline'); }
  expect((await drain(s.b)).ws.length, 'no socket was opened for a bad code').toBe(0);
  // a well-formed code nobody has
  out.none = await joinTry(s.b, 'ZZZQX', 'Bob'); expect(out.none.kind).toBe('msg'); expect(out.none.title).toBe('Room not found'); expect(out.none.buttons).toEqual(['Try again', 'Back']);
  await sleep(15000);                                    // asked again within seconds the public broker says nothing: see 'an unknown code ten times' below
  await s.b.locator('#vsRetry').click(); out.noneAgain = await outcome(s.b, 45000); expect(out.noneAgain.title).toBe('Room not found');
  await back(s.b); expect(await s.b.locator('#vsCode').inputValue(), 'the code is kept in the field').toBe('ZZZQX');
  // a real room, typed badly
  const code = await createRoom(s.a, { name: 'Ada', timeout: 60000 });
  const forms = [code.toLowerCase(), ' ' + code.toLowerCase() + ' ', code.slice(0, 2) + ' ' + code.slice(2), (code.slice(0, 2) + '-' + code.slice(2, 4) + ' ' + code.slice(4)).toLowerCase()];
  out.forms = [];
  for (const f of forms) {
    const o = await joinTry(s.b, f, 'Bob'); out.forms.push({ typed: f, kind: o.kind, title: o.title, ms: o.ms });
    expect(o.kind, 'typed "' + f + '"').toBe('linked'); expect(o.title).toBe(code); await waitLinked(s.a);
    await s.b.locator('#vsLeave').click();                 // leaving closes the room for the creator: make a new one for the next form
    await L(s.a, 'waitMsg').waitFor({ state: 'visible', timeout: 15000 });
    if (f !== forms[forms.length - 1]) break;
  }
  // (only the first form goes through the same room; the others each need a room, see the loop below)
  for (const mk of [c => ' ' + c.toLowerCase() + ' ', c => c.slice(0, 2) + ' ' + c.slice(2), c => (c.slice(0, 2) + '-' + c.slice(2, 4) + ' ' + c.slice(4)).toLowerCase()]) {
    await s.a.locator('#vsNew').click(); const lob = await outcome(s.a, 45000, false); expect(lob.kind).toBe('lobby'); const c2 = lob.title, f = mk(c2);
    await s.b.locator('#modc [data-m="vs"]').click({ timeout: 8000 }).catch(() => {}); await s.b.locator('#vsCreate').waitFor({ state: 'visible', timeout: 10000 });
    const o = await joinTry(s.b, f, 'Bob'); out.forms.push({ typed: f, kind: o.kind, title: o.title, ms: o.ms });
    expect(o.kind, 'typed "' + f + '"').toBe('linked'); expect(o.title).toBe(c2); await waitLinked(s.a);
    await s.b.locator('#vsLeave').click(); await L(s.a, 'waitMsg').waitFor({ state: 'visible', timeout: 15000 });
  }
  // a lowercase link
  await s.a.locator('#vsNew').click(); let lob = await outcome(s.a, 45000, false); const c3 = lob.title;
  await s.b.goto(s.baseURL + '/?room=' + c3.toLowerCase(), { waitUntil: 'domcontentloaded' }); await s.b.locator('#vsJoinC').click({ timeout: 20000 });
  out.lowerLink = await outcome(s.b, 45000); expect(out.lowerLink.kind).toBe('linked'); expect(out.lowerLink.title).toBe(c3);
  // the creator leaves; the joiner is told; a later visitor finds nothing
  await s.a.locator('#vsLeave').click();
  await L(s.b, 'waitMsg').waitFor({ state: 'visible', timeout: 15000 }); out.joinerToldCreatorLeft = (await state(s.b)).message;
  expect(out.joinerToldCreatorLeft.title).toBe('Room closed'); expect(out.joinerToldCreatorLeft.text).toBe('Ada left the room.');
  // a creator who leaves before anybody came
  await s.a.locator('#modc [data-m="vs"]').click({ timeout: 8000 }); await s.a.locator('#vsCreate').click(); lob = await outcome(s.a, 45000, false); const c4 = lob.title;
  await s.a.locator('#vsLeave').click(); await sleep(1500);
  await s.b.locator('#vsBack').click(); await s.b.locator('#modc [data-m="vs"]').click({ timeout: 8000 }); await s.b.locator('#vsCreate').waitFor({ state: 'visible' });
  out.creatorLeftFirst = await joinTry(s.b, c4, 'Bob'); expect(out.creatorLeftFirst.title).toBe('Room not found');
  // a creator who closes the tab before anybody came
  await s.a.locator('#modc [data-m="vs"]').click({ timeout: 8000 }); await s.a.locator('#vsCreate').click(); lob = await outcome(s.a, 45000, false); const c5 = lob.title;
  await s.a.close(); await sleep(1500);
  await back(s.b); out.creatorClosedTab = await joinTry(s.b, c5, 'Bob'); expect(out.creatorClosedTab.title).toBe('Room not found');
  save('rooms-codes', out); console.log('  [codes] ' + JSON.stringify(out));
});

test('netw rooms: two creators on one code', async ({ rig }) => {
  test.setTimeout(180000);
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ'; let forced = ''; for (let i = 0; i < 5; i++) forced += A[Math.floor(Math.random() * A.length)];
  const s = await two(rig); await arm(s, { codes: [forced] }); const out = { forced };
  const c1 = await createRoom(s.a, { name: 'Ada', timeout: 60000 }); expect(c1).toBe(forced);
  const t = Date.now(); const c2 = await createRoom(s.b, { name: 'Bob', timeout: 60000 }); out.secondMs = Date.now() - t; out.second = c2;
  expect(c2, 'the second creator quietly got another code').not.toBe(forced);
  out.evB = (await drain(s.b)).ev.map(e => e.e + ' ' + e.p);
  expect(out.evB.filter(e => /^error .*taken/.test(e)).length).toBe(1);
  // both rooms work: a visitor joins each, and lands with the right creator
  const c = await visitor(s); await enter(c, s.baseURL); expect((await joinTry(c, forced, 'Eve')).kind).toBe('linked'); await waitLinked(s.a);
  expect((await state(s.a)).lobby.theirName).toBe('Eve'); expect((await state(c)).lobby.theirName).toBe('Ada');
  const d = await visitor(s); await enter(d, s.baseURL); expect((await joinTry(d, c2, 'Dan')).kind).toBe('linked'); await waitLinked(s.b);
  expect((await state(s.b)).lobby.theirName).toBe('Dan'); expect((await state(d)).lobby.theirName).toBe('Bob');
  save('rooms-collide', out); console.log('  [collide] ' + JSON.stringify(out));
});

test('netw rooms: two creators on one code, every code taken (7 tries)', async ({ rig }) => {
  test.setTimeout(180000);
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ'; let forced = ''; for (let i = 0; i < 5; i++) forced += A[Math.floor(Math.random() * A.length)];
  const s = await two(rig); await arm(s, { codes: [forced] }, { codes: Array(12).fill(forced) }); const out = { forced };
  await createRoom(s.a, { name: 'Ada', timeout: 60000 });
  await openVersus(s.b); const t = Date.now(); await s.b.locator('#vsCreate').click(); out.res = await outcome(s.b, 90000, false); out.ms = Date.now() - t;
  out.tries = (await drain(s.b)).ev.filter(e => e.e === 'OPEN').length;
  save('rooms-collide-all', out); console.log('  [collide all] ' + JSON.stringify(out));
  expect(out.res.kind).toBe('msg'); expect(out.res.title).toBe('No free room'); expect(out.tries).toBe(7);
  expect((await state(s.a)).lobby.code, 'the first room is untouched').toBe(forced);
});

test('netw rooms: a version mismatch', async ({ rig }) => {
  test.setTimeout(180000);
  const s = await two(rig); await arm(s, {}); const out = {};
  const code = await createRoom(s.a, { name: 'Ada', timeout: 60000 });
  // VSNet.V is a copy: changing it on a page changes nothing on the wire
  await openVersus(s.b); await s.b.evaluate(() => { window.VSNet.V = 2; });
  out.apiV = await joinTry(s.b, code, 'Bob'); expect(out.apiV.kind, 'VSNet.V = 2 on the page is not what is sent').toBe('linked'); await waitLinked(s.a);
  await s.b.locator('#vsLeave').click(); await L(s.a, 'waitMsg').waitFor({ state: 'visible', timeout: 15000 });
  await s.a.locator('#vsNew').click(); const lob = await outcome(s.a, 45000, false); const c2 = lob.title;
  // the real thing: the joiner's hello says version 2
  await s.b.locator('#modc [data-m="vs"]').click({ timeout: 8000 }); await s.b.locator('#vsCreate').waitFor({ state: 'visible' });
  await fault(s.b, { hiV: 2 });
  out.wire = await joinTry(s.b, c2, 'Bob'); expect(await s.b.evaluate(() => window.__nw.rewrote), 'the hello really was rewritten').toBe(1);
  expect(out.wire.kind).toBe('msg'); expect(out.wire.title).toBe('Different versions'); expect(out.wire.buttons).toEqual(['Refresh the page', 'Back']);
  const sa = await state(s.a); out.creator = sa.lobby; expect(sa.lobby.status, 'the creator is not told, and the room stays open').toMatch(/^Waiting for the other player/);
  // the room is still good for somebody with the right version
  await fault(s.b, { hiV: 0 }); await back(s.b); out.after = await joinTry(s.b, c2, 'Bob'); expect(out.after.kind).toBe('linked');
  save('rooms-version', out); console.log('  [version] ' + JSON.stringify(out));
});

test('netw rooms: a room left open for 15 minutes with nobody joining', async ({ rig }) => {
  const MIN = +(process.env.NETW_IDLE_MIN || 15);
  test.setTimeout(MIN * 60000 + 180000);
  // a real outage of this machine's internet during the 15 minutes makes Chromium log failed broker sockets: that is the network, not the game
  const s = await two(rig, { ignoreErrors: [/WebSocket connection to 'wss:\/\/0\.peerjs\.com/i, /ERR_INTERNET_DISCONNECTED/i, /ERR_NAME_NOT_RESOLVED/i, /ERR_NETWORK_CHANGED/i] }); await arm(s, {}); const out = { samples: [] };
  const code = await createRoom(s.a, { name: 'Ada', timeout: 60000 }); const t0 = Date.now();
  while (Date.now() - t0 < MIN * 60000) { await sleep(30000); const n = await net(s.a), st = await state(s.a);
    out.samples.push({ at: Math.round((Date.now() - t0) / 1000), state: n.state, brokerOpen: n.brokerOpen, status: st.lobby && st.lobby.status, msg: st.message }); expect(st.lobby, 'still in the lobby at ' + out.samples[out.samples.length - 1].at + ' s').not.toBeNull(); }
  const log = await drain(s.a); out.ws = log.ws.filter(w => !w.msg); out.ev = log.ev;
  const o = await (async () => { await openVersus(s.b); return joinTry(s.b, code, 'Bob'); })(); out.join = o;
  save('rooms-idle', out); console.log('  [idle ' + MIN + ' min] sockets ' + JSON.stringify(out.ws) + ' join ' + JSON.stringify(o));
  expect(o.kind).toBe('linked'); await waitLinked(s.a); expect((await state(s.a)).lobby.theirName).toBe('Bob');
});

/* An unknown code, asked for over and over: how long until the player hears "Room not found", and what the broker said meanwhile.
 * PeerJS only knows that a room is missing when the broker sends EXPIRE for the offer.
 * Fixed Dec 16 (a silent broker is now reported as "Room not found", "No answer from that room."). Broker behaviour: the public broker sends EXPIRE for a missing id once; asked for the same id again within a
 * few seconds it stays silent (seen with plain PeerJS, no game code), and the player still waits 20 s, but is no longer told
 * "Connection service too slow". */
test('netw rooms: an unknown code ten times, how fast and how reliably is it reported', async ({ rig }) => {
  test.setTimeout(400000);
  const s = await two(rig); await arm(s, {}); const out = { tries: [] };
  await openVersus(s.b);
  for (let i = 0; i < 10; i++) {
    const t0 = Date.now(), o = i % 2 ? (await s.b.locator('#vsRetry').click(), await outcome(s.b, 45000)) : await joinTry(s.b, 'ZZZQX', 'Bob');
    const log = await drain(s.b); out.tries.push({ how: i % 2 ? 'try again' : 'join', title: o.title, ms: Date.now() - t0, ws: log.ws.map(w => (w.msg ? w.msg : w.opened ? 'opened' : w.closed ? 'closed ' + w.closed : 'new') + '@' + (w.t - t0)), ev: log.ev.map(e => e.e + '@' + (e.t - t0)) });
    if (i % 2) await back(s.b); await sleep(1500);
  }
  save('rooms-unknown', out); console.log('  [unknown x10] ' + JSON.stringify(out.tries));
  const bad = out.tries.filter(t => t.title !== 'Room not found'); expect(bad.length, JSON.stringify(bad)).toBe(0);
});
