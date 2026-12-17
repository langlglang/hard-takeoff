'use strict';
/* hostile / job C: keyboard and screen-reader basics on every versus screen (chromium, same-browser transport).
 *
 * C0 walks one whole match (and a second short one for the "is gone" notice) twice: once as is, once with prefers-reduced-motion.
 * At every screen it records, into out/hostile/a11y-<run>.json: the Tab order with each control's box and focus style, the
 * accessibility snapshot, dialog and live-region attributes, what Escape does, where focus is, the contrast of every text
 * against its background, and every animation or transition that is running. A screenshot of each focused control goes to
 * out/hostile/focus/. The later tests read that file and judge it, one rule each.
 * Nothing in the game is edited. One init script (the BroadcastChannel wrapper below) lets a page go silent to raise "Link lost".
 */
const fs = require('fs');
const path = require('path');
const { test, expect, L, SEL, createRoom, joinRoom, waitLinked, ready, waitForPlay, state, speedUp, labDecide, waitForEnd, sleep, waitFn, openVersus } = require('../lib');

const OUT = path.join(__dirname, '..', 'out', 'hostile');
const SHOTS = path.join(OUT, 'focus');
fs.mkdirSync(SHOTS, { recursive: true });
const BR = path.join(__dirname, '..', '.browsers');
const CHAN = fs.existsSync(BR) && !fs.readdirSync(BR).some(d => /^chromium_headless_shell/.test(d)) ? { channel: 'chromium' } : {};
const file = run => path.join(OUT, 'a11y-' + run + '.json');
const load = run => { if (!fs.existsSync(file(run))) throw new Error('C0 (' + run + ') did not finish, so there is nothing to judge'); return JSON.parse(fs.readFileSync(file(run), 'utf8')); };

function muteInit() {
  if (window.__mute || typeof window.BroadcastChannel !== 'function') return;
  const O = window.BroadcastChannel, desc = Object.getOwnPropertyDescriptor(O.prototype, 'onmessage'), post = O.prototype.postMessage, T = window.__mute = { on: false };
  class W extends O { postMessage(m) { if (T.on && m && m.t === 'd') return; return post.call(this, m); }
    set onmessage(fn) { desc.set.call(this, typeof fn === 'function' ? ev => { if (T.on && ev.data && ev.data.t === 'd') return; return fn.call(this, ev); } : fn); } get onmessage() { return desc.get.call(this); } }
  window.BroadcastChannel = W;
}

/* ------------------------------------------------------------------ what one screen looks like to a keyboard and a screen reader */
function collect(a) {
  const root = document.querySelector(a.root) || document.body;
  const vis = e => { if (!e || !e.getClientRects().length) return false; const cs = getComputedStyle(e); return cs.visibility !== 'hidden' && cs.display !== 'none' && !e.closest('[hidden]'); };
  const desc = e => { if (!e) return 'null'; if (e === document.body) return 'BODY'; return e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (!e.id && e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '') + (!e.id ? Object.keys(e.dataset || {}).slice(0, 1).map(k => '[data-' + k + '="' + e.dataset[k] + '"]').join('') : ''); };
  const name = e => { const lb = e.getAttribute('aria-labelledby'); if (lb) return lb.split(/\s+/).map(i => (document.getElementById(i) || {}).textContent || '').join(' ').trim();
    if (e.getAttribute('aria-label')) return e.getAttribute('aria-label').trim();
    if (e.tagName === 'INPUT') { const l = e.id && document.querySelector('label[for="' + e.id + '"]') || e.closest('label'); if (l) { const c = l.cloneNode(true); c.querySelectorAll('input').forEach(x => x.remove()); return c.textContent.trim(); } return (e.title || '').trim() ? 'title:' + e.title : e.placeholder ? 'placeholder-only:' + e.placeholder : ''; }
    return (e.textContent || '').replace(/\s+/g, ' ').trim() || (e.title || '').trim(); };
  const parse = c => { const m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return { r: 0, g: 0, b: 0, a: 0 }; const p = m[1].split(/[ ,\/]+/).map(parseFloat); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 && !isNaN(p[3]) ? p[3] : 1 }; };
  const over = (top, bot) => ({ r: top.r * top.a + bot.r * (1 - top.a), g: top.g * top.a + bot.g * (1 - top.a), b: top.b * top.a + bot.b * (1 - top.a), a: 1 });
  const lum = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(c.r) + .7152 * f(c.g) + .0722 * f(c.b); };
  const ratio = (x, y) => { const l1 = lum(x), l2 = lum(y); return (Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05); };
  // the colour behind an element: its own and its ancestors' background colours laid over each other. A gradient counts with its darkest and lightest stop.
  const stops = img => { const out = []; const re = /rgba?\([^)]+\)|#[0-9a-f]{3,8}\b/gi; let m; while ((m = re.exec(img))) { if (m[0][0] === '#') { let h = m[0].slice(1); if (h.length === 3) h = h.split('').map(x => x + x).join(''); out.push({ r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 }); } else out.push(parse(m[0])); } return out; };
  const atText = (e, img, band) => { const m = /^linear-gradient\((?:180deg, |to bottom, )?((?:rgba?\([^)]*\)(?: [\d.]+(?:%|px))?(?:, )?)+)\)$/.exec(img); if (!m || !band) return null; const r = e.getBoundingClientRect(); if (!r.height) return null;
    const st = [...m[1].matchAll(/(rgba?\([^)]*\))(?: ([\d.]+)(%|px))?/g)].map(x => ({ c: parse(x[1]), p: x[2] == null ? null : x[3] === '%' ? +x[2] / 100 : +x[2] / r.height })); if (st.length < 2 || st.slice(1, -1).some(x => x.p === null)) return null;
    if (st[0].p === null) st[0].p = 0; if (st[st.length - 1].p === null) st[st.length - 1].p = 1;
    const at = f => { let i = 0; while (i < st.length - 2 && f > st[i + 1].p) i++; const a = st[i], b = st[i + 1], k = Math.max(0, Math.min(1, (f - a.p) / ((b.p - a.p) || 1))); const mix = q => a.c[q] + (b.c[q] - a.c[q]) * k; return { r: mix('r'), g: mix('g'), b: mix('b'), a: mix('a') }; };
    return [band[0], (band[0] + band[1]) / 2, band[1]].map(y => at((y - r.top) / r.height)); };
  const bgOf = (el, band) => { const layers = []; let grad = false, canvas = false, op = 1;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) { const cs = getComputedStyle(e); op *= parseFloat(cs.opacity);
      if (cs.backgroundImage && cs.backgroundImage !== 'none') { const st = (atText(e, cs.backgroundImage, band) || stops(cs.backgroundImage)).filter(s => s.a > .5); if (st.length) { grad = true; layers.push({ list: st }); if (st.every(s => s.a >= .9)) break; } }
      const c = parse(cs.backgroundColor); if (c.a > 0) { layers.push({ list: [c] }); if (c.a >= 1) break; }
      if (e.id === 'mapw' || e.id === 'scr') canvas = true; }
    const base = canvas ? [{ r: 5, g: 8, b: 11, a: 1 }, { r: 60, g: 30, b: 30, a: 1 }] : [parse(getComputedStyle(document.body).backgroundColor).a ? parse(getComputedStyle(document.body).backgroundColor) : { r: 5, g: 7, b: 10, a: 1 }];
    let cands = base;
    for (let i = layers.length - 1; i >= 0; i--) { const next = []; for (const b of cands) for (const t of layers[i].list) next.push(over(t, b)); cands = next.slice(0, 16); }
    return { cands, grad, canvas, op }; };
  const out = { screen: a.name, root: a.root, active: desc(document.activeElement), activeInRoot: root.contains(document.activeElement), bodyClass: document.body.className };
  // dialog
  const dlg = root.matches('[role=dialog],[role=alertdialog]') ? root : root.querySelector('[role=dialog],[role=alertdialog]') || root.closest('[role=dialog],[role=alertdialog]');
  out.dialog = dlg ? { el: desc(dlg), role: dlg.getAttribute('role'), modal: dlg.getAttribute('aria-modal'), labelledby: dlg.getAttribute('aria-labelledby'), label: dlg.getAttribute('aria-labelledby') ? ((document.getElementById(dlg.getAttribute('aria-labelledby')) || {}).textContent || '').trim() : (dlg.getAttribute('aria-label') || ''),
    appInert: !!(document.querySelector('#app') && document.querySelector('#app').inert), appAriaHidden: document.querySelector('#app') ? document.querySelector('#app').getAttribute('aria-hidden') : null } : null;
  // controls
  const sel = 'a[href],button,input,select,textarea,[tabindex]';
  out.controls = [...root.querySelectorAll(sel)].filter(e => vis(e) && !e.closest('[inert]')).map(e => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    return { d: desc(e), tag: e.tagName, role: e.getAttribute('role') || '', name: name(e).slice(0, 80), disabled: !!e.disabled, ariaDisabled: e.getAttribute('aria-disabled'), tabindex: e.getAttribute('tabindex'), pressed: e.getAttribute('aria-pressed'), expanded: e.getAttribute('aria-expanded'), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height),
      rest: { outline: cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor, shadow: cs.boxShadow, border: cs.borderTopColor, bg: cs.backgroundColor } }; });
  // live regions
  out.live = [...document.querySelectorAll('[aria-live],[role=status],[role=alert],[role=timer],[role=log]')].filter(e => vis(e) || e.id === 'toast').map(e => ({ d: desc(e), role: e.getAttribute('role') || '', live: e.getAttribute('aria-live') || '', atomic: e.getAttribute('aria-atomic') || '', hidden: !!e.closest('[aria-hidden=true]'), inRoot: root.contains(e), text: e.textContent.trim().slice(0, 70) }));
  out.ariaHiddenText = [...root.querySelectorAll('[aria-hidden=true]')].filter(vis).map(e => ({ d: desc(e), text: e.textContent.trim().slice(0, 30) })).filter(x => x.text);
  // text and its contrast
  out.text = [];
  const seen = new Set(); const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) { const e = n.parentElement; if (!e || seen.has(e) || !n.nodeValue.trim() || !vis(e)) continue; seen.add(e);
    const cs = getComputedStyle(e), rg = (() => { const g = document.createRange(); g.selectNodeContents(n); return g.getBoundingClientRect(); })(), fs0 = parseFloat(cs.fontSize), b = bgOf(e, rg.height ? (rg.height < fs0 * 2 ? [rg.top + rg.height / 2 - fs0 * .42, rg.top + rg.height / 2 + fs0 * .42] : [rg.top, rg.bottom]) : null), col = parse(cs.color), size = fs0, wt = parseInt(cs.fontWeight, 10) || 400, large = size >= 24 || (size >= 18.66 && wt >= 700);
    let worst = 99, worstBg = null; for (const c of b.cands) { const fg = over({ r: col.r, g: col.g, b: col.b, a: col.a * b.op }, c), r = ratio(fg, c); if (r < worst) { worst = r; worstBg = c; } }
    const dis = !!(e.closest('button:disabled,[aria-disabled=true],input:disabled'));
    out.text.push({ d: desc(e), in: desc(e.closest('button,a,[id]') || e.parentElement), t: n.nodeValue.trim().slice(0, 40), color: cs.color, bg: worstBg ? 'rgb(' + [worstBg.r, worstBg.g, worstBg.b].map(Math.round).join(',') + ')' : '', ratio: +worst.toFixed(2), size, weight: wt, large, opacity: +b.op.toFixed(2), grad: b.grad, canvas: b.canvas, disabled: dis, hidden: !!e.closest('[aria-hidden=true]'),
      rules: (window.__vsRules || []).filter(s => { try { return e.matches(s); } catch (x) { return false; } }) }); }
  // motion: anything animating or set to animate
  out.motion = [];
  for (const e of [root, ...root.querySelectorAll('*')]) { if (!vis(e)) continue;
    for (const ps of [null, '::before', '::after']) { const cs = getComputedStyle(e, ps); if (ps && (cs.content === 'none' || cs.content === 'normal')) continue;
      const ad = Math.max(0, ...cs.animationDuration.split(',').map(parseFloat)), td = Math.max(0, ...cs.transitionDuration.split(',').map(parseFloat));
      if ((cs.animationName !== 'none' && ad > 0) || td > 0) out.motion.push({ d: desc(e) + (ps || ''), anim: cs.animationName !== 'none' && ad > 0 ? cs.animationName + ' ' + cs.animationDuration + ' x' + cs.animationIterationCount : '', trans: td > 0 ? cs.transitionProperty + ' ' + cs.transitionDuration : '' }); } }
  out.backdrop = getComputedStyle(root).backdropFilter || '';
  return out;
}
/* the colour, animation and transition rules of the two versus style sheets, so findings can be named by their selector */
function cssRules() {
  const out = { color: [], motion: [], reduce: [] }; const flat = (rules, media) => { for (const r of rules) { if (r.cssRules && r.media) flat(r.cssRules, r.media.mediaText); else if (r.cssRules && !r.selectorText) flat(r.cssRules, media); else if (r.style) {
    const sel = r.selectorText || ''; if (/prefers-reduced-motion/.test(media || '')) { out.reduce.push(sel + ' {' + r.style.cssText + '}'); continue; }
    if (r.style.color) out.color.push(sel); if (r.style.animationName || r.style.animation || r.style.transition || r.style.transitionDuration) out.motion.push(sel + ' {' + ['animation', 'transition'].map(k => r.style[k] ? k + ':' + r.style[k] : '').filter(Boolean).join(';') + '}'); } } };
  for (const s of document.styleSheets) if (/versus\/(versus|aiview)\.css/.test(s.href || '')) { try { flat(s.cssRules, ''); } catch (e) {} }
  window.__vsRules = [...new Set(out.color.flatMap(s => s.split(',').map(x => x.trim().replace(/::?(before|after|placeholder)$/, ''))).filter(Boolean))];
  return out;
}

/* ------------------------------------------------------------------ the walk */
async function walk(rig, run, reduced) {
  const data = { run, reduced, screens: [], escape: [], focus: [], keys: [], css: null, liveChatter: [] };
  const s = await rig.twoPlayers(Object.assign({ browserType: 'chromium', transport: 'local', contextOptions: reduced ? { reducedMotion: 'reduce' } : {} }, CHAN));
  await s.contexts[0].addInitScript(muteInit);
  const a = s.a, b = s.b; let shotN = 0;
  const key = async (page, k, n) => { await page.bringToFront(); for (let i = 0; i < (n || 1); i++) await page.keyboard.press(k); };
  const act = page => page.evaluate(() => { const e = document.activeElement; if (!e || e === document.body) return { d: 'BODY' }; const r = e.getBoundingClientRect(), cs = getComputedStyle(e);
    return { d: e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (!e.id && typeof e.className === 'string' && e.className ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '') + (!e.id ? Object.keys(e.dataset || {}).slice(0, 1).map(k => '[data-' + k + '="' + e.dataset[k] + '"]').join('') : ''),
      sy: (() => { let t = 0; for (let q = e.parentElement; q; q = q.parentElement) t += q.scrollTop; return Math.round(t); })(), sx: (() => { let t = 0; for (let q = e.parentElement; q; q = q.parentElement) t += q.scrollLeft; return Math.round(t); })(), ti: e.getAttribute('tabindex'), x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), outline: cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor, outlineW: cs.outlineStyle === 'none' ? 0 : parseFloat(cs.outlineWidth), shadow: cs.boxShadow, border: cs.borderTopColor, bg: cs.backgroundColor,
      fv: e.matches(':focus-visible'), inModal: !!e.closest('#modc'), inOv: !!e.closest('#vsOv'), inMenu: !!e.closest('#vsMenu'), inHud: !!e.closest('#vsHud'), inDr: !!e.closest('#dr') }; });
  /* record one screen. tab: walk the Tab order (up to max presses) and photograph each focused control. */
  const settle = page => page.evaluate(() => Promise.race([Promise.all(document.getAnimations().filter(x => x.playState === 'running' && x.effect && x.effect.getTiming().iterations !== Infinity).map(x => x.finished.catch(() => {}))), new Promise(r => setTimeout(r, 1500))]).then(() => 1));
  const snap = async (page, name, root, o) => {
    o = Object.assign({ tab: true, max: 40, who: page === a ? 'A' : 'B' }, o || {});
    await page.bringToFront();
    if (!data.css) data.css = await page.evaluate(cssRules); else await page.evaluate(cssRules);
    await settle(page);
    let sc = await page.evaluate(collect, { name, root });
    // something (the tip) may have started to fade in between the two calls: read again once it stands still
    for (let i = 0; i < 4 && sc.text.some(t => t.opacity < .1); i++) { await sleep(300); await settle(page); sc = await page.evaluate(collect, { name, root }); }
    sc.who = o.who; sc.name = name;
    try { sc.aria = await page.locator(root).first().ariaSnapshot({ timeout: 3000 }); } catch (e) { sc.aria = 'ariaSnapshot failed: ' + String(e.message).split('\n')[0]; }
    sc.tab = [];
    if (o.tab) {
      const first = await act(page); sc.tab.push(Object.assign({ start: true }, first));
      for (let i = 0; i < o.max; i++) { await page.keyboard.press('Tab'); const x = await act(page);
        if (sc.tab.length > 1 && x.d === sc.tab[1].d && x.x === sc.tab[1].x && x.y === sc.tab[1].y) break;                // the order has come round
        if (x.d !== 'BODY' && x.w > 0 && !reduced) { const f = path.join(SHOTS, run + '-' + String(++shotN).padStart(3, '0') + '-' + name.replace(/[^a-z0-9]+/gi, '_') + '-' + x.d.replace(/[^a-z0-9]+/gi, '_').slice(0, 40) + '.png');
          const vp = page.viewportSize(), cx = Math.max(0, x.x - 14), cy = Math.max(0, x.y - 14), cw = Math.min(vp.width - cx, x.w + 28), ch = Math.min(vp.height - cy, x.h + 28);
          if (cw > 4 && ch > 4) { try { await page.screenshot({ path: f, clip: { x: cx, y: cy, width: cw, height: ch }, timeout: 4000 }); x.shot = path.basename(f); } catch (e) {} } }
        sc.tab.push(x); }
      // and backwards once
      await page.keyboard.press('Shift+Tab'); sc.shiftTab = (await act(page)).d;
    }
    data.screens.push(sc); return sc;
  };
  const esc = async (page, screen, what) => { await page.bringToFront(); const before = await page.evaluate(() => ({ modal: !document.querySelector('#mod').hidden, title: (document.querySelector('#modc h2,#modc h1') || {}).textContent || '', ov: !!(document.querySelector('#vsOv') && !document.querySelector('#vsOv').hidden), menu: !!(document.querySelector('#vsMenu') && !document.querySelector('#vsMenu').hidden), dr: !document.querySelector('#dr').hidden }));
    await page.keyboard.press('Escape'); await sleep(250);
    const after = await page.evaluate(() => ({ modal: !document.querySelector('#mod').hidden, title: (document.querySelector('#modc h2,#modc h1') || {}).textContent || '', ov: !!(document.querySelector('#vsOv') && !document.querySelector('#vsOv').hidden), menu: !!(document.querySelector('#vsMenu') && !document.querySelector('#vsMenu').hidden), dr: !document.querySelector('#dr').hidden, active: document.activeElement === document.body ? 'BODY' : (document.activeElement.id || document.activeElement.tagName) }));
    const did = JSON.stringify(before) === JSON.stringify({ modal: after.modal, title: after.title, ov: after.ov, menu: after.menu, dr: after.dr }) ? 'nothing' : before.title !== after.title ? 'card "' + before.title + '" -> ' + (after.modal ? '"' + after.title + '"' : 'closed') : before.menu && !after.menu ? 'list of lines closed' : before.dr && !after.dr ? 'drawer closed' : before.modal && !after.modal ? 'sheet closed' : before.ov && !after.ov ? 'notice closed' : 'changed';
    data.escape.push({ screen, expected: what || '', did, focusAfter: after.active }); return did; };
  const focusAt = async (page, when) => { await sleep(120); const x = await act(page); data.focus.push({ when, who: page === a ? 'A' : 'B', active: x.d, inModal: !!x.inModal, inOv: !!x.inOv, inHud: !!x.inHud }); return x; };
  /* count how often each live region's text changes over ms */
  const chatter = async (page, screen, ms) => { await page.evaluate(() => { window.__lr = {}; window.__lro = new MutationObserver(list => { for (const m of list) { let e = m.target.nodeType === 1 ? m.target : m.target.parentElement; const r = e && e.closest('[aria-live],[role=status],[role=alert],[role=timer]'); if (r && !r.closest('[aria-hidden=true]')) { const k = (r.id ? '#' + r.id : r.className) + ''; window.__lr[k] = (window.__lr[k] || 0) + 1; } } }); window.__lro.observe(document.body, { subtree: true, childList: true, characterData: true }); });
    await sleep(ms); const r = await page.evaluate(() => { window.__lro.disconnect(); return window.__lr; }); data.liveChatter.push({ screen, who: page === a ? 'A' : 'B', ms, changes: r }); return r; };

  /* ---- start menu -> entry, by keyboard only ---- */
  await a.bringToFront(); await a.goto(s.baseURL + '/?vsnet=local', { waitUntil: 'domcontentloaded' });
  await a.locator('#go').waitFor({ state: 'visible', timeout: 20000 });
  await snap(a, 'start menu', '#modc', { max: 24 });
  let found = false; for (let i = 0; i < 24 && !found; i++) { await a.keyboard.press('Tab'); found = await a.evaluate(() => !!document.activeElement && document.activeElement.matches('[data-m="vs"]')); }
  data.keys.push({ step: 'Tab reaches "Play a friend" on the start menu', ok: found });
  await a.keyboard.press('Enter');
  data.keys.push({ step: 'Enter on "Play a friend" opens the entry screen', ok: await a.locator('#vsCreate').waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false) });
  await focusAt(a, 'entry screen opened');
  await snap(a, 'entry', '#modc');
  // a bad code typed and sent with Enter: the error is announced and focus stays in the field
  await a.locator('#vsCode').focus(); await a.keyboard.type('ab'); await a.keyboard.press('Enter'); await sleep(200);
  data.keys.push({ step: 'Enter in the code field with a bad code shows the error', ok: await a.locator('#vsCodeErr').isVisible(), detail: await a.locator('#vsCodeErr').innerText().catch(() => '') });
  await focusAt(a, 'entry: after a bad code');
  await snap(a, 'entry with error', '#modc', { tab: false });
  await a.locator('#vsCode').fill('');
  const eEntry = await esc(a, 'entry', 'Back to the start menu');
  if (!(await a.locator('#vsCreate').isVisible())) { await a.locator('#modc [data-m="vs"]').click(); await a.locator('#vsCreate').waitFor({ state: 'visible' }); }

  /* ---- B: a link to a room that is not there -> join card -> message card ---- */
  await b.bringToFront(); await b.goto(s.baseURL + '/?vsnet=local&room=ZZZZZ', { waitUntil: 'domcontentloaded' });
  await b.locator('#vsJoinC').waitFor({ state: 'visible', timeout: 20000 });
  await focusAt(b, 'join card opened (from a link)');
  await snap(b, 'join card', '#modc');
  await b.locator('#vsName').focus(); await b.keyboard.type('Bea'); await b.keyboard.press('Enter');
  data.keys.push({ step: 'Enter in the name field of the join card joins', ok: await b.locator('#vsWM').waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false) });
  await snap(b, 'waiting card', '#modc', { tab: false });
  await expect(b.locator('#modc h2')).toHaveText('Room not found', { timeout: 10000 });
  await focusAt(b, 'message card opened (room not found)');
  await snap(b, 'message card', '#modc');
  await esc(b, 'message card (room not found)', 'Back to the entry screen');

  /* ---- A creates the room by keyboard ---- */
  await a.bringToFront(); await a.locator('#vsName').focus(); await a.keyboard.type('Ada');
  let onCreate = false; for (let i = 0; i < 6 && !onCreate; i++) { await a.keyboard.press('Tab'); onCreate = await a.evaluate(() => document.activeElement.id === 'vsCreate'); }
  await a.keyboard.press(' ');
  const code = await a.locator('#vsCodeBig').waitFor({ state: 'visible', timeout: 10000 }).then(() => a.locator('#vsCodeBig').innerText(), () => '');
  data.keys.push({ step: 'Tab from the name to "Create a room", Space creates it', ok: onCreate && /^[A-Z]{5}$/.test(code) });
  await focusAt(a, 'lobby opened (creator)');
  await snap(a, 'lobby (creator, alone)', '#modc');
  await esc(a, 'lobby', 'nothing (leaving a room takes the Leave button)');
  /* ---- B joins by the link ---- */
  await b.bringToFront(); await b.goto(s.baseURL + '/?vsnet=local&room=' + code, { waitUntil: 'domcontentloaded' });
  await b.locator('#vsJoinC').waitFor({ state: 'visible', timeout: 20000 });
  await b.keyboard.press('Enter');                                           // the join button has focus when the card opens
  data.keys.push({ step: 'Enter on the focused "Join room" button joins', ok: await b.locator('#vsCodeBig').waitFor({ state: 'visible', timeout: 10000 }).then(() => true, () => false) });
  await waitLinked(b); await waitLinked(a);
  await focusAt(b, 'lobby opened (joiner)');
  await snap(b, 'lobby (joiner, plays the AI)', '#modc');
  // the joiner asks to swap: the creator hears an alert with two buttons
  await b.locator('#vsSwap').focus(); await b.keyboard.press('Enter');
  await a.locator('#vsAsk').waitFor({ state: 'visible', timeout: 5000 });
  await snap(a, 'lobby (creator, swap asked)', '#modc');
  await a.bringToFront(); await a.locator('#vsAsk [data-sw="0"]').focus(); await a.keyboard.press(' '); await sleep(300);
  data.keys.push({ step: 'Space on "Keep roles" answers the swap request', ok: !(await a.locator('#vsAsk').isVisible()) });
  await focusAt(a, 'lobby: after answering the swap request (its buttons are gone)');
  // settings with the keyboard: pace and origin
  await a.locator('#vsPace [data-pace="fast"]').focus(); await a.keyboard.press('Enter'); await sleep(200);
  data.keys.push({ step: 'Enter on a pace option picks it', ok: (await a.locator('#vsPace [data-pace="fast"]').getAttribute('aria-pressed')) === 'true' });
  await focusAt(a, 'lobby: after picking a pace');
  await b.bringToFront(); await b.locator('#vsOrig [data-o="bj"]').focus(); await b.keyboard.press(' '); await sleep(200);
  data.keys.push({ step: 'Space on an origin picks it', ok: (await b.locator('#vsOrig [data-o="bj"]').getAttribute('aria-pressed')) === 'true' });
  await b.locator('#vsAiNm').focus(); await b.keyboard.type('Kbd-1'); await sleep(450);
  // ready, by keyboard on both
  await b.locator('#vsReady').focus(); await b.keyboard.press('Enter');
  await a.bringToFront(); await a.locator('#vsReady').focus(); await a.keyboard.press(' ');
  /* ---- countdown (3 s): no time for a Tab walk on both, so A walks and B is only recorded ---- */
  await a.locator('#vsOv').waitFor({ state: 'visible', timeout: 5000 });
  const cdA = await focusAt(a, 'countdown notice opened');
  await settle(a); const scA = await a.evaluate(collect, { name: 'countdown', root: '#vsOv' }); scA.who = 'A'; scA.name = 'countdown'; scA.tab = [await act(a)];
  await a.keyboard.press('Tab'); scA.tab.push(await act(a)); await a.keyboard.press('Tab'); scA.tab.push(await act(a));
  if (!reduced) { try { await a.screenshot({ path: path.join(SHOTS, run + '-countdown.png'), timeout: 3000 }); } catch (e) {} }
  data.screens.push(scA);
  await settle(b); const scB = await b.evaluate(collect, { name: 'countdown', root: '#vsOv' }); scB.who = 'B'; scB.name = 'countdown'; scB.tab = []; data.screens.push(scB);
  data.keys.push({ step: 'Enter / Space pressed Ready on both pages and the countdown began', ok: true });
  await Promise.all([waitForPlay(a, { clear: true }), waitForPlay(b, { clear: true })]);
  const lab = a, ai = b;
  await focusAt(lab, 'game started (lab): countdown notice closed');
  await focusAt(ai, 'game started (AI): countdown notice closed');
  // a first-match tip may sit on the map
  for (const p of [lab, ai]) if (await p.locator('#vsTip').isVisible().catch(() => false)) await snap(p, 'first-match tip (' + (p === ai ? 'AI' : 'lab') + ')', '#vsTip', { tab: false });

  /* ---- the two game screens ---- */
  await snap(ai, 'game screen (AI)', 'body', { max: 45 });
  await snap(lab, 'game screen (lab)', 'body', { max: 45 });
  await snap(ai, 'hud (AI)', '#vsHud', { tab: false });
  await esc(ai, 'game screen (AI), nothing open', 'nothing');
  // the list of lines
  await ai.bringToFront(); await ai.locator('#vsSay').focus(); await ai.keyboard.press('Enter'); await sleep(200);
  data.keys.push({ step: 'Enter on "Say" opens the list and moves focus into it', ok: await ai.evaluate(() => !document.querySelector('#vsMenu').hidden && !!document.activeElement.closest('#vsMenu')) });
  await snap(ai, 'list of lines (Say)', '#vsMenu', { max: 12 });
  data.arrows = await (async () => { await ai.locator('#vsMenu button').first().focus(); await ai.keyboard.press('ArrowDown'); return ai.evaluate(() => document.activeElement.matches('#vsMenu button') && document.activeElement !== document.querySelector('#vsMenu button')); })();
  await esc(ai, 'list of lines (Say)', 'closes the list, focus back on Say');
  await focusAt(ai, 'list of lines closed with Escape');
  await ai.locator('#vsSay').focus(); await ai.keyboard.press(' '); await sleep(150); await ai.locator('#vsMenu [data-e="0"]').focus(); await ai.keyboard.press('Enter'); await sleep(300);
  data.keys.push({ step: 'Space opens the list, Enter on a line says it (the other page shows it)', ok: /Bea|Kbd|:/.test(await lab.locator('#vsBub').innerText().catch(() => '')) && await lab.locator('#vsBub').isVisible() });
  await focusAt(ai, 'a line was said: the list closed');
  /* ---- pause: mine on the AI page, theirs on the lab page ---- */
  await ai.bringToFront(); await ai.locator('#vsPause').focus(); await ai.keyboard.press(' ');
  await ai.locator('#vsOv').waitFor({ state: 'visible', timeout: 5000 }); await lab.locator('#vsOv').waitFor({ state: 'visible', timeout: 5000 });
  data.keys.push({ step: 'Space on Pause pauses the game', ok: true });
  await focusAt(ai, 'paused notice opened (my pause)'); await focusAt(lab, 'paused notice opened (their pause, no button on it)');
  await snap(ai, 'paused (my pause)', '#vsOv', { max: 6 });
  await snap(lab, 'paused (their pause)', '#vsOv', { max: 6 });
  await esc(ai, 'paused notice (my pause)', 'nothing, or Resume'); await esc(lab, 'paused notice (their pause)', 'nothing');
  await chatter(lab, 'paused (their pause)', 4000);
  // keys do not reach the game under the notice
  await lab.bringToFront(); await lab.keyboard.press('u'); await sleep(150);
  data.keys.push({ step: 'U does not open the drawer under a notice', ok: !(await lab.locator('#dr').isVisible()) });
  await ai.bringToFront(); if (!(await ai.evaluate(() => document.activeElement.matches('#vsOvB [data-a="resume"]')))) await ai.locator('#vsOvB [data-a="resume"]').focus();
  await ai.keyboard.press('Enter');
  await expect(ai.locator('#vsOv')).toBeHidden({ timeout: 5000 }); await expect(lab.locator('#vsOv')).toBeHidden({ timeout: 5000 });
  data.keys.push({ step: 'Enter on "Resume now" resumes', ok: true });
  await focusAt(ai, 'paused notice closed (AI, had pressed Pause)'); await focusAt(lab, 'paused notice closed (lab)');

  /* ---- AI sheets and drawer (aiview.css) ---- */
  await ai.bringToFront(); await ai.locator('#wBtn').focus(); await ai.keyboard.press('Enter'); await ai.locator('#vsheet').waitFor({ state: 'visible', timeout: 5000 });
  await focusAt(ai, 'world report opened (AI)');
  await snap(ai, 'world report (AI)', '#modc', { max: 30 });
  await esc(ai, 'world report (AI)', 'closes the sheet');
  await focusAt(ai, 'world report closed with Escape (AI)');
  await ai.keyboard.press('u'); await ai.locator('#dr').waitFor({ state: 'visible', timeout: 5000 });
  await focusAt(ai, 'upgrades drawer opened (AI)');
  await snap(ai, 'upgrades drawer (AI)', '#dr', { max: 40 });
  await esc(ai, 'upgrades drawer (AI)', 'closes the drawer');
  await focusAt(ai, 'upgrades drawer closed with Escape (AI)');
  // a region box with its two buttons
  const pt = await ai.evaluate(() => { const H = window.HTCore, k = H.RI[H.ORIG[H.G.origin].home] != null ? H.RI[H.ORIG[H.G.origin].home] : 0, d = H.RD[k][Math.floor(H.RD[k].length / 2)], r = document.querySelector('#cv').getBoundingClientRect(); return { x: r.left + (d.c + .5) * H.cell, y: r.top + (d.r + .5) * H.cell }; });
  await ai.evaluate(q => document.querySelector('#cv').dispatchEvent(new PointerEvent('pointerdown', { clientX: q.x, clientY: q.y, bubbles: true, pointerId: 1 })), pt); await sleep(250);
  await snap(ai, 'region box (AI)', '#info', { tab: false });
  data.keys.push({ step: 'a region can be picked without a pointer (AI): world report -> region row -> focus lands on its first action', ok: await (async () => { for (let i = 0; i < 4; i++) { const r = await pick(); if (r !== 'notice') return r; await lab.bringToFront(); await labDecide(lab, 0).catch(() => null); await ai.bringToFront(); await ai.locator('#vsOv').waitFor({ state: 'hidden', timeout: 40000 }); } return false; async function pick() { try { await ai.locator('#wBtn').focus(); await ai.keyboard.press('Enter'); await ai.locator('#vsheet [data-r]').first().waitFor({ state: 'visible' }); await ai.locator('#vsheet [data-r]').first().focus(); await ai.keyboard.press('Enter'); await sleep(250); } catch (e) { if (!(await ai.locator('#vsOv').isVisible())) throw e; } return ai.evaluate(() => { const o = document.querySelector('#vsOv'); return o && !o.hidden ? 'notice' : !!document.activeElement.closest('#info'); }); } })() });   // a decision of the lab may come up in between: its notice takes the focus, rightly
  await focusAt(ai, 'region picked from the world report (AI)');

  /* ---- a decision: the lab's sheet with its count, "The lab is deciding" on the AI page ---- */
  await speedUp(lab, { days: 500, decide: false, gap: 30 });
  if (await lab.evaluate(() => !!window.HTDefend.sim.pending())) {
    await lab.locator(SEL.labChoicesOk.css).first().waitFor({ state: 'visible', timeout: 8000 }); await ai.locator('#vsOv').waitFor({ state: 'visible', timeout: 5000 });
    await focusAt(lab, 'decision sheet opened (lab)'); await focusAt(ai, '"The lab is deciding" notice opened (AI)');
    await snap(ai, 'the lab is deciding (AI)', '#vsOv', { max: 5 });
    await chatter(ai, 'the lab is deciding (AI)', 3500); await chatter(lab, 'decision sheet (lab)', 3500);
    await snap(lab, 'decision sheet (lab)', '#modc', { max: 12 });
    await esc(lab, 'decision sheet (lab)', 'nothing (a decision has to be made)'); await esc(ai, '"The lab is deciding" notice', 'nothing');
    await lab.bringToFront(); await lab.locator(SEL.labChoicesOk.css).first().focus(); await lab.keyboard.press('Enter');
    await expect(ai.locator('#vsOv')).toBeHidden({ timeout: 8000 });
    data.keys.push({ step: 'Enter on a choice answers the decision', ok: !(await lab.evaluate(() => !!window.HTDefend.sim.pending())) });
    await focusAt(lab, 'decision sheet closed (lab)'); await focusAt(ai, '"The lab is deciding" notice closed (AI)');
  } else data.keys.push({ step: 'a decision came up within 500 days', ok: false });

  /* ---- link lost: the AI page goes silent ---- */
  await ai.evaluate(() => { window.__mute.on = true; });
  await lab.locator('#vsOv').waitFor({ state: 'visible', timeout: 12000 });
  await expect(lab.locator('#vsOvT')).toHaveText('Link lost');
  await focusAt(lab, '"Link lost" notice opened (lab)');
  await snap(lab, 'link lost (lab)', '#vsOv', { max: 6 });
  await esc(lab, '"Link lost" notice', 'nothing');
  await chatter(lab, 'link lost (lab)', 3500);
  if (await ai.locator('#vsOv').isVisible()) { await focusAt(ai, '"Link lost" notice opened (AI)'); await snap(ai, 'link lost (AI)', '#vsOv', { max: 6 }); }
  // "Leave the match" asks twice; pressed once here, by keyboard
  await lab.bringToFront(); await lab.locator('#vsOvB [data-a="leave"]').focus(); await lab.keyboard.press('Enter'); await sleep(150);
  data.keys.push({ step: 'Enter on "Leave the match" arms it ("Tap again to leave")', ok: /again/i.test(await lab.locator('#vsOvB [data-a="leave"]').innerText()), detail: await lab.locator('#vsOvB [data-a="leave"]').innerText() });
  await ai.evaluate(() => { window.__mute.on = false; });
  await expect(lab.locator('#vsOv')).toBeHidden({ timeout: 25000 }); await expect(ai.locator('#vsOv')).toBeHidden({ timeout: 25000 });
  await focusAt(lab, '"Link lost" notice closed (lab)'); await focusAt(ai, '"Link lost" notice closed (AI)');

  /* ---- the end screen, rematch by keyboard, back in the lobby, the other player leaves ---- */
  await speedUp(lab, { untilOver: true, maxDays: 4000 });
  await Promise.all([waitForEnd(lab), waitForEnd(ai)]);
  await focusAt(lab, 'end screen opened (lab)'); await focusAt(ai, 'end screen opened (AI)');
  await snap(lab, 'end screen (lab)', '#modc'); await snap(ai, 'end screen (AI)', '#modc');
  await esc(lab, 'end screen', 'nothing (Leave to the menu is a button)');
  await lab.bringToFront(); await lab.locator('#vsRe').focus(); await lab.keyboard.press(' '); await sleep(200);
  data.keys.push({ step: 'Space on Rematch asks for one', ok: (await lab.locator('#vsRe').getAttribute('aria-pressed')) === 'true' });
  await focusAt(lab, 'end screen: after pressing Rematch');
  await ai.bringToFront(); await ai.locator('#vsRe').focus(); await ai.keyboard.press('Enter');
  await lab.locator('#vsCodeBig').waitFor({ state: 'visible', timeout: 8000 }); await ai.locator('#vsCodeBig').waitFor({ state: 'visible', timeout: 8000 });
  data.keys.push({ step: 'Enter on Rematch on the other page takes both back to the lobby', ok: true });
  await focusAt(lab, 'lobby again after a rematch (was the lab)'); await focusAt(ai, 'lobby again after a rematch (was the AI)');
  await snap(lab, 'lobby (after a rematch)', '#modc', { tab: false });

  /* ---- second game: the AI player leaves, the lab sees "is gone" with two buttons ---- */
  const lab2 = ai, ai2 = lab;                                                // the sides have swapped
  await ai2.locator('#vsReady').focus().catch(() => {}); await ready(ai2); await ready(lab2);
  await Promise.all([waitForPlay(lab2, { clear: true }), waitForPlay(ai2, { clear: true })]);
  await ai2.bringToFront(); await ai2.locator('#vsQuit').focus(); await ai2.keyboard.press('Enter'); await sleep(150);
  const armed = await ai2.locator('#vsQuit').innerText(); await ai2.keyboard.press('Enter');
  data.keys.push({ step: 'Enter twice on Leave leaves the match', ok: /again/i.test(armed) && await ai2.locator('#go, #dgo').first().waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false), detail: armed });
  await focusAt(ai2, 'left the match: start menu');
  await lab2.locator('#vsOvB [data-a="bot"]').waitFor({ state: 'visible', timeout: 15000 });
  await focusAt(lab2, '"is gone" notice opened (lab)');
  await snap(lab2, 'other player is gone (lab)', '#vsOv', { max: 6 });
  await esc(lab2, '"is gone" notice', 'nothing');
  await lab2.bringToFront(); await lab2.locator('#vsOvB [data-a="end"]').focus(); await lab2.keyboard.press(' ');
  data.keys.push({ step: 'Space on "End the match" ends it', ok: await lab2.locator('#go, #dgo').first().waitFor({ state: 'visible', timeout: 8000 }).then(() => true, () => false) });
  await focusAt(lab2, 'match ended from the "is gone" notice: start menu');

  /* ---- "Room closed": the other player leaves the lobby ---- */
  await openVersus(lab2); await lab2.locator('#vsCreate').click(); const code2 = await lab2.locator('#vsCodeBig').waitFor({ state: 'visible', timeout: 10000 }).then(() => lab2.locator('#vsCodeBig').innerText());
  await joinRoom(ai2, code2, { name: 'Ada' });
  await lab2.locator('#vsLeave').focus(); await lab2.bringToFront(); await lab2.keyboard.press('Enter');
  await expect(ai2.locator('#modc h2')).toHaveText('Room closed', { timeout: 10000 });
  await focusAt(ai2, '"Room closed" card opened');
  await snap(ai2, 'room closed card', '#modc');
  await esc(ai2, '"Room closed" card', 'Back to the menu');

  fs.writeFileSync(file(run), JSON.stringify(data, null, 1));
  s.assertClean();
  return data;
}

test('C0 chromium local: walk every versus screen by keyboard and record it', async ({ rig }) => { test.setTimeout(420000); const d = await walk(rig, 'normal', false); console.log('  screens recorded: ' + d.screens.map(s => s.name + '/' + s.who).join(', ')); });
test('C0r chromium local: the same walk with prefers-reduced-motion: reduce', async ({ rig }) => { test.setTimeout(420000); await walk(rig, 'reduced', true); });

/* ------------------------------------------------------------------ the rules */
const fmt = list => list.length ? '\n  ' + list.join('\n  ') : '';
const MODAL = n => !/game screen|hud|region box|tip/.test(n);

test('C1 keyboard: every step of a match can be done with Tab, Enter and Space', async () => {
  const d = load('normal'), bad = d.keys.filter(k => !k.ok).map(k => k.step + (k.detail ? ' (' + k.detail + ')' : ''));
  console.log('  keyboard steps: ' + d.keys.length + ', failed: ' + bad.length + fmt(bad));
  expect(bad, 'keyboard steps that did not work').toEqual([]);
});

test('C2 tab order follows the visual order, and stays inside cards, notices and the drawer', async () => {
  // Was H-5, fixed in versus/lobby.js on 16 Dec. Only versus elements count here: inside the upgrades drawer, which is single-player's own layout, a step between two controls that are not versus ones is left out.
  const d = load('normal'), order = [], trap = [], posIdx = [];
  for (const sc of d.screens) { const t = (sc.tab || []).slice(1).filter(x => x.d !== 'BODY').map(x => Object.assign({}, x, { x: x.x + (x.sx || 0), y: x.y + (x.sy || 0) }));
    const raw = (sc.tab || []).slice(1), wraps = new Set(raw.map((x, i) => x.d === 'BODY' ? raw.slice(0, i).filter(y => y.d !== 'BODY').length : -1));   // past the end of the page (body) the walk starts again at the top
    const spot = {}; let moved = false; for (const x of t) if (/\[data-r=/.test(x.d)) { if (spot[x.d] !== undefined && Math.abs(spot[x.d] - x.y) > 4) moved = true; spot[x.d] = x.y; }   // the region list sorts itself again while the game runs: places noted before and after that cannot be compared
    for (let i = 1; i < t.length; i++) { const p = t[i - 1], q = t[i]; if (wraps.has(i) || (sc.root === '#vsMenu' && p.inMenu && !q.inMenu) /* out of the popup list, on to the button after the one that opened it */ || (moved && /\[data-r=/.test(p.d) && /\[data-r=/.test(q.d))) continue; const en = sc.controls.filter(c => !c.disabled && c.tabindex !== '-1'); if (en.length && en[0].d === q.d && en[en.length - 1].d === p.d) continue;   /* from the last control round to the first */ const sameRow = Math.abs((p.y + p.h / 2) - (q.y + q.h / 2)) < Math.max(p.h, q.h) * .6;
      if (/drawer/.test(sc.name) && !/vs|#v[A-Z]/.test(p.d + ' ' + q.d)) continue;
      if (sameRow ? q.x < p.x - 4 : q.y + q.h / 2 < p.y + p.h / 2 - 4) order.push(sc.name + '/' + sc.who + ': ' + p.d + ' (' + p.x + ',' + p.y + ') -> ' + q.d + ' (' + q.x + ',' + q.y + ')'); }
    if (MODAL(sc.name) && !/list of lines/.test(sc.name) /* a plain popup list, not a dialog: Tab may leave it */ && sc.tab && sc.tab.length > 1) { const out = sc.tab.slice(1).filter(x => x.d === 'BODY' || (sc.root === '#modc' && !x.inModal) || (sc.root === '#vsOv' && !x.inOv) || (sc.root === '#dr' && !x.inDr) || (sc.root === '#vsMenu' && !x.inMenu)); if (out.length) trap.push(sc.name + '/' + sc.who + ': focus got to ' + [...new Set(out.map(x => x.d))].join(', ')); }
    for (const c of sc.controls) if (c.tabindex && +c.tabindex > 0) posIdx.push(sc.name + ': ' + c.d + ' tabindex=' + c.tabindex); }
  console.log('  order breaks: ' + order.length + fmt(order) + '\n  focus leaving its card/notice: ' + trap.length + fmt(trap));
  expect(posIdx, 'positive tabindex').toEqual([]);
  expect(trap, 'Tab left the open card, notice, list or drawer').toEqual([]);
  expect(order, 'Tab went up or left against the visual order').toEqual([]);
});

test('C3 every control has an accessible name', async () => {
  const d = load('normal'), bad = [], weak = [];
  for (const sc of d.screens) { for (const c of sc.controls) { if (c.tag === 'DIV' && c.tabindex === '-1') continue; if (!c.name) bad.push(sc.name + '/' + sc.who + ': ' + c.d); else if (/^placeholder-only:|^title:/.test(c.name) || /^(II|×|x|\?|\.\.\.)$/i.test(c.name)) weak.push(sc.name + ': ' + c.d + ' = "' + c.name + '"'); }
    const un = (sc.aria || '').split('\n').filter(l => /^\s*- (button|link|textbox|checkbox|combobox|slider|switch)\s*(\[[^\]]*\])?\s*:?\s*$/.test(l)); for (const l of un) bad.push(sc.name + '/' + sc.who + ' (accessibility tree): ' + l.trim()); }
  console.log('  unnamed: ' + bad.length + fmt([...new Set(bad)]) + '\n  weak names: ' + fmt([...new Set(weak)]));
  expect([...new Set(bad)], 'controls without an accessible name').toEqual([]);
});

test('C4 every control shows a focus ring when reached with Tab', async () => {
  const d = load('normal'), bad = [], seen = {}; let n = 0;
  for (const sc of d.screens) for (const x of (sc.tab || []).slice(1)) { if (x.d === 'BODY' || x.ti === '-1') continue; /* a notice with no button holds focus itself; it is not a control */ n++; const k = sc.name + ': ' + x.d; const c = sc.controls.find(c => c.d === x.d && c.x === x.x && c.y === x.y);
    const ring = x.outlineW >= 2 || (c && c.rest && (x.shadow !== c.rest.shadow || x.border !== c.rest.border));
    if (!ring && !seen[k]) { seen[k] = 1; bad.push(k + ' (outline ' + x.outline + ', :focus-visible ' + x.fv + ')' + (x.shot ? ' shot ' + x.shot : '')); } }
  console.log('  focused controls checked: ' + n + ', without a visible ring: ' + bad.length + fmt(bad) + '\n  screenshots: ' + fs.readdirSync(SHOTS).filter(f => /^normal-/.test(f)).length + ' in out/hostile/focus/');
  expect(bad, 'controls with no visible focus indication').toEqual([]);
});

test('C5 focus is never left on the body when a card or notice opens or closes', async () => {
  const d = load('normal'), lost = d.focus.filter(f => f.active === 'BODY').map(f => f.when + ' (' + f.who + ')');
  const wrong = d.focus.filter(f => /notice opened/.test(f.when) && !f.inOv).map(f => f.when + ' (' + f.who + '): focus on ' + f.active)
    .concat(d.focus.filter(f => /(card|screen|sheet|report) opened|lobby opened|lobby again/.test(f.when) && !f.inModal).map(f => f.when + ' (' + f.who + '): focus on ' + f.active));
  console.log('  focus checks: ' + d.focus.length + fmt(d.focus.map(f => (f.active === 'BODY' ? 'LOST  ' : 'ok    ') + f.when + ' (' + f.who + ') -> ' + f.active)));
  expect(wrong, 'a card or notice opened and focus was not moved into it').toEqual([]);
  expect(lost, 'focus fell back to the body').toEqual([]);
});

test('C6 Escape behaves the same way everywhere', async () => {
  const d = load('normal');
  console.log('  Escape:' + fmt(d.escape.map(e => e.screen + ': ' + e.did + ' (focus then on ' + e.focusAfter + ')')));
  // the rule the game itself follows elsewhere: Escape takes the way back where a card has one, and never ends a match or answers for the player
  const byScreen = Object.fromEntries(d.escape.map(e => [e.screen, e]));
  const bad = [];
  for (const k of ['entry', 'message card (room not found)', '"Room closed" card']) if (byScreen[k] && byScreen[k].did === 'nothing') bad.push(k + ': Escape does nothing though the card has a Back button');
  for (const k of ['paused notice (their pause)', '"Link lost" notice', '"is gone" notice', '"The lab is deciding" notice', 'decision sheet (lab)', 'end screen', 'lobby']) if (byScreen[k] && byScreen[k].did !== 'nothing') bad.push(k + ': Escape did "' + byScreen[k].did + '"');
  for (const k of ['list of lines (Say)', 'world report (AI)', 'upgrades drawer (AI)']) if (byScreen[k] && byScreen[k].did === 'nothing') bad.push(k + ': Escape does not close it');
  for (const e of d.escape) if (e.focusAfter === 'BODY') bad.push(e.screen + ': focus is on the body after Escape');
  expect(bad).toEqual([]);
});

test('C7 cards and notices announce themselves; counts do not flood the screen reader', async () => {
  const d = load('normal'), bad = [], info = [];
  for (const sc of d.screens) { if (!MODAL(sc.name) || /list of lines|drawer/.test(sc.name)) continue;
    if (!sc.dialog) { bad.push(sc.name + '/' + sc.who + ': no role=dialog'); continue; }
    if (sc.dialog.modal !== 'true') bad.push(sc.name + ': dialog without aria-modal'); if (!sc.dialog.label) bad.push(sc.name + '/' + sc.who + ': dialog has no accessible name (aria-labelledby "' + sc.dialog.labelledby + '")');
    info.push(sc.name + '/' + sc.who + ': ' + sc.dialog.role + ' "' + sc.dialog.label.slice(0, 40) + '", live regions inside: ' + sc.live.filter(l => l.inRoot).map(l => l.d + '[' + (l.role || l.live) + '] "' + l.text.slice(0, 30) + '"').join('; ')); }
  const menu = d.screens.find(s => /list of lines/.test(s.name)); if (menu) { const sayBtn = d.screens.find(s => s.name === 'hud (AI)').controls.find(c => c.d === 'button#vsSay'); info.push('Say button: aria-expanded=' + (sayBtn && sayBtn.expanded) + '; list role: ' + JSON.stringify(menu.aria.split('\n')[0])); }
  // errors and alerts
  const err = d.screens.find(s => s.name === 'entry with error'); if (err && !err.live.some(l => l.role === 'alert' && /5 letters/.test(l.text))) bad.push('entry: the bad-code error is not in a role=alert');
  for (const nm of ['message card', 'room closed card']) { const sc = d.screens.find(s => s.name === nm); if (sc && !sc.live.some(l => l.inRoot && l.role === 'alert')) bad.push(nm + ': the message is not in a role=alert'); }
  // counts: the big number is hidden from the screen reader; is the time left said anywhere?
  for (const sc of d.screens.filter(s => s.root === '#vsOv')) { const n = sc.ariaHiddenText.find(x => /vsOvN/.test(x.d)); const said = sc.live.filter(l => l.inRoot && !l.hidden).map(l => l.text).join(' ') + ' ' + (sc.aria || '');
    info.push(sc.name + '/' + sc.who + ': count ' + (n ? 'aria-hidden ("' + n.text + '")' : 'not shown') + '; time left in words: ' + (/\d+\s*(s|sec|seconds)\b|seconds/i.test(said.replace(/60 s/, '')) ? 'yes' : 'no')); }
  const chat = []; for (const c of d.liveChatter) for (const k of Object.keys(c.changes)) { const per = c.changes[k] / (c.ms / 1000); chat.push(c.screen + '/' + c.who + ': ' + k + ' changed ' + c.changes[k] + ' times in ' + (c.ms / 1000) + ' s'); if (per > .5) bad.push('live region ' + k + ' on "' + c.screen + '" changes ' + per.toFixed(1) + ' times a second'); }
  console.log('  dialogs:' + fmt(info) + '\n  live-region changes while a count runs:' + fmt(chat.length ? chat : ['none']));
  expect(bad).toEqual([]);
});

test('C8 contrast of every versus text against its background is at least 4.5:1 (3:1 for large text)', async () => {
  const d = load('normal'), by = {}, unseen = new Set((d.css.color || []).flatMap(s => s.split(',').map(x => x.trim())));
  for (const sc of d.screens) for (const t of sc.text) { if (t.disabled || t.hidden) continue; for (const r of t.rules) for (const u of [...unseen]) if (u.replace(/::?(before|after|placeholder)$/, '') === r) unseen.delete(u);
    const need = t.large ? 3 : 4.5; if (t.ratio >= need) continue;
    const versus = t.rules.length || /vs|#v[A-Z]|vops|vmove|vlab|vsheet/.test(t.d + ' ' + t.in) || /^(#vsOv|#vsHud|#vsMenu|#vsTip)$/.test(sc.root) || (sc.root === '#modc' && !/start menu|decision sheet/.test(sc.name));
    if (!versus) continue;
    const k = t.d + ' in ' + t.in + ' | ' + t.color + ' on ' + t.bg + (t.grad ? ' (gradient, worst stop)' : '') + (t.canvas ? ' (over the map)' : '') + (t.opacity < 1 ? ' opacity ' + t.opacity : '');
    (by[k] = by[k] || { ratio: t.ratio, need, size: t.size, weight: t.weight, text: t.t, screens: new Set(), rules: t.rules }).screens.add(sc.name); by[k].ratio = Math.min(by[k].ratio, t.ratio); }
  const rows = Object.entries(by).sort((a, b) => a[1].ratio - b[1].ratio).map(([k, v]) => v.ratio.toFixed(2) + ':1 (needs ' + v.need + ') ' + k + ' | ' + v.size + 'px/' + v.weight + ' "' + v.text + '" | ' + [...v.screens].slice(0, 3).join(', ') + (v.rules.length ? ' | rule ' + v.rules.join(' , ') : ''));
  let total = 0; for (const sc of d.screens) total += sc.text.length;
  console.log('  texts measured: ' + total + ', under the limit: ' + rows.length + fmt(rows) + '\n  colour rules of versus.css / aiview.css never seen on screen in this walk: ' + fmt([...unseen]));
  fs.writeFileSync(path.join(OUT, 'a11y-contrast.json'), JSON.stringify({ under: rows, unseen: [...unseen] }, null, 1));
  expect(rows, 'texts under the contrast limit').toEqual([]);
});

test('C9 prefers-reduced-motion: no animation or transition runs on a versus element', async () => {
  const n = load('normal'), r = load('reduced');
  const pick = d => { const out = {}; for (const sc of d.screens) for (const m of sc.motion) { const versus = /vs|#v[A-Z]|vops|vsheet|vmeters|#vE\b/.test(m.d) || /^(#vsOv|#vsHud|#vsMenu|#vsTip)$/.test(sc.root); const k = m.d + ' | ' + (m.anim ? 'animation ' + m.anim : '') + (m.trans ? ' transition ' + m.trans : ''); (out[k] = out[k] || { versus, screens: new Set() }).screens.add(sc.name); } return out; };
  const N = pick(n), R = pick(r);
  const rv = Object.entries(R).filter(([k, v]) => v.versus).map(([k, v]) => k + ' | ' + [...v.screens].slice(0, 3).join(', ')), ro = Object.entries(R).filter(([k, v]) => !v.versus).map(([k, v]) => k + ' | ' + [...v.screens].slice(0, 2).join(', '));
  const backdrop = r.screens.filter(s => s.root === '#vsOv' && s.backdrop && s.backdrop !== 'none').length;
  console.log('  moving without the setting: ' + Object.keys(N).length + ' (versus: ' + Object.values(N).filter(v => v.versus).length + ')\n  still moving with reduce, versus elements: ' + rv.length + fmt(rv) + '\n  still moving with reduce, shared page elements seen on versus screens: ' + ro.length + fmt(ro.slice(0, 25)) +
    '\n  rules under @media (prefers-reduced-motion) in the two versus sheets:' + fmt(r.css.reduce) + '\n  rules with animation/transition in the two versus sheets:' + fmt(r.css.motion));
  fs.writeFileSync(path.join(OUT, 'a11y-motion.json'), JSON.stringify({ normal: Object.keys(N), reducedVersus: rv, reducedShared: ro, cssReduce: r.css.reduce, cssMotion: r.css.motion }, null, 1));
  expect(rv, 'versus elements that still animate or transition under prefers-reduced-motion').toEqual([]);
});
