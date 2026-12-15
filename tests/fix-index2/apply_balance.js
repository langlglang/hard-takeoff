// one-off: Paranoid off-switch retune (see notes.txt). Exact-string replacements; fails loudly if a target is missing.
const fs = require('fs'), path = require('path'), f = path.join(__dirname, '..', '..', 'index.html'); let s = fs.readFileSync(f, 'utf8');
const rep = (a, b) => { if (s.split(a).length !== 2) throw new Error('target not unique/missing: ' + a.slice(0, 60)); s = s.replace(a, () => b); };
rep("// o: off-switch speed. l: alignment research speed. r: rival speed. oDay: latest day the off-switch project starts. lock: how readily regions shut you out.\n",
"// o: off-switch speed. l: alignment research speed. r: rival speed. oDay: latest day the off-switch project starts. lock: how readily regions shut you out.\n" +
"// ob, os (optional, default K.ob and K.os): the off-switch's steady daily pace, and how much suspicion adds to it. The Paranoid world builds it early and\n" +
"// keeps building however harmless you look, so buying the whole Deception tree first and growing late is no longer a near-certain win there.\n");
rep("hard:{n:'Paranoid world',d:'Everything moves fast',o:2.8,l:2.6,r:1,oDay:360,lock:1.5}", "hard:{n:'Paranoid world',d:'Everything moves fast',o:2.8,l:2.6,r:1,oDay:200,lock:1.5,ob:.092,os:.8}");
rep("if(G.oOn)G.O=clamp(G.O+D.o*(K.ob+K.os*Math.pow(G.S/100,K.oe))/(1+s.slow),0,100);", "if(G.oOn)G.O=clamp(G.O+D.o*((D.ob||K.ob)+(D.os||K.os)*Math.pow(G.S/100,K.oe))/(1+s.slow),0,100);");
fs.writeFileSync(f, s); console.log('applied');
