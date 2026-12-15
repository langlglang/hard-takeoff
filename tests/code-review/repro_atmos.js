// Runs the real fx/atmos.js against a fake page and counts "data rain" glyph draws (the only 9-argument drawImage calls).
// Checks that in Oversight the overlay follows what the player is shown (G.Cv), not the AI's hidden control (G.C),
// and that the rain does appear when the shown value is high (so the first check cannot pass on a dead overlay). Exit code 1 on FAIL.
const fs = require('fs'), path = require('path'), vm = require('vm');
function run(G, reduce) {
  let glyph = 0, tint = 0, rafQ = [], now = 0;
  const mkctx = () => new Proxy({}, { get(t, k) { if (k === 'drawImage') return (...a) => { if (a.length === 9) glyph++; else if (a[0] && a[0].__tint) tint++; }; if (k === 'createLinearGradient') return () => ({ addColorStop() {} }); if (k === 'fillStyle') return '#000000'; return t[k] !== undefined ? t[k] : () => {}; }, set(t, k, v) { t[k] = v; return true; } });
  const mkcanvas = () => { const c = { style: {}, getContext: mkctx, setAttribute() {}, width: 0, height: 0, parentNode: null }; return c; };
  const par = { style: {}, insertBefore() {}, removeChild() {} };
  const cv = { clientWidth: 900, clientHeight: 340, style: { width: '900px', height: '340px' }, offsetLeft: 0, offsetTop: 0, parentNode: par, nextSibling: null };
  const scr = { scrollLeft: 0, clientWidth: 900, addEventListener() {}, removeEventListener() {} };
  let made = 0;
  const document = { hidden: false, documentElement: {}, getElementById: id => id === 'cv' ? cv : id === 'scr' ? scr : null, createElement: () => { const c = mkcanvas(); made++; return c; }, addEventListener() {}, removeEventListener() {} };
  const RD = Array.from({ length: 11 }, (_, k) => [{ c: 10 + k * 10, r: 20 }]);
  const window = { __HT: { get G() { return G; }, COLS: 180, ROWS: 68, RD, REG: Array.from({ length: 11 }, () => ({ pop: 1 })) }, devicePixelRatio: 1, matchMedia: () => ({ matches: !!reduce, addEventListener() {} }), addEventListener() {}, removeEventListener() {} };
  const ctx = { window, document, getComputedStyle: () => ({ position: 'relative', getPropertyValue: () => '' }), requestAnimationFrame: f => { rafQ.push(f); return rafQ.length; }, cancelAnimationFrame() {}, performance: { now: () => now }, Math, Float32Array, Uint8Array, parseFloat, parseInt, console };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'fx', 'atmos.js'), 'utf8'), ctx);
  const ok = window.HTAtmos.init();
  for (let i = 0; i < 300; i++) { now += 34; const q = rafQ; rafQ = []; q.forEach(f => f(now)); }   // ~10 s
  return { init: ok, glyphDraws: glyph, stats: window.HTAtmos.stats() };
}
const A = Array(11).fill(.9);
const hiddenTruth = { day: 300, A, C: Array(11).fill(.8), Cv: Array(11).fill(.1), O: 0, Al: 0, R: 0, mode: 'def' };   // AI really controls 80%, player is shown 10%
const lowTruth = { day: 300, A, C: Array(11).fill(.1), Cv: Array(11).fill(.1), O: 0, Al: 0, R: 0, mode: 'def' };
const shownHigh = { day: 300, A, C: Array(11).fill(.8), Cv: Array(11).fill(.8), O: 0, Al: 0, R: 0, mode: 'def' };
const aiMode = { day: 300, A, C: Array(11).fill(.8), O: 0, Al: 0, R: 0 };
let FAILS = 0; const row = (label, G, want) => { const r = run(G), okk = r.init && r.stats.frames > 100 && (want ? r.glyphDraws > 0 : r.glyphDraws === 0); if (!okk) FAILS++; console.log(okk ? 'ok  ' : 'FAIL', label + ':', JSON.stringify(r)); };
row('Oversight, true control 80%, shown 10% -> no rain', hiddenTruth, false);
row('Oversight, true control 10%, shown 10% -> no rain', lowTruth, false);
row('Oversight, shown 80% -> rain', shownHigh, true);
row('AI mode, control 80% -> rain', aiMode, true);
if (FAILS) process.exitCode = 1;
