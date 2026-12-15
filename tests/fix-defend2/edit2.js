const fs = require('fs'), p = require('path').join(__dirname, '..', '..', 'defend', 'sim.js');
let s = fs.readFileSync(p, 'utf8'); const crlf = s.includes('\r\n'); if (crlf) s = s.replace(/\r\n/g, '\n');
const rep = (a, b) => { if (s.split(a).length !== 2) throw new Error('target not unique/found: ' + a.slice(0, 60)); s = s.replace(a, () => b); };
rep("ringP: 1 / 30, ring2: .3, ringL: 1,                          // funding rings: chance per day, chance of a +2, late-game extra", "ringS: .03, ring2: .2,                                       // funding rings: a small bonus worth this share of your budget income; chance one is a +2");
rep("if (Math.random() < T.ringP) emit('ring', { kind: 'fund', k: Math.random() * N | 0, v: 1 + (Math.random() < T.ring2 ? 1 : 0) + (g.day >= 500 ? T.ringL : 0) });",
    "if (Math.random() < T.ringS * income() / (1 + T.ring2)) emit('ring', { kind: 'fund', k: Math.random() * N | 0, v: 1 + (Math.random() < T.ring2 ? 1 : 0) });");
fs.writeFileSync(p, crlf ? s.replace(/\n/g, '\r\n') : s);
