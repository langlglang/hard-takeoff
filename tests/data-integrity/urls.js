// Collects every external URL from every table (both modes) and checks it with curl: HEAD, then GET fallback.
// usage: node urls.js            -> writes urls.csv
const fs = require('fs'), path = require('path'), { execFile } = require('child_process');
const L = require('./load')(1); const { D, DEF } = L; L.load('defend/sim.js');
const R = path.join(__dirname, '../..'); const map = new Map(); const add = (u, where) => { if (typeof u !== 'string' || !/^https?:\/\//.test(u)) return; if (!map.has(u)) map.set(u, []); map.get(u).push(where); };
D.U.forEach(u => add(u.url, 'U.' + u.id)); for (const k in D.SRC) add(D.SRC[k].url, 'SRC.' + k);
D.REAL.forEach((r, i) => add(r.url, 'REAL#' + i + '(' + r.date + ')'));
DEF.measures.forEach(m => add(m.url, 'DEF.measure.' + m.id)); DEF.events.forEach(e => add(e.url, 'DEF.event.' + e.id));
add(D.GAME_URL, 'GAME_URL');
const FB = L.win.DEFSim && L.win.DEFSim.FALLBACK; if (FB) { (FB.measures || []).forEach(m => add(m.url, 'sim.FALLBACK.measure.' + m.id)); (FB.events || []).forEach(e => add(e.url, 'sim.FALLBACK.event.' + e.id)); }
// any other literal URL in shipped files
for (const f of ['index.html', 'defend/defend.js', 'defend/sim.js', 'defend/defend.css', 'fx/cinema.js', 'fx/defcinema.js', 'fx/atmos.js', 'fx/music.js', 'fx/treefx.js', 'fx/cinema.css', 'fx/defcinema.css', 'fx/treefx.css', 'README.md']) {
  const s = fs.readFileSync(path.join(R, f), 'utf8'); for (const m of s.matchAll(/https?:\/\/[^\s"'`<>)\\]+/g)) { const u = m[0].replace(/[.,;]+$/, ''); if (/w3\.org\/(2000|1999)/.test(u)) continue; if (!map.has(u)) add(u, 'literal:' + f); } }
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const curl = (u, head) => new Promise(res => { const a = ['-sS', '-L', '--max-redirs', '8', '--max-time', '15', '-A', UA, '-H', 'Accept: text/html,application/xhtml+xml,*/*;q=0.8', '-H', 'Accept-Language: en-US,en;q=0.9', '-o', process.platform === 'win32' ? 'NUL' : '/dev/null', '-w', '%{http_code}|%{url_effective}|%{num_redirects}']; if (head) a.push('-I'); a.push(u);
  execFile('curl', a, { timeout: 25000, windowsHide: true }, (err, so, se) => { const [code, eff, nr] = String(so || '').split('|'); res({ code: +code || 0, eff: eff || '', nr: +nr || 0, exit: err ? (err.code === undefined ? -1 : err.code) : 0, err: String(se || '').trim().split('\n').pop().slice(0, 120) }); }); });
const ok = c => c >= 200 && c < 400;
async function check(u) { const h = await curl(u, true); let g = null; if (!ok(h.code)) g = await curl(u, false); const f = g || h; const code = f.code, exit = f.exit;
  let cls; if (ok(code)) cls = 'ok'; else if (code === 404 || code === 410) cls = 'broken'; else if (exit === 6) cls = 'broken-dns'; else if (code === 403 || code === 429 || code === 401 || exit === 28 || code === 0 || code >= 500 || code === 405 || code === 406 || code === 999 || code === 400) cls = 'blocked'; else cls = 'other';
  let soft = ''; try { const a = new URL(u), b = new URL(f.eff || u); if (ok(code) && a.pathname.length > 1 && (b.pathname === '/' || b.pathname === '') ) soft = 'redirected-to-root'; else if (ok(code) && a.hostname.replace(/^www\./, '') !== b.hostname.replace(/^www\./, '')) soft = 'host-changed'; } catch (e) {}
  return { u, head: h.code, headExit: h.exit, get: g ? g.code : '', getExit: g ? g.exit : '', final: f.eff, redirects: f.nr, cls, soft, err: f.err }; }
(async () => { const list = [...map.keys()]; console.log('unique urls', list.length, 'references', [...map.values()].reduce((a, b) => a + b.length, 0)); const out = []; let i = 0;
  await Promise.all(Array.from({ length: 10 }, async () => { while (i < list.length) { const u = list[i++]; out.push(await check(u)); if (out.length % 40 === 0) console.log('..', out.length); } }));
  out.sort((a, b) => a.cls.localeCompare(b.cls) || a.u.localeCompare(b.u)); const q = s => '"' + String(s).replace(/"/g, '""') + '"';
  fs.writeFileSync(path.join(__dirname, 'urls.csv'), 'class,head_status,head_curl_exit,get_status,get_curl_exit,redirects,note,url,final_url,used_by,curl_error\n' + out.map(o => [o.cls, o.head, o.headExit, o.get, o.getExit, o.redirects, o.soft, q(o.u), q(o.final), q(map.get(o.u).join(' ')), q(o.err)].join(',')).join('\n') + '\n');
  const t = {}; out.forEach(o => t[o.cls] = (t[o.cls] || 0) + 1); console.log(JSON.stringify(t)); for (const o of out) if (o.cls !== 'ok' || o.soft) console.log(o.cls, o.head, o.get, o.getExit, o.soft, o.u, '<-', map.get(o.u).join(' '), o.soft ? '=> ' + o.final : '', o.err); })();
