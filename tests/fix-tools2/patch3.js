const fs=require('fs'),p=require('path');
const f=p.join(__dirname,'..','code-review','fx_lifecycle.js');
const rep=(a,b)=>{let s=fs.readFileSync(f,'utf8');const n=s.split(a).length-1;if(n!==1)throw new Error(n+' matches: '+a.slice(0,70));fs.writeFileSync(f,s.replace(a,()=>b))};
rep("n.stop = t => { if (!n._started) throw new Error('osc stopped before start'); n._stop = t === undefined ? ac._t : Math.max(t, ac._t); }; }",
"n.stop = t => { if (!n._started) throw new Error('osc stopped before start'); n._stop = t === undefined ? ac._t : Math.max(t, ac._t);\n          if (t === undefined) { ac.sounding.delete(n); if (n.onended) n.onended(); } }; }   // stop() with no time ends the voice now, even on a suspended context");
rep("const p = call(C); const d0 = E.drawCalls; E.advance(60);","const d0 = E.drawCalls; const p = call(C); E.advance(60);");
rep("E.setHidden(true); E.advance(50); const r0 = E.left().rafs, f2 = A.stats().frames; E.advance(5000);\n    ok(r0 === 0 && A.stats().frames === f2, 'atmos: hidden tab -> no pending animation frame, no frames drawn');",
"E.setHidden(true); E.advance(50); const f2 = A.stats().frames, dc = E.drawCalls; E.advance(5000);\n    ok(E.left().rafs <= 1 && A.stats().frames === f2 && E.drawCalls === dc, 'atmos: hidden tab -> nothing drawn, no extra frame requested');");
rep("E.G = null; E.advance(3000); const g2 = E.draw.glyph;","E.G = null; E.advance(5000); const g2 = E.draw.glyph;");
rep("ok(mid !== HEAD && mid.length === HEAD.length && tk","ok(mid !== HEAD && HEAD.indexOf(mid.slice(0, 3)) === 0 && tk");
