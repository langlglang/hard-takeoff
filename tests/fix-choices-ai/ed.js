// tiny helper: node ed.js <file> <<< JSON [[from,to],...]  — exact, once-only replacements
const fs = require('fs'); const f = process.argv[2]; let s = fs.readFileSync(f, 'utf8'); const pairs = JSON.parse(fs.readFileSync(0, 'utf8'));
for (const [a, b] of pairs) { if (s.split(a).length !== 2) { console.error('NOT ONCE: ' + a); process.exit(1); } s = s.replace(a, () => b); } fs.writeFileSync(f, s); console.log('edited ' + pairs.length);
