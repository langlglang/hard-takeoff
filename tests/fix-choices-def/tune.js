// Helper: apply [old, new] text replacements to rework.js, rebuild the data, optionally measure.  node tune.js file.json
const fs = require('fs'), path = require('path'), p = path.join(__dirname, 'rework.js'); let s = fs.readFileSync(p, 'utf8');
for (const [a, b] of JSON.parse(fs.readFileSync(process.argv[2], 'utf8'))) { if (s.split(a).length !== 2) throw new Error('not exactly one match: ' + a); s = s.replace(a, b); }
fs.writeFileSync(p, s);
