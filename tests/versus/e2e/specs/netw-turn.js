'use strict';
/* Not a spec. A minimal TURN server (RFC 5766 over UDP, long-term credentials, IPv4) for one test run on this machine, so the
 * game can be tested over a relay although the public servers in PeerJS's defaults are gone. No dependency. Not for production. */
const dgram = require('dgram'), crypto = require('crypto'), os = require('os');
const COOKIE = 0x2112A442, REALM = 'netw', NONCE = 'netw-nonce', USER = 'netw', PASS = 'netw-test';
const KEY = crypto.createHash('md5').update(USER + ':' + REALM + ':' + PASS).digest();

const attr = (t, v) => { const b = Buffer.alloc(4 + Math.ceil(v.length / 4) * 4); b.writeUInt16BE(t, 0); b.writeUInt16BE(v.length, 2); v.copy(b, 4); return b; };
const xaddr = (ip, port) => { const b = Buffer.alloc(8); b[1] = 1; b.writeUInt16BE(port ^ (COOKIE >>> 16), 2); const n = ip.split('.').reduce((a, x) => a * 256 + +x, 0); b.writeUInt32BE((n ^ COOKIE) >>> 0, 4); return b; };
const raddr = b => ({ port: b.readUInt16BE(2) ^ (COOKIE >>> 16), ip: (n => [n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255].join('.'))((b.readUInt32BE(4) ^ COOKIE) >>> 0) });
function msg(type, tx, attrs, sign) {
  let body = Buffer.concat(attrs); const h = Buffer.alloc(20); h.writeUInt16BE(type, 0); h.writeUInt32BE(COOKIE, 4); tx.copy(h, 8);
  if (sign) { h.writeUInt16BE(body.length + 24, 2); body = Buffer.concat([body, attr(0x0008, crypto.createHmac('sha1', KEY).update(Buffer.concat([h, body])).digest())]); }
  h.writeUInt16BE(body.length, 2); return Buffer.concat([h, body]);
}
function parse(m) { const a = {}; for (let i = 20; i + 4 <= m.length;) { const t = m.readUInt16BE(i), l = m.readUInt16BE(i + 2); if (!(t in a)) a[t] = m.subarray(i + 4, i + 4 + l); if (t === 8) { a.signed = i; break; } i += 4 + Math.ceil(l / 4) * 4; } return a; }
function verified(m, a) { if (a.signed == null) return false; const h = Buffer.from(m.subarray(0, a.signed)); h.writeUInt16BE(a.signed - 20 + 24, 2); return crypto.createHmac('sha1', KEY).update(h).digest().equals(a[8]); }
function lanIp() { for (const l of Object.values(os.networkInterfaces())) for (const i of l) if (i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.')) return i.address; throw new Error('no LAN address'); }

/* startTurn() -> { iceServers, stats: { allocations, relayed, bytes, refused }, close() } */
async function startTurn() {
  const ip = lanIp(), srv = dgram.createSocket('udp4'), allocs = new Map(), stats = { allocations: 0, relayed: 0, bytes: 0, refused: 0 };
  const life = () => { const b = Buffer.alloc(4); b.writeUInt32BE(600); return attr(0x000D, b); };
  srv.on('message', async (m, r) => {
    const id = r.address + ':' + r.port, al = allocs.get(id), out = b => srv.send(b, r.port, r.address, () => {});
    if (m.length >= 4 && (m[0] & 0xC0) === 0x40) { const p = al && al.chan.get(m.readUInt16BE(0)), l = m.readUInt16BE(2); if (p) { stats.relayed++; stats.bytes += l; al.sock.send(m.subarray(4, 4 + l), p.port, p.ip, () => {}); } return; }
    if (m.length < 20 || m.readUInt32BE(4) !== COOKIE) return;
    const type = m.readUInt16BE(0), tx = m.subarray(8, 20), a = parse(m);
    if (type === 0x0001) return out(msg(0x0101, tx, [attr(0x0020, xaddr(r.address, r.port))]));
    if (type === 0x0016) { if (al && a[0x12] && a[0x13]) { const p = raddr(a[0x12]); if (al.perm.has(p.ip)) { stats.relayed++; stats.bytes += a[0x13].length; al.sock.send(a[0x13], p.port, p.ip, () => {}); } } return; }
    if (![3, 4, 8, 9].includes(type)) return;
    if (!verified(m, a)) { stats.refused++; return out(msg(type | 0x0110, tx, [attr(0x0009, Buffer.concat([Buffer.from([0, 0, 4, 1]), Buffer.from('Unauthorized')])), attr(0x0014, Buffer.from(REALM)), attr(0x0015, Buffer.from(NONCE))])); }
    if (type === 3) {
      let x = al;
      if (!x) {
        x = { sock: dgram.createSocket('udp4'), chan: new Map(), perm: new Set(), back: new Map() }; allocs.set(id, x); stats.allocations++;
        x.sock.on('error', () => {});
        x.sock.on('message', (d, q) => { if (!x.perm.has(q.address)) return; const c = x.back.get(q.address + ':' + q.port);
          if (c) { const h = Buffer.alloc(4); h.writeUInt16BE(c, 0); h.writeUInt16BE(d.length, 2); out(Buffer.concat([h, d])); }
          else out(msg(0x0017, crypto.randomBytes(12), [attr(0x0012, xaddr(q.address, q.port)), attr(0x0013, d)])); });
        x.ready = new Promise(ok => x.sock.bind(0, ip, ok));
      }
      await x.ready;
      return out(msg(0x0103, tx, [attr(0x0016, xaddr(ip, x.sock.address().port)), attr(0x0020, xaddr(r.address, r.port)), life()], true));
    }
    if (!al) return out(msg(type | 0x0110, tx, [attr(0x0009, Buffer.from([0, 0, 4, 37]))], true));
    if (type === 4) { if (a[0x0D] && a[0x0D].readUInt32BE(0) === 0) { try { al.sock.close(); } catch (e) {} allocs.delete(id); } return out(msg(0x0104, tx, [life()], true)); }
    const p = raddr(a[0x12]); al.perm.add(p.ip);
    if (type === 9) { const c = a[0x0C].readUInt16BE(0); al.chan.set(c, p); al.back.set(p.ip + ':' + p.port, c); }
    out(msg(type | 0x0100, tx, [], true));
  });
  await new Promise((ok, no) => { srv.once('error', no); srv.bind(0, ip, ok); });
  return { iceServers: [{ urls: 'turn:' + ip + ':' + srv.address().port, username: USER, credential: PASS }], stats,
    close() { for (const x of allocs.values()) { try { x.sock.close(); } catch (e) {} } try { srv.close(); } catch (e) {} } };
}
module.exports = { startTurn };
