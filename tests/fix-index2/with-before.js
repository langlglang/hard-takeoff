// Run any node test script against tests/fix-index2/index.before.html instead of index.html (reads are redirected in memory).
// Usage: node with-before.js <script.js> [args...]
const fs = require('fs'), path = require('path'); const real = path.resolve(__dirname, '..', '..', 'index.html'), before = path.join(__dirname, 'index.before.html');
const rf = fs.readFileSync; fs.readFileSync = function (p, ...a) { return rf.call(fs, typeof p === 'string' && path.resolve(p) === real ? before : p, ...a); };
process.argv.splice(1, 1); process.argv[1] = path.resolve(process.argv[1]); require('module').runMain();
