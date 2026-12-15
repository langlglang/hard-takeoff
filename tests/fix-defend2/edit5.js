const fs = require('fs'), path = require('path'), p = path.join(__dirname, '..', '..', 'defend', 'sim.js');
let s = fs.readFileSync(p, 'utf8'); const crlf = s.includes('\r\n'); if (crlf) s = s.replace(/\r\n/g, '\n');
const rep = (a, b) => { if (s.split(a).length !== 2) throw new Error('target not unique/found: ' + a.slice(0, 60)); s = s.replace(a, () => b); };
rep("sw: .35, swP: .6, swA0: .45, swA1: .9, roll: 1.1, ", "sw: .55, swP: .6, swA0: .3, swA1: 1, roll: 1.1,   ");
fs.writeFileSync(p, crlf ? s.replace(/\n/g, '\r\n') : s);
