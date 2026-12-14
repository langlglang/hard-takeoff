// Repro: Space resumes at a stale speed after pausing with the pause button. Usage: node tests/fuzz-ai/repro-speed.js
const { makeEnv } = require('./harness'); const env = makeEnv(1), { core } = env;
const key = k => env.handlers['document:keydown'].forEach(f => f({ key: k, target: { tagName: 'BODY' }, preventDefault() {} }));
const btn = n => env.qsa['.spd button'][n].onclick(); const log = [];
env.el('#nm').value = 'S'; env.el('#modc').onclick({ target: { id: 'go', closest: () => null } });
key('3'); log.push('key 3 -> ' + core.speed); key(' '); log.push('Space -> ' + core.speed); key(' '); log.push('Space -> ' + core.speed);
btn(1); log.push('button 1x -> ' + core.speed); btn(0); log.push('pause button -> ' + core.speed); key(' '); log.push('Space -> ' + core.speed + ' (expected 1)');
console.log(log.join(' | '));
