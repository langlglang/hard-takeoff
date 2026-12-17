'use strict';
/* Extra to case 1: do the AI player's clicks in the Upgrades drawer always land?
 * versus/aiview.js tree() writes #grid and #det again (innerHTML) whenever the whole number of compute changes while the picked
 * upgrade is not owned. In the middle of a game that is several times a second. A mouse button that goes down on a tile or on
 * "Train" and comes up after the redraw has come up on a different element, so the browser sends no click.
 * Here: ordinary clicks held for 120 ms (a person's click is 80 to 150 ms) on tiles of the AI player's drawer, and the same
 * on the lab player's drawer for comparison. */
const h = require('./full-helpers');
const { test, expect } = h;

async function heldClicks(page, n, holdMs) {
  let landed = 0, tried = 0, spoiled = 0, redrawn = 0; const lost = [];
  for (let i = 0; i < n; i++) {
    // a tile that is not the one picked now
    const t = await page.evaluate(() => { const cur = (document.querySelector('#det h3') || {}).textContent || ''; const all = [...document.querySelectorAll('#grid [data-u]')].filter(b => b.querySelector('b') && b.querySelector('b').textContent !== cur && !b.classList.contains('own'));
      const b = all[Math.floor(Math.random() * all.length)]; if (!b) return null; b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, name: b.querySelector('b').textContent, id: b.dataset.u }; });
    if (!t) break; tried++;
    await page.mouse.move(t.x, t.y); await page.mouse.down();
    const hit = await page.evaluate(p => { const e = document.elementFromPoint(p.x, p.y), b = e && e.closest('#grid [data-u]'); window.__held = b; return b ? b.dataset.u : ''; }, t);
    await h.sleep(holdMs); const alive = await page.evaluate(() => !!window.__held && window.__held.isConnected); await page.mouse.up();
    if (hit !== t.id) { tried--; spoiled++; await h.sleep(900); continue; }        // a decision, an overlay or the edge of the list was there instead: not a click on a tile
    await h.sleep(250);
    const now = await page.evaluate(() => (document.querySelector('#det h3') || {}).textContent || '');
    if (now === t.name) landed++; else { if (!alive) redrawn++; lost.push(t.id + (alive ? '' : ' (tile replaced while held)') + (await page.evaluate(() => window.HTCore.modalOpen ? ' [a sheet was open]' : ''))); }
    await h.sleep(150);
  }
  return { tried, landed, lost, redrawn, spoiled };
}

test('1x local: clicks held 120 ms in the AI player\'s Upgrades drawer all land', async ({ rig }) => {
  // was a bug until 16 December (versus/aiview.js tree() redrew the drawer under a held button); fixed there with downAt / drawLate()
  test.setTimeout(8 * 60000);
  const m = await h.match(rig, { transport: 'local', aRole: 'ai', names: ['Clicker', 'Other'], model: 'Tapper', pace: 'fast' });
  // into the middle of a game: the AI has trained what it can, so compute comes in fast
  for (let i = 0; i < 14; i++) { await h.advance(m, 20, { answer: 0 }); await h.aiBuyAll(m.ai, ['finance'], ['exfil', 'open'], 2); if (i < 3) await h.labBuyAll(m.lab, ['govern'], false, 1); }
  const g = await h.labG(m.lab); const inc = await m.ai.evaluate(() => (document.querySelector('#inc') || document.querySelector('.cpbox') || { textContent: '' }).textContent);
  h.log('clicks: day', g.day, 'AI owns', g.aiOwn.length, 'AI compute', g.aicp.toFixed(0), 'income shown:', inc);
  const auto = h.autoAnswer(m, () => 0);
  await h.openDr(m.ai); await h.front(m.ai);
  // how often is the drawer rebuilt? count over 5 s
  const redraws = await m.ai.evaluate(() => new Promise(res => { let n = 0; const mo = new MutationObserver(l => { if (l.some(x => x.target.id === 'grid' && x.addedNodes.length)) n++; }); mo.observe(document.querySelector('#grid'), { childList: true }); setTimeout(() => { mo.disconnect(); res(n); }, 5000); }));
  const ai = await heldClicks(m.ai, 30, 120);
  await h.closeDr(m.ai);
  await h.openDr(m.lab); await h.front(m.lab);
  const labRedraws = await m.lab.evaluate(() => new Promise(res => { let n = 0; const mo = new MutationObserver(l => { if (l.some(x => x.target.id === 'grid' && x.addedNodes.length)) n++; }); mo.observe(document.querySelector('#grid'), { childList: true }); setTimeout(() => { mo.disconnect(); res(n); }, 5000); }));
  const lab = await heldClicks(m.lab, 30, 120);
  await h.closeDr(m.lab); await auto.stop();
  h.log('clicks: AI drawer rebuilt', redraws, 'times in 5 s; held clicks landed', ai.landed, 'of', ai.tried, '| lab drawer rebuilt', labRedraws, 'times in 5 s; landed', lab.landed, 'of', lab.tried, '| AI lost:', ai.lost.join(', '), '| lab lost:', lab.lost.join(', '), '| not on a tile: AI', ai.spoiled, 'lab', lab.spoiled);
  h.note('clicks', { day: g.day, redraws, ai, labRedraws, lab });
  expect(lab.redrawn, 'no click in the lab drawer is lost to a redraw').toBe(0);
  expect(ai.redrawn, 'no click in the AI drawer is lost to a redraw (' + ai.landed + ' of ' + ai.tried + ' landed; rebuilt ' + redraws + ' times in 5 s)').toBe(0);
});
