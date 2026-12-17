'use strict';
/* Phones on Chromium's device emulation (Playwright 'Pixel 7' and 'Galaxy S9+', portrait and landscape, touch on).
 * Every action on a phone page is a touch tap (locator.tap / page.touchscreen.tap); a test fails if a phone page ever
 * saw a mouse pointerdown. Emulation is not a real phone: no on-screen keyboard, no browser bars, no real tab freezing.
 *
 * What it writes: tests/versus/e2e/out/phone/<test>/<screen>__<viewport>__<role>.png, and out/phone/<test>.json with the
 * layout audit of every screenshot (see auditFn) and the list of flow steps with pass/fail.
 *
 * Test-side shortcuts (nothing in the game is patched):
 *   - lib.speedUp() steps the lab's rules to make game days pass;
 *   - growAi()/armSwitch() buy through the lab page's own rules object (HTDefend.sim / sim.ai) to reach late-game screens;
 *   - HTCore.toast() is called to put a toast on screen for the layout check of the toast area.
 */
const fs = require('fs');
const path = require('path');
const { test, expect, OUT, SEL, state, speedUp, waitForPlay, waitForEnd, aiOwned, sleep, waitFn, icePath } = require('../lib');

/* PHONE_SET=2 runs the same tests at 360 x 640 and at the iPhone 14's size instead (still Chromium: a size check, not Safari). */
const SET2 = process.env.PHONE_SET === '2';
const DIR = path.join(OUT, 'phone', SET2 ? 'set2' : 'set1');
const VPS = {
  p7p: { width: 412, height: 839 },   // Pixel 7
  p7l: { width: 863, height: 360 },   // Pixel 7 landscape
  s9p: { width: 320, height: 658 },   // Galaxy S9+
  s9l: { width: 658, height: 320 },   // Galaxy S9+ landscape
  m36p: { width: 360, height: 640 },
  m36l: { width: 640, height: 360 },
  ip14p: { width: 390, height: 664 }, // iPhone 14, as Playwright's descriptor has it
  ip14l: { width: 750, height: 340 }
};
const [P1, L1, P2, L2] = SET2 ? ['ip14p', 'ip14l', 'm36p', 'm36l'] : ['p7p', 'p7l', 's9p', 's9l'];
const ALL = [P1, L1, P2, L2];
const DESK = { width: 1280, height: 800 };
const TIP = 'Tip: turn your phone sideways for a wider map.';

/* ------------------------------------------------------------------ the layout audit (runs in the page) */
function auditFn(o) {
  const vw = window.innerWidth, vh = window.innerHeight, P = [];
  const q = s => document.querySelector(s);
  const shown = el => { if (!el || !el.isConnected) return false; if (el.checkVisibility && !el.checkVisibility({ checkVisibilityCSS: true })) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const DA = ['data-u', 'data-t', 'data-op', 'data-a', 'data-c', 'data-r', 'data-e', 'data-m', 'data-k', 'data-s', 'data-pace', 'data-diff', 'data-o', 'data-sw', 'data-jump', 'data-d', 'data-go', 'data-yes', 'data-back', 'data-esc'];
  const desc = (el, generic) => { if (!el) return 'nothing'; let s = el.tagName.toLowerCase(); if (el.id) return s + '#' + el.id;
    const c = (el.getAttribute('class') || '').trim().split(/\s+/).filter(x => x && !/^(sel|can|own|lock|in|pop|flash|has|go|force|ok|wait|rng|danger)$/.test(x)).slice(0, 2).join('.'); if (c) s += '.' + c;
    for (const a of DA) if (el.hasAttribute(a)) { s += '[' + a + (generic || !el.getAttribute(a) ? '' : '=' + el.getAttribute(a)) + ']'; break; }
    const p = el.parentElement && el.parentElement.closest('[id]'); if (p) s = '#' + p.id + ' ' + s; return s; };
  const txt = el => (el.innerText || el.value || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  const add = (kind, el, msg, more) => P.push(Object.assign({ kind, el: desc(el), sig: desc(el, true), text: el ? txt(el) : '', msg: msg || '' }, more || {}));
  const R = el => el.getBoundingClientRect();
  const rnd = v => Math.round(v * 10) / 10;
  /* the part of an element that is not cut off by a clipping ancestor or the viewport */
  const clip = (el, noView) => { const r = R(el); let x0 = r.left, y0 = r.top, x1 = r.right, y1 = r.bottom;
    for (let e = el, p = el.parentElement; p; e = p, p = p.parentElement) { if (getComputedStyle(e).position === 'fixed') break; const cs = getComputedStyle(p);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') { const pr = R(p); if (cs.overflowX !== 'visible') { x0 = Math.max(x0, pr.left); x1 = Math.min(x1, pr.right); } if (cs.overflowY !== 'visible') { y0 = Math.max(y0, pr.top); y1 = Math.min(y1, pr.bottom); } } }
    if (!noView) { x0 = Math.max(x0, 0); y0 = Math.max(y0, 0); x1 = Math.min(x1, vw); y1 = Math.min(y1, vh); }
    return { x0, y0, x1, y1, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0), fw: r.width, fh: r.height }; };
  const clipsX = el => { for (let p = el.parentElement; p; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') return p; return null; };

  /* which layer is on top */
  const ov = q('#vsOv'), mod = q('#mod'), dr = q('#dr'), menu = q('#vsMenu'), app = q('#app') || document.body;
  let layer = 'page', roots = [app];
  if (shown(ov)) { layer = 'overlay'; roots = [ov]; } else if (shown(mod)) { layer = 'modal'; roots = [mod]; } else if (shown(dr)) { layer = 'drawer'; roots = [dr]; } else if (shown(menu)) { layer = 'page+menu'; roots = [app, menu]; }
  const all = roots.flatMap(r => [r, ...r.querySelectorAll('*')]).filter(shown);
  const inter = all.filter(e => e.matches('button,a[href],input,select,textarea,[role=tab]') && !e.closest('.ticker'));
  const live = inter.filter(e => !e.disabled && !e.closest('[inert]') && e.getAttribute('aria-hidden') !== 'true');

  /* (a) sideways overflow of the document, of a card, or of anything past the edge of the screen */
  const de = document.documentElement;
  if (de.scrollWidth > vw + 1 || document.body.scrollWidth > vw + 1) add('a.doc-overflow-x', de, 'document is ' + Math.max(de.scrollWidth, document.body.scrollWidth) + ' px wide in a ' + vw + ' px viewport');
  const off = new Set();
  for (const e of all) { if (e.closest('#scr,.ticker')) continue; const c = clip(e, true); if (c.w <= 0 || c.h <= 0) continue;
    if (c.x1 > vw + 1.5 || c.x0 < -1.5) { off.add(e); if (!off.has(e.parentElement)) add('a.off-screen-x', e, 'left ' + rnd(c.x0) + ', right ' + rnd(c.x1) + ' of ' + vw); } }
  for (const e of all) { if (e.matches('#scr,.ticker,.ticker *,svg,svg *,.nd,.nd *')) continue; const cs = getComputedStyle(e); if (cs.display === 'inline') continue;
    const dx = e.scrollWidth - e.clientWidth, sx = cs.overflowX;
    if (dx > 1 && e.clientWidth <= 12 && e.scrollWidth > 20 && (sx === 'hidden' || sx === 'clip') && (e.textContent || '').trim() && !e.children.length) add('c.squeezed-out', e, 'text needs ' + e.scrollWidth + ' px and its box is ' + e.clientWidth + ' px wide: nothing of it shows');
    if (dx > 1 && e.clientWidth > 12) {
      if (sx === 'auto' || sx === 'scroll') add('a.inner-scroll-x', e, 'content ' + e.scrollWidth + ' px in a ' + e.clientWidth + ' px box that scrolls sideways');
      else if (sx === 'hidden' || sx === 'clip') add(cs.textOverflow === 'ellipsis' ? 'c.ellipsis' : 'c.clipped-x', e, 'content ' + e.scrollWidth + ' px, box ' + e.clientWidth + ' px, cut off');
      else if (e.matches('button,a,label,.chip,b,span,small,h1,h2,h3,p,i,div.m') && !e.querySelector('input')) add('c.text-wider-than-box', e, 'content ' + e.scrollWidth + ' px, box ' + e.clientWidth + ' px');
    }
    if (e.matches('button,a.primary,a.ghost,.chip,label') && e.scrollHeight - e.clientHeight > 2 && e.clientHeight > 0 && !e.matches('#grid .u')) add('c.text-taller-than-box', e, 'content ' + e.scrollHeight + ' px high, box ' + e.clientHeight + ' px'); }

  /* (b) touch targets: size, and one on top of another */
  for (const e of inter) { const r = R(e); if (e.matches('input[readonly][hidden]')) continue; if (r.width < 39.5 || r.height < 39.5) add('b.small-target', e, rnd(r.width) + ' x ' + rnd(r.height) + ' px' + (e.disabled ? ' (disabled)' : '')); }
  const vr = live.map(e => ({ e, c: clip(e) })).filter(x => x.c.w > 1 && x.c.h > 1);
  for (let i = 0; i < vr.length; i++) for (let j = i + 1; j < vr.length; j++) { const a = vr[i], b = vr[j]; if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
    const w = Math.min(a.c.x1, b.c.x1) - Math.max(a.c.x0, b.c.x0), h = Math.min(a.c.y1, b.c.y1) - Math.max(a.c.y0, b.c.y0);
    if (w > 2 && h > 2) add('b.overlap', a.e, 'overlaps ' + desc(b.e) + ' by ' + rnd(w) + ' x ' + rnd(h) + ' px', { other: desc(b.e, true) }); }

  /* (d)+(f) can each control be reached: scroll only what a finger can scroll, then see what is on top of it */
  const saved = new Map();
  const scrollTo = el => { for (let p = el.parentElement; p; p = p.parentElement) { const cs = getComputedStyle(p), sy = /auto|scroll/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 1, sx = /auto|scroll/.test(cs.overflowX) && p.scrollWidth > p.clientWidth + 1;
      if (!sy && !sx) continue; if (!saved.has(p)) saved.set(p, [p.scrollLeft, p.scrollTop]); const r = R(el), pr = R(p);
      if (sy) p.scrollTop += (r.top + r.height / 2) - (pr.top + p.clientHeight / 2); if (sx) p.scrollLeft += (r.left + r.width / 2) - (pr.left + p.clientWidth / 2); } };
  const hit = (el, x, y) => { if (x < 0 || y < 0 || x >= vw || y >= vh) return { out: true }; const t = document.elementFromPoint(x, y); return { ok: !!t && (el === t || el.contains(t) || (t.tagName === 'LABEL' && t.contains(el))), t }; };
  for (const e of live) { scrollTo(e); const r = R(e), cx = r.left + r.width / 2, cy = r.top + r.height / 2, c = hit(e, cx, cy);
    if (c.out) add('f.unreachable', e, 'centre at ' + rnd(cx) + ',' + rnd(cy) + ' is outside the ' + vw + ' x ' + vh + ' viewport and nothing scrolls it in');
    else if (!c.ok) add('d.covered', e, 'covered by ' + desc(c.t), { other: desc(c.t, true) });
    else { const pts = [[.2, .25], [.8, .25], [.2, .75], [.8, .75]].map(p => hit(e, r.left + r.width * p[0], r.top + r.height * p[1])), bad = pts.filter(p => p.out || !p.ok);
      if (bad.length) { const b = bad.find(p => !p.out); add('d.partly-covered', e, bad.length + ' of 4 corners ' + (b ? 'covered by ' + desc(b.t) : 'outside the viewport'), { other: b ? desc(b.t, true) : 'viewport' }); } } }
  for (const [p, s] of saved) { p.scrollLeft = s[0]; p.scrollTop = s[1]; }
  /* a card that is taller than the screen and cannot scroll */
  for (const e of [q('#modc'), q('.vs-ovc'), q('#vsMenu'), q('#det'), q('#grid'), q('#info')]) { if (!shown(e) || !roots.some(r => r === e || r.contains(e))) continue; const r = R(e), c = clip(e);
    if (c.h < r.height - 2 || c.w < r.width - 2) { let can = false; for (let p = e.parentElement; p; p = p.parentElement) { const cs = getComputedStyle(p); if (/auto|scroll/.test(cs.overflowY) && p.scrollHeight > p.clientHeight + 1) can = true; }
      if (!can) add('f.card-cut-off', e, 'box ' + rnd(r.width) + ' x ' + rnd(r.height) + ' px, only ' + rnd(c.w) + ' x ' + rnd(c.h) + ' px of it is on screen and no parent scrolls'); } }

  /* (d) things that take no taps but can sit on top of controls: toasts, the emote bubble, the region box */
  const pe = [...document.querySelectorAll('#toast > div'), q('#vsBub'), q('#vsTip')].filter(shown);
  const tgt = [q('#vsHud'), q('#info'), q('#vsMenu'), ...(layer.indexOf('page') === 0 ? live : [])].filter(shown);
  for (const a of pe) { const ca = clip(a); if (ca.w < ca.fw - 2 || ca.h < ca.fh - 2) add('d.cut-off', a, 'only ' + rnd(ca.w) + ' x ' + rnd(ca.h) + ' of ' + rnd(ca.fw) + ' x ' + rnd(ca.fh) + ' px is visible');
    for (const b of tgt) { if (a === b || a.contains(b) || b.contains(a)) continue; const cb = clip(b), w = Math.min(ca.x1, cb.x1) - Math.max(ca.x0, cb.x0), h = Math.min(ca.y1, cb.y1) - Math.max(ca.y0, cb.y0);
      if (w > 2 && h > 2) add('d.painted-over', b, desc(a) + ' "' + txt(a) + '" lies over it by ' + rnd(w) + ' x ' + rnd(h) + ' px', { other: desc(a, true) }); } }
  { const hud = q('#vsHud'), info = q('#info'); if (shown(hud) && shown(info) && layer.indexOf('page') === 0) { const a = clip(hud), b = clip(info), w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0); if (w > 2 && h > 2) add('d.painted-over', hud, 'the region box lies over it by ' + rnd(w) + ' x ' + rnd(h) + ' px', { other: 'div#info' }); }
    for (const e of [hud, info, q('#vsTip')]) if (shown(e) && layer.indexOf('page') === 0) { const c = clip(e); if (c.w < c.fw - 2 || c.h < c.fh - 2) add('d.cut-off', e, 'only ' + rnd(c.w) + ' x ' + rnd(c.h) + ' of ' + rnd(c.fw) + ' x ' + rnd(c.fh) + ' px is visible'); } }

  if (layer.indexOf('page') === 0) for (const box of [q('.top'), q('.who'), q('.foot'), q('#vsHud'), q('.ticker')]) { if (!shown(box)) continue; const kids = [...box.children].filter(shown).filter(k => !k.matches('.who,#tkm,#vsBub'));
    for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) { const a = clip(kids[i]), b = clip(kids[j]), w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      if (w > 2 && h > 2) add('c.items-collide', kids[i], 'runs into ' + desc(kids[j]) + ' "' + txt(kids[j]) + '" by ' + rnd(w) + ' x ' + rnd(h) + ' px', { other: desc(kids[j], true) }); } }
  /* (e) inputs under 16 px */
  for (const e of inter) if (e.matches('input,textarea,select')) { const f = parseFloat(getComputedStyle(e).fontSize); if (f < 16) add('e.input-font', e, 'font-size ' + f + ' px'); }

  /* meters: label and number both readable */
  const meters = [];
  if (layer.indexOf('page') === 0) for (const m of document.querySelectorAll('#vmeters .m, #dmeters .m')) { if (!shown(m)) continue; const s = m.querySelector('div > span'), b = m.querySelector('b'); if (!s || !b) continue;
    const rs = R(s), rb = R(b), rm = R(m), fs = parseFloat(getComputedStyle(s).fontSize);
    meters.push(m.id + ':' + txt(s) + '=' + b.textContent);
    if (s.scrollWidth > s.clientWidth + 1) add('c.meter-label-cut', m, 'label "' + txt(s) + '" needs ' + s.scrollWidth + ' px, has ' + s.clientWidth);
    if (rb.right > rm.right + 1 || rb.left < rm.left - 1 || rb.bottom > rm.bottom + 1) add('c.meter-value-outside', m, 'value "' + b.textContent + '" sticks out of its tile by ' + rnd(Math.max(rb.right - rm.right, rm.left - rb.left, rb.bottom - rm.bottom)) + ' px');
    const w = Math.min(rs.right, rb.right) - Math.max(rs.left, rb.left), h = Math.min(rs.bottom, rb.bottom) - Math.max(rs.top, rb.top); if (w > 1 && h > 1) add('c.meter-overlap', m, 'label and value overlap by ' + rnd(w) + ' x ' + rnd(h) + ' px');
    if (fs < 11) add('c.meter-tiny-label', m, 'label font ' + fs + ' px'); }
  /* [hidden] that still shows */
  for (const e of document.querySelectorAll('[hidden]')) if (shown(e)) add('x.hidden-but-shown', e, 'has the hidden attribute and is on screen');
  return { vw, vh, layer, controls: live.length, meters, problems: P, title: (q('#vsOvT') && shown(q('#vsOvT')) ? q('#vsOvT').textContent : q('#modc h2') && shown(q('#modc h2')) ? q('#modc h2').textContent : '').trim() };
}

/* ------------------------------------------------------------------ recording */
class Rec {
  constructor(name) { this.name = name; this.dir = path.join(DIR, name); fs.mkdirSync(this.dir, { recursive: true }); this.audits = []; this.steps = []; this.notes = []; }
  note(t) { this.notes.push(t); console.log('    note: ' + t); }
  save() { fs.writeFileSync(path.join(DIR, this.name + '.json'), JSON.stringify({ test: this.name, steps: this.steps, notes: this.notes, audits: this.audits }, null, 1)); }
  /* one screenshot + audit of one page at its current size */
  async snap(page, screen, vp, role) {
    const file = path.join(this.dir, screen + '__' + vp + '__' + role + '.png');
    let a = null;
    try { await page.screenshot({ path: file, timeout: 8000 }); } catch (e) { this.note('screenshot failed: ' + screen + ' ' + vp + ' ' + role + ': ' + String(e).slice(0, 80)); }
    try { a = await page.evaluate(auditFn, {}); } catch (e) { this.note('audit failed: ' + screen + ' ' + vp + ' ' + role + ': ' + String(e).slice(0, 120)); }
    this.audits.push({ screen, vp, role, file: path.relative(OUT, file).replace(/\\/g, '/'), audit: a });
    return a;
  }
  /* a named flow step: recorded, and a failure does not stop the steps after it */
  async step(name, fn) {
    const t = Date.now();
    const quiet = /decision|pause|background|end screen|rematch|second game|leave|left|end,|end over/i.test(name);
    CUR = this.M && this.M.ai && this.M.lab ? Object.assign({}, this.M, { noCalm: quiet }) : null;
    try { if (CUR && !quiet) await calm(this.M).catch(() => {}); await fn(); this.steps.push({ name, ok: true, ms: Date.now() - t }); console.log('    ok   ' + name); return true; }
    catch (e) { if (this.M && this.M.ai) for (const w of ['ai', 'lab']) { const p = this.M[w]; const x = await state(p).catch(() => null); this.note('at the failure, ' + w + ' page: ' + JSON.stringify(x && { phase: x.phase, overlay: x.overlay, end: x.end, modal: x.modalTitle, day: x.day, toast: await p.evaluate(() => document.querySelector('#toast').innerText).catch(() => '') })); await p.screenshot({ path: path.join(this.dir, 'FAIL-' + this.steps.length + '-' + w + '.png'), timeout: 5000 }).catch(() => {}); }
      const msg = String(e && e.message || e).replace(/\x1b\[[0-9;]*m/g, '').split('\n').slice(0, 14).join(' | ').slice(0, 1500); this.steps.push({ name, ok: false, ms: Date.now() - t, error: msg }); console.log('    FAIL ' + name + ': ' + msg); return false; }
    finally { this.save(); }
  }
  failed() { return this.steps.filter(s => !s.ok).map(s => s.name + ': ' + s.error); }
}

/* ------------------------------------------------------------------ touch helpers */
const TOUCH = new WeakMap();   // page -> true for a phone page
const isPhone = p => TOUCH.get(p) === true;
/* CUR: the running match. A decision can open on the lab at any moment and bars every tap on the screen behind it (on both pages: the AI waits);
 * a tap that fails for that reason is made once more after the decision is answered. */
let CUR = null, calming = false;
async function tap(page, sel, o) { await page.bringToFront().catch(() => {}); const l = typeof sel === 'string' ? page.locator(sel).first() : sel;
  const go = t => isPhone(page) ? l.tap(Object.assign({ timeout: t }, o)) : l.click(Object.assign({ timeout: t }, o));
  if (!CUR || calming || CUR.noCalm) return go(8000);
  try { await go(5000); } catch (e) { calming = true; let had = false; try { had = await clearDecision(CUR.lab).catch(() => false); await calm(CUR).catch(() => {}); } finally { calming = false; } await page.bringToFront().catch(() => {}); await go(8000); } }
async function tapXY(page, x, y) { await page.bringToFront().catch(() => {}); if (isPhone(page)) await page.touchscreen.tap(x, y); else await page.mouse.click(x, y); }
/* a tap in the middle of an element by its place on screen: for buttons marked aria-disabled, which the tool refuses to tap by locator */
async function tapC(page, sel) { const l = page.locator(sel).first(); await l.scrollIntoViewIfNeeded().catch(() => {}); const b = await l.boundingBox(); if (!b) throw new Error(sel + ' has no box'); await tapXY(page, b.x + b.width / 2, b.y + b.height / 2); }
/* focus by tap, then type key by key */
async function type(page, sel, text) {
  await tap(page, sel);
  await expect(page.locator(sel)).toBeFocused();
  await page.keyboard.press('Control+A'); await page.keyboard.press('Backspace');
  await page.keyboard.type(text, { delay: 15 });
}
const vis = (page, sel) => page.locator(sel).first().isVisible();
const ev = (page, fn, arg) => page.evaluate(fn, arg);
const pointerCounts = page => ev(page, () => window.__pt || {});
async function setVp(page, vp) { await page.bringToFront().catch(() => {}); await page.setViewportSize(typeof vp === 'string' ? VPS[vp] : vp); await sleep(220); }
const G = page => ev(page, () => { const H = window.HTCore, g = H && H.G; return g ? { day: g.day, cp: g.cp, over: g.over || null, own: Object.keys(g.own || {}).filter(k => g.own[k]), fin: g.fin || (g.def && g.def.fin) || null, O: g.O, S: g.S, Al: g.Al } : null; });
/* the lab's rules are still running (the page drops its game object, or marks it over, when the match has ended) */
const running = async page => { const g = await G(page); return !!g && !g.over && !(await state(page)).end; };
const phaseOf = page => ev(page, () => { const o = document.querySelector('#vsOv'), t = document.querySelector('#vsOvT'); return o && !o.hidden ? t.textContent : 'play'; });

/* play on to the end. The match can end by itself between the question and the call: then the end screen follows within a moment */
async function toOver(lab) { if (!(await running(lab))) return; try { await speedUp(lab, { untilOver: true }); } catch (e) { for (let i = 0; i < 25; i++) { if (!(await running(lab))) return; await sleep(200); } throw e; } }

/* answer an open decision on the lab page with a tap, so it does not sit on top of another screen */
async function clearDecision(lab) {
  const ok = lab.locator('#modc .ch [data-c]:not([disabled])');
  if (await ok.count() && await ok.first().isVisible()) { await lab.bringToFront().catch(() => {}); 
    try { await (isPhone(lab) ? ok.first().tap({ timeout: 4000 }) : ok.first().click({ timeout: 4000 })); } catch (e) { if (await ok.count() && await ok.first().isVisible()) throw e; }   // it can be answered by the clock under our finger
    await sleep(300); return true; }
  return false;
}
async function calm(M) { if (!M.lab || !M.ai) return; for (let i = 0; i < 4; i++) { const had = await clearDecision(M.lab);
    const up = await Promise.all([M.ai, M.lab].map(p => waitFn(p, () => { const v = document.querySelector('#vsOv'); return !v || v.hidden; }, null, 3000).then(() => false, () => true)));
    if (!had && !up[0] && !up[1]) return; await sleep(300); } }
/* stop(): one screen, every viewport, screenshot + audit. ensure() must bring the screen (back) up and is called whenever `marker` is not showing. */
async function stop(rec, M, screen, who, o) {
  o = o || {};
  const pages = who.map(w => ({ w, page: M[w] })).filter(x => x.page && isPhone(x.page));
  for (const vp of o.vps || ALL) {
    for (const { w, page } of pages) {
      await setVp(page, vp);
      for (let i = 0; i < 3; i++) {
        if (!o.decision && M.lab && await clearDecision(M.lab)) await sleep(400);
        if (!o.overlay && !o.decision) await waitFn(page, () => { const v = document.querySelector('#vsOv'); return !v || v.hidden; }, null, 4000).catch(() => {});
        if (o.pre) await o.pre(page, w, vp);
        if (!o.marker || await vis(page, o.marker)) break;
        if (o.ensure) await o.ensure(page, w).catch(e => rec.note(screen + ' ensure: ' + String(e.message || e).slice(0, 120)));
      }
      const a = await rec.snap(page, screen, vp, w);
      if (o.marker && !(await vis(page, o.marker).catch(() => false))) rec.note('MISSED ' + screen + ' at ' + vp + ' (' + w + '): "' + o.marker + '" was not showing when the picture was taken' + (a ? ', title "' + a.title + '"' : ''));
    }
  }
  for (const { page } of pages) await setVp(page, M.home.get(page));
  rec.save();
}

/* ------------------------------------------------------------------ the match, by taps */
/* o: { device, orientation, transport, desktop: 'a'|'b'|null, aRole: 'ai'|'lab', viaLink, pace, names } -> M = { s, a, b, ai, lab, code, home } */
async function newSession(rig, o) {
  const local = (o.transport || 'local') === 'local';
  const s = await rig.twoPlayers({ browserType: 'chromium', transport: o.transport || 'local',
    device: local ? o.device : [o.desktop === 'a' ? null : o.device, o.desktop === 'b' ? null : o.device],
    orientation: o.orientation || 'portrait', ignoreErrors: o.ignoreErrors || [] });
  for (const c of s.contexts) { await c.addInitScript(() => { window.__pt = {}; window.addEventListener('pointerdown', e => { window.__pt[e.pointerType] = (window.__pt[e.pointerType] || 0) + 1; window.__last = { x: e.clientX, y: e.clientY, on: e.target.tagName + '#' + e.target.id, w: e.width }; }, true); });
    await c.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {}); }
  const M = { s, a: s.a, b: s.b, home: new Map() };
  for (const k of ['a', 'b']) { const p = M[k]; if (o.desktop === k) { TOUCH.set(p, false); if (local) await p.setViewportSize(DESK); M.home.set(p, DESK); } else { TOUCH.set(p, true); if (SET2) await p.setViewportSize(VPS[/Galaxy/.test(o.device) ? (o.orientation === 'landscape' ? L2 : P2) : (o.orientation === 'landscape' ? L1 : P1)]); M.home.set(p, p.viewportSize()); } }
  return M;
}
const urlOf = (M, q) => M.s.baseURL + '/' + (M.s.transport === 'local' ? '?vsnet=local' + (q ? '&' + q : '') : (q ? '?' + q : ''));
async function loadGame(page, url) {
  await page.bringToFront().catch(() => {});
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await waitFn(page, g => !!(window[g.core] && window[g.versus] && window[g.net] && window[g.match]), SEL.globals, 30000);
}
async function toEntry(M, page) { await loadGame(page, urlOf(M)); await page.locator('#modc [data-m="vs"]').waitFor({ state: 'visible', timeout: 10000 }); }
async function lobbyCode(page, timeout) {
  await waitFn(page, () => { const c = document.querySelector('#vsCodeBig'); return !!c && !c.closest('[hidden]') && /^[A-Z]{5}$/.test(c.textContent.trim()); }, null, timeout || 40000)
    .catch(async () => { throw new Error('no lobby: ' + JSON.stringify(await state(page).catch(() => null))); });
  return (await page.locator('#vsCodeBig').textContent()).trim();
}
const linked = page => waitFn(page, () => { const b = document.querySelector('#vsReady'); return !!b && !b.disabled; }, null, 40000);
/* straight into a running game, every step a tap. Used by the tests that are not about the entry screens. */
async function quickMatch(rig, o) {
  const M = await newSession(rig, o), names = o.names || ['Ada', 'Bob'];
  await toEntry(M, M.a); await tap(M.a, '#modc [data-m="vs"]'); await type(M.a, '#vsName', names[0]); await tap(M.a, '#vsCreate');
  M.code = await lobbyCode(M.a);
  if (o.viaLink) { await loadGame(M.b, urlOf(M, 'room=' + M.code)); await M.b.locator('#vsJoinC').waitFor({ state: 'visible', timeout: 15000 }); await type(M.b, '#vsName', names[1]); await tap(M.b, '#vsJoinC'); }
  else { await toEntry(M, M.b); await tap(M.b, '#modc [data-m="vs"]'); await type(M.b, '#vsName', names[1]); await type(M.b, '#vsCode', M.code.toLowerCase()); await tap(M.b, '#vsJoin'); }
  await lobbyCode(M.b); await linked(M.b); await linked(M.a);
  await tap(M.a, '#vsRoles [data-r="' + (o.aRole || 'ai') + '"]');
  await expect(M.a.locator('#vsMeRole')).toHaveText(o.aRole === 'lab' ? 'The lab' : 'The AI');
  if (o.pace) { await tap(M.a, '#vsPace [data-pace="' + o.pace + '"]'); await expect(M.a.locator('#vsPace [data-pace="' + o.pace + '"]')).toHaveAttribute('aria-pressed', 'true'); }
  await sleep(300);
  await tap(M.a, '#vsReady'); await tap(M.b, '#vsReady');
  await Promise.all([waitForPlay(M.a), waitForPlay(M.b)]);
  M.ai = o.aRole === 'lab' ? M.b : M.a; M.lab = o.aRole === 'lab' ? M.a : M.b;
  expect((await state(M.ai)).vs).toBe('ai'); expect((await state(M.lab)).vs).toBe('lab');
  return M;
}
/* both pages are in the running game, no overlay, and their day numbers agree */
async function inStep(M, tol) {
  await waitFn(M.ai, () => { const o = document.querySelector('#vsOv'); return !o || o.hidden; }, null, 45000);
  await waitFn(M.lab, () => { const o = document.querySelector('#vsOv'); return !o || o.hidden; }, null, 45000);
  let last = null;
  for (let i = 0; i < 20; i++) { const [a, l] = await Promise.all([G(M.ai), G(M.lab)]); last = [a && a.day, l && l.day]; if (a && l && Math.abs(a.day - l.day) <= (tol || 2)) return last; await sleep(250); }
  throw new Error('the two clocks do not agree: AI page day ' + last[0] + ', lab page day ' + last[1]);
}
async function noMouse(M, rec) {
  for (const k of ['a', 'b']) { const p = M[k]; if (!isPhone(p)) continue; const c = await pointerCounts(p).catch(() => null); if (!c) continue;
    rec.note('pointerdown counts on phone page ' + k.toUpperCase() + ': ' + JSON.stringify(c));
    expect(c.mouse || 0, 'phone page ' + k.toUpperCase() + ' must only ever be touched').toBe(0); if (Object.keys(c).length) expect(c.touch || 0).toBeGreaterThan(0); }
}

/* ---- the map ---- */
/* a point on the map that selects region k: on screen, on the canvas, away from any ring. null if the region has none in view */
const regionPoint = (page, k) => ev(page, k => { const H = window.HTCore, cv = document.querySelector('#cv'), r = cv.getBoundingClientRect(), cell = H.cell, B = []; H.dropB(b => { B.push(b); return false; });
  const hr = Math.max(22, cell * 3) / cell, pts = (H.RD[k] || []).slice(), cx = H.CEN[k] ? H.CEN[k][0] : 0, cy = H.CEN[k] ? H.CEN[k][1] : 0;
  pts.sort((a, b) => Math.hypot(a.c - cx, a.r - cy) - Math.hypot(b.c - cx, b.r - cy));
  for (const d of pts) { const x = r.left + (d.c + .5) * cell, y = r.top + (d.r + .5) * cell; if (x < 12 || y < 6 || x > innerWidth - 12 || y > innerHeight - 6) continue;
    if (document.elementFromPoint(x, y) !== cv) continue;
    // Chromium gives a tap that lands next to a button to the button (touch adjustment), so keep a finger's width away from anything that takes taps
    if ([[-14, 0], [14, 0], [0, -14], [0, 14], [-10, -10], [10, -10], [-10, 10], [10, 10]].some(p => { const e = document.elementFromPoint(x + p[0], y + p[1]); return !e || e.closest('button,a,input'); })) continue; if (B.some(b => Math.hypot(b.x - d.c - .5, b.y - d.r - .5) < hr + 1)) continue; return { x, y }; }
  return null; }, k);
async function tapRegion(page, prefer) {
  for (let i = 0; i < 4; i++) { if (CUR && CUR.lab) await clearDecision(CUR.lab); if (await ev(page, () => { const v = document.querySelector('#vsOv'); return (!v || v.hidden) && document.querySelector('#mod').hidden && document.querySelector('#dr').hidden; })) break; await sleep(500); }
  await page.bringToFront().catch(() => {}); await sleep(120);
  const n = await ev(page, () => window.HTCore.REG.length);
  const order = [...Array(n).keys()]; if (prefer != null) { order.splice(order.indexOf(prefer), 1); order.unshift(prefer); }
  for (const k of order) { const p = await regionPoint(page, k); if (!p) continue; await tapXY(page, p.x, p.y);
    const sel = await ev(page, () => window.HTCore.sel); if (sel !== k && (tapRegion.miss = (tapRegion.miss || 0) + 1) <= 3) { await sleep(200); return tapRegion(page, prefer); }   // a ring can appear under the finger and take the tap
    if (sel !== k) throw new Error('tapped a dot of region ' + k + ' at ' + Math.round(p.x) + ',' + Math.round(p.y) + ' and the page selected ' + sel);
    tapRegion.miss = 0; return { k, name: await ev(page, k => window.HTCore.REG[k].name, k), at: p }; }
  throw new Error('no region has a tappable dot on screen; on top of the map: ' + await ev(page, () => { const r = document.querySelector('#mapw').getBoundingClientRect(), o = []; for (let i = 1; i < 6; i++) for (let j = 1; j < 4; j++) { const e = document.elementFromPoint(r.left + r.width * i / 6, r.top + r.height * j / 4); o.push(e ? e.tagName + '#' + e.id + '.' + e.className : 'none'); } return [...new Set(o)].join(', ') + ' map ' + Math.round(r.width) + 'x' + Math.round(r.height); }));
}
/* rings on the map of this page, with where to tap: just inside and just outside the radius the page uses for a hit.
 * Each ring object gets a test id (__t) so it can be found again; nothing in the game reads it. */
const ringsOn = page => ev(page, () => { const H = window.HTCore, cv = document.querySelector('#cv'), r = cv.getBoundingClientRect(), cell = H.cell, B = []; H.dropB(b => { B.push(b); return false; });
  window.__rt = window.__rt || 0; for (const b of B) if (!b.__t) b.__t = ++window.__rt;
  const hr = Math.max(22, cell * 3), free = (x, y) => x > 12 && y > 6 && x < innerWidth - 12 && y < innerHeight - 6 && document.elementFromPoint(x, y) === cv && ![[-14, 0], [14, 0], [0, -14], [0, 14], [-10, -10], [10, -10], [-10, 10], [10, 10]].some(p => { const e = document.elementFromPoint(x + p[0], y + p[1]); return e && e.closest('button,a,input'); });
  return B.map(b => { const x = r.left + b.x * cell, y = r.top + b.y * cell, o = { t: b.__t, id: b.id || 0, kind: b.kind, v: b.v, k: b.k, age: b.age, x, y, hr, cell, inside: null, outside: null };
    for (let a = 0; a < 16; a++) { const dx = Math.cos(a * Math.PI / 8), dy = Math.sin(a * Math.PI / 8), xi = x + dx * (hr - 4), yi = y + dy * (hr - 4), xo = x + dx * (hr + 4), yo = y + dy * (hr + 4);
      const lone = (px, py) => B.every(c => c === b || Math.hypot(r.left + c.x * cell - px, r.top + c.y * cell - py) > hr + 3);
      if (!o.inside && free(xi, yi) && B.every(c => c === b || Math.hypot(r.left + c.x * cell - xi, r.top + c.y * cell - yi) > Math.hypot(xi - x, yi - y) + 2)) o.inside = { x: xi, y: yi };
      if (!o.outside && free(xo, yo) && lone(xo, yo)) o.outside = { x: xo, y: yo }; }
    o.reach = 0; for (let a = 0; a < 24; a++) for (const d of [0, 6, 12, 18]) { const px = x + Math.cos(a * Math.PI / 12) * d, py = y + Math.sin(a * Math.PI / 12) * d; if (document.elementFromPoint(px, py) === cv) o.reach++; }
    const te = document.elementFromPoint(x, y); o.top = te ? te.tagName + '#' + te.id + '.' + String(te.className).slice(0, 20) : 'off screen'; return o; }); });
/* make days pass on the lab until `page` has a fresh ring that can be tested, at most maxDays. On the lab's page a ring is gone 7 s after it appears. */
const SEEN = new Map();   // why the rings of the last wait could not be used
async function waitRing(M, page, maxDays) {
  const lab = page === M.lab; SEEN.clear(); let pans = 0;
  for (let d = 0; d <= maxDays; d += 2) { await clearDecision(M.lab); const all = await ringsOn(page); for (const r of all) if (!SEEN.has(r.t) || r.age < 1) SEEN.set(r.t, { x: Math.round(r.x), y: Math.round(r.y), kind: r.kind, age: +(+r.age || 0).toFixed(1), reach: r.reach, top: r.top, in: !!r.inside, out: !!r.outside });
    const rs = all.filter(r => r.inside && r.outside && (!lab || r.age < 2.5)); if (rs.length) return rs.sort((a, b) => a.age - b.age)[0];
    // upright, the map is about twice as wide as the screen: a ring off to the side is reached by dragging the map, as a player must
    const off = all.find(r => !r.reach && r.top === 'off screen' && (!lab || r.age < 2));
    if (off && await ev(page, x => { const m = [document.querySelector('#mapw'), document.querySelector('#cv').parentNode].find(e => e.scrollWidth > e.clientWidth + 1); if (!m) return false; const a = m.scrollLeft; m.scrollLeft += x - innerWidth / 2; return Math.abs(m.scrollLeft - a) > 2; }, off.x)) { await sleep(60); d -= 2; if (++pans > 60) return null; continue; }
    await speedUp(M.lab, { days: 2, gap: 120 }); await sleep(150); }
  return null;
}

/* ---- test-side acceleration through the lab's own rules ---- */
const growAi = lab => ev(lab, () => { const sim = window.HTDefend.sim, H = window.HTCore; let n = 0;
  for (const u of H.U.slice().sort((a, b) => a.c - b.c)) { const q = sim.ai.quote(u.id); if (q.ok) { if (sim.ai.buy(u.id).ok) n++; } } const f = sim.ai.finInfo(); return { n, ok: f.ok, have: f.have, need: f.need, started: f.started, day: H.G.day, over: H.G.over || null }; });
const labBuyAll = (lab, want) => ev(lab, want => { const sim = window.HTDefend.sim, H = window.HTCore; let n = 0;
  const list = sim.MEAS.filter(m => !want || (m.fx && m.fx[want] > 0) || m.id === 'c_offswitch').sort((a, b) => a.cost - b.cost);
  const need = new Set(); const addReq = m => { for (const r of m.requires || []) if (!need.has(r)) { need.add(r); addReq(sim.MI[r]); } }; list.forEach(addReq);
  for (const m of [...need].map(id => sim.MI[id]).concat(list)) { const q = sim.quote(m.id); if (q.ok && !q.own && !q.fatal && !q.force && !(q.mc >= 5)) { if (sim.buy(m.id)) n++; } }
  const g = H.G; return { n, O: g.O, S: g.S, M: g.def.M, day: g.day, over: g.over || null, armed: sim.fireInfo().armed }; }, want || '');


/* ================================================================== 1. entry, lobby, countdown */
test('phone 1: entry, create, share link, join by code and by link, lobby, ready, countdown (Pixel 7 x Pixel 7, local)', async ({ rig }) => {
  test.setTimeout(600000);
  const rec = new Rec('1-entry-lobby');
  const M = await newSession(rig, { device: 'Pixel 7' });
  const { a, b } = M;
  let code = '';

  await rec.step('start menu shows "Play a friend"', async () => {
    await toEntry(M, a);
    await stop(rec, { a, home: M.home }, 'menu', ['a']);
    await tap(a, '#modc [data-m="vs"]');
    await expect(a.locator('#vsCreate')).toBeVisible();
  });
  await rec.step('entry screen: type a name with the keyboard after a tap', async () => {
    await stop(rec, { a, home: M.home }, 'entry', ['a'], { marker: '#vsCreate' });
    await type(a, '#vsName', 'Ada Lovelace-Byron');          // 18 typed, the field takes 16
    expect(await a.locator('#vsName').inputValue()).toBe('Ada Lovelace-Byr');
    const box = await a.locator('#vsName').boundingBox();
    rec.note('entry #vsName focused at y ' + Math.round(box.y) + '..' + Math.round(box.y + box.height) + ' of ' + a.viewportSize().height + ' (no on-screen keyboard in emulation)');
    await type(a, '#vsName', 'Ada');
  });
  await rec.step('entry: a short code is refused with a message, by tap', async () => {
    await type(a, '#vsCode', 'zz');
    expect(await a.locator('#vsCode').inputValue()).toBe('zz');
    const up = await ev(a, () => getComputedStyle(document.querySelector('#vsCode')).textTransform); expect(up).toBe('uppercase');
    await tap(a, '#vsJoin');
    await expect(a.locator('#vsCodeErr')).toBeVisible(); await expect(a.locator('#vsCodeErr')).toHaveText(/5 letters/);
    await expect(a.locator('#vsCode')).toBeFocused();
    for (const vp of ALL) { await setVp(a, vp); const r = await ev(a, () => { const e = document.querySelector('#vsCode').getBoundingClientRect(), m = document.querySelector('#vsCodeErr').getBoundingClientRect(); return { top: e.top, bottom: m.bottom, vh: innerHeight }; });
      rec.note('entry after a bad code at ' + vp + ': focused code field top ' + Math.round(r.top) + ', error bottom ' + Math.round(r.bottom) + ', viewport ' + r.vh + (r.top < 0 || r.bottom > r.vh ? '  <-- not fully in view' : ''));
      await rec.snap(a, 'entry-code-error', vp, 'a'); }
    await setVp(a, M.home.get(a));
  });
  await rec.step('entry: a code nobody has gives "Room not found", Back keeps the code', async () => {
    await type(a, '#vsCode', 'qqqqq'); await page_enter(a);
    await expect(a.locator('#modc h2')).toHaveText('Room not found', { timeout: 20000 });
    await stop(rec, { a, home: M.home }, 'msg-room-not-found', ['a'], { marker: '#vsWM' });
    await tap(a, '#vsBack');
    await expect(a.locator('#vsCode')).toHaveValue('QQQQQ');
    await expect(a.locator('#vsName')).toHaveValue('Ada');
  });
  await rec.step('create a room: code on screen, waiting status', async () => {
    await tap(a, '#vsCreate');
    code = await lobbyCode(a); expect(code).toMatch(/^[A-Z]{5}$/);
    await expect(a.locator('#vsStat')).toHaveText(/Waiting for the other player/);
    await expect(a.locator('#vsReady')).toBeDisabled();
    await stop(rec, { a, home: M.home }, 'lobby-alone', ['a'], { marker: '#vsCodeBig' });
  });
  await rec.step('share link: Copy link puts the room link on the clipboard', async () => {
    await tap(a, '#vsCopy');
    await expect(a.locator('#vsCopy')).toHaveText(/^(Copied|Copy it from below)$/);
    const label = await a.locator('#vsCopy').textContent();
    rec.note('Copy link answered "' + label + '"');
    if (label === 'Copied') { const clip = await ev(a, () => navigator.clipboard.readText()); expect(clip).toBe(M.s.baseURL + '/?room=' + code + '&vsnet=local'); }
    else { await expect(a.locator('#vsLink')).toBeVisible(); await stop(rec, { a, home: M.home }, 'lobby-copy-fallback', ['a'], { marker: '#vsLink' }); }
    await expect(a.locator('#vsCopy')).toHaveText('Copy link', { timeout: 5000 });
  });
  await rec.step('share link without clipboard access: the link field appears and holds the link', async () => {
    await M.s.contexts[0].clearPermissions();
    await ev(a, () => { try { Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: () => Promise.reject(new Error('denied (test)')) }); } catch (e) {} });
    await tap(a, '#vsCopy');
    await expect(a.locator('#vsCopy')).toHaveText('Copy it from below');
    await expect(a.locator('#vsLink')).toBeVisible(); await expect(a.locator('#vsLink')).toHaveValue(M.s.baseURL + '/?room=' + code + '&vsnet=local');
    await stop(rec, { a, home: M.home }, 'lobby-copy-fallback', ['a'], { marker: '#vsLink' });
    await M.s.contexts[0].grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  });
  await rec.step('join by link: the confirm card asks first, name typed, then joins', async () => {
    await loadGame(b, urlOf(M, 'room=' + code));
    await expect(b.locator('#vsJoinC')).toBeVisible({ timeout: 15000 });
    await expect(b.locator('#modc h2')).toHaveText('Join room ' + code + '?');
    expect((await state(b)).active, 'a link must not connect before the tap').toBe(false);
    await stop(rec, { b, home: M.home }, 'join-confirm', ['b'], { marker: '#vsJoinC' });
    await tap(b, '#vsBack');                                   // "Not now" goes to the menu and forgets the room
    await expect(b.locator('#modc [data-m="vs"]')).toBeVisible(); expect(new URL(b.url()).searchParams.get('room')).toBeNull();
    await loadGame(b, urlOf(M, 'room=' + code));
    await type(b, '#vsName', 'Bob');
    await tap(b, '#vsJoinC');
    expect(await lobbyCode(b)).toBe(code);
    await linked(b); await linked(a);
    await expect(a.locator('#vsThNm')).toHaveText('Bob'); await expect(b.locator('#vsThNm')).toHaveText('Ada');
    await expect(a.locator('#vsStat')).toHaveText(/Connected/);
  });
  await rec.step('lobby controls by tap: role, swap request, pace, head start, model name, origin, own name', async () => {
    await tap(a, '#vsRoles [data-r="lab"]'); await expect(a.locator('#vsMeRole')).toHaveText('The lab'); await expect(b.locator('#vsMeRole')).toHaveText('The AI');
    await expect(b.locator('#vsAi')).toBeVisible(); await expect(a.locator('#vsAi')).toBeHidden();
    await stop(rec, { a, b, home: M.home }, 'lobby', ['a', 'b'], { marker: '#vsReady' });
    await tap(b, '#vsSwap'); await expect(b.locator('#vsSwap')).toHaveText('Asked. Waiting for an answer');
    await expect(a.locator('#vsAsk')).toBeVisible(); await expect(a.locator('#vsAskTxt')).toHaveText('Bob asks to swap roles.');
    await stop(rec, { a, b, home: M.home }, 'lobby-swap-asked', ['a', 'b'], { marker: '#vsReady' });
    await tap(a, '#vsAsk [data-sw="1"]');
    await expect(a.locator('#vsMeRole')).toHaveText('The AI'); await expect(b.locator('#vsMeRole')).toHaveText('The lab');
    await tap(a, '#vsPace [data-pace="slow"]'); await tap(a, '#vsDiff [data-diff="easy"]');
    await expect(b.locator('#vsSetJ')).toHaveText(/Pace: slow\. Head start: the lab\./);
    await type(a, '#vsAiNm', 'Wintermute-9000xx'); await expect(a.locator('#vsAiNm')).toHaveValue('Wintermute-9000x');
    await tap(a, '#vsOrig [data-o="sv"]'); await expect(a.locator('#vsOrig [data-o="sv"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(b.locator('#vsAiTxt')).toHaveText(/Model: Wintermute-9000x\./, { timeout: 5000 });
    await type(b, '#vsNm', 'Bobby Tables 1234'); await expect(a.locator('#vsThNm')).toHaveText('Bobby Tables 123', { timeout: 5000 });
    await stop(rec, { a, b, home: M.home }, 'lobby-set-up', ['a', 'b'], { marker: '#vsReady' });
  });
  await rec.step('ready and countdown: "Not ready" in the countdown cancels it, at every size', async () => {
    for (const vp of ALL) {
      await setVp(a, vp); await setVp(b, vp);
      await tap(a, '#vsReady'); await expect(b.locator('#vsThRdy')).toHaveText('Ready'); await expect(b.locator('#vsStat')).toHaveText(/is ready\. Press Ready/);
      if (vp === P1) await rec.snap(b, 'lobby-other-ready', vp, 'b');
      await tap(b, '#vsReady');
      await expect(a.locator('#vsOvT')).toHaveText('Get ready', { timeout: 5000 });
      const [x, y] = await Promise.all([rec.snap(a, 'countdown', vp, 'a'), rec.snap(b, 'countdown', vp, 'b')]);
      if (!x || x.title !== 'Get ready' || !y || y.title !== 'Get ready') rec.note('MISSED countdown at ' + vp + ': it was over before the picture');
      const who = vp === P1 || vp === L2 ? a : b;
      if (await vis(who, '#vsOvB [data-a="unready"]')) { await tap(who, '#vsOvB [data-a="unready"]').catch(() => {}); }
      const back = await waitFn(a, () => { const o = document.querySelector('#vsOv'); return (!o || o.hidden) && !document.body.classList.contains('vsg'); }, null, 4000).then(() => true, () => false);
      if (!back) { rec.note('countdown at ' + vp + ': the tap on "Not ready" came too late, the game started'); break; }
      await expect(a.locator('#vsReady')).toBeVisible();
      // whoever tapped "Not ready" is not ready any more; put both back to not ready for the next size
      for (const p of [a, b]) if ((await p.locator('#vsReady').getAttribute('aria-pressed')) === 'true') await tap(p, '#vsReady');
      await expect(a.locator('#vsMeRdy')).toHaveText('Not ready'); await expect(b.locator('#vsMeRdy')).toHaveText('Not ready');
    }
    await setVp(a, M.home.get(a)); await setVp(b, M.home.get(b));
    if (!(await state(a)).inGame) { await tap(a, '#vsReady'); await tap(b, '#vsReady'); }
    const [sa, sb] = await Promise.all([waitForPlay(a), waitForPlay(b)]);
    expect(sa.vs).toBe('ai'); expect(sb.vs).toBe('lab');
    M.ai = a; M.lab = b;
    const d = await inStep(M); rec.note('in play, days ' + d.join('/'));
    expect(await ev(a, () => window.HTCore.G.name)).toBe('Wintermute-9000x');
    expect(await ev(b, () => window.HTCore.G.name)).toBe('Wintermute-9000x');
    await expect(a.locator('#vsOpp')).toHaveText('Bobby Tables 123'); await expect(b.locator('#vsOpp')).toHaveText('Ada');
  });
  await rec.step('leave from the game: two taps; the other phone is told', async () => {
    await tap(a, '#vsQuit'); await expect(a.locator('#vsQuit')).toHaveText('Tap again to leave');
    await stop(rec, M, 'hud-leave-armed', ['ai'], { vps: [P1, P2], marker: '#vsQuit[data-sure]', ensure: async p => { await tap(p, '#vsQuit'); } });
    if (!(await vis(a, '#vsQuit[data-sure]'))) await tap(a, '#vsQuit');
    await tap(a, '#vsQuit');
    await expect(a.locator('#modc [data-m="vs"]')).toBeVisible({ timeout: 10000 }); expect((await state(a)).active).toBe(false);
    await expect(b.locator('#vsOv')).toBeVisible({ timeout: 15000 });
    rec.note('lab phone after the AI player left: "' + await b.locator('#vsOvT').textContent() + '" / ' + JSON.stringify((await state(b)).overlay.buttons));
    await stop(rec, M, 'overlay-other-left', ['lab'], { marker: '#vsOv', decision: true });
    await tap(b, '#vsOvB [data-a="end"]');
    await expect(b.locator('#modc [data-m="vs"]')).toBeVisible({ timeout: 10000 }); expect((await state(b)).active).toBe(false);
  });
  await noMouse(M, rec);
  rec.save();
  expect(rec.failed()).toEqual([]);
});
async function page_enter(page) { await page.keyboard.press('Enter'); }

/* ------------------------------------------------------------------ shared play helpers (taps on phones, clicks on the desktop page) */
async function closeAll(page) {
  for (const s of ['#modc #rX', '#modc #wX', '#modc #fX', '#vsheet [data-esc]']) if (await vis(page, s)) { await tap(page, s).catch(() => {}); await sleep(150); }
  if (await vis(page, '#dr')) { await tap(page, '#drX').catch(() => {}); await sleep(150); }
}
const openDr = async page => { if (!(await vis(page, '#dr'))) { await closeAll(page); await tap(page, '#upBtn'); await page.locator('#dr').waitFor({ state: 'visible', timeout: 5000 }); } };
/* the AI trains its cheapest open upgrade through the drawer. Days are made to pass on the lab until it can pay. */
async function aiBuyTap(M) {
  const pick = () => ev(M.ai, () => { const H = window.HTCore, g = H.G; if (!g || g.over) return null; const c = H.U.filter(u => !g.own[u.id] && (u.q || []).every(q => g.own[q])).sort((a, b) => a.c - b.c)[0]; return c ? { id: c.id, n: c.n, c: c.c, t: c.t, cp: g.cp } : null; });
  let u = await pick(); if (!u) return null;
  for (let i = 0; i < 60 && u && u.cp < u.c; i++) { await clearDecision(M.lab); await speedUp(M.lab, { days: 3, gap: 100 }); await sleep(250); u = await pick(); }
  if (!u || u.cp < u.c) throw new Error('the AI never had the compute for its cheapest upgrade: ' + JSON.stringify(u));
  await clearDecision(M.lab); await waitFn(M.ai, () => { const v = document.querySelector('#vsOv'); return !v || v.hidden; }, null, 40000);
  await openDr(M.ai);
  await tap(M.ai, '#dr .tabs button[data-t="' + u.t + '"]');
  await tap(M.ai, '#grid [data-u="' + u.id + '"]');
  await expect(M.ai.locator('#det h3')).toHaveText(u.n);
  await tap(M.ai, '#buyB');
  await waitFn(M.ai, id => !!window.HTCore.G.own[id], u.id, 10000).catch(() => { throw new Error('the AI page never showed "' + u.n + '" as trained'); });
  expect(await aiOwned(M.lab), 'the lab\'s rules hold the purchase').toContain(u.id);
  await expect(M.ai.locator('#grid [data-u="' + u.id + '"]')).toHaveClass(/own/);
  return u;
}
/* the lab funds its cheapest plain measure through the drawer */
async function labBuyTap(M) {
  const pick = () => ev(M.lab, () => { const sim = window.HTDefend.sim, H = window.HTCore; if (!H.G || H.G.over) return null;
    const c = sim.MEAS.map(m => ({ m, q: sim.quote(m.id) })).filter(x => !x.q.own && !x.q.req.length && !x.q.force && !x.q.fatal && !(x.q.mc >= 5)).sort((a, b) => a.m.cost - b.m.cost)[0];
    return c ? { id: c.m.id, n: c.m.name, c: c.m.cost, t: c.m.tree, ok: c.q.ok, cp: H.G.cp } : null; });
  let u = await pick(); if (!u) return null;
  for (let i = 0; i < 60 && u && !u.ok; i++) { await clearDecision(M.lab); await speedUp(M.lab, { days: 3, gap: 100 }); await sleep(250); u = await pick(); }
  if (!u || !u.ok) throw new Error('the lab never had the budget for its cheapest measure: ' + JSON.stringify(u));
  await clearDecision(M.lab);
  await openDr(M.lab);
  await tap(M.lab, '#dr .tabs button[data-t="' + u.t + '"]');
  await tap(M.lab, '#grid [data-u="' + u.id + '"]');
  await expect(M.lab.locator('#det h3')).toHaveText(u.n);
  await tap(M.lab, '#buyB');
  await waitFn(M.lab, id => !!window.HTDefend.sim.quote(id).own, u.id, 5000).catch(() => { throw new Error('"' + u.n + '" was not funded by the tap'); });
  await expect(M.lab.locator('#grid [data-u="' + u.id + '"]')).toHaveClass(/own/);
  return u;
}
/* ring test: a tap just outside the hit radius leaves the ring, a tap just inside takes it */
async function ringTest(M, page, rec, label) {
  await closeAll(page);
  const lab = page === M.lab;
  const eff = () => ev(M.lab, () => { const g = window.HTCore.G, D = g.def; return { cp: g.cp, inc: D.inc && D.inc.t || 0, taps: D.vsx.taps, S: g.S }; });
  const find = async t => (await page.bringToFront().catch(() => {}), await sleep(60), await ringsOn(page)).find(x => x.t === t);
  for (let attempt = 0; attempt < 4; attempt++) {
    const r = await waitRing(M, page, 200);
    if (!r) { rec.note(label + ': no ring with free space around it turned up in 200 game days; seen ' + SEEN.size + ': ' + JSON.stringify([...SEEN.values()].slice(0, 14)) + ' view ' + JSON.stringify(page.viewportSize()) + ' growth ' + JSON.stringify(await ev(M.lab, () => { const g = window.HTCore.G; return { day: g.day, A: Math.max(...g.A), over: g.over, E: g.S, M: g.def.M }; }))); throw new Error('no ring to test'); }
    await clearDecision(M.lab); await waitFn(page, () => { const v = document.querySelector('#vsOv'); return !v || v.hidden; }, null, 40000);
    const r2 = await find(r.t); if (!r2 || !r2.outside || !r2.inside || (lab && r2.age > 3.5)) continue;
    const e0 = await eff(), aiCp0 = lab ? 0 : (await G(M.ai)).cp;
    await tapXY(page, r2.outside.x, r2.outside.y); await sleep(300);
    const r3 = await find(r.t), e1 = await eff();
    if (!r3) { if (lab && r2.age > 3) continue; throw new Error(label + ': a tap ' + Math.round(r2.hr + 4) + ' px from the ring centre (hit radius ' + Math.round(r2.hr) + ' px) took the ring'); }
    expect(e1.taps, label + ': the outside tap must not count as a ring').toBe(e0.taps); expect(e1.inc).toBe(e0.inc);
    if (!r3.inside || (lab && r3.age > 5.5)) continue;
    await tapXY(page, r3.inside.x, r3.inside.y);
    const gone = await waitFn(page, t => { let hit = false; window.HTCore.dropB(b => { if (b.__t === t) hit = true; return false; }); return !hit; }, r.t, 3000).then(() => true, () => false);
    if (!gone) { const top = await ev(page, () => { const v = document.querySelector('#vsOv'), m = document.querySelector('#mod'); return v && !v.hidden ? v.innerText.replace(/\s+/g, ' ').slice(0, 60) : !m.hidden ? 'card: ' + m.innerText.replace(/\s+/g, ' ').slice(0, 60) : ''; }); if (top && attempt < 3) { rec.note(label + ': the tap came as the clock stopped (' + top + '), trying the next ring'); continue; } }
    if (!gone) rec.note(label + ': missed tap, aimed ' + JSON.stringify(r3.inside) + ' ring ' + JSON.stringify(r3) + ' page got ' + JSON.stringify(await ev(page, () => window.__last)) + ' rings now ' + JSON.stringify((await ringsOn(page)).map(x => [x.t, Math.round(x.x), Math.round(x.y), x.kind, x.age])));
    if (!gone) throw new Error(label + ': a tap ' + Math.round(r3.hr - 4) + ' px from the ring centre (hit radius ' + Math.round(r3.hr) + ' px) did not take it');
    if (!lab) { await waitFn(M.lab, t => window.HTCore.G.def.vsx.taps === t + 1, e0.taps, 6000).catch(() => { throw new Error('the lab\'s rules never counted the AI\'s ring'); });
      await waitFn(M.ai, a => window.HTCore.G.cp >= a.cp + a.v - .01, { cp: aiCp0, v: r3.v }, 6000).catch(() => { throw new Error('the AI page never got the ' + r3.v + ' compute'); }); }
    else { const e2 = await eff(); if (r3.kind === 'fund') expect(e2.cp, label + ': the funding ring paid in full (' + r3.v + ')').toBeGreaterThanOrEqual(e1.cp + r3.v - .01); else expect(e2.inc, label + ': the incident was counted').toBe(e1.inc + 1); }
    rec.note(label + ': ring ' + r3.kind + (r3.v ? ' +' + r3.v : '') + ', hit radius ' + Math.round(r3.hr) + ' px (cell ' + r3.cell.toFixed(2) + ' px): tap at ' + Math.round(r3.hr + 4) + ' px ignored, tap at ' + Math.round(r3.hr - 4) + ' px taken');
    return;
  }
  throw new Error(label + ': four rings in a row ran out before both taps could be made');
}
const toastNow = (page, texts) => ev(page, t => { for (const x of t) window.HTCore.toast(x, x.length % 2 ? 'b' : '', 1); }, texts);
const TOASTS = [TIP, 'Off-switch armed. Using it needs 50% evidence and 30% mandate.', 'The institute puts a new measure in force: Mandatory incident reporting.'];
const overlayOf = async page => (await state(page)).overlay;
async function finish(M, rec, o) {
  /* make the game end: the AI is grown through the lab's rules until somebody has won */
  let r = null;
  for (let i = 0; i < 400; i++) { await clearDecision(M.lab); if (o && o.keepLab) await labBuyAll(M.lab, 'mandate').catch(() => {}); r = await growAi(M.lab).catch(() => null); if (!r || r.over) break; if (o && o.stopAtFin && r.ok) return r; const s = await speedUp(M.lab, { days: 15, gap: 40 }).catch(async e => { await sleep(1500); if (await running(M.lab)) throw e; return { over: true }; }); if (s.over) break; }
  return r;
}

/* ================================================================== 2. the two game screens, the strip on the map, the full-screen states */
test('phone 2: AI screen, lab screen, HUD, pause, decision, emotes, rings, rotation (Pixel 7 x Pixel 7, local)', async ({ rig }) => {
  test.setTimeout(1500000);
  const rec = new Rec('2-screens');
  const M = await quickMatch(rig, { device: 'Pixel 7', aRole: 'ai', pace: 'slow' }); rec.M = M;
  const { ai, lab } = M;

  await rec.step('both clocks run and agree', async () => { await waitFn(lab, () => window.HTCore.G.day >= 2, null, 20000); const d = await inStep(M); rec.note('days ' + d.join('/')); expect(d[0]).toBeGreaterThanOrEqual(1); });
  await rec.step('first-match tip: shows on both phones, covers no control, "Got it" removes it', async () => {
    await ai.locator('#vsTip').waitFor({ state: 'visible', timeout: 20000 }); await lab.locator('#vsTip').waitFor({ state: 'visible', timeout: 20000 });
    await stop(rec, M, 'tip', ['ai', 'lab'], { marker: '#vsTip' });
    for (const p of [ai, lab]) if (await vis(p, '#vsTipX')) { await tap(p, '#vsTipX'); await expect(p.locator('#vsTip')).toHaveCount(0); }
    const side = await Promise.all([ai, lab].map(p => ev(p, () => ({ ls: localStorage.getItem('ht_rot'), toast: document.querySelector('#toast').textContent }))));
    rec.note('page tip "turn your phone sideways": localStorage ht_rot = ' + JSON.stringify(side.map(x => x.ls)) + ' (null: the page never raised it in a versus game)');
  });
  await rec.step('play screen and meters at every size; toasts do not land on the strip', async () => {
    await stop(rec, M, 'play', ['ai', 'lab']);
    await stop(rec, M, 'play-toasts', ['ai', 'lab'], { pre: async p => { await toastNow(p, TOASTS); await sleep(120); } });
    const last = rec.audits.filter(a => a.screen === 'play' && a.audit);
    for (const a of last) expect(a.audit.meters.length, 'seven meters on ' + a.role + ' at ' + a.vp).toBe(7);
  });
  await rec.step('HUD: opponent chip, Say menu, a line reaches the other phone', async () => {
    await expect(ai.locator('#vsOpp')).toHaveText('Bob'); await expect(lab.locator('#vsOpp')).toHaveText('Ada');
    await expect(ai.locator('#vsNet')).toHaveText('Connected');
    const openMenu = async p => { if (!(await vis(p, '#vsMenu'))) await tap(p, '#vsSay'); };
    await tap(ai, '#vsSay'); await expect(ai.locator('#vsMenu')).toBeVisible(); expect(await ai.locator('#vsMenu button').count()).toBe(8);
    const shut = async p => { if (await vis(p, '#vsMenu')) { await tapXY(p, 30, 22); await sleep(120); } }, reopen = async p => { await shut(p); await tap(p, '#vsSay'); };
    await stop(rec, M, 'say-menu', ['ai', 'lab'], { marker: '#vsMenu', pre: reopen, ensure: openMenu });
    if (!(await vis(ai, '#vsMenu'))) await tap(ai, '#vsSay'); await setVp(ai, L2); await rec.snap(ai, 'say-menu-open-while-rotating', L2, 'ai'); await setVp(ai, P2); await rec.snap(ai, 'say-menu-open-while-rotating', P2, 'ai');
    const cov = await ev(ai, () => { const b = document.querySelector('#vsSay').getBoundingClientRect(), e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return e && e.closest('#vsMenu') ? 'the Say button is under the menu' : ''; });
    if (cov) rec.note('BUG say menu left open across a rotation (to 320 x 658): ' + cov + ', so Say cannot close it');
    for (const p of [ai, lab]) await shut(p); await setVp(ai, M.home.get(ai));
    for (const p of [ai, lab]) await expect(p.locator('#vsMenu')).toBeHidden();
    await tap(lab, '#vsSay'); await expect(lab.locator('#vsMenu')).toBeVisible(); await tapXY(lab, 20, 300); await expect(lab.locator('#vsMenu')).toBeHidden();                 // a tap elsewhere puts it away
    await openMenu(ai); await tap(ai, '#vsMenu [data-e="2"]');
    await expect(ai.locator('#vsBub')).toHaveText('You: I passed that test.'); await expect(lab.locator('#vsBub')).toHaveText('Ada: I passed that test.');
    let n = 0;
    await stop(rec, M, 'bubble', ['ai', 'lab'], { marker: '#vsBub', ensure: async (p, w) => { await sleep(3100); const from = n++ % 2 ? lab : ai; await openMenu(from); await tap(from, '#vsMenu [data-e="' + (n % 8) + '"]'); await sleep(250); } });
    await stop(rec, M, 'bubble-toasts', ['ai', 'lab'], { vps: [P1, P2, L2], marker: '#vsBub', pre: async p => { await toastNow(p, TOASTS.slice(0, 2)); await sleep(100); },
      ensure: async () => { await sleep(3100); await openMenu(lab); await tap(lab, '#vsMenu [data-e="1"]'); await openMenu(ai).catch(() => {}); await tap(ai, '#vsMenu [data-e="5"]').catch(() => {}); await sleep(250); } });
  });
  await rec.step('AI: upgrades drawer opens and closes, every tab, pick and train an upgrade', async () => {
    await tap(ai, '#upBtn'); await expect(ai.locator('#dr')).toBeVisible();
    for (const [i, t] of ['cap', 'dep', 'phy', 'str'].entries()) {
      await tap(ai, '#dr .tabs button[data-t="' + t + '"]'); await expect(ai.locator('#dr .tabs button[data-t="' + t + '"]')).toHaveAttribute('aria-selected', 'true');
      await stop(rec, M, 'ai-drawer-' + t, ['ai'], { vps: i ? [P2, L2] : ALL, marker: '#dr .tabs button[data-t="' + t + '"][aria-selected="true"]', ensure: async p => { await openDr(p); await tap(p, '#dr .tabs button[data-t="' + t + '"]'); } });
    }
    await tap(ai, '#drX'); await expect(ai.locator('#dr')).toBeHidden();
    const u = await aiBuyTap(M); rec.note('AI trained ' + u.id + ' for ' + u.c + ' by taps');
    await stop(rec, M, 'ai-drawer-trained', ['ai'], { marker: '#dr', ensure: openDr });
    await closeAll(ai);
  });
  await rec.step('AI: tap the map, region box, push the region', async () => {
    const home = await ev(ai, () => { const H = window.HTCore, h = H.ORIG[H.G.origin].home; return h === 'all' ? -1 : H.RI[h]; });
    let r = await tapRegion(ai, home >= 0 ? home : null);
    await expect(ai.locator('#info > b')).toHaveText(r.name);
    await expect(ai.locator('#info [data-op="push"]')).toBeVisible();
    await stop(rec, M, 'ai-region', ['ai'], { marker: '#info [data-op]', ensure: async p => { await closeAll(p); await tapRegion(p, home >= 0 ? home : null); } });
    r = await tapRegion(ai, home >= 0 ? home : null);
    for (let i = 0; i < 30; i++) { if ((await ai.locator('#info [data-op="push"]').getAttribute('aria-disabled')) !== 'true') break; await clearDecision(lab); await speedUp(lab, { days: 3 }); await sleep(250); }
    const dis = await ai.locator('#info [data-op="push"]').getAttribute('aria-disabled');
    if (dis === 'true') { rec.note('push stayed unavailable: ' + await ai.locator('#info [data-op="push"]').getAttribute('title')); throw new Error('push never became available'); }
    await tap(ai, '#info [data-op="push"]');
    await waitFn(lab, k => window.HTCore.G.def.vsx.pushK === k, r.k, 6000).catch(() => { throw new Error('the lab\'s rules never saw the push into region ' + r.k); });
    await expect(ai.locator('#info .vpush')).toBeVisible({ timeout: 5000 });
    await rec.snap(ai, 'ai-region-pushing', P1, 'ai');
    // plant a copy is not open yet: the tap says why and sends nothing
    const seedOff = await ai.locator('#info [data-op="seed"]').getAttribute('aria-disabled');
    if (seedOff === 'true') { await tapC(ai, '#info [data-op="seed"]'); await expect(ai.locator('#toast')).toContainText(/Needs|Too|Not|Still|copy/); expect(await ev(lab, () => window.HTCore.G.def.vsx.ops.seed)).toBe(0); }
  });
  await rec.step('AI: lie low from the top bar', async () => {
    await expect(ai.locator('#vLow')).toBeVisible();
    for (let i = 0; i < 12 && (await ai.locator('#vLow').getAttribute('aria-disabled')) === 'true'; i++) { await speedUp(lab, { days: 3 }); await sleep(250); }
    await tap(ai, '#vLow');
    await waitFn(lab, () => window.HTCore.G.def.vsx.low === 1, null, 6000);
    await expect(ai.locator('#vLow')).toHaveAttribute('aria-pressed', 'true'); await expect(ai.locator('#vLow')).toHaveText(/^Lie low: on/);
    await stop(rec, M, 'ai-topbar-lielow', ['ai']);
  });
  await rec.step('AI: world report opens, a row selects a region, the sheet closes', async () => {
    const openW = async p => { if (!(await vis(p, '#vsheet[data-kind="world"]'))) { await closeAll(p); await tap(p, '#wBtn'); } };
    await openW(ai); await expect(ai.locator('#vsheet h2')).toHaveText('World report');
    await stop(rec, M, 'ai-world', ['ai'], { marker: '#vsheet[data-kind="world"]', ensure: openW });
    await openW(ai);
    const row = ai.locator('#vsheet .dwr [data-r]').nth(2), k = +(await row.getAttribute('data-r'));
    await tap(ai, row);
    await expect(ai.locator('#vsheet')).toBeHidden(); expect(await ev(ai, () => window.HTCore.sel)).toBe(k);
    await expect(ai.locator('#info > b')).toHaveText(await ev(ai, k => window.HTCore.REG[k].name, k));
    await openW(ai); await tap(ai, '#vsheet [data-esc]'); await expect(ai.locator('#vsheet')).toBeHidden();
  });
  await rec.step('AI: ring, tap just outside and just inside its radius', async () => { await ringTest(M, ai, rec, 'AI p7p'); });
  await rec.step('lab: measures drawer, every tab, fund a measure', async () => {
    await closeAll(lab); await tap(lab, '#upBtn'); await expect(lab.locator('#dr')).toBeVisible();
    const tabs = await ev(lab, () => window.HTDefend.sim.TREES.slice());
    for (const [i, t] of tabs.entries()) {
      await tap(lab, '#dr .tabs button[data-t="' + t + '"]'); await expect(lab.locator('#dr .tabs button[data-t="' + t + '"]')).toHaveAttribute('aria-selected', 'true');
      await stop(rec, M, 'lab-drawer-' + t, ['lab'], { vps: i ? [P2, L2] : ALL, marker: '#dr .tabs button[data-t="' + t + '"][aria-selected="true"]', ensure: async p => { await openDr(p); await tap(p, '#dr .tabs button[data-t="' + t + '"]'); } });
    }
    await tap(lab, '#drX'); await expect(lab.locator('#dr')).toBeHidden();
    const m = await labBuyTap(M); rec.note('lab funded ' + m.id + ' for ' + m.c + ' by taps');
    await stop(rec, M, 'lab-drawer-funded', ['lab'], { marker: '#dr', ensure: openDr });
    await closeAll(lab);
    // the AI player can see that something was done
    await closeAll(ai); await tap(ai, '#wBtn'); await expect(ai.locator('#vsheet .vlab')).toBeVisible();
    const nums = await ai.locator('#vsheet .vlab .num').allTextContents(); expect(nums.reduce((a, b) => a + (+b || 0), 0), 'the AI\'s world report counts the lab\'s measure').toBeGreaterThanOrEqual(1);
    await closeAll(ai);
  });
  await rec.step('lab: tap the map, region box, region sheet, act there', async () => {
    let r = await tapRegion(lab);
    await expect(lab.locator('#info > b')).toHaveText(r.name); await expect(lab.locator('#iAct')).toBeVisible();
    await stop(rec, M, 'lab-region', ['lab'], { marker: '#iAct', ensure: async p => { await closeAll(p); await tapRegion(p); } });
    r = await tapRegion(lab, r.k);
    const openS = async p => { if (!(await vis(p, '#modc #rX'))) { await closeAll(p); if (!(await vis(p, '#iAct'))) await tapRegion(p, r.k); await tap(p, '#iAct'); } };
    await openS(lab); await expect(lab.locator('#modc h2')).toHaveText(r.name);
    await stop(rec, M, 'lab-region-sheet', ['lab'], { marker: '#modc #rX', ensure: openS });
    await openS(lab);
    for (let i = 0; i < 30 && !(await lab.locator('#modc .ch [data-a="audit"]:not([disabled])').count()); i++) { await speedUp(lab, { days: 3 }); await sleep(600); await openS(lab); }
    const acts0 = await ev(lab, () => window.HTCore.G.def.acts || 0);
    await tap(lab, '#modc .ch [data-a="audit"]');
    await waitFn(lab, k => window.HTCore.G.def.aud[k] > window.HTCore.G.day, r.k, 5000).catch(() => { throw new Error('the audit tap did nothing'); });
    await expect(lab.locator('#modc .dnote')).toBeVisible();
    await rec.snap(lab, 'lab-region-sheet-acted', P1, 'lab');
    await tap(lab, '#modc #rX'); await expect(lab.locator('#mod')).toBeHidden();
    // the AI player sees the audit in that region
    await closeAll(ai); const pt = await regionPoint(ai, r.k); if (pt) { await tapXY(ai, pt.x, pt.y); await expect(ai.locator('#info #iSt')).toContainText('Audit under way', { timeout: 6000 }); } else rec.note('region ' + r.k + ' is not on the AI phone\'s screen; audit chip not checked');
  });
  await rec.step('lab: world report, a row opens the region sheet', async () => {
    const openW = async p => { if (!(await vis(p, '#modc #wX'))) { await closeAll(p); await tap(p, '#wBtn'); } };
    await openW(lab); await expect(lab.locator('#modc h2')).toHaveText('World report');
    await stop(rec, M, 'lab-world', ['lab'], { marker: '#modc #wX', ensure: openW });
    await openW(lab);
    const row = lab.locator('#modc .dwr [data-r]').nth(1), k = +(await row.getAttribute('data-r'));
    await tap(lab, row); await expect(lab.locator('#modc #rX')).toBeVisible(); await expect(lab.locator('#modc h2')).toHaveText(await ev(lab, k => window.HTCore.REG[k].name, k));
    await tap(lab, '#modc #rX'); await expect(lab.locator('#mod')).toBeHidden();
  });
  await rec.step('lab: ring, tap just outside and just inside its radius', async () => { await ringTest(M, lab, rec, 'lab p7p'); });
  await rec.step('decision: sheet with a countdown on the lab phone, "The lab is deciding" on the AI phone, a tap answers it', async () => {
    await closeAll(lab); await closeAll(ai);
    let pend = false;
    for (let i = 0; i < 80 && !pend; i++) { const s = await speedUp(lab, { days: 3, decide: false, gap: 80 }); pend = await ev(lab, () => !!window.HTDefend.sim.pending()); if (s.over) break; }
    expect(pend, 'a decision came up').toBe(true);
    await expect(lab.locator('#vsDecT')).toBeVisible({ timeout: 5000 }); await expect(lab.locator('#vsDecT')).toHaveText(/Time to decide: \d+ s/);
    await expect(ai.locator('#vsOvT')).toHaveText('The lab is deciding', { timeout: 5000 });
    const title = await lab.locator('#modc h2').textContent(); await expect(ai.locator('#vsOvP')).toHaveText(title);
    const t0 = +(await lab.locator('#vsDecT').textContent()).match(/(\d+) s/)[1], n0 = +(await ai.locator('#vsOvN').textContent());
    expect(Math.abs(t0 - n0), 'both phones show the same seconds').toBeLessThanOrEqual(1);
    await stop(rec, M, 'lab-decision', ['lab'], { decision: true, marker: '#vsDecT' });
    await stop(rec, M, 'overlay-deciding', ['ai'], { decision: true, marker: '#vsOv' });
    const d0 = (await G(lab)).day, t1 = +(await lab.locator('#vsDecT').textContent()).match(/(\d+) s/)[1];
    expect(t1, 'the countdown counts down').toBeLessThan(t0); expect((await G(ai)).day).toBeLessThanOrEqual(d0);
    if (await vis(lab, '#vsDecT')) { await tap(lab, lab.locator('#modc .ch [data-c]:not([disabled])').first()); }
    await expect(lab.locator('#mod')).toBeHidden({ timeout: 5000 }); await expect(ai.locator('#vsOv')).toBeHidden({ timeout: 5000 });
    await waitFn(lab, d => window.HTCore.G.day > d, d0, 8000); await inStep(M);
  });
  await rec.step('pause: both phones show it, the clock stands still, only the pauser can resume', async () => {
    await closeAll(ai); await closeAll(lab); await clearDecision(lab); await inStep(M);
    await expect(ai.locator('#vsPN')).toHaveText('2');
    await tap(ai, '#vsPause');
    await expect(ai.locator('#vsOvT')).toHaveText('Paused'); await expect(lab.locator('#vsOvT')).toHaveText('Paused', { timeout: 5000 });
    await expect(ai.locator('#vsOvP')).toHaveText('You paused the game.'); await expect(lab.locator('#vsOvP')).toHaveText('Ada paused the game.');
    expect((await overlayOf(ai)).buttons).toEqual(['Resume now']); expect((await overlayOf(lab)).buttons).toEqual([]);
    const d0 = [(await G(ai)).day, (await G(lab)).day];
    await stop(rec, M, 'overlay-paused', ['ai', 'lab'], { overlay: true, decision: true, marker: '#vsOv' });
    expect([(await G(ai)).day, (await G(lab)).day], 'no day passed while paused').toEqual(d0);
    if (!(await vis(ai, '#vsOv'))) throw new Error('the 45 s pause ran out during the pictures');
    await tap(ai, '#vsOvB [data-a="resume"]');
    await expect(ai.locator('#vsOv')).toBeHidden(); await expect(lab.locator('#vsOv')).toBeHidden({ timeout: 5000 });
    await expect(ai.locator('#vsPN')).toHaveText('1');
    await waitFn(lab, d => window.HTCore.G.day > d, d0[1], 8000); await inStep(M);
    await tap(lab, '#vsPause'); await expect(ai.locator('#vsOvP')).toHaveText('Bob paused the game.', { timeout: 5000 }); expect((await overlayOf(ai)).buttons).toEqual([]);
    await tap(lab, '#vsOvB [data-a="resume"]'); await expect(ai.locator('#vsOv')).toBeHidden({ timeout: 5000 }); await inStep(M);
  });
  await rec.step('rotate mid-match: the map, the region box, rings and the strip work in landscape and again in portrait', async () => {
    const wrong = [];
    for (const vp of [L1, P1, L2, P2]) {
      for (const [w, p] of [['ai', ai], ['lab', lab]]) {
        await closeAll(p); await setVp(p, vp); await calm(M);
        const fit = await ev(p, () => { const H = window.HTCore, cv = document.querySelector('#cv').getBoundingClientRect(), mw = document.querySelector('#mapw').getBoundingClientRect(); return { cell: H.cell, cvw: cv.width, cvh: cv.height, mw: mw.width, mh: mh(mw) }; function mh(r) { return r.height; } });
        if (fit.cvh > fit.mh + 1) wrong.push(w + ' ' + vp + ': the map (' + Math.round(fit.cvh) + ' px) is taller than its box (' + Math.round(fit.mh) + ' px)'); if (fit.mh < 120) wrong.push(w + ' ' + vp + ': the map box is only ' + Math.round(fit.mh) + ' px high');
        let r = { name: '(none)' }; try { r = await tapRegion(p); await expect(p.locator('#info > b')).toHaveText(r.name); } catch (e) { wrong.push(w + ' ' + vp + ': region tap: ' + String(e.message).slice(0, 120)); }
        await rec.snap(p, 'rotate-region', vp, w);
        await tap(p, '#upBtn'); await expect(p.locator('#dr')).toBeVisible(); await tap(p, '#drX'); await expect(p.locator('#dr')).toBeHidden();
        await tap(p, '#vsSay'); await expect(p.locator('#vsMenu')).toBeVisible(); const mb = await p.locator('#vsMenu').boundingBox(); if (!(mb.x >= 0 && mb.x + mb.width <= VPS[vp].width + 1 && mb.y + mb.height <= VPS[vp].height + 1)) wrong.push(w + ' ' + vp + ': the Say menu is partly off screen ' + JSON.stringify(mb) + ' in ' + JSON.stringify(VPS[vp]));
        await tap(p, '#vsSay'); await expect(p.locator('#vsMenu')).toBeHidden();
        rec.note('rotate ' + w + ' -> ' + vp + ': cell ' + fit.cell.toFixed(2) + ', map ' + Math.round(fit.cvw) + 'x' + Math.round(fit.cvh) + ' in ' + Math.round(fit.mw) + 'x' + Math.round(fit.mh) + ', region tap ok (' + r.name + ')');
      }
    }
    await setVp(ai, L2); await ringTest(M, ai, rec, 'AI s9l').catch(e => rec.note('ring test at s9l (AI): ' + String(e.message).slice(0, 160)));
    await setVp(lab, L2); await ringTest(M, lab, rec, 'lab s9l').catch(e => rec.note('ring test at s9l (lab): ' + String(e.message).slice(0, 160)));
    await setVp(ai, M.home.get(ai)); await setVp(lab, M.home.get(lab)); await inStep(M);
    expect(wrong, 'what was wrong after a rotation').toEqual([]);
  });
  await noMouse(M, rec);
  rec.save();
  expect(rec.failed()).toEqual([]);
});

/* ================================================================== 3. late game: off-switch sheet, starting the end, end screen, rematch */
test('phone 3: off-switch sheet, start the end with its confirm step, end screen, copy, rematch, leave (Pixel 7 x Pixel 7, local)', async ({ rig }) => {
  test.setTimeout(1500000);
  const rec = new Rec('3-late-game');
  const M = await quickMatch(rig, { device: 'Pixel 7', aRole: 'ai', pace: 'fast' }); rec.M = M;
  const { ai, lab } = M;
  for (const p of [ai, lab]) await ev(p, () => { try { sessionStorage.setItem('vs.tips', 'a1,a2,a3,a4,l1,l2,l3,l4'); } catch (e) {} });

  await rec.step('lab: off-switch armed (bought through the rules from the test side), sheet opens by tap, "Not yet" closes it', async () => {
    let r = null;
    for (let i = 0; i < 150; i++) { await clearDecision(lab); r = await labBuyAll(lab, 'switch'); if (r.armed || r.over) break; const s = await speedUp(lab, { days: 10, gap: 40 }); if (s.over) break; }
    rec.note('off-switch: ' + JSON.stringify(r));
    if (!r.armed) throw new Error('the off-switch was not armed by day ' + r.day + ' (O ' + Math.round(r.O) + '%)');
    await clearDecision(lab); await closeAll(lab);
    await expect(lab.locator('#dfire')).toBeVisible({ timeout: 5000 });
    await expect(ai.locator('#vO b')).toHaveText('Armed', { timeout: 5000 });
    await stop(rec, M, 'play-armed', ['ai', 'lab']);
    const openF = async p => { if (!(await vis(p, '#modc #fX'))) { await closeAll(p); await tap(p, '#dfire'); } };
    await openF(lab); await expect(lab.locator('#modc h2')).toHaveText(/^Shut .+ down\?$/);
    await stop(rec, M, 'lab-fire-sheet', ['lab'], { marker: '#modc #fX', ensure: openF });
    await openF(lab);
    const can = await lab.locator('#fGo').isEnabled(); rec.note('Throw the switch is ' + (can ? 'enabled' : 'disabled (evidence or mandate short)'));
    await tap(lab, '#fX'); await expect(lab.locator('#mod')).toBeHidden(); expect((await G(lab)).over).toBeNull();
  });
  let endA = null, endL = null;
  await rec.step('end screen on both phones tells the same result', async () => {
    await finish(M, rec);
    await toOver(lab);
    [endA, endL] = await Promise.all([waitForEnd(ai, { timeout: 30000 }), waitForEnd(lab, { timeout: 30000 })]);
    rec.note('end: AI phone "' + endA.end.title + '" / ' + endA.end.how + ' | lab phone "' + endL.end.title + '" / ' + endL.end.how);
    expect(endA.end.winner).toBe(endL.end.winner);
    if (endA.end.winner) { expect(endA.end.result).toBe(endA.end.winner === 'ai' ? 'won' : 'lost'); expect(endL.end.result).toBe(endL.end.winner === 'lab' ? 'won' : 'lost'); }
    await expect(ai.locator('#vsEAi')).toContainText('Ada'); await expect(lab.locator('#vsELab')).toContainText('Bob');
    expect(await ai.locator('#vsS1').textContent()).toBe(await lab.locator('#vsS1').textContent());
    await stop(rec, M, 'end', ['ai', 'lab'], { marker: '#vsEHow', decision: true });
  });
  await rec.step('end screen: Copy result fills the clipboard, Post on X carries the same words', async () => {
    for (const [w, p] of [['ai', ai], ['lab', lab]]) {
      await tap(p, '#cpy'); await expect(p.locator('#cpy')).toHaveText('Copied');
      const clip = await ev(p, () => navigator.clipboard.readText()); expect(clip).toMatch(/MISALIGNED/); expect(clip).toMatch(w === 'ai' ? /^I played the AI/ : /^I ran the lab/);
      const href = await p.locator('#shr').getAttribute('href'); expect(decodeURIComponent(href.split('text=')[1])).toBe(clip);
      rec.note(w + ' share text (' + clip.length + ' chars): ' + clip);
    }
    await stop(rec, M, 'end-copied', ['ai'], { vps: [P2], marker: '#vsEHow', decision: true });
  });
  await rec.step('rematch: one asks, the other sees it, both agree, sides swap in the lobby', async () => {
    await tap(lab, '#vsRe'); await expect(lab.locator('#vsRe')).toHaveText('Cancel rematch'); await expect(ai.locator('#vsReS')).toHaveText(/Bob wants a rematch/, { timeout: 5000 });
    await stop(rec, M, 'end-rematch-asked', ['ai', 'lab'], { marker: '#vsEHow', decision: true });
    await tap(ai, '#vsRe');
    await expect(ai.locator('#vsCodeBig')).toBeVisible({ timeout: 8000 }); await expect(lab.locator('#vsCodeBig')).toBeVisible({ timeout: 8000 });
    await expect(ai.locator('#vsMeRole')).toHaveText('The lab'); await expect(lab.locator('#vsMeRole')).toHaveText('The AI'); await expect(ai.locator('#vsLast')).toBeVisible();
    await stop(rec, { a: ai, b: lab, home: M.home }, 'lobby-rematch', ['a', 'b'], { marker: '#vsReady' });
  });
  await rec.step('second game with the sides swapped starts; the lab leaving mid-game ends it for the other', async () => {
    await tap(ai, '#vsReady'); await tap(lab, '#vsReady');
    const [sa, sl] = await Promise.all([waitForPlay(ai), waitForPlay(lab)]); expect(sa.vs).toBe('lab'); expect(sl.vs).toBe('ai');
    const M2 = Object.assign({}, M, { ai: lab, lab: ai }); rec.M = M2; await inStep(M2);
    await stop(rec, M2, 'play-game2', ['ai', 'lab'], { vps: [P1, L2] });
    const u = await aiBuyTap(M2); rec.note('game 2: the other phone, now the AI, trained ' + u.id + ' by taps'); await closeAll(M2.ai);
    await tap(M2.lab, '#vsQuit'); await tap(M2.lab, '#vsQuit');
    await expect(M2.lab.locator('#modc [data-m="vs"]')).toBeVisible({ timeout: 10000 });
    await expect(M2.ai.locator('#vsEHow, #vsOv:not([hidden])').first()).toBeVisible({ timeout: 15000 });
    const st = await state(M2.ai); rec.note('AI phone after the lab left: ' + JSON.stringify(st.end || st.overlay));
    await stop(rec, M2, 'end-abandoned', ['ai'], { marker: '#vsEHow', decision: true });
    await expect(M2.ai.locator('#modc h2')).toHaveText('Match abandoned'); await expect(M2.ai.locator('#vsRe')).toBeDisabled();
    await tap(M2.ai, '#vsMenuB'); await expect(M2.ai.locator('#modc [data-m="vs"]')).toBeVisible({ timeout: 10000 });
  });
  await noMouse(M, rec);
  rec.save();
  expect(rec.failed()).toEqual([]);
});

/* ================================================================== 4. small phone held sideways from the first page load */
test('phone 4: Galaxy S9+ landscape from the first load, join by link, play, rotate to portrait and back, end (local)', async ({ rig }) => {
  test.setTimeout(900000);
  const rec = new Rec('4-s9-landscape');
  const NAT = [L2];
  let M = null;
  await rec.step('create, join by link, lobby, start: all in landscape on a 658 x 320 screen', async () => {
    M = await newSession(rig, { device: 'Galaxy S9+', orientation: 'landscape' });
    const { a, b } = M;
    expect(a.viewportSize()).toEqual(VPS[L2]);
    await toEntry(M, a); await rec.snap(a, 'menu', L2, 'a'); await tap(a, '#modc [data-m="vs"]'); await rec.snap(a, 'entry', L2, 'a');
    await type(a, '#vsName', 'Ada'); await tap(a, '#vsCreate'); M.code = await lobbyCode(a); await rec.snap(a, 'lobby-alone', L2, 'a');
    await loadGame(b, urlOf(M, 'room=' + M.code)); await expect(b.locator('#vsJoinC')).toBeVisible({ timeout: 15000 }); await rec.snap(b, 'join-confirm', L2, 'b');
    await type(b, '#vsName', 'Bob'); await tap(b, '#vsJoinC'); await lobbyCode(b); await linked(a); await linked(b);
    await tap(a, '#vsRoles [data-r="lab"]'); await expect(b.locator('#vsMeRole')).toHaveText('The AI');
    await type(b, '#vsAiNm', 'HAL'); await tap(b, b.locator('#vsOrig [data-o]').first()); await tap(a, '#vsPace [data-pace="std"]');
    await rec.snap(a, 'lobby', L2, 'a'); await rec.snap(b, 'lobby', L2, 'b');
    await sleep(400);
    await tap(b, '#vsReady'); await tap(a, '#vsReady');
    await expect(a.locator('#vsOvT')).toHaveText('Get ready', { timeout: 5000 }); await rec.snap(a, 'countdown', L2, 'a');
    await Promise.all([waitForPlay(a), waitForPlay(b)]); M.ai = b; M.lab = a; rec.M = M; await inStep(M);
    expect(await ev(M.lab, () => window.HTCore.G.name)).toBe('HAL');
  });
  if (!M || !M.ai) { rec.save(); expect(rec.failed()).toEqual([]); return; }
  const { ai, lab } = M;
  await rec.step('landscape: tip, play screen, toasts', async () => {
    await ai.locator('#vsTip').waitFor({ state: 'visible', timeout: 20000 }).catch(() => rec.note('no tip on the AI phone within 20 s'));
    await stop(rec, M, 'tip', ['ai', 'lab'], { vps: NAT }); for (const p of [ai, lab]) if (await vis(p, '#vsTipX')) await tap(p, '#vsTipX');
    await stop(rec, M, 'play', ['ai', 'lab'], { vps: NAT });
    await stop(rec, M, 'play-toasts', ['ai', 'lab'], { vps: NAT, pre: async p => { await toastNow(p, TOASTS); await sleep(120); } });
  });
  await rec.step('landscape: the AI trains by taps, the lab funds by taps', async () => {
    const u = await aiBuyTap(M); await rec.snap(ai, 'ai-drawer-trained', L2, 'ai'); await closeAll(ai);
    const m = await labBuyTap(M); await rec.snap(lab, 'lab-drawer-funded', L2, 'lab'); await closeAll(lab);
    rec.note('landscape buys: ' + u.id + ', ' + m.id);
  });
  await rec.step('landscape: region box and operations (AI), region sheet (lab)', async () => {
    const r = await tapRegion(ai); await expect(ai.locator('#info > b')).toHaveText(r.name); await rec.snap(ai, 'ai-region', L2, 'ai');
    const ob = await ai.locator('#info [data-op="push"]').boundingBox(); expect(ob, 'the push button is on screen').not.toBeNull();
    await tapC(ai, '#info [data-op="push"]'); await sleep(300); await rec.snap(ai, 'ai-region-after-push-tap', L2, 'ai');
    const r2 = await tapRegion(lab); await rec.snap(lab, 'lab-region', L2, 'lab'); await tap(lab, '#iAct'); await expect(lab.locator('#modc h2')).toHaveText(r2.name);
    await rec.snap(lab, 'lab-region-sheet', L2, 'lab'); await tap(lab, '#modc #rX');
  });
  await rec.step('landscape: rings on both phones', async () => { await ringTest(M, ai, rec, 'AI s9l fresh'); await ringTest(M, lab, rec, 'lab s9l fresh'); });
  await rec.step('landscape: pause from the lab phone, resume', async () => {
    await closeAll(ai); await closeAll(lab); await clearDecision(lab); await inStep(M);
    await tap(lab, '#vsPause'); await expect(ai.locator('#vsOvT')).toHaveText('Paused', { timeout: 5000 });
    await rec.snap(ai, 'overlay-paused', L2, 'ai'); await rec.snap(lab, 'overlay-paused', L2, 'lab');
    await tap(lab, '#vsOvB [data-a="resume"]'); await inStep(M);
  });
  await rec.step('rotate both phones to portrait mid-match and back: both layouts recover, taps still land', async () => {
    for (const vp of [P2, L2]) for (const [w, p] of [['ai', ai], ['lab', lab]]) {
      await closeAll(p); await clearDecision(lab); await setVp(p, vp); await rec.snap(p, 'rotated-play', vp, w);
      const r = await tapRegion(p); await expect(p.locator('#info > b')).toHaveText(r.name);
      await tap(p, '#upBtn'); await expect(p.locator('#dr')).toBeVisible(); await rec.snap(p, 'rotated-drawer', vp, w); await tap(p, '#drX');
      await clearDecision(lab); await tap(p, '#wBtn'); await expect(p.locator('#modc h2')).toHaveText('World report'); await rec.snap(p, 'rotated-world', vp, w); await closeAll(p);
    }
    await inStep(M);
  });
  await rec.step('landscape: decision sheet and the AI\'s waiting screen', async () => {
    let pend = false;
    for (let i = 0; i < 80 && !pend; i++) { const s = await speedUp(lab, { days: 3, decide: false, gap: 80 }); pend = await ev(lab, () => !!window.HTDefend.sim.pending()); if (s.over) break; }
    expect(pend).toBe(true);
    await expect(lab.locator('#vsDecT')).toBeVisible({ timeout: 5000 }); await expect(ai.locator('#vsOvT')).toHaveText('The lab is deciding', { timeout: 5000 });
    await rec.snap(lab, 'lab-decision', L2, 'lab'); await rec.snap(ai, 'overlay-deciding', L2, 'ai');
    await tap(lab, lab.locator('#modc .ch [data-c]:not([disabled])').first()); await inStep(M);
  });
  await rec.step('landscape: end screen on both, leave to the menu', async () => {
    await finish(M, rec); await toOver(lab);
    const [ea, el] = await Promise.all([waitForEnd(ai, { timeout: 30000 }), waitForEnd(lab, { timeout: 30000 })]);
    expect(ea.end.winner).toBe(el.end.winner); rec.note('end: ' + ea.end.title + ' / ' + el.end.title + ' (' + el.end.how + ')');
    await stop(rec, M, 'end', ['ai', 'lab'], { vps: NAT, marker: '#vsEHow', decision: true });
    await tap(ai, '#vsMenuB'); await expect(ai.locator('#modc [data-m="vs"]')).toBeVisible({ timeout: 10000 });
    await expect(lab.locator('#vsReS')).toHaveText(/has left/, { timeout: 8000 }); await expect(lab.locator('#vsRe')).toBeDisabled();
    await rec.snap(lab, 'end-other-left', L2, 'lab');
    await tap(lab, '#vsMenuB'); await expect(lab.locator('#modc [data-m="vs"]')).toBeVisible({ timeout: 10000 });
  });
  await noMouse(M, rec);
  rec.save();
  expect(rec.failed()).toEqual([]);
});

/* ================================================================== 5 + 6. phone against a desktop */
async function phoneVsDesktop(rig, rec, transport) {
  const M = await quickMatch(rig, { device: 'Pixel 7', desktop: 'b', aRole: 'ai', transport, pace: 'std' }); rec.M = M;
  const { ai, lab } = M;   // phone = AI, desktop = lab
  await rec.step('in play on both, clocks agree', async () => {
    expect(isPhone(ai)).toBe(true); expect(isPhone(lab)).toBe(false);
    rec.note('phone ' + JSON.stringify(ai.viewportSize()) + ' touch points ' + await ev(ai, () => navigator.maxTouchPoints) + ' | desktop ' + JSON.stringify(lab.viewportSize()) + (transport === 'local' ? ' (same emulated context as the phone: mobile user agent, mouse input)' : ' touch points ' + await ev(lab, () => navigator.maxTouchPoints)));
    if (transport === 'peer') { const p = await icePath(ai, { timeout: 10000 }); rec.note('link: ' + JSON.stringify(p)); expect(['direct', 'relayed']).toContain(p.kind); }
    await waitFn(lab, () => window.HTCore.G.day >= 2, null, 20000); await inStep(M);
    await rec.snap(ai, 'play', P1, 'ai-phone'); await rec.snap(lab, 'play', 'desk', 'lab-desktop');
  });
  await rec.step('phone (AI) trains by taps; desktop (lab) funds by clicks; each shows on the other side', async () => {
    const u = await aiBuyTap(M); await closeAll(ai); const m = await labBuyTap(M); await closeAll(lab); rec.note('trained ' + u.id + ', funded ' + m.id);
    await clearDecision(lab); await waitFn(ai, () => { const v = document.querySelector('#vsOv'); return !v || v.hidden; }, null, 40000);
    await tap(ai, '#wBtn'); const nums = await ai.locator('#vsheet .vlab .num').allTextContents(); expect(nums.reduce((a, b) => a + (+b || 0), 0)).toBeGreaterThanOrEqual(1); await closeAll(ai);
  });
  await rec.step('phone: region tap and push; ring by tap', async () => {
    const home = await ev(ai, () => { const H = window.HTCore, h = H.ORIG[H.G.origin].home; return h === 'all' ? -1 : H.RI[h]; });
    const r = await tapRegion(ai, home >= 0 ? home : null);
    for (let i = 0; i < 30 && (await ai.locator('#info [data-op="push"]').getAttribute('aria-disabled')) === 'true'; i++) { await clearDecision(lab); await speedUp(lab, { days: 3 }); await sleep(250); }
    await clearDecision(lab); await waitFn(ai, () => { const v = document.querySelector('#vsOv'); return !v || v.hidden; }, null, 40000);
    await tap(ai, '#info [data-op="push"]'); await waitFn(lab, k => window.HTCore.G.def.vsx.pushK === k, r.k, 8000);
    await ringTest(M, ai, rec, 'AI phone vs desktop');
  });
  await rec.step('pause from the desktop shows on the phone; a line from the phone shows on the desktop', async () => {
    await closeAll(ai); await closeAll(lab); await clearDecision(lab); await inStep(M);
    await tap(lab, '#vsPause'); await expect(ai.locator('#vsOvT')).toHaveText('Paused', { timeout: 8000 }); await expect(ai.locator('#vsOvP')).toHaveText('Bob paused the game.');
    await rec.snap(ai, 'overlay-paused', P1, 'ai-phone');
    await tap(lab, '#vsOvB [data-a="resume"]'); await expect(ai.locator('#vsOv')).toBeHidden({ timeout: 8000 }); await inStep(M);
    await tap(ai, '#vsSay'); await tap(ai, '#vsMenu [data-e="7"]'); await expect(lab.locator('#vsBub')).toHaveText('Ada: Good game.', { timeout: 8000 });
  });
  await rec.step('decision on the desktop holds the phone, then both go on', async () => {
    let pend = false;
    for (let i = 0; i < 80 && !pend; i++) { const s = await speedUp(lab, { days: 3, decide: false, gap: 80 }); pend = await ev(lab, () => !!window.HTDefend.sim.pending()); if (s.over) break; }
    expect(pend).toBe(true);
    await expect(ai.locator('#vsOvT')).toHaveText('The lab is deciding', { timeout: 8000 }); await rec.snap(ai, 'overlay-deciding', P1, 'ai-phone');
    await tap(lab, lab.locator('#modc .ch [data-c]:not([disabled])').first()); await inStep(M);
  });
  return M;
}
test('phone 5: Pixel 7 (AI, taps) against a desktop-size page (lab, mouse), then swapped by rematch (local)', async ({ rig }) => {
  test.setTimeout(900000);
  const rec = new Rec('5-phone-vs-desktop-local');
  const M = await phoneVsDesktop(rig, rec, 'local');
  const { ai, lab } = M;
  let swapped = false;
  await rec.step('end, same result on both, rematch swaps: the phone now runs the lab', async () => {
    await finish(M, rec); await toOver(lab);
    const [ea, el] = await Promise.all([waitForEnd(ai, { timeout: 30000 }), waitForEnd(lab, { timeout: 30000 })]); expect(ea.end.winner).toBe(el.end.winner);
    await rec.snap(ai, 'end', P1, 'ai-phone'); await rec.snap(lab, 'end', 'desk', 'lab-desktop');
    await tap(ai, '#vsRe'); await expect(lab.locator('#vsReS')).toHaveText(/Ada wants a rematch/, { timeout: 5000 }); await tap(lab, '#vsRe');
    await expect(ai.locator('#vsMeRole')).toHaveText('The lab', { timeout: 8000 }); await expect(lab.locator('#vsMeRole')).toHaveText('The AI');
    await tap(ai, '#vsReady'); await tap(lab, '#vsReady'); const [sa, sl] = await Promise.all([waitForPlay(ai), waitForPlay(lab)]); expect(sa.vs).toBe('lab'); expect(sl.vs).toBe('ai');
    swapped = true;
  });
  const M2 = Object.assign({}, M, { ai: lab, lab: ai });
  if (swapped) {
    await rec.step('game 2: phone (lab) funds by taps, acts in a region, answers a decision; desktop (AI) trains by clicks', async () => {
      rec.M = M2; await inStep(M2); await rec.snap(M2.lab, 'play-game2', P1, 'lab-phone');
      const m = await labBuyTap(M2); await closeAll(M2.lab); const u = await aiBuyTap(M2); await closeAll(M2.ai); rec.note('game 2: funded ' + m.id + ', trained ' + u.id);
      await clearDecision(M2.lab);
      const r = await tapRegion(M2.lab); await tap(M2.lab, '#iAct'); await expect(M2.lab.locator('#modc h2')).toHaveText(r.name);
      for (let i = 0; i < 30 && !(await M2.lab.locator('#modc .ch [data-a="audit"]:not([disabled])').count()); i++) { await speedUp(M2.lab, { days: 3 }); await sleep(600); }
      await tap(M2.lab, '#modc .ch [data-a="audit"]'); await waitFn(M2.lab, k => window.HTCore.G.def.aud[k] > window.HTCore.G.day, r.k, 5000); await tap(M2.lab, '#modc #rX');
      await ringTest(M2, M2.lab, rec, 'lab phone vs desktop');
      let pend = false;
      for (let i = 0; i < 80 && !pend; i++) { const s = await speedUp(M2.lab, { days: 3, decide: false, gap: 80 }); pend = await ev(M2.lab, () => !!window.HTDefend.sim.pending()); if (s.over) break; }
      expect(pend).toBe(true); await expect(M2.ai.locator('#vsOvT')).toHaveText('The lab is deciding', { timeout: 8000 });
      await rec.snap(M2.lab, 'lab-decision', P1, 'lab-phone');
      await tap(M2.lab, M2.lab.locator('#modc .ch [data-c]:not([disabled])').first()); await inStep(M2);
    });
    await rec.step('game 2: the phone leaves, the desktop is told', async () => {
      await closeAll(M2.lab); await clearDecision(M2.lab); await tap(M2.lab, '#vsQuit'); await tap(M2.lab, '#vsQuit');
      await expect(M2.lab.locator('#modc [data-m="vs"]')).toBeVisible({ timeout: 10000 });
      await expect(M2.ai.locator('#modc h2')).toHaveText('Match abandoned', { timeout: 15000 });
    });
  }
  await noMouse(M, rec);
  rec.save();
  expect(rec.failed()).toEqual([]);
});
test('phone 6: Pixel 7 (AI, taps) against a real desktop context over the PeerJS broker', async ({ rig }) => {
  test.setTimeout(900000);
  const rec = new Rec('6-phone-vs-desktop-peer');
  const M = await phoneVsDesktop(rig, rec, 'peer');
  const { ai, lab } = M;
  await rec.step('phone in the background for 20 s (frozen): the desktop waits, then both go on and agree', async () => {
    await closeAll(ai); await closeAll(lab); await clearDecision(lab); await inStep(M);
    const t = await background(M, ai, lab, 20000, rec, 'peer-ai-20s');
    expect(t.recovered, JSON.stringify(t.after)).toBe(true);
    await inStep(M, 3);
  });
  await rec.step('end over the real link: same result on both, the phone leaves by tap', async () => {
    await finish(M, rec); await toOver(lab);
    const [ea, el] = await Promise.all([waitForEnd(ai, { timeout: 30000 }), waitForEnd(lab, { timeout: 30000 })]); expect(ea.end.winner).toBe(el.end.winner);
    rec.note('end: ' + ea.end.title + ' / ' + el.end.title);
    await rec.snap(ai, 'end', P1, 'ai-phone');
    await tap(ai, '#vsMenuB'); await expect(ai.locator('#modc [data-m="vs"]')).toBeVisible({ timeout: 10000 });
    await expect(lab.locator('#vsReS')).toHaveText(/has left/, { timeout: 10000 });
  });
  await noMouse(M, rec);
  rec.save();
  expect(rec.failed()).toEqual([]);
});

/* ================================================================== 7 + 8. the phone goes to the background */
/* Freeze `page` for ms the way a phone does to a tab that is not in front: visibility hidden, then the page lifecycle state 'frozen'
 * (no timers, no events), then 'active' and visible again. Returns what the other page showed meanwhile, once a second. */
async function background(M, page, other, ms, rec, label) {
  const cdp = await page.context().newCDPSession(page);
  const before = { page: await G(page), other: await G(other) };
  // visibility: headless Chromium keeps every page "visible"; tell the page it is hidden the way the browser would
  await ev(page, () => { Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' }); Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange')); });
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: false }).catch(() => {});
  /* setWebLifecycleState('frozen') does nothing to a page headless Chromium counts as visible (the clock ran on), so the page is stopped in the debugger:
   * no timers, no events, no messages until it is let go, then everything that waited comes at once and the clock has jumped */
  await cdp.send('Debugger.enable'); const stopped = new Promise(r => cdp.once('Debugger.paused', r));
  await cdp.send('Debugger.pause'); await Promise.race([stopped, sleep(8000).then(() => { throw new Error('the page could not be frozen'); })]);
  const t0 = Date.now(), seen = [];
  let lastKey = '';
  while (Date.now() - t0 < ms) {
    const s = await state(other).catch(() => null), g = await G(other).catch(() => null);
    const o = s && s.overlay, key = (o ? o.title + '|' + o.text + '|' + o.buttons.join(',') : s && s.end ? 'END ' + s.end.title : 'play') + '|' + (s && s.hud ? s.hud.net : '');
    if (key !== lastKey) { lastKey = key; seen.push({ t: Math.round((Date.now() - t0) / 1000), day: g && g.day, shows: key, count: o ? o.count : '' });
      if (rec && o) await rec.snap(other, 'bg-' + label + '-' + String(o.title).replace(/[^A-Za-z]+/g, '-').toLowerCase() + (o.buttons.length ? '-' + o.buttons.length + 'btn' : ''), 'home', 'other'); }
    await sleep(1000);
  }
  const atEnd = { other: await G(other).catch(() => null), shows: lastKey };
  await cdp.send('Debugger.resume'); await cdp.send('Debugger.disable').catch(() => {});
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
  await ev(page, () => { delete document.visibilityState; delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
  const t1 = Date.now(), back = [];
  let ok = false, lk = '';
  const show = s => !s ? 'gone' : s.overlay ? s.overlay.title : s.end ? 'END ' + s.end.title : s.inGame ? 'play' : (s.modalTitle || 'menu');
  while (Date.now() - t1 < 45000) {
    const [sp, so, gp, go] = await Promise.all([state(page).catch(() => null), state(other).catch(() => null), G(page).catch(() => null), G(other).catch(() => null)]);
    const k = show(sp) + ' / ' + show(so);
    if (k !== lk) { lk = k; back.push({ t: Math.round((Date.now() - t1) / 100) / 10, shows: k, days: [gp && gp.day, go && go.day] }); }
    if (k === 'play / play' && gp && go && Math.abs(gp.day - go.day) <= 2 && go.day > (atEnd.other ? atEnd.other.day : 0)) { ok = true; back.push({ t: Math.round((Date.now() - t1) / 100) / 10, shows: 'both playing, days agree', days: [gp.day, go.day] }); break; }
    if (sp && so && !sp.inGame && !so.inGame && !sp.overlay && !so.overlay) break;
    await sleep(500);
  }
  await cdp.detach().catch(() => {});
  const out = { label, ms, before, during: seen, atEnd, after: back, recovered: ok, snap: await ev(page, k => !!sessionStorage.getItem(k), SEL.snapKey).catch(() => null) };
  if (rec) { rec.note('background ' + label + ': while frozen the other player saw ' + JSON.stringify(seen)); rec.note('background ' + label + ': after coming back (this phone / other) ' + JSON.stringify(back) + ' recovered=' + ok); }
  return out;
}
for (const role of ['ai', 'lab']) {
  test('phone ' + (role === 'ai' ? 7 : 8) + ': the ' + role + ' phone goes to the background for 20 s and for 60 s mid-match (Pixel 7 x Pixel 7, local)', async ({ rig }) => {
    test.setTimeout(900000);
    const rec = new Rec((role === 'ai' ? 7 : 8) + '-background-' + role);
    const M = await quickMatch(rig, { device: 'Pixel 7', aRole: 'ai', pace: 'std' });
    const bg = M[role], other = role === 'ai' ? M.lab : M.ai;
    for (const p of [M.ai, M.lab]) await ev(p, () => { try { sessionStorage.setItem('vs.tips', 'a1,a2,a3,a4,l1,l2,l3,l4'); } catch (e) {} });
    await waitFn(M.lab, () => window.HTCore.G.day >= 3, null, 20000); await inStep(M);
    let r20 = null, r60 = null;
    await rec.step('20 s in the background: the other phone says so, the game does not run ahead, both come back and agree', async () => {
      await clearDecision(M.lab); await inStep(M);
      r20 = await background(M, bg, other, 20000, rec, role + '-20s');
      const lost = r20.during.find(x => /Link lost/.test(x.shows)); expect(lost, 'the other phone shows "Link lost" while this one is frozen').toBeTruthy();
      rec.note('"Link lost" came ' + lost.t + ' s after the freeze');
      const adv = (r20.atEnd.other ? r20.atEnd.other.day : 0) - r20.before.other.day; rec.note('game days that passed on the other phone during the 20 s: ' + adv);
      expect(adv, 'the clock stops within a few seconds').toBeLessThanOrEqual(14);
      expect(r20.recovered, 'both phones back in play with the same day: ' + JSON.stringify(r20.after)).toBe(true);
      await inStep(M);
      const u = await aiBuyTap(M); await closeAll(M.ai); rec.note('after the 20 s the AI can still train by tap: ' + u.id);
    });
    await rec.step('60 s in the background: what both players see, and whether the match comes back', async () => {
      await closeAll(M.ai); await closeAll(M.lab); await clearDecision(M.lab); await inStep(M);
      r60 = await background(M, bg, other, 60000, rec, role + '-60s');
      const sa = await state(M.ai), sl = await state(M.lab);
      rec.note('60 s, final: AI phone ' + JSON.stringify(sa.overlay || sa.end || { inGame: sa.inGame, modal: sa.modalTitle, msg: sa.message }) + ' | lab phone ' + JSON.stringify(sl.overlay || sl.end || { inGame: sl.inGame, modal: sl.modalTitle, msg: sl.message }));
      await rec.snap(M.ai, 'bg-' + role + '-60s-final', 'home', 'ai'); await rec.snap(M.lab, 'bg-' + role + '-60s-final', 'home', 'lab');
      expect(r60.recovered, '60 s away: both phones back in play with the same day. Seen after coming back: ' + JSON.stringify(r60.after)).toBe(true);
    });
    await rec.step('days missed while frozen are not played all at once when the phone comes back', async () => {
      for (const [n, r] of [['20 s', r20], ['60 s', r60]]) { if (!r) continue; const last = r.after[r.after.length - 1], from = Math.max(r.before.other.day, r.atEnd.other ? r.atEnd.other.day : 0), jump = last.days[1] - from; rec.note(n + ': ' + jump + ' days went by in the first ' + last.t + ' s after the return'); expect(jump, n + ' away, then ' + jump + ' game days in ' + last.t + ' s').toBeLessThanOrEqual(5 + Math.ceil(last.t * 1.2)); }
    });
    fs.writeFileSync(path.join(DIR, rec.name + '-timeline.json'), JSON.stringify({ r20, r60 }, null, 1));
    await noMouse(M, rec);
    rec.save();
    expect(rec.failed()).toEqual([]);
  });
}

for (const role of ['ai', 'lab']) {
  test('phone peer ' + role + ': the ' + role + ' phone is frozen for 60 s on a real WebRTC link (Pixel 7 x Pixel 7, peer)', async ({ rig }) => {
    test.setTimeout(600000);
    const rec = new Rec('9-background-peer-' + role);
    const M = await quickMatch(rig, { device: 'Pixel 7', aRole: 'ai', pace: 'std', transport: 'peer' });
    const bg = M[role], other = role === 'ai' ? M.lab : M.ai;
    await waitFn(M.lab, () => window.HTCore.G.day >= 3, null, 20000); await inStep(M);
    await rec.step('30 s in the background over the real link', async () => {
      const r = await background(M, bg, other, 30000, rec, 'peer-' + role + '-30s'); expect(r.recovered, JSON.stringify(r.after)).toBe(true); await calm(M); await inStep(M, 3);
    });
    await rec.step('60 s in the background over the real link', async () => {
      const r = await background(M, bg, other, 60000, rec, 'peer-' + role + '-60s');
      await rec.snap(M.ai, 'bg-final', 'home', 'ai'); await rec.snap(M.lab, 'bg-final', 'home', 'lab');
      expect(r.during.find(x => /Link lost/.test(x.shows)), 'the other phone says the link is lost').toBeTruthy();
      expect(r.recovered, JSON.stringify(r.after)).toBe(true);
      await inStep(M, 3); const u = await aiBuyTap(M); rec.note('after it the AI trained ' + u.id);
    });
    await noMouse(M, rec); rec.save(); expect(rec.failed()).toEqual([]);
  });
}

/* ================================================================== 3b. the AI starts the end */
test('phone 3b: the AI starts the end: top-bar button, sheet, confirm step, the last meter, end screen (Pixel 7 x Pixel 7, local)', async ({ rig }) => {
  test.setTimeout(1500000);
  const rec = new Rec('3b-start-the-end');
  const M = await quickMatch(rig, { device: 'Pixel 7', aRole: 'ai', pace: 'slow' }); rec.M = M;
  const { ai, lab } = M;
  for (const p of [ai, lab]) await ev(p, () => { try { sessionStorage.setItem('vs.tips', 'a1,a2,a3,a4,l1,l2,l3,l4'); } catch (e) {} });
  await rec.step('AI: "Start the end" appears, the sheet lists the ways, a way asks to confirm, "Pick another way" goes back, "Start it" starts', async () => {
    const r = await finish(M, rec, { stopAtFin: true, keepLab: true });
    rec.note('AI growth: ' + JSON.stringify(r));
    if (!r || r.over || !r.ok) throw new Error('the AI never held enough of the world to start the end: ' + JSON.stringify(r));
    await clearDecision(lab); await closeAll(ai);
    await expect(ai.locator('#vEnd')).toBeVisible({ timeout: 6000 });
    await stop(rec, M, 'ai-topbar-end', ['ai'], { marker: '#vEnd' });
    const openE = async p => { if (!(await vis(p, '#vsheet[data-kind="end"]'))) { await closeAll(p); await tap(p, '#vEnd'); } };
    await openE(ai); await expect(ai.locator('#vsheet h2')).toHaveText('Start the end');
    await stop(rec, M, 'ai-end-sheet', ['ai'], { marker: '#vsheet[data-kind="end"]', ensure: openE });
    await openE(ai);
    const way = ai.locator('#vsheet .ch [data-m]:not([disabled])').first(), mid = await way.getAttribute('data-m');
    for (let i = 0; i < 4; i++) { await openE(ai); try { await way.tap({ timeout: 2500 }); break; } catch (e) { if (i === 3) throw e; await calm(M); } }   // a decision can close the sheet under our finger
    await expect(ai.locator('#vsheet h2')).toHaveText(/^End it with .+\?$/); await expect(ai.locator('#vsheet [data-yes]')).toBeEnabled();
    expect((await G(lab)).fin, 'choosing a way starts nothing').toBeNull();
    const openC = async p => { await openE(p); if (!(await vis(p, '#vsheet [data-yes]'))) await tap(p, p.locator('#vsheet .ch [data-m]:not([disabled])').first()); };
    await stop(rec, M, 'ai-end-confirm', ['ai'], { marker: '#vsheet [data-yes]', ensure: openC });
    await openC(ai);
    await tap(ai, '#vsheet [data-back]'); await expect(ai.locator('#vsheet h2')).toHaveText('Start the end');
    await tap(ai, '#vsheet [data-esc]'); await expect(ai.locator('#vsheet')).toBeHidden(); expect((await G(lab)).fin).toBeNull();
    await openC(ai); const m2 = await ev(ai, () => { const h = document.querySelector('#vsheet h2'); return h ? h.textContent : ''; });
    await tap(ai, '#vsheet [data-yes]');
    await waitFn(lab, () => !!window.HTCore.G.def.fin, null, 8000).catch(() => { throw new Error('"Start it" did not start the end on the lab side'); });
    await expect(ai.locator('#vX')).toBeVisible({ timeout: 6000 }); await expect(lab.locator('#dX')).toBeVisible({ timeout: 6000 }); await expect(ai.locator('#vEnd')).toBeHidden();
    rec.note('the end was started by taps: ' + m2 + ' (first way offered: ' + mid + ')');
    await stop(rec, M, 'play-the-end', ['ai', 'lab']);
    if (await running(lab)) { await closeAll(ai); await tap(ai, '#wBtn'); if (await vis(ai, '#vsheet')) await stop(rec, M, 'ai-world-late', ['ai'], { vps: [P1, L2], marker: '#vsheet[data-kind="world"]' }); await closeAll(ai); }
  });

  await rec.step('end screen after the end ran its course: same result on both phones', async () => {
    await toOver(lab);
    const [ea, el] = await Promise.all([waitForEnd(ai, { timeout: 30000 }), waitForEnd(lab, { timeout: 30000 })]);
    rec.note('end: AI phone "' + ea.end.title + '" / ' + ea.end.how + ' | lab phone "' + el.end.title + '" / ' + el.end.how);
    expect(ea.end.winner).toBe(el.end.winner);
    await stop(rec, M, 'end-after-the-end', ['ai', 'lab'], { marker: '#vsEHow', decision: true });
    await tap(ai, '#vsMenuB'); await expect(ai.locator('#modc [data-m="vs"]')).toBeVisible({ timeout: 10000 });
    await tap(lab, '#vsMenuB'); await expect(lab.locator('#modc [data-m="vs"]')).toBeVisible({ timeout: 10000 });
  });
  await noMouse(M, rec);
  rec.save();
  expect(rec.failed()).toEqual([]);
});

/* ================================================================== 4b. is the play screen still? 90 animation frames at each size */
test('phone 4b: the play screen holds still at each size, and the map keeps room (Pixel 7 x Pixel 7, local)', async ({ rig }) => {
  test.setTimeout(400000);
  const rec = new Rec('4b-still');
  const M = await quickMatch(rig, { device: 'Pixel 7', aRole: 'ai', pace: 'slow' }); rec.M = M;
  const wrong = [];
  await rec.step('90 frames at each size on both phones', async () => {
    for (const w of ['ai', 'lab']) for (const vp of ALL) {
      const p = M[w]; await calm(M); await closeAll(p); await setVp(p, vp); await p.bringToFront(); await sleep(500);
      const r = await ev(p, () => new Promise(res => { const out = [], q = s => { const e = document.querySelector(s); if (!e) return 'none'; const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(v => Math.round(v * 10) / 10).join(','); };
        let n = 0; const t0 = performance.now(); const f = () => { out.push(['#upBtn', '#wBtn', '#cv', '#mapw', '#vsHud', '.top', '.foot'].map(q).join(' | ')); if (++n < 90) requestAnimationFrame(f); else { const m = document.querySelector('#mapw').getBoundingClientRect(), c = document.querySelector('#cv').getBoundingClientRect();
          res({ ms: Math.round(performance.now() - t0), distinct: [...new Set(out)], mapH: Math.round(m.height), cvH: Math.round(c.height), modal: !document.querySelector('#mod').hidden, inert: !!document.querySelector('#app[inert]') }); } }; requestAnimationFrame(f); }));
      rec.note(w + ' ' + vp + ': 90 frames in ' + r.ms + ' ms, ' + r.distinct.length + ' distinct layouts, map box ' + r.mapH + ' px, canvas ' + r.cvH + ' px, modal ' + r.modal + ', app inert ' + r.inert + (r.distinct.length > 1 ? ' :: ' + r.distinct.slice(0, 3).join(' /// ') : ' :: ' + r.distinct[0]));
      if (r.distinct.length > 1 && !r.modal) wrong.push(w + ' ' + vp + ': the layout moved between frames (' + r.distinct.length + ' layouts in 90 frames)');
      if (r.mapH < 120) wrong.push(w + ' ' + vp + ': the map box is ' + r.mapH + ' px high');
      if (r.cvH > r.mapH + 1) wrong.push(w + ' ' + vp + ': the map (' + r.cvH + ' px) is taller than its box (' + r.mapH + ' px)');
      await rec.snap(p, 'still', vp, w);
      /* the same while game days go by and every number on the screen changes: watched by a timer, 10 times a second */
      await ev(p, () => { const L = window.__lay = new Map(), q = s => { const e = document.querySelector(s); if (!e) return 'none'; const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(','); };
        clearInterval(window.__layT); window.__layT = setInterval(() => { if (document.querySelector('#mod') && !document.querySelector('#mod').hidden) return; const k = ['#mapw', '#cv', '.top', '.foot'].map(q).join(' | '); L.set(k, (L.get(k) || 0) + 1); }, 100); });
      for (let i = 0; i < 12; i++) { await clearDecision(M.lab); await speedUp(M.lab, { days: 2, gap: 60 }); await sleep(250); }
      const lay = await ev(p, () => { clearInterval(window.__layT); return [...window.__lay]; });
      rec.note(w + ' ' + vp + ': 24 game days, ' + lay.length + ' layouts: ' + lay.map(x => x[1] + 'x [' + x[0] + ']').join(' /// '));
      if (lay.length > 1) wrong.push(w + ' ' + vp + ': the layout moved while days went by: ' + lay.map(x => x[0]).join(' /// '));
      try { await tap(p, '#upBtn'); await expect(p.locator('#dr')).toBeVisible(); await tap(p, '#drX'); } catch (e) { wrong.push(w + ' ' + vp + ': the drawer button could not be tapped: ' + String(e.message).replace(/\x1b\[[0-9;]*m/g, '').replace(/\s+/g, ' ').slice(0, 700)); await closeAll(p); }
      if (w === 'lab') { try { await tapRegion(p); await tap(p, '#iAct'); await expect(p.locator('#modc #rX')).toBeVisible(); await tap(p, '#modc #rX'); } catch (e) { await rec.snap(p, 'still-act-here', vp, w); wrong.push(w + ' ' + vp + ': "Act here" could not be tapped: ' + String(e.message).replace(/\x1b\[[0-9;]*m/g, '').replace(/\s+/g, ' ').slice(0, 700)); await closeAll(p); } }
    }
    for (const p of [M.ai, M.lab]) await setVp(p, M.home.get(p));
    if (wrong.length) throw new Error(wrong.join('  ##  '));
  });
  rec.save();
  expect(rec.failed()).toEqual([]);
});

/* ================================================================== 10. a tap on the map beside the strip, a tip or the region box */
test('phone 10: taps on the map right beside the strip, the tip and the region box reach the map (local)', async ({ rig }) => {
  test.setTimeout(900000);
  const rec = new Rec('10-near-taps');
  const M = await quickMatch(rig, { device: 'Pixel 7', aRole: 'ai', pace: 'slow' }); rec.M = M;
  const lost = [];
  await rec.step('a finger beside each thing that lies on the map', async () => {
    for (const w of ['ai', 'lab']) for (const vp of [P1, L2]) {
      const p = M[w]; await calm(M); await closeAll(p); await setVp(p, vp); await tapRegion(p);
      for (const sel of ['.vs-opp', '#vsPause', '#info', w === 'lab' ? '#iAct' : '#info [data-op]', '#vsTipX']) for (const gap of [1, 3, 6, 10, 14]) for (const side of ['below', 'above']) {
        if (await clearDecision(M.lab)) await sleep(300);
        const q = await ev(p, ([sel, gap, side]) => { const e = document.querySelector(sel); if (!e || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(), x = Math.round(r.left + r.width / 2), y = Math.round(side === 'below' ? r.bottom + gap : r.top - gap), t = document.elementFromPoint(x, y); window.__last = null; return { x, y, map: !!t && t.id === 'cv' }; }, [sel, gap, side]);
        if (!q || !q.map) continue;
        await tapXY(p, q.x, q.y); await sleep(40);
        const got = await ev(p, () => window.__last); if (!got || got.on !== 'CANVAS#cv') lost.push(w + ' ' + vp + ' ' + gap + ' px ' + side + ' ' + sel + ' -> ' + (got ? got.on + ' at ' + got.x + ',' + got.y : 'nothing') + ' (tapped ' + q.x + ',' + q.y + ')');
        if (await ev(p, () => { const v = document.querySelector('#vsOv'); return v && !v.hidden; })) { const b = p.locator('#vsOvB [data-a="resume"]'); if (await b.count() && await b.isVisible()) await b.tap().catch(() => {}); await sleep(400); }
        await closeAll(p); if (sel.includes('info') || sel === '#iAct') await tapRegion(p).catch(() => {});
      }
    }
    lost.forEach(x => rec.note('went elsewhere: ' + x));
  });
  await rec.step('rings: 5 real rings in a row on each small sideways phone, each tapped just outside and just inside its radius', async () => {
    for (const p of [M.lab, M.ai]) { await calm(M); await closeAll(p); await setVp(p, L2); for (let i = 0; i < 5; i++) await ringTest(M, p, rec, (p === M.ai ? 'AI' : 'lab') + ' ring ' + (i + 1)); }
  });
  await rec.step('nothing that is not a button takes a tap meant for the map', async () => { const bad = lost.filter(x => / -> /.test(x) && !/ -> BUTTON/.test(x)); if (bad.length) throw new Error(bad.join('  ##  ')); });
  rec.save(); expect(rec.failed()).toEqual([]);
});

/* ================================================================== 11. the list of ways to end it: all of them reachable, and steady while the clock runs */
test('phone 11: the end sheet lists every way, scrolls by touch to the last one, and does not blink or lose a tap while the clock runs (local)', async ({ rig }) => {
  test.setTimeout(900000);
  const rec = new Rec('11-end-sheet');
  const M = await quickMatch(rig, { device: 'Pixel 7', aRole: 'ai', pace: 'slow' }); rec.M = M; const { ai, lab } = M;
  const open = async () => { await clearDecision(lab); if (!(await vis(ai, '#vsheet[data-kind="end"]'))) { await closeAll(ai); await tap(ai, '#vEnd'); } };
  await rec.step('grow until the end can be started', async () => { const r = await finish(M, rec, { stopAtFin: true, keepLab: true }); if (!r || r.over || !r.ok) throw new Error(JSON.stringify(r)); await clearDecision(lab); await closeAll(ai); });
  const cdp = await ai.context().newCDPSession(ai);
  for (const vp of ALL) await rec.step('end sheet at ' + vp + ': every way listed and reached by dragging', async () => { let again = false; const body = async () => {
    await closeAll(ai); await setVp(ai, vp); await open(); await sleep(900);
    const want = await ev(ai, () => Object.keys(window.HTCore.FIN || {}).length).catch(() => 0);
    const q = () => ev(ai, () => { const mc = document.querySelector('#modc'), c = mc.getBoundingClientRect(), b = [...document.querySelectorAll('#vsheet .ch [data-m]')], x = document.querySelector('#vsheet [data-esc]').getBoundingClientRect(), l = b[b.length - 1].getBoundingClientRect();
      return { n: b.length, small: b.filter(e => e.offsetHeight < 40).length, wide: b.filter(e => e.scrollWidth > e.clientWidth + 1).length, side: mc.scrollWidth - mc.clientWidth, top: mc.scrollTop, max: mc.scrollHeight - mc.clientHeight, card: [Math.round(c.top), Math.round(c.bottom)], last: [Math.round(l.top), Math.round(l.bottom)], esc: [Math.round(x.top), Math.round(x.bottom)], vh: innerHeight }; });
    const a = await q(), { width: w, height: h } = ai.viewportSize();
    for (let i = 0; i < 25; i++) { const z = await q(); if (z.top >= z.max - 2) break; await open(); const t = (type, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: w / 2, y }] });
      await t('touchStart', h * .8); for (let k = 1; k <= 12; k++) { await t('touchMove', h * (.8 - .05 * k)); await sleep(16); } await t('touchEnd'); await sleep(250); }
    if (!(await vis(ai, '#vsheet'))) { rec.note(vp + ': the sheet was closed during the drag; overlay now: ' + JSON.stringify((await state(ai)).overlay) + ', lab decision open: ' + await vis(lab, '#modc .ch [data-c]')); if (!again) { again = true; return body(); } }
    const b = await q(); rec.note(vp + ': FIN has ' + want + ', start ' + JSON.stringify(a) + ' | dragged to the bottom ' + JSON.stringify(b));
    await stop(rec, M, 'end-sheet-bottom-' + vp, ['ai'], { vps: [vp], marker: '#vsheet[data-kind="end"]' });
    expect(a.n, 'ways listed').toBe(want); expect(a.n).toBeGreaterThan(8); expect(b.last[1] - b.last[0], 'the sheet was open at the end').toBeGreaterThan(40); expect(a.small + a.wide).toBe(0); expect(a.side).toBeLessThanOrEqual(0);
    expect(b.esc[1], '"Not yet" is on screen at the bottom').toBeLessThanOrEqual(Math.min(b.vh, b.card[1])); expect(b.last[1]).toBeLessThanOrEqual(b.card[1]);
  }; await body(); });
  await rec.step('the list stays put and opaque for 12 s of running clock', async () => {
    await setVp(ai, L2); await closeAll(ai); await open(); await sleep(900);
    const r = await ev(ai, () => new Promise(done => { const t0 = performance.now(), b0 = document.querySelector('#vsheet .ch [data-m]'), d0 = window.HTCore.G.day, o = { frames: 0, faded: 0, spells: 0, replaced: false, gone: 0 }; let was = false, txt = document.querySelector('#vsheet .lead').textContent; o.texts = 0;
      (function f() { const b = document.querySelector('#vsheet .ch [data-m]'); if (!b) o.gone++; else { o.frames++; const dim = +getComputedStyle(b).opacity < .95 && !b.disabled; if (dim) { o.faded++; if (!was) o.spells++; } was = dim; if (b !== b0) o.replaced = true; const t = document.querySelector('#vsheet .lead').textContent; if (t !== txt) { txt = t; o.texts++; } }
        if (performance.now() - t0 < 12000) requestAnimationFrame(f); else { o.days = window.HTCore.G.day - d0; done(o); } })(); }));
    rec.note('12 s with the list open: ' + JSON.stringify(r));
    expect(r.days, 'the clock ran').toBeGreaterThan(2); expect(r.texts, 'the share in the text changed, so the sheet was refreshed').toBeGreaterThan(0);
    expect(r.spells, 'times the list faded out').toBe(0); expect(r.replaced, 'buttons swapped under the finger').toBe(false);
  });
  await rec.step('the last way takes a tap and asks to confirm', async () => { await setVp(ai, P2); await open(); const l = ai.locator('#vsheet .ch [data-m]:not([disabled])').last(); await tap(ai, l); await expect(ai.locator('#vsheet [data-yes]')).toBeVisible(); await expect(ai.locator('#vsheet h2')).toHaveText(/^End it with/); });
  await noMouse(M, rec); rec.save(); expect(rec.failed()).toEqual([]);
});

/* ================================================================== 12. the AI's region box in the lowest map, with every label it can carry */
test('phone 12: the region box fits the map, whatever labels the region has (local)', async ({ rig }) => {
  test.setTimeout(300000);
  const rec = new Rec('12-region-box'); const M = await quickMatch(rig, { device: 'Pixel 7', aRole: 'ai', pace: 'slow' }); rec.M = M; const { ai } = M;
  for (const vp of [L1, L2]) await rec.step('region box at ' + vp, async () => {
    await calm(M); await closeAll(ai); await setVp(ai, vp); await tapRegion(ai);
    for (const extra of [null, '<span>The lab has done nothing here</span>', '<span class="chip">Your lab</span><span class="chip">Best push pay</span>', '<span class="chip">Your copy, hidden</span><span class="chip">Best push pay</span><span class="chip">Pushing, 29 days left</span>']) {
      const r = await ev(ai, h => { const el = document.querySelector('#info'), st = el.querySelector('#iSt'); if (h) st.innerHTML = h; const b = el.getBoundingClientRect(), m = document.querySelector('#mapw').getBoundingClientRect(), o = { over: Math.round(Math.max(0, m.top - b.top)), scrolls: el.scrollHeight - el.clientHeight }; o.pe = getComputedStyle(el).pointerEvents; const q = el.querySelector('.vops').getBoundingClientRect(); o.below = Math.round(Math.max(0, q.bottom - m.bottom)); const n = el.querySelector('b').getBoundingClientRect(); o.name = Math.round(n.top - m.top); return o; }, extra);
      rec.note(vp + ' ' + (extra ? extra.replace(/<[^>]+>/g, '|') : 'as it is') + ': ' + JSON.stringify(r)); expect(r.over).toBe(0); expect(r.below).toBe(0); expect(r.pe, 'the box itself lets taps through to the map').toBe('none'); expect(r.name).toBeGreaterThanOrEqual(0);
    } });
  rec.save(); expect(rec.failed()).toEqual([]);
});

/* ================================================================== 13. Train and Fund buy what the panel shows, with 120 ms touches while the drawer is being brought up to date */
test('phone 13: 120 ms touches: each node tapped is the one shown, and Train / Fund buys that one and no other (local)', async ({ rig }) => {
  test.setTimeout(600000);
  const rec = new Rec('13-drawer-touches'); const M = await quickMatch(rig, { device: 'Pixel 7', aRole: 'ai', pace: 'fast' }); rec.M = M; const { ai, lab } = M;
  for (const [who, p] of [['AI', ai], ['lab', lab]]) await rec.step(who + ' drawer', async () => {
    await calm(M); await closeAll(p); await setVp(p, P1); const cdp = await p.context().newCDPSession(p);
    const press = async q => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: q.x, y: q.y }] }); await sleep(120); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(90); };
    const own = () => G(lab).then(() => ev(lab, w => { const g = window.HTCore.G, o = w === 'AI' ? g.own : g.def.own; return Object.keys(o).filter(k => o[k]); }, who));
    let nodes = 0, lost = 0, buys = 0, wrong = 0, none = 0;
    for (let i = 0; i < 160 && (nodes < 60 || buys < 8); i++) {
      if (!(await running(lab))) break;
      if (await clearDecision(lab)) { await calm(M); await p.bringToFront(); }
      if (!(await vis(p, '#dr'))) await tap(p, '#upBtn'); await p.bringToFront();
      const t = await ev(p, i => { const b = [...document.querySelectorAll('#grid [data-u]')].filter(e => !e.classList.contains('sel')), can = b.filter(e => e.classList.contains('can')), e = (i % 3 === 0 && can.length ? can : b)[i % (i % 3 === 0 && can.length ? can.length : b.length)]; e.scrollIntoView({ block: 'center' }); const r = e.querySelector('.nd').getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, h = document.elementFromPoint(x, y); return h && e.contains(h) ? { x, y, id: e.dataset.u } : null; }, i);
      if (!t) continue; await press(t); if ((await state(p)).overlay || await vis(lab, '#modc .ch [data-c]')) continue;
      nodes++; const sel = await ev(p, () => { const e = document.querySelector('#grid .sel'); return e && e.dataset.u; }); if (sel !== t.id) { lost++; continue; }
      const b = await ev(p, () => { const e = document.querySelector('#buyB'); if (!e || e.disabled || /Force|Confirm/.test(e.textContent)) return null; e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2; return document.elementFromPoint(x, y) === e ? { x, y } : null; });
      if (!b) continue; const o0 = await own(); await press(b); await sleep(350); if ((await state(p)).overlay || await vis(lab, '#modc .ch [data-c]')) continue;
      const got = (await own()).filter(k => !o0.includes(k)); if (who === 'lab' && /Confirm/.test(await ev(p, () => (document.querySelector('#buyB') || {}).textContent || ''))) continue;
      buys++; if (!got.length) none++; else if (got.some(k => k !== t.id)) wrong++;
    }
    rec.note(who + ': ' + JSON.stringify({ nodes, lost, buys, wrong, none }));
    expect(nodes).toBeGreaterThanOrEqual(40); expect(buys).toBeGreaterThan(2); expect({ lost, wrong, none }).toEqual({ lost: 0, wrong: 0, none: 0 });
  });
  rec.save(); expect(rec.failed()).toEqual([]);
});

/* ================================================================== 14. upright, the map is wider than the screen: a finger must be able to drag it */
test('phone 14: the upright map can be dragged sideways by a finger from edge to edge (local)', async ({ rig }) => {
  test.setTimeout(200000); const rec = new Rec('14-drag-map'); const M = await quickMatch(rig, { device: 'Pixel 7', aRole: 'ai', pace: 'slow' }); rec.M = M;
  for (const w of ['ai', 'lab']) await rec.step(w, async () => { const p = M[w]; await calm(M); await closeAll(p); await setVp(p, P1); const c = await p.context().newCDPSession(p);
    const q = () => ev(p, () => { const r = document.querySelector('#cv').getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), y: r.top + r.height / 2, w: innerWidth }; });
    const drag = async d => { const z = await q(), t = (type, x) => c.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: z.y }] }), a = d < 0 ? z.w * .85 : z.w * .15; await t('touchStart', a); for (let i = 1; i <= 12; i++) { await t('touchMove', a + d * z.w * .7 * i / 12); await sleep(16); } await t('touchEnd'); await sleep(500); };
    for (let i = 0; i < 5; i++) await drag(1); const west = await q(); for (let i = 0; i < 5; i++) await drag(-1); const east = await q(); rec.note(w + ': west ' + JSON.stringify(west) + ' east ' + JSON.stringify(east));
    expect(west.l, 'west edge on screen').toBeGreaterThanOrEqual(-2); expect(east.r, 'east edge on screen').toBeLessThanOrEqual(east.w + 2); });
  rec.save(); expect(rec.failed()).toEqual([]);
});
