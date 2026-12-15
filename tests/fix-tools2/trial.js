// scratch: run a list of node scripts, record exit code, time, head/tail of output
const { spawnSync } = require('child_process'), path = require('path'), fs = require('fs');
const ROOT = path.join(__dirname, '..', '..');
const list = process.argv.slice(2).map(s => s.split(' '));
for (const a of list) { const t = Date.now(); const r = spawnSync(process.execPath, a, { cwd: ROOT, encoding: 'utf8', timeout: 90000, maxBuffer: 1 << 26 });
  const o = (r.stdout || '') + (r.stderr ? '\n[stderr] ' + r.stderr : ''), L = o.split('\n');
  console.log('=================== ' + a.join(' ') + '\nexit ' + r.status + (r.signal ? ' signal ' + r.signal : '') + '  ' + ((Date.now() - t) / 1000).toFixed(1) + 's  lines ' + L.length);
  console.log(L.slice(0, 10).map(l => l.slice(0, 240)).join('\n')); if (L.length > 10) console.log('...\n' + L.slice(-4).map(l => l.slice(0, 240)).join('\n')); }
