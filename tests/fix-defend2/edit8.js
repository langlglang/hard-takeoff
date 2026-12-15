const fs = require('fs'), path = require('path'), p = path.join(__dirname, '..', '..', 'defend', 'sim.js');
let s = fs.readFileSync(p, 'utf8'); const crlf = s.includes('\r\n'); if (crlf) s = s.replace(/\r\n/g, '\n');
const rep = (a, b) => { if (s.split(a).length !== 2) throw new Error('target not unique/found: ' + a.slice(0, 60)); s = s.replace(a, () => b); };
rep("startCp: 6, inc: .29, incB: .8,  ", "startCp: 6, inc: .281, incB: .8, ");
rep("ringS: .02, ring2: .2,                                       // funding rings: a small bonus worth this share of your budget income; chance one is a +2",
    "ringS: .05, ring2: .2, ringK: .8,                            // funding rings carry this share of your income; chance one is a +2; a grant you do not chase still mostly arrives (ringK), so tapping is a small bonus");
rep("incE0: .15, incE1: .4, incM: .15, incX: .03, incS: 30, ", "incE0: .15, incE1: .4, incM: .1, incX: .02, incS: 30,  ");
rep("function expire(b) { const D = H.G.def; if (b.kind !== 'inc' || H.G.over) return null; D.inc.x++;",
    "function expire(b) { const g = H.G; if (!g || g.over || !b) return null; const D = g.def;\n      if (b.kind === 'fund') { g.cp += T.ringK * Math.max(0, +b.v || 0); return null; }   // the grant comes through anyway, minus what chasing it would have added\n      if (b.kind !== 'inc' || !(b.k >= 0 && b.k < N)) return null; D.inc.x++;");
fs.writeFileSync(p, crlf ? s.replace(/\n/g, '\r\n') : s);
