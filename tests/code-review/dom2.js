// Like dom.js, plus: controllable clock, captured requestAnimationFrame (so the real frame() loop can be driven),
// a recording 2D context on #cv, runnable setTimeout queue, and optional loading of the Oversight UI (defend/*.js).
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
module.exports = function load(seed, opts) {
  opts = opts || {};
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const m = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  const src = m[m.length - 1][1];
  const errors = [];
  const stub = (init) => { const f = function () {}; Object.assign(f, init || {}); return new Proxy(f, {
    get(t, k) { if (k === Symbol.toPrimitive) return () => ''; if (k in t) return t[k]; if (k === 'length') return 0; if (k === 'hidden') return false;
      if (k === 'forEach' || k === 'map' || k === 'filter') return () => []; if (k === 'then') return undefined; if (k === 'children') return []; if (k === Symbol.iterator) return undefined;
      t[k] = stub(); return t[k]; },
    set(t, k, v) { t[k] = v; return true; }, apply() { return stub(); }, construct() { return stub(); } }); };
  const els = {}, listeners = {}, rec = { arcs: [], calls: 0 };
  const c2d = stub({ arc(x, y, r) { rec.arcs.push([+x.toFixed(2), +y.toFixed(2), +r.toFixed(3)]); rec.calls++; }, fillRect() { rec.calls++; }, lineTo() { rec.calls++; }, moveTo() { rec.calls++; }, fill() { rec.calls++; }, stroke() { rec.calls++; }, fillText() { rec.calls++; },
    createRadialGradient: () => ({ addColorStop() {} }) });
  const el = sel => els[sel] || (els[sel] = stub({ __sel: sel, hidden: /^#(dr|mod|hold|mE|tks)$/.test(sel), focus() { doc.__focus = sel; }, clientWidth: 1200, clientHeight: 500,
    addEventListener(ev, fn) { (listeners[sel + ':' + ev] = listeners[sel + ':' + ev] || []).push(fn); }, querySelector: s => el(sel + ' ' + s), querySelectorAll: () => [],
    getContext: () => c2d, getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100, bottom: 100 }), setAttribute(k, v) { this['@' + k] = v; }, getAttribute(k) { return this['@' + k]; } }));
  const doc = stub({ querySelector: el, querySelectorAll: () => [], hidden: false, addEventListener(ev, fn) { (listeners['doc:' + ev] = listeners['doc:' + ev] || []).push(fn); },
    createElement: () => stub({ setAttribute() {}, remove() {} }), body: stub({ classList: { toggle() {}, add() {}, remove() {} } }) });
  let s = (seed >>> 0) || 1;
  const rnd = () => { s = (s + 0x6D2B79F5) | 0; let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const M = Object.create(Math); M.random = rnd;
  const win = { matchMedia: () => ({ matches: !!opts.reduce, addEventListener() {} }), devicePixelRatio: 1 };
  const T = { now: 0, raf: null, timeouts: [] };
  class P2D { moveTo() {} arc() {} }
  const ctx = { window: win, document: doc, localStorage: { getItem: () => null, setItem() {} }, performance: { now: () => T.now },
    ResizeObserver: function () { return { observe() {} }; }, requestAnimationFrame(fn) { (T.raf = T.raf || []).push(fn); }, getComputedStyle: () => ({ color: '#000' }),
    setTimeout(fn) { T.timeouts.push(fn); }, navigator: {}, Path2D: P2D, console, Math: M, reseed(v) { s = (v >>> 0) || 1; }, Promise };
  vm.createContext(ctx);
  if (opts.defend) { win.DEFDATA = undefined; }
  if (opts.defend) { for (const f of ['defend/data.js', 'defend/sim.js', 'defend/defend.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f }); }
  vm.runInContext(src, ctx, { filename: 'index.html<script>' });
  const frame = dtMs => { T.now += dtMs; const q = T.raf || []; T.raf = null; q.forEach(f => f(T.now)); };
  const flush = () => { const q = T.timeouts.splice(0); q.forEach(fn => { try { fn(); } catch (e) { errors.push(e); } }); };
  return { core: win.HTCore, HT: win.__HT, DEF: win.HTDefend, win, ctx, el, els, listeners, rnd, T, frame, flush, rec, doc, errors };
};
