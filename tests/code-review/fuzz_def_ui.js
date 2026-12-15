// Drives the Oversight UI layer (defend/defend.js) through the real frame loop and its #modc handlers with a random player.
const load = require('./dom2'); const N = +(process.argv[2] || 60);
const L = load(1, { defend: true }), H = L.core, D = L.DEF; if (!D) throw new Error('HTDefend missing');
const CARE = process.argv[3] === "care";
const stats = { ends: {}, events: 0, stuck: 0, frames: 0, acts: 0, buys: 0, fires: 0, errors: 0, twoStep: 0 };
const btns = re => [...String(L.el('#modc').innerHTML).matchAll(re)];
const click = t => { try { L.el('#modc').onclick({ target: t }); } catch (e) { stats.errors++; console.log('handler threw:', e.stack.split('\n').slice(0, 3).join(' | ')); } };
const T = (id, attrs) => Object.assign({ id: id || '', closest: s => { for (const k in (attrs || {})) if (s === '[data-' + k + ']' || s === '[data-' + k + '="' + attrs[k] + '"]') return { dataset: attrs, disabled: false }; return null; } });
for (let g = 1; g <= N; g++) {
  L.ctx.reseed(g * 104729 + 7); const r = L.rnd;
  D.intro(); click(T('', { d: ['easy', 'norm', 'hard'][g % 3] })); click(T('dgo'));
  if (!D.active || !H.G || H.G.mode !== 'def') { console.log('begin failed'); break; }
  const G = H.G, sim = D.sim; let guard = 0, idle = 0;
  while (!G.over && guard++ < 60000) {
    const d0 = G.day; L.frame(250); stats.frames++; L.flush();
    if (G.over) break;
    if (H.modalOpen) { // an event
      const d1 = G.day; const ch = btns(/<button data-c="(\d+)"( disabled)?>/g).filter(m => !m[2]);
      if (!ch.length) { stats.stuck++; console.log('modal with no enabled choice, day', G.day, String(L.el('#modc').innerHTML).slice(0, 100)); break; }
      stats.events++; click(T('', { c: ch[r() * ch.length | 0][1] })); L.flush();
      if (!G.over && (H.modalOpen || H.speed === 0)) { stats.stuck++; console.log('after choice: modalOpen', H.modalOpen, 'speed', H.speed); break; }
      continue; }
    if (H.speed === 0) { stats.stuck++; console.log('paused with no modal, day', G.day); break; }
    // player actions through the UI
    if (r() < (CARE ? .01 : .05)) { const i = r() * H.REG.length | 0; H.sel = i; L.listeners['#info:click'][0]({ target: { closest: s => s === '#iAct' ? {} : null } }); H.sel = -1;
      if (H.modalOpen) { const a = btns(/<button data-a="(\w+)"( disabled)?( class="force")?/g).filter(m => !m[2] && (!CARE || !m[3])); if (a.length && r() < .7) { click(T('', { a: a[r() * a.length | 0][1] })); stats.acts++; L.flush(); }
        if (!G.over) { click(T('rX')); if (H.modalOpen || H.speed === 0) { stats.stuck++; console.log('region sheet close failed'); break; } } } }
    if (!G.over && r() < .08) { const c = sim.MEAS.filter(m => sim.quote(m.id).ok && (!CARE || !sim.quote(m.id).force)); if (c.length) { H.openDr(); const m = c[r() * c.length | 0];
        const h = L.listeners['#dr:click'][0]; h({ target: { id: '', closest: s => s === '[data-u]' ? { dataset: { u: m.id } } : null }, stopPropagation() {} }); h({ target: { id: 'buyB', closest: () => null }, stopPropagation() {} }); stats.buys++; L.flush(); if (!G.over) H.closeDr(); } }
    if (!G.over && sim.fireInfo().ok && r() < .1) { L.el('#dfire').onclick(); if (H.modalOpen) { click(T('fGo')); stats.fires++; L.flush(); if (!G.over && (H.modalOpen || H.speed === 0)) { stats.stuck++; console.log('fire sheet left open/paused'); break; } } }
    if (!G.over && r() < .3) { const b = H.takeB(); if (b) { try { D.sim.tap(b); } catch (e) { stats.errors++; console.log('tap threw', e.message, JSON.stringify(b)); } } }
  }
  L.flush();
  stats.ends[G.over || 'NONE'] = (stats.ends[G.over || 'NONE'] || 0) + 1;
  if (G.over) { if (!H.modalOpen) { stats.stuck++; console.log('game over but no end modal', G.over); } const html = String(L.el('#modc').innerHTML); if (/undefined|NaN/.test(html)) { stats.errors++; console.log('end screen has undefined/NaN:', html.match(/.{40}(undefined|NaN).{40}/)[0]); }
    click(T('again')); if (D.active) console.log('still active after Play again'); if (H.G) console.log('G not cleared'); }
  if (L.errors.length) { stats.errors += L.errors.length; console.log('timeout errors', L.errors.map(e => e.message)); L.errors.length = 0; }
}
console.log(JSON.stringify(stats));
if (stats.stuck || stats.errors || stats.ends.NONE || !stats.frames) process.exitCode = 1;
