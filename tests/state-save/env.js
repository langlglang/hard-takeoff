// Headless environment for lifecycle/state tests. Same idea as defend/loadcore.js (run the real inline
// script in a vm with a seeded RNG) but with a DOM stub that remembers elements per selector, records
// listeners / timers / rAF, and lets tests fire clicks and keys and drive the real frame() loop.
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const HTML = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const SRC = (() => { const m = [...HTML.matchAll(/<script>([\s\S]*?)<\/script>/g)]; return m[m.length - 1][1]; })();
const FILES = {}; for (const f of ['defend/data.js', 'defend/sim.js', 'defend/defend.js']) FILES[f] = fs.readFileSync(path.join(ROOT, f), 'utf8');

module.exports = function makeEnv(opt) {
  opt = opt || {};
  const S = { listeners: [], timers: [], rafs: [], created: 0, music: [], cinema: [], errors: [], now: 0, lsOps: [] };
  const loose = () => { const f = function () {}; return new Proxy(f, {
    get(t, k) { if (k === Symbol.toPrimitive) return () => ''; if (k === 'length') return 0; if (k === 'then') return undefined; if (k === Symbol.iterator) return function* () {};
      if (k === 'forEach' || k === 'map' || k === 'filter') return () => []; if (k === 'children') return [];
      if (!(k in t)) t[k] = loose(); return t[k]; },
    set(t, k, v) { t[k] = v; return true; }, apply() { return loose(); }, construct() { return loose(); } }); };
  const els = {};
  function mkEl(sel) {
    const st = { __sel: sel, dataset: {}, style: {}, attrs: {}, kids: {}, innerHTML: '', textContent: '', hidden: sel === '#mod' || sel === '#dr' || sel === '#tks', value: '', disabled: false,
      clientWidth: 900, clientHeight: 500, scrollLeft: 0, scrollTop: 0, offsetWidth: 10, tagName: 'DIV', children: [], lastChild: null };
    const cls = new Set();
    st.classList = { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c), toggle: (c, v) => { const on = v === undefined ? !cls.has(c) : !!v; on ? cls.add(c) : cls.delete(c); return on; }, _set: cls };
    const f = function () {};
    return new Proxy(f, {
      get(t, k) {
        if (k in st) return st[k];
        if (k === Symbol.toPrimitive) return () => '[el ' + sel + ']';
        if (k === 'querySelector') return s => st.kids[s] || (st.kids[s] = mkEl(sel + ' ' + s));
        if (k === 'querySelectorAll') return s => st.kids['*' + s] || (st.kids['*' + s] = [0, 1, 2].map(i => mkEl(sel + ' ' + s + '#' + i)));
        if (k === 'addEventListener') return (type, fn, o) => { S.listeners.push({ sel, type, fn, o }); };
        if (k === 'removeEventListener') return (type, fn) => { const i = S.listeners.findIndex(l => l.sel === sel && l.type === type && l.fn === fn); if (i >= 0) S.listeners.splice(i, 1); };
        if (k === 'setAttribute') return (a, v) => { st.attrs[a] = String(v); };
        if (k === 'getAttribute') return a => (a in st.attrs ? st.attrs[a] : null);
        if (k === 'removeAttribute') return a => { delete st.attrs[a]; };
        if (k === 'getBoundingClientRect') return () => ({ left: 0, top: 0, right: 900, bottom: 500, width: 900, height: 500 });
        if (k === 'closest' || k === 'matches') return () => null;
        if (k === 'focus' || k === 'remove' || k === 'prepend' || k === 'append' || k === 'appendChild' || k === 'after' || k === 'before') return () => {};
        if (k === 'getContext') return () => loose();
        if (k === 'then') return undefined;
        if (!(k in t)) t[k] = loose(); return t[k];
      },
      set(t, k, v) { st[k] = v; return true; }
    });
  }
  const $ = sel => els[sel] || (els[sel] = mkEl(sel));
  const spd = [0, 1, 2, 3].map(s => { const b = mkEl('.spd button' + s); b.dataset.s = String(s); return b; });
  const document = {
    body: $('body'), hidden: false, activeElement: null,
    querySelector: $, querySelectorAll: sel => (sel === '.spd button' ? spd : []),
    createElement: tag => { S.created++; return mkEl('<' + tag + '#' + S.created + '>'); },
    addEventListener: (type, fn, o) => { S.listeners.push({ sel: 'document', type, fn, o }); },
    removeEventListener: (type, fn) => { const i = S.listeners.findIndex(l => l.sel === 'document' && l.type === type && l.fn === fn); if (i >= 0) S.listeners.splice(i, 1); },
    contains: () => true
  };
  let s = (opt.seed >>> 0) || 1;
  const rnd = () => { s = (s + 0x6D2B79F5) | 0; let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const M = Object.create(Math); M.random = rnd;
  const store = Object.assign({}, opt.lsInit || {});
  const lsMode = opt.ls || 'ok';   // ok | throw | quota | absent
  const localStorage = { getItem(k) { S.lsOps.push('get ' + k); if (lsMode === 'throw') throw new Error('SecurityError'); return k in store ? store[k] : null; },
    setItem(k, v) { S.lsOps.push('set ' + k + '=' + v); if (lsMode === 'throw' || lsMode === 'quota') throw new Error('QuotaExceededError'); store[k] = String(v); }, _store: store };
  const rec = (name, log) => new Proxy({}, { get: (t, k) => (...a) => { log.push([name, k, ...a.map(x => (typeof x === 'object' ? JSON.stringify(x) : x))]); return true; } });
  const win = { matchMedia: () => ({ matches: !!opt.reduce, addEventListener() {} }), devicePixelRatio: 1, addEventListener() {}, removeEventListener() {} };
  if (opt.music !== false) { win.HTMusic = rec('HTMusic', S.music); win.HTCinema = rec('HTCinema', S.cinema); win.DEFCinema = rec('DEFCinema', S.cinema); }
  if (opt.hot !== undefined) win.claude = { hot: { data: opt.hot, snapshot(fn) { S.snapshot = fn; } } };
  const ctx = { window: win, document, performance: { now: () => S.now }, navigator: { clipboard: { writeText: async () => {} } },
    ResizeObserver: function () { return { observe() {} }; }, MutationObserver: function () { return { observe() {}, disconnect() {} }; },
    requestAnimationFrame(fn) { S.rafs.push(fn); return S.rafs.length; }, cancelAnimationFrame() {}, getComputedStyle: () => ({ color: '#000' }),
    setTimeout(fn, ms) { S.timers.push({ fn, at: S.now + (ms || 0) }); return S.timers.length; }, clearTimeout() {}, setInterval() { S.intervals = (S.intervals || 0) + 1; return 1; }, clearInterval() {},
    Path2D: function () { return loose(); }, console, Math: M };
  if (lsMode !== 'absent') ctx.localStorage = localStorage;   // absent: bare identifier throws ReferenceError, like a blocked getter
  vm.createContext(ctx);
  const run = (code, fn) => vm.runInContext(code, ctx, { filename: fn });
  if (opt.defend !== false) { run(FILES['defend/data.js'], 'data.js'); run(FILES['defend/sim.js'], 'sim.js'); run(FILES['defend/defend.js'], 'defend.js'); }
  let loadError = null;
  const INS = 'window.__DBG={get B(){return B},get ARCS(){return ARCS},get FL(){return FL},get PT(){return PT},get RINGS(){return RINGS},get speed(){return speed},get DEF(){return DEF},get sel(){return sel},get resume(){return resume},get lastSpeed(){return lastSpeed},get acc(){return acc},get pick(){return pick},get tab(){return tab},get endFx(){return endFx},start,end,frame,SFX};window.__HT={';
  if (!SRC.includes('window.__HT={')) throw new Error('hook anchor missing');
  try { run(SRC.replace('window.__HT={', INS), 'index.html<script>'); } catch (e) { loadError = e; }

  // ---- drivers ----
  const target = (o) => { const t = Object.assign({ id: '', dataset: {}, disabled: false, tagName: 'BUTTON', textContent: '' }, o);
    t.closest = sel => { let m;
      if ((m = /^\[data-([a-z]+)(?:="([^"]*)")?\]$/.exec(sel))) return m[1] in t.dataset && (m[2] === undefined || t.dataset[m[1]] === m[2]) ? t : null;
      if (sel[0] === '#') return t.id === sel.slice(1) ? t : null; return null; };
    t.matches = () => false; return t; };
  const ev = (o, extra) => Object.assign({ target: target(o), preventDefault() {}, stopPropagation() {}, key: '' }, extra || {});
  const api = { S, win, ctx, $, els, loadError, store, spd, ev, get DBG() { return win.__DBG; },
    get core() { return win.HTCore; }, get HT() { return win.__HT; }, get G() { return win.HTCore && win.HTCore.G; },
    reseed(v) { s = (v >>> 0) || 1; },
    modalHtml: () => $('#modc').innerHTML, modalOpen: () => win.HTCore.modalOpen,
    // click something inside the modal: {id:'go'} or {dataset:{c:'0'}}
    modalClick(o) { const h = $('#modc').onclick; if (typeof h !== 'function') throw new Error('no modal handler'); return h(ev(o)); },
    click(sel, o) { const h = $(sel).onclick; if (typeof h !== 'function') throw new Error('no onclick on ' + sel); return h(ev(o || {})); },
    fire(sel, type, e) { S.listeners.filter(l => l.sel === sel && l.type === type).forEach(l => l.fn(e)); },
    key(k) { const e = ev({ tagName: 'BODY' }, { key: k }); S.listeners.filter(l => l.sel === 'document' && l.type === 'keydown').forEach(l => l.fn(e)); },
    // enabled choice indexes of the open event modal, parsed from the real markup
    choices() { const out = []; const re = /<button data-c="(\d+)"( disabled)?/g; let m; while ((m = re.exec($('#modc').innerHTML))) out.push({ i: +m[1], ok: !m[2] }); return out; },
    // run the real frame() loop for `sec` simulated seconds at 60fps
    frames(sec, fps) { fps = fps || 60; const n = Math.round(sec * fps); for (let i = 0; i < n; i++) { S.now += 1000 / fps; api.timers(); const q = S.rafs.splice(0); for (const fn of q) fn(S.now); } },
    timers() { for (let i = 0; i < S.timers.length; i++) { const t = S.timers[i]; if (t.at <= S.now) { S.timers.splice(i--, 1); t.fn(); } } },
    flush() { S.now += 1; api.timers(); }
  };
  return api;
};
