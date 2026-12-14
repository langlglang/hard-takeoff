// Headless loader for the real inline script (same idea as defend/loadcore.js) but with a DOM stub that
// caches one fake element per selector, so handlers (onclick), innerHTML and `hidden` can be inspected and driven.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
module.exports = function load(seed, opts) {
  opts = opts || {};
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const m = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  const src = m[m.length - 1][1];
  const stub = (init) => { const f = function () {}; Object.assign(f, init || {}); return new Proxy(f, {
    get(t, k) { if (k === Symbol.toPrimitive) return () => ''; if (k in t) return t[k]; if (k === 'length') return 0; if (k === 'hidden') return false;
      if (k === 'forEach' || k === 'map' || k === 'filter') return () => []; if (k === 'then') return undefined; if (k === 'children') return [];
      t[k] = stub(); return t[k]; },
    set(t, k, v) { t[k] = v; return true; }, apply() { return stub(); }, construct() { return stub(); } }); };
  const els = {}, listeners = {};
  const el = sel => els[sel] || (els[sel] = stub({ __sel: sel, hidden: /^#(dr|mod|hold|mE|tks)$/.test(sel), focus() { doc.__focus = sel; },
    addEventListener(ev, fn) { (listeners[sel + ':' + ev] = listeners[sel + ':' + ev] || []).push(fn); }, querySelector: s => el(sel + ' ' + s), querySelectorAll: () => [] }));
  const doc = stub({ querySelector: el, querySelectorAll: () => [], hidden: false, addEventListener(ev, fn) { (listeners['doc:' + ev] = listeners['doc:' + ev] || []).push(fn); },
    createElement: () => stub({}), body: stub({}) });
  let s = (seed >>> 0) || 1;
  const rnd = () => { s = (s + 0x6D2B79F5) | 0; let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const M = Object.create(Math); M.random = rnd;
  const win = { matchMedia: () => ({ matches: !!opts.reduce, addEventListener() {} }), devicePixelRatio: 1 };
  const timeouts = [];
  const ctx = { window: win, document: doc, localStorage: { getItem: () => null, setItem() {} }, performance: { now: () => 0 },
    ResizeObserver: function () { return { observe() {} }; }, requestAnimationFrame() {}, getComputedStyle: () => ({ color: '#000' }),
    setTimeout(fn) { timeouts.push(fn); }, navigator: {}, Path2D: function () {}, console, Math: M, reseed(v) { s = (v >>> 0) || 1; } };
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: 'index.html<script>' });
  const loadf = f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  return { core: win.HTCore, HT: win.__HT, win, ctx, el, els, listeners, load: loadf, rnd, timeouts, doc };
};
