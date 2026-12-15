const fs = require('fs'), p = require('path').join(__dirname, '..', '..', 'defend', 'sim.js');
let s = fs.readFileSync(p, 'utf8'); const crlf = s.includes('\r\n'); if (crlf) s = s.replace(/\r\n/g, '\n');
const rep = (a, b) => { if (s.split(a).length !== 2) throw new Error('target not unique/found: ' + a.slice(0, 60)); s = s.replace(a, () => b); };
rep("startCp: 6, inc: .265, incB: .8, ", "startCp: 6, inc: .29, incB: .8,  ");
rep("ringS: .03, ring2: .2, ", "ringS: .02, ring2: .2, ");
rep("incE0: .4, incE1: 1.4, incM: .6, incX: .15, incS: 30, incA: 1, // incident rings: evidence, mandate if you called it, mandate lost if ignored, days the region stays in view",
    "incE0: .15, incE1: .4, incM: .15, incX: .03, incS: 30,       // incident rings: evidence, mandate if you called it, mandate lost if ignored, days the region stays in view");
rep("if (T.incA) D.aud[b.k] = Math.max(D.aud[b.k], g.day + T.incS); else D.see[b.k] = Math.max(D.see[b.k], g.day + T.incS);", "D.see[b.k] = Math.max(D.see[b.k], g.day + T.incS);   // you see the region clearly for a while; unlike an audit, nobody is on site to slow the model down");
fs.writeFileSync(p, crlf ? s.replace(/\n/g, '\r\n') : s);
