// one-off edit helper for index.html (exact-string replacements; fails loudly if a target is missing or not unique)
const fs = require('fs'), path = require('path'), f = path.join(__dirname, '..', '..', 'index.html'); let s = fs.readFileSync(f, 'utf8');
const rep = (a, b) => { if (s.split(a).length !== 2) throw new Error('target not unique/missing: ' + a.slice(0, 60)); s = s.replace(a, () => b); };
rep("// A saved game is only used if every field the rules read is present and sane. Anything else falls back to the start screen.\nfunction okSave(g){",
"// A saved game is only used if every field the rules read is present and sane. Anything else falls back to the start screen.\n// What is kept is rebuilt from known ids only, so a save cannot bring in upgrades, events or markup the game does not have.\nfunction okSave(g){");
rep("if(!obj(g)||g.v!==1||!ORIG[g.origin]||!DIFF[g.diff]||typeof g.name!=='string')return false;",
"if(!obj(g)||g.v!==1||!own(ORIG,g.origin)||!own(DIFF,g.diff)||typeof g.name!=='string')return false;\n if(g.mode!=null||g.def!=null)return false; // an AI-mode save never carries Oversight state; a half-and-half save is not played");
rep("function okSave(g){try{const n=Number.isFinite,", "function okSave(g){try{const n=Number.isFinite,own=(o,k)=>typeof k==='string'&&Object.prototype.hasOwnProperty.call(o,k),");
rep("if(g.fin!=null&&!(obj(g.fin)&&FIN[g.fin.m]&&n(g.fin.p)))return false;", "if(g.fin!=null&&!(obj(g.fin)&&own(FIN,g.fin.m)&&n(g.fin.p)))return false;");
rep("g.over=g.over||null;g.name=cleanName(g.name)||'Unnamed model';",
"g.over=g.over||null;g.name=cleanName(g.name.replace(/[<>]/g,''))||'Unnamed model';\n" +
" {const o={};for(const u of U)if(own(g.own,u.id)&&g.own[u.id])o[u.id]=1;g.own=o} // unknown upgrade ids are dropped\n" +
" {const o={};for(const e of EV)if(own(g.seen,e.id)&&g.seen[e.id])o[e.id]=1;g.seen=o}{const o={};MS.forEach((m,i)=>{if(g.ms[i])o[i]=1});g.ms=o}\n" +
" g.news=g.news.slice(0,40).map(x=>({d:n(x.d)?x.d:g.day,t:x.t,k:typeof x.k==='string'?x.k:'',u:okUrl(x.u)?x.u:''}));\n" +
" if(g.fin)g.fin={m:g.fin.m,p:clamp(g.fin.p,0,100)};if(g.seen.backlash&&!n(g.backDay))g.backDay=g.day;\n" +
" for(const k of ['oOn','backup','hold'])g[k]=!!g[k];");
rep("if(g.mode==='def'){G=g;if(FXM('HTDefend','resume'))return;G=null;DEF=null;return intro()}",
"// Oversight saves go to defend/, which checks and repairs them itself. One that lost its mode tag but still has its def block is one of those, not an AI game.\n  if(g.mode==='def'||(g.mode==null&&g.def&&typeof g.def==='object'&&!Array.isArray(g.def))){G=g;if(FXM('HTDefend','resume'))return;G=null;DEF=null;return intro()}");
fs.writeFileSync(f, s); console.log('applied');
