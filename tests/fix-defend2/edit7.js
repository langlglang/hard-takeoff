const fs = require('fs'), path = require('path'), p = path.join(__dirname, '..', '..', 'defend', 'sim.js');
let s = fs.readFileSync(p, 'utf8'); const crlf = s.includes('\r\n'); if (crlf) s = s.replace(/\r\n/g, '\n');
const rep = (a, b) => { if (s.split(a).length !== 2) throw new Error('target not unique/found: ' + a.slice(0, 60)); s = s.replace(a, () => b); };
rep("ai: 1.25, m: 58,", "ai: 1.43, m: 58,"); rep("ai: 1.315, m: 55,", "ai: 1.47, m: 55,"); rep("ai: 1.445, m: 52,", "ai: 1.625, m: 52,");
rep("fin: .5, inc: .975, origins: ['sv', 'bj']", "fin: .5, inc: .97, origins: ['sv', 'bj']"); rep("fin: .5, inc: 1.01, origins", "fin: .5, inc: 1, origins");
rep("fin: .46, inc: 2.03, origins", "fin: .46, inc: 2.1, origins"); rep("fin: .46, inc: .59, origins", "fin: .46, inc: .58, origins");
fs.writeFileSync(p, crlf ? s.replace(/\n/g, '\r\n') : s);
