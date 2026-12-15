// Runs defend/balance.js against tests/fix-index2/index.before.html (the index.html from before this pass), to compare with the current one.
const path = require('path'), fs = require('fs');
const lcPath = require.resolve(path.join(__dirname, '..', '..', 'defend', 'loadcore.js'));
const real = fs.readFileSync(lcPath, 'utf8').replace("fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8')", "globalThis.__HT_SRC()");
if (!real.includes('__HT_SRC')) throw new Error('loadcore changed');
globalThis.__HT_SRC = () => fs.readFileSync(path.join(__dirname, 'index.before.html'), 'utf8');
const m = new module.constructor(lcPath, module); m.filename = lcPath; m.paths = module.paths; m._compile(real, lcPath); m.loaded = true; require.cache[lcPath] = m;
process.argv.splice(1, 1, path.join(__dirname, '..', '..', 'defend', 'balance.js'));
require('module').runMain();
