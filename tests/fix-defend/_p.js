const fs = require('fs'), f = process.argv[2], edits = require(process.argv[3]);
let s = fs.readFileSync(f, 'utf8');
for (const [a, b] of edits) { const n = s.split(a).length - 1; if (n !== 1) { console.error((n ? 'NOT UNIQUE (' + n + '): ' : 'MISSING: ') + a.slice(0, 100)); process.exit(1); } s = s.replace(a, () => b); }
fs.writeFileSync(f, s); console.log('applied', edits.length);
