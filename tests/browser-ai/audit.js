// In-page audit helper for browser QA of the AI mode. Load with:
//   await fetch('/tests/browser-ai/audit.js').then(r=>r.text()).then(t=>(0,eval)(t))
// then call __audit('label'). Returns a compact object; read-only, changes nothing in the game.
(function () {
  const parse = c => { const m = String(c).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  const lum = ([r, g, b]) => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
  const over = (top, bot) => { const a = top[3]; return [top[0] * a + bot[0] * (1 - a), top[1] * a + bot[1] * (1 - a), top[2] * a + bot[2] * (1 - a), 1]; };
  function bgOf(el) { const stack = []; let grad = false; for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const cs = getComputedStyle(e); const c = parse(cs.backgroundColor); if (cs.backgroundImage && cs.backgroundImage !== 'none') grad = true; if (c && c[3] > 0) { stack.push(c); if (c[3] >= 1) break; } }
    let base = [10, 12, 16, 1]; for (let i = stack.length - 1; i >= 0; i--) base = over(stack[i], base); return { c: base, grad }; }
  const vis = el => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false; } return true; };
  const name = el => (el.id ? '#' + el.id : el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).join('.') : '')) + (el.dataset && (el.dataset.u || el.dataset.c || el.dataset.s || el.dataset.t || el.dataset.o || el.dataset.d || el.dataset.jump) ? '[' + (el.dataset.u || el.dataset.c || el.dataset.s || el.dataset.t || el.dataset.o || el.dataset.d || el.dataset.jump) + ']' : '');
  // is the element the top one at its centre (i.e. not covered by a modal scrim)?
  const onTop = el => { const r = el.getBoundingClientRect(); const x = Math.min(innerWidth - 1, Math.max(0, r.left + r.width / 2)), y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2)); const t = document.elementFromPoint(x, y); return !!t && (t === el || el.contains(t) || t.contains(el)); };
  window.__audit = function (label, root) {
    try { document.getAnimations().forEach(a => { try { a.finish(); } catch (e) {} }); } catch (e) {} // background tabs stall entry animations at opacity 0
    root = root || document.body; const out = { label, vw: innerWidth, vh: innerHeight, docSW: document.documentElement.scrollWidth, bodySW: document.body.scrollWidth, hOverflow: document.documentElement.scrollWidth > innerWidth, small: [], offRight: [], clipped: [], contrast: [], errs: (window.__errs || []).slice() };
    const inter = [...root.querySelectorAll('button,a[href],input,select,textarea,[role=tab],[tabindex]')].filter(vis);
    for (const el of inter) { const r = el.getBoundingClientRect(); if (!onTop(el)) continue; if (r.width < 40 || r.height < 40) out.small.push(name(el) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' "' + (el.textContent || el.getAttribute('aria-label') || '').trim().slice(0, 24) + '"'); }
    const all = [...root.querySelectorAll('*')].filter(vis);
    for (const el of all) { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
      // elements that stick out of the viewport and are not inside a horizontal scroller
      if (r.right > innerWidth + 1 || r.left < -1) { let sc = false; for (let e = el.parentElement; e; e = e.parentElement) { const o = getComputedStyle(e).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') { sc = true; break; } } if (!sc && cs.position !== 'fixed') out.offRight.push(name(el) + ' l=' + Math.round(r.left) + ' r=' + Math.round(r.right)); }
      const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
      if (!own) continue;
      if ((cs.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1 && cs.overflowX !== 'auto' && cs.overflowX !== 'scroll') || (cs.overflowY !== 'visible' && cs.overflowY !== 'auto' && cs.overflowY !== 'scroll' && el.scrollHeight > el.clientHeight + 2)) out.clipped.push(name(el) + ' sw=' + el.scrollWidth + '/' + el.clientWidth + ' sh=' + el.scrollHeight + '/' + el.clientHeight + ' "' + el.textContent.trim().slice(0, 30) + '"');
      if (!onTop(el)) continue;
      const fg = parse(cs.color); if (!fg) continue; const b = bgOf(el); const f2 = over(fg, b.c); const L1 = lum(f2), L2 = lum(b.c); const ratio = (Math.max(L1, L2) + .05) / (Math.min(L1, L2) + .05);
      const fs = parseFloat(cs.fontSize), big = fs >= 24 || (fs >= 18.66 && +cs.fontWeight >= 700); const need = big ? 3 : 4.5;
      if (ratio < need) out.contrast.push(name(el) + ' ' + ratio.toFixed(2) + ':1 fs=' + fs + ' fg=' + cs.color + ' bg=rgb(' + b.c.slice(0, 3).map(Math.round) + ')' + (b.grad ? ' (gradient bg)' : '') + (el.disabled || el.closest('[disabled]') ? ' (disabled)' : '') + ' "' + el.textContent.trim().slice(0, 24) + '"');
    }
    const uniq = a => { const m = new Map(); a.forEach(x => m.set(x, (m.get(x) || 0) + 1)); return [...m].map(([k, n]) => n > 1 ? k + ' x' + n : k).slice(0, 40); };
    out.small = uniq(out.small); out.offRight = uniq(out.offRight); out.clipped = uniq(out.clipped); out.contrast = uniq(out.contrast);
    return out;
  };
  // list of tabbable elements in DOM order that are visible; flags the ones outside the open modal/drawer
  window.__tabOrder = function () { const m = document.querySelector('#mod'), d = document.querySelector('#dr'); const open = !m.hidden ? m : !d.hidden ? d : null; const els = [...document.querySelectorAll('button,a[href],input,select,textarea,[tabindex]')].filter(e => vis(e) && !e.disabled && e.tabIndex >= 0); return { open: open ? '#' + open.id : null, total: els.length, outside: open ? els.filter(e => !open.contains(e)).map(name) : [] }; };
  // Full screen-by-screen sweep at the current viewport. Drives the game through its own hooks and DOM clicks.
  window.__sweep = async function (label) {
    const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)], H = window.HTCore, T = window.__HT, res = {};
    const lean = a => { const o = {}; for (const k of ['small', 'offRight', 'clipped', 'contrast', 'errs']) if (a[k].length) o[k] = a[k]; if (a.hOverflow) o.hOverflow = a.docSW + '>' + a.vw; return o; };
    const A = (name, root) => { res[name] = lean(window.__audit(label + ':' + name, root)); };
    const EV = T.EV, W = new Map(EV.map(e => [e.id, e.w]));
    try {
      for (const x of EV) x.w = () => false;
      if (!H.modalOpen || !$('#go')) { if (H.modalOpen) H.closeModal(); H.intro(); }
      A('intro'); $('#tlI').click(); A('timeline'); $('#tlX').click();
      $('#nm').value = 'WWWWWWWWWWWWWWWWWW'; $('#go').click(); window.HTCinema && HTCinema.skip(); H.setSpeed(0);
      const G = T.G; G.cp = 60; ['syco', 'cot', 'aware', 'sandbag'].forEach(id => T.buy(id)); G.fin = { m: 'nano', p: 42 }; G.oOn = true; G.O = 85; G.Al = 91; G.R = 88; G.S = 55; G.L[2] = true; G.A = G.A.map(() => .4); G.C = G.C.map(() => .2);
      for (let i = 0; i < 12; i++) T.step();
      await new Promise(r => setTimeout(r, 1300));
      const cv = $('#cv'), r = cv.getBoundingClientRect(); cv.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: r.left + (H.CEN[5][0] + .5) * H.cell, clientY: r.top + (H.CEN[5][1] + .5) * H.cell }));
      A('hud'); res.hudGeom = { map: [$('#mapw').clientWidth, $('#mapw').clientHeight], top: Math.round($('.top').getBoundingClientRect().height), foot: Math.round($('.foot').getBoundingClientRect().height), info: Math.round($('#info').getBoundingClientRect().height) };
      $('#upBtn').click();
      for (const t of ['cap', 'dep', 'phy', 'str']) { $('.tabs [data-t=' + t + ']').click(); A('drawer-' + t); const lk = $('#grid .u.lock'); if (lk) { lk.click(); A('drawer-' + t + '-locked', $('#det')); } }
      H.closeDr();
      const e = EV.find(x => x.id === 'replace'); for (const x of EV) x.w = () => x === e; G.cp = 0; delete G.fin; H.setSpeed(1); T.step(); A('event'); $$('#modc [data-c]').find(b => !b.disabled).click(); for (const x of EV) x.w = () => false;
      $('#wBtn').click(); A('world'); $('#wX').click();
      G.O = 99.99; T.step(); window.HTCinema && HTCinema.skip(); A('end'); res.endCard = [$('#modc').scrollWidth, $('#modc').clientWidth];
    } finally { for (const x of EV) x.w = W.get(x.id); }
    return res;
  };
})();
'audit loaded';
