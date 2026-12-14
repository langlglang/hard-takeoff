// Merges research/*.json into index.html between the SRC and REAL markers.
// Usage: node research/merge.js
const fs = require('fs'), path = require('path');
const dir = __dirname, file = path.join(dir, '..', 'index.html');
const read = n => { const p = path.join(dir, n); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : []; };
const ok = u => typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u);
const src = {};
for (const n of ['cap', 'dep', 'str', 'phy']) for (const r of read(n + '.json')) {
  if (!r.id || !r.f || !ok(r.url)) { console.log('skipped', n, r.id); continue; }
  src[r.id] = { f: String(r.f), s: String(r.s || ''), url: r.url, st: ['now', 'lab', 'early', 'spec'].includes(r.st) ? r.st : undefined };
  if (!src[r.id].st) delete src[r.id].st;
}
const seen = new Set();
const real = fs.readdirSync(dir).filter(n => /^(timeline|events)_.*\.json$/.test(n)).sort().flatMap(read)
  .filter(r => r.date && r.text && ok(r.url) && !seen.has(r.url) && seen.add(r.url))
  .map(r => ({ date: String(r.date), text: String(r.text), s: String(r.s || ''), url: r.url, kind: String(r.kind || ''), area: String(r.area || '') }))
  .sort((a, b) => a.date.localeCompare(b.date));
const js = o => JSON.stringify(o).replace(/</g, String.fromCharCode(92) + "u003c").replace(/[\u2028\u2029]/g, "");
let s = fs.readFileSync(file, 'utf8');
const put = (a, b, v) => { const i = s.indexOf(a), j = s.indexOf(b); if (i < 0 || j < 0) throw new Error('marker ' + a); s = s.slice(0, i + a.length) + v + s.slice(j); };
put('/*SRC*/', '/*ENDSRC*/', js(src));
put('/*REAL*/', '/*ENDREAL*/', js(real));
fs.writeFileSync(file, s);
console.log('sources:', Object.keys(src).length, 'timeline events:', real.length);
