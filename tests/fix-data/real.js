// Rebuilds the REAL list the same way research/merge.js does (read-only) and prints chosen rows.
const fs=require('fs'),path=require('path');const dir=path.join(__dirname,'..','..','research');
const ok=u=>typeof u==='string'&&/^https:\/\/[^\s"'<>]+$/.test(u);const seen=new Set();
const real=fs.readdirSync(dir).filter(n=>/^(timeline|events)_.*\.json$/.test(n)).sort().flatMap(n=>JSON.parse(fs.readFileSync(path.join(dir,n),'utf8')).map(r=>Object.assign({file:n},r)))
 .filter(r=>r.date&&r.text&&ok(r.url)&&!seen.has(r.url)&&seen.add(r.url)).sort((a,b)=>a.date.localeCompare(b.date));
module.exports=real;
if(require.main===module){const want=process.argv.slice(2).map(Number);console.log('total',real.length);
 for(const i of want){const r=real[i];console.log('#'+i,r.file,r.date,r.kind,'|',r.text,'|',r.s,'|',r.url)}}
