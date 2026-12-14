const L = require('./load')(1); const D = L.D, DEF = L.DEF;
const ser = o => JSON.stringify(o, (k, v) => typeof v === 'function' ? 'FN:' + v.toString() : v, 1);
require('fs').writeFileSync(__dirname + '/dump.json', ser({ ...D, DEF }));
console.log(Object.keys(D).map(k => k + ':' + (Array.isArray(D[k]) ? D[k].length : typeof D[k] === 'object' ? Object.keys(D[k]).length : D[k])).join(' '));
console.log('DEF keys', Object.keys(DEF).map(k => k + ':' + (Array.isArray(DEF[k]) ? DEF[k].length : typeof DEF[k] === 'object' ? Object.keys(DEF[k]).length : DEF[k])).join(' '));
