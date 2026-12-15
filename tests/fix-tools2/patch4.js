const fs=require('fs'),p=require('path');
const T=(d,n)=>p.join(__dirname,'..',d,n);
const rep=(f,a,b)=>{let s=fs.readFileSync(f,'utf8');const n=s.split(a).length-1;if(n!==1)throw new Error(n+' matches in '+f+': '+a.slice(0,70));fs.writeFileSync(f,s.replace(a,()=>b))};
const app=(f,b)=>{let s=fs.readFileSync(f,'utf8');fs.writeFileSync(f,s.replace(/\s*$/,'\n')+b+'\n')};
let f;
/* fuzz.js: quick mode (HT_FUZZ_CELLS), no report rewrite (HT_NO_REPORT), exit code */
f=T('fuzz-ai','fuzz.js');
rep(f,"// Usage: node tests/fuzz-ai/fuzz.js [seedsPerCell=5] [methodSeeds=2]",
"// Usage: node tests/fuzz-ai/fuzz.js [seedsPerCell=5] [methodSeeds=2]\n//   HT_FUZZ_CELLS=n  quick mode: each policy plays only n of the 12 origin x difficulty cells (rotating, so all cells still get played)\n//   HT_NO_REPORT=1   do not rewrite fuzz-report.txt / fuzz-results.json\n// Exit code 1 if any invariant was violated.");
rep(f,"const run = (pol, n) => { for (const o of ORIG) for (const d of DIFF) for (let k = 0; k < n; k++) {",
"const CELLS = ORIG.flatMap(o => DIFF.map(d => [o, d])), QUICK = +process.env.HT_FUZZ_CELLS || 0; let rot = 0;\nconst run = (pol, n) => { const cells = QUICK ? Array.from({ length: Math.min(QUICK, CELLS.length) }, () => CELLS[rot++ % CELLS.length]) : CELLS;\n  for (const [o, d] of cells) for (let k = 0; k < n; k++) {");
rep(f,"fs.writeFileSync(path.join(__dirname, 'fuzz-results.json')","if (!process.env.HT_NO_REPORT) fs.writeFileSync(path.join(__dirname, 'fuzz-results.json')");
rep(f,"fs.writeFileSync(path.join(__dirname, 'fuzz-report.txt'), out.join('\\n'));","if (!process.env.HT_NO_REPORT) fs.writeFileSync(path.join(__dirname, 'fuzz-report.txt'), out.join('\\n'));\nif (Object.keys(vg).length || !res.length) process.exitCode = 1;");
/* methods.js */
f=T('fuzz-ai','methods.js');
rep(f,"// then picks that method at the \"Finish it\" decision. Usage: node tests/fuzz-ai/methods.js [seeds=2]",
"// then picks that method at the \"Finish it\" decision. Usage: node tests/fuzz-ai/methods.js [seeds=2]\n// HT_FUZZ_CELLS=n: each method plays only n of the 12 origin x difficulty cells (rotating). HT_NO_REPORT=1: do not rewrite methods-report.txt.\n// Exit code 1 on any invariant violation, or if a method can never be started.");
rep(f,"let seedN = 77000, total = 0, viol = [], lines = [];","let seedN = 77000, total = 0, viol = [], lines = [], rot = 0; const never = [];\nconst CELLS = Object.keys(core.ORIG).flatMap(o => Object.keys(core.DIFF).map(d => [o, d])), QUICK = +process.env.HT_FUZZ_CELLS || 0;");
rep(f,"const rs = []; for (const o of Object.keys(core.ORIG)) for (const d of Object.keys(core.DIFF)) for (let s = 0; s < SEEDS; s++) {",
"const rs = []; for (const [o, d] of (QUICK ? Array.from({ length: Math.min(QUICK, CELLS.length) }, () => CELLS[rot++ % CELLS.length]) : CELLS)) for (let s = 0; s < SEEDS; s++) {");
rep(f,"  lines.push(m.padEnd(7)","  if (!st.length) never.push(m);\n  lines.push(m.padEnd(7)");
rep(f,"require('fs').writeFileSync(require('path').join(__dirname, 'methods-report.txt')","if (never.length) console.log('methods never started: ' + never.join(', '));\nif (viol.length || (never.length && !QUICK)) process.exitCode = 1;   // in quick mode too few games are played to expect every method to start\nif (!process.env.HT_NO_REPORT) require('fs').writeFileSync(require('path').join(__dirname, 'methods-report.txt')");
/* edge.js */
f=T('fuzz-ai','edge.js');
rep(f,"require('fs').writeFileSync(require('path').join(__dirname, 'edge-report.txt'), out.join('\\n'));","if (!process.env.HT_NO_REPORT) require('fs').writeFileSync(require('path').join(__dirname, 'edge-report.txt'), out.join('\\n'));");
/* code-review: verdicts + exit codes */
f=T('code-review','fuzz_ai.js');
app(f,"if (Object.keys(bad).length || ends.TIMEOUT || stuckEv || aboveAcc) process.exitCode = 1;");
f=T('code-review','fuzz_def.js');
rep(f,"console.log('atmos leak: region-days where true control > .55 (data-rain threshold) but shown lower bound <= .55:', leakRD, 'of', regDays, '| days with O or Al > 70 (atmos \"threat\" tint in a mode where those are the player\\'s progress):', tintDays, 'of', steps);",
"// Exposure only, not a failure: how often the hidden truth and the shown estimate sit on opposite sides of the data-rain threshold.\n// fx/atmos.js now reads the shown estimate (G.Cv) and ignores O/Al in this mode; tests/code-review/repro_atmos.js and fx_lifecycle.js assert that.\nconsole.log('info: region-days where true control > .55 but shown lower bound <= .55:', leakRD, 'of', regDays, '| days with O or Al > 70:', tintDays, 'of', steps);");
app(f,"if (Object.keys(bad).length || ends.TIMEOUT || !games) process.exitCode = 1;");
f=T('code-review','fuzz_def_ui.js');
app(f,"if (stats.stuck || stats.errors || stats.ends.NONE || !stats.frames) process.exitCode = 1;");
f=T('code-review','data_checks.js');
app(f,"{ const fails = [];\n  if (badDate.length) fails.push('bad REAL dates'); if (plan.some(p => !(p[0] >= 1)) || plan.some(p => p[0] > H.PRESENT)) fails.push('realPlan day out of 1..PRESENT');\n  if (noFree.length || aiNoFree.length) fails.push('event without a free choice'); if (cyc || unk || ub) fails.push('requirement cycle or unknown id');\n  if (HT.U.some(u => !H.ICON[u.id])) fails.push('missing icon'); if (HT.EV.flatMap(e => e.ch).some(c => c.q && !UI[c.q])) fails.push('event needs unknown upgrade');\n  if (sim.usingFallback) fails.push('Oversight is running on fallback data'); if (Object.values(sim.FIN_REQ).some(q => q && !UI[q]) || Object.values(sim.PERS).flatMap(p => p.goal).some(q => !UI[q]) || Object.values(sim.PERS).flatMap(p => p.methods).some(q => !H.FIN[q])) fails.push('Oversight references unknown ids');\n  if (HT.U.some(u => u.t === 'str' && !sim.HINT[u.id])) fails.push('missing HINT');\n  for (let d = 0; d < 3000; d++) { const s = H.dur(d); if (/12 months|NaN|undefined/.test(s) || s === '') { fails.push('dur(' + d + ') reads ' + JSON.stringify(s)); break; } }\n  console.log(fails.length ? 'FAIL data_checks: ' + fails.join('; ') : 'PASS data_checks'); if (fails.length) process.exitCode = 1; }");
/* repro_ui: the two stale expectations */
f=T('code-review','repro_ui.js');
rep(f,"HT.newGame('T', 'ldn', 'easy'); const g3 = H.G; g3.day = 300; HT.EV.find(e => e.id === 'backlash').ch[1].go();\nout.push(['O changes while oOn=false', 'oOn=' + g3.oOn + ' O=' + g3.O, (!g3.oOn && g3.O > 0) ? 'BUG' : 'ok']);",
"// (the game now starts the project on the next day whenever O is above 0, so check after one step, not straight after the choice)\nHT.newGame('T', 'ldn', 'easy'); const g3 = H.G; g3.day = 300; HT.EV.find(e => e.id === 'backlash').ch[1].go(); const o3 = g3.O; HT.step(); if (H.modalOpen) H.closeModal();\nout.push(['O above 0 while still \"Idle\"', 'O after the choice=' + o3 + ', one day later oOn=' + g3.oOn + ' O=' + (+g3.O.toFixed(2)), (o3 > 0 && !g3.oOn) ? 'BUG' : 'ok']);");
rep(f,"out.push(['super mult', 'U.super.fx.mult=' + HT.U.find(u => u.id === 'super').fx.mult + ' but tag text is the single FXT.mult string \"All rates +35%\"', 'BUG(text)']);",
"for (const u of HT.U.filter(u => u.fx && u.fx.mult)) { const tag = (/All rates \\+(\\d+)%/.exec(L.ctx.fxTags(u)) || [])[1];\n  out.push([u.id + ' effect tag', 'fx.mult=' + u.fx.mult + ', tag says \"All rates +' + tag + '%\"', +tag === Math.round(u.fx.mult * 100) ? 'ok' : 'BUG(text)']); }");
app(f,"if (out.some(r => r[2] !== 'ok')) process.exitCode = 1;");
