// Which rewritten event moved the balance? For each event, build a copy of the new page with that one event put back to the
// old text, and play it. Usage: node ablate.js [games per origin=50]   (writes abl/<id>.html and abl/<id>.txt)
const fs = require('fs'), path = require('path'), { spawn } = require('child_process'), os = require('os');
const dir = path.join(__dirname, 'abl'), N = process.argv[2] || '50';
const now = fs.readFileSync(path.join(__dirname, '..', '..', 'index.html'), 'utf8'), old = fs.readFileSync(path.join(__dirname, 'index.before.html'), 'utf8');
const block = (s, id) => { const a = s.indexOf("{id:'" + id + "'"); if (a < 0) throw new Error(id); const m = /\n\{id:'|\]\}\];/.exec(s.slice(a + 5)); return [a, a + 5 + m.index]; };
const ids = [...now.matchAll(/\n\{id:'(\w+)',w:/g)].map(m => m[1]); const jobs = ['ALLNEW', 'ALLOLD'].concat(ids);
const run = id => new Promise(res => { let src = now; if (id === 'ALLOLD') src = old; else if (id !== 'ALLNEW') { const [a, b] = block(now, id), [c, d] = block(old, id); src = now.slice(0, a) + old.slice(c, d) + now.slice(b); }
  const f = path.join(dir, id + '.html'); fs.writeFileSync(f, src); let out = '';
  const go = (pol, diff) => new Promise(r => { const p = spawn(process.execPath, [path.join(__dirname, '..', 'fix-index2', 'bal2.js'), N, pol, diff], { env: Object.assign({}, process.env, { HT_INDEX: f }) }); p.stdout.on('data', d => out += d); p.stderr.on('data', d => out += d); p.on('close', r); });
  go('human,stealth', 'norm,hard').then(() => { fs.unlinkSync(f); const g = k => { const m = new RegExp('== ' + k[0] + '[\\s\\S]*?' + k[1] + '.*?all\\s+(\\d+)%').exec(out); return m ? m[1].padStart(3) : ' ? '; };
    const line = id.padEnd(10) + ' human norm ' + g(['norm', 'human']) + '  human hard ' + g(['hard', 'human']) + '  stealth hard ' + g(['hard', 'stealth']); console.log(line); fs.writeFileSync(path.join(dir, id + '.txt'), out); res(); }); });
(async () => { const q = jobs.slice(), W = Math.max(1, Math.min(20, os.cpus().length - 2)); await Promise.all(Array.from({ length: W }, async () => { while (q.length) await run(q.shift()); })); })();
