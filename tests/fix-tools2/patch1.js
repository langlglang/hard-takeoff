const fs=require('fs'),p=require('path');
const rep=(f,a,b)=>{let s=fs.readFileSync(f,'utf8');if(!s.includes(a))throw new Error('missing in '+f+': '+a.slice(0,60));s=s.replace(a,()=>b);fs.writeFileSync(f,s)};
const E=p.join(__dirname,'..','fuzz-ai','edge.js'),M=p.join(__dirname,'..','fuzz-ai','monkey.js'),R=p.join(__dirname,'..','fuzz-ai','repro-speed.js');
// edge E7: compute losses written as a share of current compute
rep(E,"m = /Lose (\\d+)% of your compute/.exec(d); if (m) want.cp = -m[1];",
"m = /Lose (\\d+)% of your compute/.exec(d); if (m) want.cp = -b.cp * m[1] / 100; if (/\\blose half (of )?your compute/i.test(d)) want.cp = -b.cp / 2; // a share of current compute, in digits or as the word \"half\"");
rep(E,"say(bad ? 'info' : 'ok  ', 'E7 checked '","say(bad ? 'FAIL' : 'ok  ', 'E7 checked '");
rep(E,"say('info', 'E9 variant: speed 3, Space, World report, close -> speed ' + core.speed + ' (resume value is whatever the last event/report stored)');",
"const s4 = core.speed; key(' '); say(s4 !== 0 || core.speed !== 3 ? 'FAIL' : 'ok  ', 'E9 variant: speed 3, Space, World report, close -> speed ' + s4 + ' (stays paused); Space again -> speed ' + core.speed + ' (resumes at the last running speed, 3)');");
rep(E,"require('fs').writeFileSync(require('path').join(__dirname, 'edge-report.txt'), out.join('\\n'));",
"require('fs').writeFileSync(require('path').join(__dirname, 'edge-report.txt'), out.join('\\n'));\nif (out.some(l => l.startsWith('FAIL'))) process.exitCode = 1;");
// monkey: speed model
rep(M,"let frames = 0, expSpeed = 1, lastSp = 1, ends = 0, evOpen = null, worldOpen = false, userPaused = false;",
"// Model of the speed controls (index.html \"speed & input\"): lastSp is the last RUNNING speed, whichever control set it\n  // (Start sets 1; number keys and speed buttons set 1-3). Space pauses, or resumes at lastSp. The pause button, a decision and\n  // the World report never change lastSp; a decision and the World report put back exactly the speed they found, 0 included.\n  let frames = 0, expSpeed = 1, lastSp = 1, ends = 0, evOpen = null;");
rep(M,"if (r < .03 * style) { key(' '); stats.keys++; if (expSpeed) { lastSp = expSpeed; expSpeed = 0; } else expSpeed = lastSp; }",
"if (r < .03 * style) { key(' '); stats.keys++; expSpeed = expSpeed ? 0 : lastSp; if (core.speed !== expSpeed) { viol('Space gave speed ' + core.speed + ', expected ' + expSpeed + ' (last running speed ' + lastSp + ')'); expSpeed = core.speed; } }");
rep(M,"stats.keys++; expSpeed = k; }","stats.keys++; expSpeed = lastSp = k; if (core.speed !== k) { viol('speed key/button ' + k + ' gave speed ' + core.speed); expSpeed = core.speed; } }");
rep(M,"stats.keys++; if (expSpeed) lastSp = lastSp; expSpeed = 0; }","stats.keys++; expSpeed = 0; if (core.speed !== 0) { viol('pause button gave speed ' + core.speed); expSpeed = core.speed; } }");
rep(M,"console.log('VIOLATIONS (' + Object.keys(V).length + ' kinds):'); for (const k in V) console.log('  x' + V[k].n + ': ' + V[k].ex);",
"console.log('VIOLATIONS (' + Object.keys(V).length + ' kinds):'); for (const k in V) console.log('  x' + V[k].n + ': ' + V[k].ex);\nif (Object.keys(V).length || stats.games !== N) process.exitCode = 1;");
rep(R,"console.log(log.join(' | '));","console.log(log.join(' | '));\nif (core.speed !== 1) process.exitCode = 1;");
