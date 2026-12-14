// Soft-404 pass: GET every URL that returned 2xx/3xx and look at <title>/body for "not found" pages. Writes url_titles.csv
const fs = require('fs'), path = require('path'), { execFile } = require('child_process');
const rows = fs.readFileSync(path.join(__dirname, 'urls.csv'), 'utf8').split('\n').slice(1).filter(Boolean).map(l => { const m = l.match(/^(\w[\w-]*),(\d*),(-?\d*),(\d*),(-?\d*),(\d*),([^,]*),"([^"]*)","([^"]*)","([^"]*)"/); return m && { cls: m[1], url: m[8], used: m[10] }; }).filter(r => r && r.cls === 'ok');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const get = u => new Promise(res => execFile('curl', ['-sS', '-L', '--max-redirs', '8', '--max-time', '15', '--compressed', '-A', UA, '-H', 'Accept: text/html,*/*;q=0.8', '-r', '0-400000', u], { timeout: 25000, maxBuffer: 8e6, windowsHide: true, encoding: 'utf8' }, (e, so) => res(String(so || ''))));
(async () => { let i = 0; const out = [];
  await Promise.all(Array.from({ length: 10 }, async () => { while (i < rows.length) { const r = rows[i++]; const b = await get(r.url); const t = ((b.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').replace(/\s+/g, ' ').trim().slice(0, 140);
    const flag = /not found|404|page (doesn.t|does not) exist|no longer available|page unavailable|error/i.test(t) ? 'TITLE-SUSPECT' : (!t && !/^%PDF/.test(b) && b.length < 600 ? 'EMPTY' : ''); out.push({ ...r, t, flag, len: b.length }); } }));
  const q = s => '"' + String(s).replace(/"/g, '""') + '"'; fs.writeFileSync(path.join(__dirname, 'url_titles.csv'), 'flag,bytes,url,title,used_by\n' + out.map(o => [o.flag, o.len, q(o.url), q(o.t), q(o.used)].join(',')).join('\n') + '\n');
  console.log('checked', out.length); out.filter(o => o.flag).forEach(o => console.log(o.flag, o.len, o.url, '|', o.t, '|', o.used)); })();
