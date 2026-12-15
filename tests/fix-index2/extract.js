// Extract the inline <script> from index.html, padded so line numbers match index.html. Usage: node extract.js [out]
const fs=require('fs'),path=require('path');
const src=fs.readFileSync(path.join(__dirname,'..','..','index.html'),'utf8');
const m=/<script>\n([\s\S]*?)<\/script>/.exec(src);
const pre=src.slice(0,m.index).split('\n').length;
fs.writeFileSync(process.argv[2]||path.join(__dirname,'inline.js'),'\n'.repeat(pre)+m[1]);
