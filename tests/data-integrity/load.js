// Loads the real inline script (unmodified file on disk; export line injected in memory only) and returns all data tables.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
module.exports = function (seed) {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const m = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  let src = m[m.length - 1][1];
  const inj = 'window.__DI={U,SRC,REAL,EV,FUT,FIN,REG,CAB,ICON,ORIG,NAMES,DIFF,STL,FILL,MS,FXT,UI,PRESENT,GAME_URL};window.__HT={';
  if (!src.includes('window.__HT={')) throw new Error('hook anchor missing');
  src = src.replace('window.__HT={', inj);
  const stub = () => { const f = function () {}; return new Proxy(f, {
    get(t, k) { if (k === Symbol.toPrimitive) return () => ''; if (k === 'length') return 0; if (k === 'hidden') return true;
      if (k === 'forEach' || k === 'map' || k === 'filter') return () => []; if (k === 'then') return undefined; if (k === 'children') return [];
      if (!(k in t)) t[k] = stub(); return t[k]; },
    set(t, k, v) { t[k] = v; return true; }, apply() { return stub(); }, construct() { return stub(); } }); };
  let s = (seed >>> 0) || 1;
  const rnd = () => { s = (s + 0x6D2B79F5) | 0; let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const M = Object.create(Math); M.random = rnd;
  const win = { matchMedia: () => ({ matches: true, addEventListener() {} }), devicePixelRatio: 1 };
  const ctx = { window: win, document: stub(), localStorage: { getItem: () => null, setItem() {} }, performance: { now: () => 0 },
    ResizeObserver: function () { return { observe() {} }; }, requestAnimationFrame() {}, getComputedStyle: () => ({ color: '#000' }),
    setTimeout() {}, navigator: {}, Path2D: function () {}, console, Math: M };
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: 'index.html<script>' });
  const load = f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  load('defend/data.js');
  return { D: win.__DI, core: win.HTCore, HT: win.__HT, win, ctx, load, DEF: win.DEFDATA };
};
