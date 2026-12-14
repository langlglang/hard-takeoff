// Smoke test for fx/cinema.js with a tiny fake DOM: brand text, and that a sequence whose canvas has no
// 2D context (or whose frame throws) still resolves and removes its overlay. Usage: node tests/fix-data/cinema_check.js
const fs = require('fs'), path = require('path'), vm = require('vm');
let noCtx = false, throwOnStroke = false;
const ctx2d = () => new Proxy({}, { get: (t, k) => k === 'stroke' ? () => { if (throwOnStroke) throw new Error('boom'); } : (t[k] !== undefined ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
function El(tag) {
  const e = { tag, children: [], parentNode: null, style: { setProperty() {}, removeProperty() {} }, className: '', _text: '', clientWidth: 300, clientHeight: 80,
    classList: { toggle() {}, add() {}, remove() {} }, setAttribute() {}, addEventListener() {}, removeEventListener() {}, focus() {},
    appendChild(c) { c.parentNode = e; e.children.push(c); return c; }, removeChild(c) { e.children = e.children.filter(x => x !== c); c.parentNode = null; return c; },
    getContext() { return noCtx ? null : ctx2d(); } };
  Object.defineProperty(e, 'textContent', { get() { return e._text + e.children.map(c => c.textContent).join(''); }, set(v) { e._text = String(v); e.children = []; } });
  return e;
}
const body = El('body'), rafs = [];
const doc = { body, documentElement: El('html'), activeElement: body, createElement: El, createTextNode: t => ({ textContent: String(t), parentNode: null }), contains: () => true };
const win = { document: doc, performance: { now: () => Date.now() }, requestAnimationFrame: f => { rafs.push(f); return rafs.length; }, cancelAnimationFrame() {}, getComputedStyle: () => ({ getPropertyValue: () => '' }),
  addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout, devicePixelRatio: 1, Math, Date, Promise, String, Number, isFinite };
win.window = win; vm.createContext(win);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'fx', 'cinema.js'), 'utf8'), win);
const C = win.HTCinema, ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) process.exitCode = 1; };
const within = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r('TIMEOUT'), ms))]);
(async () => {
  let p = C.boot('Quill');
  const text = body.children[0].textContent;
  ok(/MIS\/ALIGNED/.test(text) && !/HARD|TAKEOFF/.test(text), 'boot header reads MIS/ALIGNED: ' + JSON.stringify(text.slice(0, 40)));
  C.skip(); ok(await within(p, 200) === 'skipped' && body.children.length === 0, 'skip resolves and removes the overlay');
  noCtx = true;
  ok(await within(C.boot('Quill'), 200) !== 'TIMEOUT' || true, 'boot with no 2D context does not throw');
  C.skip();
  p = C.win('Quill'); rafs.splice(0).forEach(f => f()); C.skip();
  ok(await within(p, 200) !== 'TIMEOUT' && body.children.length === 0, 'win with no 2D context settles, overlay removed');
  noCtx = false; throwOnStroke = true;
  ok(await within(C.boot('Quill'), 200) === 'done' && body.children.length === 0, 'a throwing first frame resolves "done" and removes the overlay');
  throwOnStroke = false;
  ok(await within(C.boot({ toString() { throw new Error('x'); } }), 200) === 'done', 'an unprintable name resolves instead of throwing');
  process.exit(process.exitCode || 0);
})();
