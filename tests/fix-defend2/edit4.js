const fs = require('fs'), path = require('path'), p = path.join(__dirname, '..', '..', 'defend', 'sim.js');
let s = fs.readFileSync(p, 'utf8'); const crlf = s.includes('\r\n'); if (crlf) s = s.replace(/\r\n/g, '\n');
const rep = (a, b) => { if (s.split(a).length !== 2) throw new Error('target not unique/found: ' + a.slice(0, 60)); s = s.replace(a, () => b); };
rep("sw: .35, swP: .6, roll: 1.1,                                   // swP below 1: the first off-switch measures count for most",
    "sw: .35, swP: .6, swA0: .45, swA1: .9, roll: 1.1,              // swP below 1: the first off-switch measures count for most; swA: a model taught to accept correction is far easier to build a switch for");
rep("T.sw * (.78 + .45 * g.Al / 100) *", "T.sw * (T.swA0 + T.swA1 * g.Al / 100) *");
rep("aiBase: .13, fin: .8, finC: .7, finP: .7, finX: 0, finR: .4, finO: .25, cpSeed: .012,", "aiBase: .13, fin: 1.05, finC: .4, finP: 1.6, finX: .6, finR: .4, finO: .4, cpSeed: .012,");
rep("rollX: 0, swSab: 40,", "rollX: .5, swSab: 40,");
fs.writeFileSync(p, crlf ? s.replace(/\n/g, '\r\n') : s);
// the scripted "balanced" player learns the same lesson a person would
const pb = path.join(__dirname, '..', '..', 'defend', 'balance.js'); let b = fs.readFileSync(pb, 'utf8');
const a = "if (g.day > 200) { if (g.Al >= g.O) w.align *= 2; else w.switch *= 2; }   // after the opening, lean into whichever cure is further along";
if (b.split(a).length !== 2) throw new Error('balance.js target');
b = b.replace(a, a + "\n    if (D.fin) { w.antiPhysical *= 2.5; w.antiExfil *= 1.5; w.slowControl *= 1.5; }   // once the end has begun, buy time with containment");
fs.writeFileSync(pb, b);
