const fs=require('fs'),p=require('path');
const T=n=>p.join(__dirname,'..','fuzz-ai',n);
const rep=(f,a,b)=>{let s=fs.readFileSync(f,'utf8');const n=s.split(a).length-1;if(n!==1)throw new Error(n+' matches in '+f+': '+a.slice(0,70));fs.writeFileSync(f,s.replace(a,()=>b))};
let f=T('harness.js');
rep(f,"module.exports = { makeEnv, playGame, deepBad, KINDS, SRC, HTML, ROOT };",
`// Which number key selects which speed. Read from the speed buttons' own markup (data-s = speed index, aria-keyshortcuts = key),
// so the harnesses follow the page: today the buttons read 1x / 2x / 4x and the keys are 1, 2 and 4 (3 does nothing).
// Returns { byKey: {'1':1,'2':2,'4':3}, keyOf: {1:'1',2:'2',3:'4'}, dead: ['0','3','5',...] }.
function speedKeys() { const byKey = {}, keyOf = {};
  for (const b of HTML.matchAll(/<button data-s="(\\d)"[^>]*?aria-keyshortcuts="([^"]+)"/g)) if (+b[1] > 0) { byKey[b[2]] = +b[1]; keyOf[+b[1]] = b[2]; }
  if (!Object.keys(byKey).length) for (const k of [1, 2, 3]) { byKey[k] = k; keyOf[k] = String(k); }
  return { byKey, keyOf, dead: '0123456789'.split('').filter(k => !byKey[k]) }; }
module.exports = { makeEnv, playGame, deepBad, KINDS, SRC, HTML, ROOT, speedKeys };`);
f=T('monkey.js');
rep(f,"const { makeEnv, deepBad, KINDS } = require('./harness');","const { makeEnv, deepBad, KINDS, speedKeys } = require('./harness');\nconst SK = speedKeys();");
rep(f,"if (G.name !== name) viol('name not applied: typed ' + JSON.stringify(name) + ', game has ' + JSON.stringify(G.name));",
"// the game cleans what was typed (its own cleanName: control characters and markup characters out, at most 18 characters), so compare with that\n  const wantName = core.cleanName(name); if (!wantName || G.name !== wantName) viol('name not applied: typed ' + JSON.stringify(name) + ', game has ' + JSON.stringify(G.name) + ', cleanName gives ' + JSON.stringify(wantName));\n  if (!G.name || Array.from(G.name).length > 18 || /[\\u0000-\\u001f<>]/.test(G.name)) viol('unsafe or over-long model name: ' + JSON.stringify(G.name));");
rep(f,"// (Start sets 1; number keys and speed buttons set 1-3). Space pauses, or resumes at lastSp.",
"// (Start sets 1; the three speed buttons set 1-3; a number key sets the speed whose button carries that key, see speedKeys();\n  // any other digit does nothing). Space pauses, or resumes at lastSp.");
rep(f,"const k = 1 + (rnd() * 3 | 0); rnd() < .5 ? key(String(k)) : env.qsa['.spd button'][k].onclick(); stats.keys++;",
"const k = 1 + (rnd() * 3 | 0); rnd() < .5 && SK.keyOf[k] ? key(SK.keyOf[k]) : env.qsa['.spd button'][k].onclick(); stats.keys++;");
rep(f,"    else if (r < .09) { // open drawer, look around, buy, close",
"    else if (r < .06 * style && SK.dead.length) { const dk = SK.dead[rnd() * SK.dead.length | 0]; key(dk); stats.keys++; if (core.speed !== expSpeed) { viol('digit ' + dk + ' has no speed button but changed speed to ' + core.speed); expSpeed = core.speed; if (expSpeed) lastSp = expSpeed; } }\n    else if (r < .09) { // open drawer, look around, buy, close");
rep(f,"const sp = core.speed, dr = core.drOpen; key(' '); key('2'); key('u');","const sp = core.speed, dr = core.drOpen; key(' '); key(SK.keyOf[2] || '2'); key('u');");
rep(f,"const snap = JSON.stringify(G); key(' '); key('3'); key('u');","const snap = JSON.stringify(G); key(' '); key(SK.keyOf[3] || '3'); key('u');");
f=T('edge.js');
rep(f,"const { makeEnv, playGame, deepBad } = require('./harness');","const { makeEnv, playGame, deepBad, speedKeys } = require('./harness');");
rep(f,"key('3'); key(' '); env.el('#wBtn').onclick(); click({ id: 'wX' }); const s4 = core.speed; key(' '); say(s4 !== 0 || core.speed !== 3 ? 'FAIL' : 'ok  ', 'E9 variant: speed 3, Space, World report, close -> speed ' + s4 + ' (stays paused); Space again -> speed ' + core.speed + ' (resumes at the last running speed, 3)');",
"const fast = speedKeys().keyOf[3]; key(fast); const s0 = core.speed; key(' '); env.el('#wBtn').onclick(); click({ id: 'wX' }); const s4 = core.speed; key(' ');\n  say(s0 !== 3 || s4 !== 0 || core.speed !== 3 ? 'FAIL' : 'ok  ', 'E9 variant: key ' + fast + ' (fastest) -> speed ' + s0 + ', Space, World report, close -> speed ' + s4 + ' (stays paused); Space again -> speed ' + core.speed + ' (resumes at the last running speed, 3)');");
f=T('repro-speed.js');
fs.writeFileSync(f,`// Space must resume at the last RUNNING speed, whichever control set it (number key, speed button or Start).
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
`);
