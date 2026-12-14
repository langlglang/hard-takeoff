// Paste into the devtools console at http://localhost:8737/ after choosing "Play as humanity" and starting a game.
// These are the probes used for the Oversight browser QA. They only read the page or drive it through its own controls.
const H = window.HTCore, S = window.HTDefend.sim, $ = s => document.querySelector(s);

// 1) HUD labels cut off: lists every meter whose label is truncated at the current width.
function clippedMeters() { return [...document.querySelectorAll('#dmeters .m')].filter(m => !m.hidden).map(m => { const s = m.querySelector('span'); return s.scrollWidth > s.clientWidth ? m.id + ' ' + s.clientWidth + '/' + s.scrollWidth : null; }).filter(Boolean); }

// 2) How much of the map the region box swallows (select a region first). Returns blocked/total sample points.
function mapBlocked() { const s = $('#scr').getBoundingClientRect(); let b = 0, t = 0; for (let y = s.top + 5; y < s.bottom; y += 10) for (let x = s.left + 5; x < s.right; x += 10) { t++; const e = document.elementFromPoint(x, y); if (e && e.closest('#info')) b++; } return b + '/' + t; }

// 3) Two taps on the same spot of "Restrict deployment" (open a region sheet first): restricts, then lifts.
function doubleTapRestrict() { const b = $('#modc [data-a=restrict]'), r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, g = H.G, i = H.sel, out = [];
  for (let k = 0; k < 2; k++) { const e = document.elementFromPoint(x, y); e.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: x, clientY: y })); out.push({ hit: e.closest('button').querySelector('b').textContent, budget: +g.cp.toFixed(1), mandate: +g.def.M.toFixed(1), restricted: g.L[i] }); } return out; }

// 4) Wires that run over another measure's icon, name or tag (open the measures drawer first).
function wireCrossings() { const tr = $('#grid .tree'), o = tr.getBoundingClientRect(), tab = $('#dr .tabs [aria-selected=true]').dataset.t;
  const tiers = [...document.querySelectorAll('#grid .tier')].map(r => [...r.children].map(c => c.dataset.u)), dp = {}; tiers.forEach((r, i) => r.forEach(id => dp[id] = i));
  const pairs = S.MEAS.filter(m => m.tree === tab).flatMap(m => m.requires.filter(q => S.MI[q].tree === tab && dp[q] === dp[m.id] - 1).map(q => [q, m.id]));
  const nodes = [...document.querySelectorAll('#grid .u')].map(u => ({ id: u.dataset.u, rs: [u.querySelector('.nd'), ...u.querySelectorAll('b,.chip')].map(e => e.getBoundingClientRect()) }));
  return [...document.querySelectorAll('#wires path')].map((p, i) => { const len = p.getTotalLength(), hit = new Set();
    for (let s = .01; s <= .99; s += .01) { const pt = p.getPointAtLength(len * s), x = pt.x + o.left, y = pt.y + o.top; nodes.forEach(n => { if (n.id === pairs[i][0] || n.id === pairs[i][1]) return; n.rs.forEach(r => { if (x > r.left + 1 && x < r.right - 1 && y > r.top + 1 && y < r.bottom - 1) hit.add(n.id); }); }); }
    return hit.size ? pairs[i].join('->') + ' crosses ' + [...hit].join(',') : null; }).filter(Boolean); }

// 5) Forced states used for the endings (the sim is the real one; only the numbers are set by hand).
const force = {
  armed() { const g = H.G; g.O = 100; g.S = 70; g.def.M = 50; },                       // then step once: off-switch arms
  copies() { const D = H.G.def; D.cp[4] = 1; D.cp[6] = 2; },                            // one hidden, one known rogue copy
  extinct() { const g = H.G; g.def.fin = g.def.fin || { m: 'slow', p: 0, d: g.day }; g.def.fin.p = 99.95; },
  defunded() { H.G.def.M = 0.001; },
  aligned() { H.G.def.roll = 99.9; },
  resume() { H.G = JSON.parse(JSON.stringify(H.G)); return window.HTDefend.resume(); }  // what a reload-with-state does
};
