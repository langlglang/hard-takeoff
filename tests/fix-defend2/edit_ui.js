const fs = require('fs'), path = require('path'), p = path.join(__dirname, '..', '..', 'defend', 'defend.js');
let s = fs.readFileSync(p, 'utf8'); const crlf = s.includes('\r\n'); if (crlf) s = s.replace(/\r\n/g, '\n');
const rep = (a, b) => { if (s.split(a).length !== 2) throw new Error('target not unique/found: ' + a.slice(0, 60)); s = s.replace(a, () => b); };
rep(": 'After <em>' + dur + '</em> your mandate ran out and governments pulled your funding. ' + nm + ' already controlled '",
    ": R.timeUp ? 'After <em>' + dur + '</em> the model was neither fixed nor switched off, and governments stopped paying for the watch. ' + nm + ' controlled ' + pc(R.wC) + ' of the world. Nobody is watching it now.'\n      : 'After <em>' + dur + '</em> your mandate ran out and governments pulled your funding. ' + nm + ' already controlled '");
rep("Tap blue rings for funding and red rings to investigate incidents.", "Tap blue rings for a little extra funding and red rings to investigate incidents.");
rep("Blue rings are funding. Red rings are incidents.", "Blue rings are extra funding. Red rings are incidents.");
fs.writeFileSync(p, crlf ? s.replace(/\n/g, '\r\n') : s);
