// Space must resume at the last RUNNING speed, whichever control set it (number key, speed button or Start).
// Usage: node tests/fuzz-ai/repro-speed.js   (exit code 1 if it does not)
const { makeEnv, speedKeys } = require('./harness'); const env = makeEnv(1), { core } = env, fast = speedKeys().keyOf[3];
const key = k => env.handlers['document:keydown'].forEach(f => f({ key: k, target: { tagName: 'BODY' }, preventDefault() {} }));
const btn = n => env.qsa['.spd button'][n].onclick(); const log = []; let bad = 0; const want = (label, v) => { if (core.speed !== v) bad++; log.push(label + ' -> ' + core.speed + (core.speed !== v ? ' (expected ' + v + ')' : '')); };
env.el('#nm').value = 'S'; env.el('#modc').onclick({ target: { id: 'go', closest: () => null } });
key(fast); want('key ' + fast + ' (fastest)', 3); key(' '); want('Space', 0); key(' '); want('Space', 3);
btn(1); want('button 1x', 1); btn(0); want('pause button', 0); key(' '); want('Space', 1);
btn(2); want('button 2x', 2); key(' '); want('Space', 0); btn(0); want('pause button', 0); key(' '); want('Space', 2);
console.log(log.join(' | ')); console.log(bad ? 'FAIL ' + bad + ' step(s) wrong' : 'ok');
if (bad) process.exitCode = 1;
