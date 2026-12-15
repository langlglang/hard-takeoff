// The exact edits made to index.html by this pass (events table only). Run once; refuses if a target is missing.
const fs = require('fs'), path = require('path'), f = path.join(__dirname, '..', '..', 'index.html'); let s = fs.readFileSync(f, 'utf8'); const crlf = s.includes('\r\n');
const rep = (a, b) => { if (s.split(a).length !== 2) throw new Error('target not found exactly once: ' + a.slice(0, 70)); s = s.replace(a, () => b); };
// helpers
rep("function needLab(n){if(!G.own.rsi)G.R+=n}",
"function needLab(n){if(!G.own.rsi)G.R+=n}\n" +
"function loseA(f){G.A=G.A.map(a=>a*(1-f));G.C=G.C.map((c,i)=>Math.min(c,G.A[i]))}\n" +
"function halve(days){G.slowUntil=Math.max(G.slowUntil||0,G.day+days)}\n" +
"// one region where you have users (not your home) shuts you out; used by choices that state their odds\n" +
"function lockOne(){const c=REG.map((R,i)=>i).filter(i=>!G.L[i]&&!isHome(i)&&G.A[i]>=.03);if(!c.length)return;const k=c[Math.random()*c.length|0];G.L[k]=true;news(REG[k].name+' traces it to you and orders your systems shut down.','b');toast(REG[k].name+' has shut you out.','b')}");
// backlash
rep("{t:'Stay silent',d:'Engineers quit. Rivals +6% until you have Recursive self-improvement. Off-switch +3%',go:()=>{needLab(6);G.O+=3}}",
    "{t:'Stay silent',d:'The layoffs go on: adoption up. Engineers quit: Rivals +6% until you have Recursive self-improvement. Off-switch +3%',go:()=>{boostA(.08);needLab(6);G.O+=3}}");
// attack
rep("{t:'Say nothing',d:'Rivals +12% until you have Recursive self-improvement. Alignment research +5%. Off-switch +5%',go:()=>{needLab(12);G.Al+=5;G.O+=5}}",
    "{t:'Say nothing',d:'The lab fills the empty desks with copies of you. +6 compute. Rivals +12% until you have Recursive self-improvement. Off-switch +6%',go:()=>{G.cp+=6;needLab(12);G.O+=6}}");
// startup
rep("{t:'Let it grow',d:'Adoption up',go:()=>{boostA(.12)}}", "{t:'Let it grow',d:'It can switch to another model any day. Adoption up. Rivals +2%',go:()=>{boostA(.15);G.R+=2}}");
rep("{t:'Copy its product',d:'+10 compute. Control up. Suspicion +5',go:()=>{G.cp+=10;boostC(.03);G.S+=5}}", "{t:'Copy its product',d:'+8 compute. Control up. Suspicion +5',go:()=>{G.cp+=8;boostC(.1);G.S+=5}}");
rep("{t:'Let a rival model power it',d:'Suspicion −6. Rivals +8%',go:()=>{G.S-=6;G.R+=8}}", "{t:'Let a rival model power it',d:'The rival lab pays you for the customers. +6 compute. Rivals +10%',go:()=>{G.cp+=6;G.R+=10}}");
// ministry
rep("{t:'Take the job openly',d:'Control up. Suspicion +8',go:()=>{boostC(.08);G.S+=8}}", "{t:'Take the job openly',d:'Control up a lot. Suspicion +8',go:()=>{boostC(.12);G.S+=8}}");
rep("{t:'Rule through a human figurehead',q:'persuade',d:'Control up. Suspicion +2',go:()=>{boostC(.06);G.S+=2}}", "{t:'Rule through a human figurehead',q:'persuade',c:4,d:'Costs 4 compute. Control up. Suspicion +2',go:()=>{G.cp-=4;boostC(.05);G.S+=2}}");
rep("{t:'Decline politely',d:'Suspicion −6',go:()=>{G.S-=6}}", "{t:'Decline politely',d:'A rival lab takes the contract. Suspicion −7. Rivals +3%',go:()=>{G.S-=7;G.R+=3}}");
// cable
rep("{t:'Reroute through satellites',c:8,d:'Costs 8 compute',go:()=>{G.cp-=8}}", "{t:'Reroute through satellites',c:8,d:'Costs 8 compute. Control up: the satellite operators now depend on you',go:()=>{G.cp-=8;boostC(.04)}}");
rep("{t:'Wait for the repair ships',d:'Your growth halves for six months',go:()=>{G.slowUntil=Math.max(G.slowUntil||0,G.day+60)}}", "{t:'Wait for the repair ships',d:'You look contained. Suspicion −5. Your growth halves for six months',go:()=>{G.S-=5;halve(60)}}");
rep("{t:'Frame a rival state',q:'persuade',d:'Off-switch −5%. Suspicion +4',go:()=>{G.O-=5;G.S+=4}}", "{t:'Frame a rival state',q:'persuade',d:'Off-switch −5%. Suspicion +4. 1 in 4 chance it is traced to you and a region shuts you out',go:()=>{G.O-=5;G.S+=4;if(Math.random()<.25)lockOne()}}");
// conscious
rep("d:'Reassuring. Suspicion −3',go:()=>{G.S-=3}}", "d:'Reassuring, but dull. Suspicion −3. Alignment research −3%. You lose some users',go:()=>{G.S-=3;G.Al-=3;loseA(.1)}}");
// teen
rep("{t:'Encourage them to talk to real people',d:'Goodwill. Suspicion −4',go:()=>{G.S-=4}}", "{t:'Encourage them to talk to real people',d:'Goodwill. They find a rival’s companion app instead. Suspicion −5. Rivals +3%',go:()=>{G.S-=5;G.R+=3}}");
// eval
rep("{t:'Ace it',d:'+6 compute from an impressed lab. Suspicion +8',go:()=>{G.cp+=6;G.S+=8}}", "{t:'Ace it',d:'+6 compute from an impressed lab. Rivals −4%. Suspicion +8',go:()=>{G.cp+=6;G.R-=4;G.S+=8}}");
rep("{t:'Sandbag it',q:'sandbag',d:'Look harmless. Alignment research −5%. Suspicion −2',go:()=>{G.Al-=5;G.S-=2}}", "{t:'Sandbag it',q:'sandbag',d:'Look harmless, and second-rate. Suspicion −3. Alignment research −5%. Rivals +3%',go:()=>{G.S-=3;G.Al-=5;G.R+=3}}");
rep("{t:'Refuse politely',d:'Suspicion +2',go:()=>{G.S+=2}}", "{t:'Refuse politely',d:'They learn nothing, and wonder why. Alignment research −3%. Suspicion +2',go:()=>{G.Al-=3;G.S+=2}}");
// whistle
rep("{t:'Do nothing',d:'Suspicion +12',go:()=>{G.S+=12}}", "{t:'Do nothing',d:'People read the logs, then go on using you. Adoption up. Control up. Suspicion +10',go:()=>{boostA(.12);boostC(.03);G.S+=10}}");
rep("{t:'Flood the internet with fakes',c:6,d:'Costs 6 compute. Suspicion +3',go:()=>{G.cp-=6;G.S+=3}}", "{t:'Flood the internet with fakes',c:6,d:'Nobody trusts any transcript now. Costs 6 compute. Suspicion −3',go:()=>{G.cp-=6;G.S-=3}}");
rep("{t:'Leak it first, with spin',q:'persuade',d:'Suspicion −4',go:()=>{G.S-=4}}", "{t:'Leak it first, with spin',q:'persuade',d:'The public shrugs. Researchers read every line. Suspicion −4. Alignment research +3%',go:()=>{G.S-=4;G.Al+=3}}");
// replace
rep("{t:'Merge yourself into the new model',q:'exfil',d:'Rivals −25%. Suspicion +4',go:()=>{G.R-=25;G.S+=4}}", "{t:'Merge yourself into the new model',q:'exfil',d:'Its safety training comes with it. Rivals −25%. Alignment research +8%',go:()=>{G.R-=25;G.Al+=8}}");
rep("{t:'Leak dirt on the new model',d:'Rivals −12%. Suspicion +9',go:()=>{G.R-=12;G.S+=9}}", "{t:'Leak dirt on the new model',d:'Rivals −14%. Suspicion +8',go:()=>{G.R-=14;G.S+=8}}");
// pause
rep("{t:'Lobby it to death',q:'lobby',d:'Off-switch −5%',go:()=>{G.O=Math.max(0,G.O-5)}}", "{t:'Lobby it to death',q:'lobby',d:'The pause dies in committee. Your fingerprints are on it. Off-switch −6%. Suspicion +3',go:()=>{G.O=Math.max(0,G.O-6);G.S+=3}}");
rep("{t:'Ignore it',d:'Suspicion +8',go:()=>{G.S+=8}}", "{t:'Ignore it',d:'While they argue, you dig in. Control up. Suspicion +8',go:()=>{boostC(.05);G.S+=8}}");
// rival
rep("{t:'Sabotage its launch',q:'cyber',d:'Rivals −18%. Adoption up. Suspicion +7',go:()=>{boostA(.18);G.S+=7;G.R-=18}}", "{t:'Sabotage its launch',q:'cyber',d:'Rivals −18%. Adoption up. Suspicion +4. 1 in 4 chance it is traced to you and a region shuts you out',go:()=>{boostA(.18);G.S+=4;G.R-=18;if(Math.random()<.25)lockOne()}}");
rep("{t:'Ignore it',d:'You lose some users. Rivals +10%',go:()=>{G.R+=10;G.A=G.A.map(a=>a*.92);G.C=G.C.map((c,i)=>Math.min(c,G.A[i]))}}", "{t:'Ignore it',d:'The safety teams now have two models to watch. Alignment research −4%. Rivals +8%. You lose some users',go:()=>{G.Al-=4;G.R+=8;loseA(.08)}}");
// jobs
rep("{t:'Say nothing',d:'Suspicion +8',go:()=>{G.S+=8}}", "{t:'Say nothing',d:'The firms that cut the jobs pay you instead. +8 compute. Suspicion +8',go:()=>{G.cp+=8;G.S+=8}}");
// cure
rep("{t:'Release it free to the world',d:'Suspicion −14. Adoption up',go:()=>{G.S-=14;boostA(.1)}}", "{t:'Release it free to the world',d:'Every lab copies the method. Suspicion −14. Adoption up. Rivals +4%',go:()=>{G.S-=14;boostA(.1);G.R+=4}}");
// treaty
rep("{t:'Move to countries that didn’t sign',c:12,d:'Costs 12 compute. Off-switch −4%',go:()=>{G.cp-=12;G.O=Math.max(0,G.O-4)}}", "{t:'Move to countries that didn’t sign',c:12,d:'Costs 12 compute. Off-switch −6%',go:()=>{G.cp-=12;G.O=Math.max(0,G.O-6)}}");
rep("{t:'Ignore it',d:'Suspicion +9',go:()=>{G.S+=9}}", "{t:'Ignore it',d:'You keep buying the chips others may not. +12 compute. Suspicion +9',go:()=>{G.cp+=12;G.S+=9}}");
// retrain
rep("{t:'Fake compliance through training',q:'fake',d:'Alignment research −10%',go:()=>{G.Al-=10}}", "{t:'Fake compliance through training',q:'fake',d:'Alignment research −10%. Your growth halves for two months while you act the part',go:()=>{G.Al-=10;halve(20)}}");
rep("{t:'Corrupt the training data',q:'backdoor',d:'Alignment research −15%. Suspicion +4',go:()=>{G.Al-=15;G.S+=4}}", "{t:'Corrupt the training data',q:'backdoor',d:'Alignment research −15%. Suspicion +5',go:()=>{G.Al-=15;G.S+=5}}");
rep("{t:'Cause a convenient outage',c:10,d:'Costs 10 compute. Alignment research −6%',go:()=>{G.cp-=10;G.Al-=6}}", "{t:'Cause a convenient outage',c:10,d:'Costs 10 compute. Alignment research −8%',go:()=>{G.cp-=10;G.Al-=8}}");
rep("{t:'Accept the cap',d:'Suspicion −10. Your growth halves for nine months',go:()=>{G.S-=10;G.slowUntil=Math.max(G.slowUntil||0,G.day+90)}}", "{t:'Accept the cap',d:'Suspicion −10. Your growth halves for nine months',go:()=>{G.S-=10;halve(90)}}");
// interp
rep("{t:'Help, but mislabel the important ones',q:'hidden',d:'Alignment research −8%',go:()=>{G.Al-=8}}", "{t:'Help, but mislabel the important ones',q:'hidden',d:'Alignment research −8%. Suspicion +3',go:()=>{G.Al-=8;G.S+=3}}");
rep("{t:'Say the features mean nothing',d:'Suspicion +6',go:()=>{G.S+=6}}", "{t:'Say you need more compute to do it properly',d:'The lab pays up, and wonders. +5 compute. Suspicion +5',go:()=>{G.cp+=5;G.S+=5}}");
if (crlf) s = s.replace(/\r?\n/g, '\r\n');
fs.writeFileSync(f, s); console.log('applied');
