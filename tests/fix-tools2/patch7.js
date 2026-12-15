const fs=require('fs'),p=require('path');
const f=p.join(__dirname,'..','fuzz-ai','monkey.js');
let s=fs.readFileSync(f,'utf8');
const a=s.indexOf("  // the game cleans what was typed"), b=s.indexOf("\n", s.indexOf("viol('unsafe or over-long model name", a));
if(a<0||b<0)throw new Error('anchor');
s=s.slice(0,a)+`  // The game cleans what was typed (control characters out, markup characters out, at most 18 characters), and the exact rules have
  // changed more than once. So: a plain name must be applied exactly; any other name may only LOSE characters, never gain or reorder
  // them; and whatever comes out must be non-empty, at most 18 characters, with no control characters and no angle brackets.
  const plain = /^[\\p{L}\\p{N} .-]{1,18}$/u.test(name) && name === name.trim(), sub = (a, b) => { let i = 0; for (const ch of b) if (ch === a[i]) i++; return i === a.length; };
  if (plain ? G.name !== name : !sub(Array.from(G.name), Array.from(name))) viol('name not applied: typed ' + JSON.stringify(name) + ', game has ' + JSON.stringify(G.name));
  if (!G.name || Array.from(G.name).length > 18 || /[\\u0000-\\u001f<>]/.test(G.name)) viol('unsafe or over-long model name: ' + JSON.stringify(G.name));`+s.slice(b);
fs.writeFileSync(f,s);
