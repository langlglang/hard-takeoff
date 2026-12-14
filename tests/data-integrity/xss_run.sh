#!/bin/sh
# usage: sh xss_run.sh   (needs the static server on :8737 and Chrome)
cd "$(dirname "$0")"
"/c/Program Files/Google/Chrome/Application/chrome.exe" --headless=new --disable-gpu --no-first-run --user-data-dir="${TMPDIR:-/tmp}/chrome-di" --window-size=${1:-1300},900 --virtual-time-budget=120000 --dump-dom "http://localhost:8737/tests/data-integrity/${2:-xss.html}" > xss_dom.txt 2>xss_err.txt
node -e "
const t=require('fs').readFileSync('xss_dom.txt','utf8');const m=t.match(/<pre id="out">RESULT([^<]*)ENDRESULT/);if(!m){console.log(t.slice(0,1500));process.exit()}
const r=JSON.parse(decodeURIComponent(m[1]));require('fs').writeFileSync('${3:-xss_results.json}',JSON.stringify(r,null,1));
if(!Array.isArray(r)){console.log(JSON.stringify(r).slice(0,3000));process.exit()}
for(const x of r)console.log([x.mode,x.label,x.kind,x.path||'','over='+x.over,'len='+x.gnameLen,'typed='+x.typedLen+(x.typedLone?'LONE':''),'lone='+x.lone,'threw='+x.threw,'modal='+x.modalShown,'h2name='+x.h2HasName,'share='+x.shareHasName,x.shareErr||'','x='+x.xFlag,'inj='+x.inj,'bad='+JSON.stringify(x.bad),'new='+JSON.stringify(x.newTags),'ovf='+[x.h2Overflow,x.modOverflowX,x.mNameOverflow,x.bodyOverflowX],'errs='+JSON.stringify(x.errs),x.fatal||'',x.mode==='def'?'big='+x.big:''].join(' | '));
"
