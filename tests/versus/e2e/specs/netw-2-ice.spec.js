'use strict';
/* netw 2: the ICE servers PeerJS ships by default, probed one URL at a time with a plain RTCPeerConnection on a blank page
 * (no game code, no init script). Controls: Google's STUN (DNS + UDP out work) and a public TURN service that is not in the
 * game (the probe can gather a relay candidate if a server answers). Results: out/netw/ice-probe.json */
const pw = require('@playwright/test');
const dns = require('dns').promises, fs = require('fs'), path = require('path');
const { startServer, save, ROOT } = require('./netw-lib');
const { test, expect } = pw;

test('netw ice probe: each default PeerJS server on its own', async () => {
  test.setTimeout(240000);
  const src = fs.readFileSync(path.join(ROOT, 'versus/vendor/peerjs.min.js'), 'utf8');
  const turns = src.match(/turn:[a-z0-9.\-]+:\d+(\?transport=\w+)?/g), stuns = src.match(/stun:[a-z0-9.\-]+:\d+/g);
  const user = /username:"([^"]+)",credential:"([^"]+)"/.exec(src);
  const cred = { username: user[1], credential: user[2] }, open = { username: 'openrelayproject', credential: 'openrelayproject' };
  const cases = [...stuns.map(u => ({ name: 'default ' + u, urls: u, policy: 'all' })),
    ...turns.flatMap(u => [{ name: 'default ' + u, urls: u, policy: 'relay', ...cred }, { name: 'default host over tcp ' + u, urls: u + '?transport=tcp', policy: 'relay', ...cred }]),
    { name: 'control openrelay udp 80', urls: 'turn:openrelay.metered.ca:80', policy: 'relay', ...open },
    { name: 'control openrelay tcp 443', urls: 'turn:openrelay.metered.ca:443?transport=tcp', policy: 'relay', ...open }];
  const out = { at: new Date().toISOString(), dns: {}, runs: [] };
  for (const h of [...new Set([...turns, ...stuns].map(u => u.split(':')[1])), 'turn.peerjs.com', '0.peerjs.com', 'openrelay.metered.ca']) {
    out.dns[h] = {};
    out.dns[h].system = await dns.lookup(h, { all: true }).then(r => r.map(x => x.address).join(','), e => e.code);
    for (const ns of ['1.1.1.1', '8.8.8.8']) { const r = new dns.Resolver({ timeout: 4000, tries: 2 }); r.setServers([ns]); out.dns[h][ns] = await r.resolve4(h).then(a => a.join(','), e => e.code); }
  }
  const server = await startServer(), browser = await pw.chromium.launch();
  try {
    const page = await (await browser.newContext()).newPage();
    await page.route('**/blank-ice', r => r.fulfill({ contentType: 'text/html', body: '<title>ice</title>' }));
    await page.goto(server.url + '/blank-ice');
    for (let round = 1; round <= 2; round++) for (const c of cases) {
      const r = await page.evaluate(async c => {
        const s = { urls: c.urls }; if (c.username) { s.username = c.username; s.credential = c.credential; }
        const pc = new RTCPeerConnection({ iceServers: [s], iceTransportPolicy: c.policy }), t0 = performance.now(), at = () => Math.round(performance.now() - t0), types = [], errors = [];
        let done; const p = new Promise(r => { done = r; setTimeout(() => r('timeout'), 20000); });
        pc.onicecandidate = e => { if (e.candidate && e.candidate.candidate) types.push(e.candidate.type + '/' + e.candidate.protocol + '@' + at()); else if (!e.candidate) done('complete'); };
        pc.onicecandidateerror = e => errors.push(e.errorCode + ' ' + e.errorText + ' ' + e.url + ' @' + at());
        pc.createDataChannel('x'); await pc.setLocalDescription(await pc.createOffer());
        const end = await p; const ms = at(); pc.close(); return { end, ms, types, errors };
      }, c);
      out.runs.push({ round, name: c.name, ...r }); console.log('  [ice ' + round + '] ' + c.name + ' ' + JSON.stringify(r));
    }
  } finally { await browser.close(); }
  save('ice-probe', out); console.log('  [dns] ' + JSON.stringify(out.dns));
  expect(out.runs.some(r => r.name.startsWith('default stun') && r.types.some(t => t.startsWith('srflx'))), 'control: the network works (STUN gives a public address)').toBe(true);
  // BUG: no default TURN server gives a relay candidate. Turn this around when the game ships working ones.
  expect(out.runs.filter(r => /^default.*turn:/.test(r.name) && r.types.some(t => t.startsWith('relay'))).length).toBe(0);
});
