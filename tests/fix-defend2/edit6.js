const fs = require('fs'), path = require('path'), p = path.join(__dirname, '..', '..', 'defend', 'sim.js');
let s = fs.readFileSync(p, 'utf8'); const crlf = s.includes('\r\n'); if (crlf) s = s.replace(/\r\n/g, '\n');
const rep = (a, b) => { if (s.split(a).length !== 2) throw new Error('target not unique/found: ' + a.slice(0, 60)); s = s.replace(a, () => b); };
// hard cap on game length
rep("      if (D.M <= 0) return end('defunded');\n      // what you can see", "      if (D.M <= 0) return end('defunded');\n      if (g.day >= T.maxDay) { D.timeUp = 1; return end('defunded'); }   // a stalemate cannot run for ever\n      // what you can see");
rep("D.ms = obj(D.ms); D.taken = num(D.taken, 0);", "D.ms = obj(D.ms); D.taken = num(D.taken, 0); if (D.timeUp && g.over === 'defunded') D.timeUp = 1; else delete D.timeUp;");
rep("      if (g.over === 'defunded') { const L = D.ml,", "      if (g.over === 'defunded' && D.timeUp) miss.push({ w: 99, t: 'Time ran out', s: 'After ' + (H.dur ? H.dur(g.day) : g.day + ' days') + ' the model was neither fixed nor switched off. Governments stopped paying for the watch.' });\n      else if (g.over === 'defunded') { const L = D.ml,");
rep("aiOwn: D.log.length, copiesTaken: D.taken,", "aiOwn: D.log.length, timeUp: !!D.timeUp, copiesTaken: D.taken,");
// decisions: a mandate cost always costs something and never closes the institute
rep("    /* What a choice will really do right now: evidence gains shrink as evidence grows, alignment is fixed once the rollout starts,\n       and no single decision can take the last of your mandate. */",
    "    /* What a choice will really do right now: evidence gains shrink as evidence grows, alignment is fixed once the rollout starts,\n       and no single decision can take the last of your mandate: a cost takes you no lower than 1, or, if you are already\n       under 2, half of what you have left. So a cost always costs something, and never closes the institute by itself. */");
rep("if (f.mandate < 0) f.mandate = -Math.max(0, Math.min(-f.mandate, D.M - 1));", "if (f.mandate < 0) f.mandate = -Math.min(-f.mandate, Math.max(D.M - 1, D.M / 2));");
fs.writeFileSync(p, crlf ? s.replace(/\n/g, '\r\n') : s);
