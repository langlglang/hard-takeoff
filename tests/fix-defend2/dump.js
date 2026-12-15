// dumps measures and events compactly
const loadCore = require('../../defend/loadcore'); const L = loadCore(1); L.load('data.js');
const D = L.win.DEFDATA;
console.log(Object.keys(D));
for (const m of D.measures) console.log(m.id.padEnd(16), m.tree.padEnd(8), String(m.cost).padStart(3), JSON.stringify(m.fx), 'req', (m.requires||[]).join(','), Object.keys(m).filter(k=>!['id','tree','name','cost','requires','desc','status','fact','source','url','fx'].includes(k)).join(','));
for (const e of D.events) { console.log('\n'+e.id, e.stage, Object.keys(e).join(',')); e.choices.forEach((c,i)=>console.log('  #'+i, c.label.slice(0,40).padEnd(40), c.cost?'cost '+c.cost:'', c.needsTree||'', JSON.stringify(c.fx), Object.keys(c).filter(k=>!['label','desc','fx','needsTree','cost'].includes(k)).join(','))); }
