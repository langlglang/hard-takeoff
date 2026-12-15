// Loads lib.before.js (the scripted players as they were) against data.before.js.
const fs = require('fs'), path = require('path'), Module = require('module');
let src = fs.readFileSync(path.join(__dirname, 'lib.before.js'), 'utf8'); if (!src.includes("L.load('data.js');")) throw new Error('lib.before.js: data load not found');
src = src.replace("L.load('data.js');", "L.load('../tests/fix-choices-def/data.before.js');");
const m = new Module(path.join(__dirname, 'lib.before.js'), module); m.filename = path.join(__dirname, 'lib.before.js'); m.paths = Module._nodeModulePaths(__dirname); m._compile(src, m.filename);
module.exports = m.exports;
