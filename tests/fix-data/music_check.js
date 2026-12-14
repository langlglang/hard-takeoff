// Smoke test for fx/music.js with a fake AudioContext: sting deferral on a suspended context, and the
// scheduler interval following tab visibility. Usage: node tests/fix-data/music_check.js
const fs = require('fs'), path = require('path'), vm = require('vm');
let made = 0, started = 0, intervals = new Set(), visHandler = null, resumeResolve = null;
const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
const node = () => ({ connect() {}, disconnect() {}, start() { started++; }, stop() {}, gain: param(), frequency: param(), detune: param(), Q: param(), delayTime: param(),
  threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() });
class AC { constructor() { made++; this.state = AC.initial; this.currentTime = 1; this.destination = node(); }
  createGain() { return node(); } createOscillator() { return node(); } createBiquadFilter() { return node(); } createDelay() { return node(); } createDynamicsCompressor() { return node(); }
  resume() { return new Promise(r => { resumeResolve = () => { this.state = 'running'; r(); }; }); } suspend() { this.state = 'suspended'; return Promise.resolve(); } }
const doc = { hidden: false, addEventListener(t, f) { if (t === 'visibilitychange') visHandler = f; } };
const win = { AudioContext: AC, document: doc, setInterval: f => { const id = {}; intervals.add(id); return id; }, clearInterval: id => intervals.delete(id), setTimeout, clearTimeout, Date, Math, Number, Set, Promise, String, isFinite };
win.window = win; vm.createContext(win);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '..', 'fx', 'music.js'), 'utf8'), win);
const M = win.HTMusic, ok = (c, m) => { console.log(c ? 'PASS' : 'FAIL', m); if (!c) process.exitCode = 1; };
(async () => {
  AC.initial = 'suspended';
  ok(M.sting('nope') === false && made === 0, 'unknown sting kind makes no context');
  ok(M.sting('event') === true && started === 0, 'sting on a suspended context is not scheduled yet');
  resumeResolve(); await null; await null;
  ok(started === 2, 'sting plays once the context resumes promptly (' + started + ' voices)');
  win.HTMusic.start(); const afterStart = started;
  ok(intervals.size === 1, 'start() runs one scheduler interval');
  doc.hidden = true; visHandler(); ok(intervals.size === 0, 'interval cleared while the tab is hidden');
  doc.hidden = false; visHandler(); ok(intervals.size === 1, 'interval restored when visible again');
  M.stop(); ok(intervals.size === 0 && M.isPlaying() === false, 'stop() clears the interval');
  ok(afterStart > 2, 'bed oscillators started');
  setTimeout(() => process.exit(process.exitCode || 0), 50);
})();
