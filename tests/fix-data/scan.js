// Read-only scan of research/*.json prose for the style issues listed in tests/reports/data-integrity.md.
const fs=require('fs'),path=require('path');const dir=path.join(__dirname,'..','..','research');
const pats={usdate:/\b(January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}, \d{4}/,
 shortmon:/\b(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\.? (\d{1,2},? )?\d{4}|\b\d{1,2} (Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\b/,
 us:/\b(centers?|behaviors?|behavioral|defense|math|advisors?|\w+iz(e|ed|es|ing|ation|ations)|modeled|modeling|labeled|labor|program|programs|favor\w*|color\w*|analyz\w+|licens\w+|catalog|traveled|canceled|fulfill\w*|skeptic\w*|gray|aging|judgment|artifact\w*|defenses|offense|honor\w*|neighbor\w*|rumor\w*|harbor\w*|tons?|meters?|kilometers?|liters?|fiber|theater|caliber)\b/i,
 straight:/'/, dq:/"/};
const which=process.argv[2];
for(const n of fs.readdirSync(dir).filter(n=>n.endsWith('.json')).sort()){const d=JSON.parse(fs.readFileSync(path.join(dir,n),'utf8'));
 const walk=(o,p)=>{if(typeof o==='string'){if(/url$/.test(p))return;for(const k in pats){if(which&&k!==which)continue;const m=o.match(pats[k]);if(m)console.log(k,'|',n,p,'|',m[0],'|',o)}}
  else if(Array.isArray(o))o.forEach((v,i)=>walk(v,p+'['+(v&&v.id||i)+']'));else if(o&&typeof o==='object')for(const k in o)walk(o[k],p+'.'+k)};walk(d,'')}
