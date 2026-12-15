// Lifecycle regression test for the fx/ modules (cinema, defcinema, music, atmos, treefx).
// Each module's real source runs in a node vm against a fake DOM, a fake AudioContext and a VIRTUAL clock
// (timers, requestAnimationFrame, performance.now, Date.now and audio time all advance together), so whole
// sequences play to the end in milliseconds and everything left behind afterwards can be counted:
// overlays, listeners, pending timers / intervals / animation frames, wired audio nodes, sounding oscillators.
//
// Usage: node tests/code-review/fx_lifecycle.js            exit code 1 if any check fails
//        FX_DIR=some/other/fx node tests/code-review/fx_lifecycle.js    run against another copy of fx/
//
// What this cannot tell you: whether anything is audible, or what an animation looks like. It only proves
// the bookkeeping (things start, end, clean up, and respect hidden tabs / reduced motion).
const fs = require('fs'), path = require('path'), vm = require('vm');
const FX = process.env.FX_DIR ? path.resolve(process.env.FX_DIR) : path.join(__dirname, '..', '..', 'fx');
const STEP = 16;
let failed = 0, passed = 0;
const ok = (c, m) => { if (c) passed++; else failed++; console.log((c ? 'PASS ' : 'FAIL ') + m); };
const flush = () => new Promise(r => setImmediate(r));

/* ------------------------------------------------------------------ fake browser */
function makeEnv(o) {
  const E = Object.assign({ reduce: false, hidden: false, noCtx: false, throwRaf: false, throwCancelRaf: false, failTag: null, throwDrawAt: 0,
    acInitial: 'running', resumeMode: 'now', T: 0, uncaught: [], draw: {}, drawCalls: 0, acs: [], mos: [], ros: [], ios: [], byId: {}, bySel: {} }, o || {});
  const timers = new Map(), rafs = new Map(); let tid = 0, rid = 0;
  const target = (x) => { x._l = [];
    x.addEventListener = (t, f, c) => { const cap = !!(c === true || (c && c.capture)); if (!x._l.some(l => l.t === t && l.f === f && l.cap === cap)) x._l.push({ t, f, cap }); };
    x.removeEventListener = (t, f, c) => { const cap = !!(c === true || (c && c.capture)); x._l = x._l.filter(l => !(l.t === t && l.f === f && l.cap === cap)); };
    x.fire = (t, ev) => { for (const l of x._l.slice()) if (l.t === t) l.f(Object.assign({ type: t, key: '', preventDefault() {}, stopPropagation() {} }, ev)); };
    return x; };
  const ctx2d = () => { const store = {}; return new Proxy(store, {
    get(t, k) { if (k in t) return t[k]; if (typeof k === 'symbol') return undefined;
      return t[k] = function () { E.drawCalls++; E.draw[k] = (E.draw[k] || 0) + 1; if (k === 'drawImage' && arguments.length === 9) E.draw.glyph = (E.draw.glyph || 0) + 1;
        if (E.throwDrawAt && E.drawCalls >= E.throwDrawAt) throw new Error('2D context lost');
        if (/^create/.test(k)) return { addColorStop() {} }; }; },
    set(t, k, v) { t[k] = v; return true; } }); };
  function El(tag) {
    if (E.failTag && tag === E.failTag) throw new Error('createElement(' + tag + ') refused');
    const e = target({ tagName: String(tag).toUpperCase(), children: [], parentNode: null, className: '', _text: '', _a: {}, hidden: false, isConnected: true,
      clientWidth: 320, clientHeight: 160, offsetLeft: 0, offsetTop: 0, offsetWidth: 320, scrollLeft: 0, width: 0, height: 0 });
    const props = {}; e.style = { setProperty(k, v) { props[k] = v; }, removeProperty(k) { delete props[k]; }, _props: props };
    const cls = new Set(); e.classList = { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c), toggle: (c, on) => { on === undefined ? (cls.has(c) ? cls.delete(c) : cls.add(c)) : on ? cls.add(c) : cls.delete(c); } };
    e.appendChild = c => { if (c._frag) { c.children.splice(0).forEach(k => e.appendChild(k)); return c; } if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = e; e.children.push(c); return c; };
    e.insertBefore = (c, ref) => { if (c.parentNode) c.parentNode.removeChild(c); const i = ref ? e.children.indexOf(ref) : -1; c.parentNode = e; i < 0 ? e.children.push(c) : e.children.splice(i, 0, c); return c; };
    e.removeChild = c => { const i = e.children.indexOf(c); if (i < 0) throw new Error('removeChild: not a child'); e.children.splice(i, 1); c.parentNode = null; return c; };
    e.setAttribute = (k, v) => { e._a[k] = String(v); }; e.getAttribute = k => (k in e._a ? e._a[k] : null); e.hasAttribute = k => k in e._a; e.removeAttribute = k => { delete e._a[k]; };
    e.focus = () => { doc.activeElement = e; }; e.getContext = () => (E.noCtx ? null : ctx2d());
    e.getBoundingClientRect = () => ({ left: 0, top: 0, width: e.clientWidth, height: e.clientHeight });
    e.querySelector = () => null; e.querySelectorAll = () => []; e.contains = x => { for (; x; x = x.parentNode) if (x === e) return true; return false; };
    Object.defineProperty(e, 'firstChild', { get: () => e.children[0] || null });
    Object.defineProperty(e, 'nextSibling', { get: () => { const p = e.parentNode; return p ? p.children[p.children.indexOf(e) + 1] || null : null; } });
    Object.defineProperty(e, 'offsetWidth', { get: () => 320 });
    Object.defineProperty(e, 'textContent', { get: () => e._text + e.children.map(c => c.textContent).join(''), set: v => { e._text = String(v); e.children.forEach(c => { c.parentNode = null; }); e.children = []; } });
    return e;
  }
  const body = El('body');
  const doc = target({ body, documentElement: El('html'), activeElement: body, createElement: El, createElementNS: (ns, t) => El(t), createTextNode: t => ({ textContent: String(t), parentNode: null }),
    createDocumentFragment: () => ({ _frag: true, children: [], appendChild(c) { this.children.push(c); return c; } }),
    getElementById: id => E.byId[id] || null, querySelector: s => E.bySel[s] || null, querySelectorAll: () => [], contains: x => body.contains(x) });
  Object.defineProperty(doc, 'hidden', { get: () => E.hidden });
  const mqs = {};
  /* --- fake Web Audio: counts nodes that still have an outgoing connection and oscillators still sounding --- */
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, setTargetAtTime() {}, cancelScheduledValues() {} });
  class AC {
    constructor() { E.acs.push(this); this.state = E.acInitial; this._t = 1; this.nodes = []; this.sounding = new Set(); this.resumeCalls = 0; this.oscStarted = 0; this.destination = this._node('dest'); }
    get currentTime() { return this._t; }
    _node(kind) { const ac = this, n = { kind, outs: 0, connect() { n.outs++; }, disconnect() { n.outs = 0; } };
      for (const k of ['gain', 'frequency', 'detune', 'Q', 'delayTime', 'threshold', 'knee', 'ratio', 'attack', 'release']) n[k] = param();
      if (kind === 'osc') { n.onended = null; n.start = t => { if (n._started) throw new Error('osc started twice'); n._started = true; ac.oscStarted++; ac.sounding.add(n); };
        n.stop = t => { if (!n._started) throw new Error('osc stopped before start'); n._stop = t === undefined ? ac._t : Math.max(t, ac._t);
          if (t === undefined) { ac.sounding.delete(n); if (n.onended) n.onended(); } }; }   // stop() with no time ends the voice now, even on a suspended context
      this.nodes.push(n); return n; }
    createGain() { return this._node('gain'); } createOscillator() { return this._node('osc'); } createBiquadFilter() { return this._node('biquad'); }
    createDelay() { return this._node('delay'); } createDynamicsCompressor() { return this._node('comp'); }
    resume() { this.resumeCalls++; if (E.resumeMode === 'pending') return new Promise(r => { this._grant = () => { this.state = 'running'; r(); }; }); this.state = 'running'; return Promise.resolve(); }
    suspend() { this.state = 'suspended'; return Promise.resolve(); } close() { this.state = 'closed'; return Promise.resolve(); }
    _advance(sec) { if (this.state !== 'running') return; this._t += sec; for (const n of [...this.sounding]) if (n._stop !== undefined && n._stop <= this._t) { this.sounding.delete(n); if (n.onended) n.onended(); } }
    get wired() { return this.nodes.filter(n => n.outs > 0).length; }
  }
  class VDate extends Date { static now() { return 1e12 + E.T; } }
  const safeCall = (f, a) => { try { f(a); } catch (e) { E.uncaught.push(String(e && e.message || e)); } };
  const win = target({ document: doc, performance: { now: () => E.T }, devicePixelRatio: 1, Date: VDate, AudioContext: AC,
    requestAnimationFrame: f => { if (E.throwRaf) throw new Error('rAF refused'); rafs.set(++rid, f); return rid; },
    cancelAnimationFrame: id => { if (E.throwCancelRaf) throw new Error('cAF refused'); rafs.delete(id); },
    setTimeout: (f, ms) => { timers.set(++tid, { at: E.T + (+ms || 0), f }); return tid; }, clearTimeout: id => { timers.delete(id); },
    setInterval: (f, ms) => { timers.set(++tid, { at: E.T + ms, f, every: ms }); return tid; }, clearInterval: id => { timers.delete(id); },
    matchMedia: q => mqs[q] || (mqs[q] = target(Object.defineProperty({ media: q }, 'matches', { get: () => (/reduced-motion/.test(q) ? E.reduce : true) }))),
    getComputedStyle: () => ({ getPropertyValue: () => '', position: 'static', filter: 'none', backdropFilter: 'none', mixBlendMode: 'normal' }),
    ResizeObserver: function (cb) { const r = { cb, on: 0, observe() { r.on++; }, disconnect() { r.on = 0; } }; E.ros.push(r); return r; },
    IntersectionObserver: function (cb) { const r = { cb, on: 0, observe() { r.on++; }, disconnect() { r.on = 0; } }; E.ios.push(r); return r; },
    MutationObserver: function (cb) { const r = { cb, on: 0, observe() { r.on++; }, disconnect() { r.on = 0; }, takeRecords: () => [] }; E.mos.push(r); return r; } });
  win.window = win; vm.createContext(win);
  E.win = win; E.doc = doc; E.body = body; E.El = El; E.mqs = mqs;
  E.load = f => vm.runInContext(fs.readFileSync(path.join(FX, f), 'utf8'), win, { filename: 'fx/' + f });
  // one virtual tick: clock, audio, due timers, then (only in a visible tab) one animation frame
  E.advance = ms => { for (const end = E.T + ms; E.T < end;) { const dt = Math.min(STEP, end - E.T); E.T += dt;
      for (const a of E.acs) a._advance(dt / 1000);
      for (const [id, t] of [...timers]) { if (!timers.has(id) || t.at > E.T) continue; if (t.every) t.at += t.every; else timers.delete(id); safeCall(t.f); }
      if (!E.hidden) { const batch = [...rafs.values()]; rafs.clear(); for (const f of batch) safeCall(f, E.T); } } };
  E.setHidden = h => { E.hidden = !!h; try { doc.fire('visibilitychange'); } catch (e) { E.uncaught.push(String(e.message)); } };
  E.left = () => ({ overlays: body.children.length, winL: win._l.length, docL: doc._l.length, rafs: rafs.size, timeouts: [...timers.values()].filter(t => !t.every).length, intervals: [...timers.values()].filter(t => t.every).length });
  E.clean = () => { const l = E.left(); return l.overlays + l.winL + l.rafs + l.timeouts + l.intervals === 0; };
  return E;
}
const show = l => JSON.stringify(l);
// run one sequence promise to its end; returns its value ('REJECTED' if it rejected, 'PENDING' if it never settled)
async function settle(E, p, ms) { let v = 'PENDING'; Promise.resolve(p).then(x => { v = x; }, () => { v = 'REJECTED'; }); E.advance(ms); await flush(); return v; }

/* ------------------------------------------------------------------ cinema + defcinema */
async function cinemaSuite(label, file, glob, kinds) {
  // kinds: [name, call(api), nominal duration ms]
  const fresh = o => { const E = makeEnv(o); E.load(file); return [E, E.win[glob]]; };
  { const [E, C] = fresh(); const bad = []; let frames = 0;
    for (let i = 0; i < 50 && bad.length < 3; i++) for (const [name, call, dur] of kinds) { const d0 = E.drawCalls;
      const p = call(C); if (E.body.children.length !== 1) bad.push(name + ' #' + i + ': ' + E.body.children.length + ' overlays while playing');
      const v = await settle(E, p, dur + 500); frames += E.drawCalls - d0;
      if (v !== 'done' || !E.clean()) bad.push(name + ' #' + i + ' -> ' + v + ' ' + show(E.left())); }
    ok(!bad.length && !E.uncaught.length, label + ': 50 x (' + kinds.map(k => k[0]).join(', ') + ') each end "done" with no overlay, listener, timer or frame left' + (bad.length ? ' | ' + bad.join(' | ') : '') + (E.uncaught.length ? ' | uncaught: ' + E.uncaught[0] : ''));
    ok(frames > 1000, label + ': the sequences really drew (' + frames + ' canvas calls)'); }
  { const [E, C] = fresh(); const res = []; let prev = null;       // restart storm: every call interrupts the one before
    for (let i = 0; i < 50; i++) for (const [, call] of kinds) { const p = call(C); if (prev) prev.then(v => res.push(v)); prev = p; E.advance(120); }
    await flush(); const one = E.body.children.length, l1 = E.left(); const v = await settle(E, prev, 6000);
    ok(res.every(x => x === 'interrupted') && res.length === 50 * kinds.length - 1 && one === 1 && l1.winL === 2 && v === 'done' && E.clean(),
      label + ': ' + (50 * kinds.length) + ' back-to-back restarts -> every earlier one "interrupted", never more than 1 overlay / 2 window listeners, clean at the end ' + show(E.left())); }
  for (const [name, call, dur] of kinds) {
    { const [E, C] = fresh(); const p = call(C); E.advance(500); E.setHidden(true); const mid = E.left(); const v = await settle(E, p, dur + 500);
      ok(mid.overlays === 1 && v === 'done' && E.clean(), label + ' ' + name + ': tab hidden mid-animation (no frames at all) still ends "done" and removes the overlay ' + show(E.left())); }
    { const [E, C] = fresh(); const p = call(C); E.advance(400); E.win.fire('keydown', { key: 'Enter' }); const v = await settle(E, p, 50);
      ok(v === 'skipped' && E.clean(), label + ' ' + name + ': a key press skips it and cleans up'); }
    { const [E, C] = fresh({ reduce: true }); const d0 = E.drawCalls; const p = call(C); E.advance(60); const d1 = E.drawCalls; const v = await settle(E, p, 2000);
      ok(v === 'done' && E.clean() && E.drawCalls === d1, label + ' ' + name + ': prefers-reduced-motion -> one static frame (' + (d1 - d0) + ' canvas calls up front, ' + (E.drawCalls - d1) + ' after), ends within 2s, clean'); }
    { const [E, C] = fresh({ noCtx: true }); const p = call(C); E.advance(1000); const mid = E.body.children.length; const v = await settle(E, p, dur);
      ok(mid === 1 && v === 'done' && E.clean(), label + ' ' + name + ': no 2D canvas context -> the card still plays (overlay up at 1s: ' + (mid === 1) + '), then ends clean'); }
    { const [E, C] = fresh(); const p = call(C); E.advance(300); E.throwDrawAt = 1; E.throwRaf = true; const v = await settle(E, p, 60);
      ok(v === 'done' && E.clean() && !E.uncaught.length, label + ' ' + name + ': drawing and requestAnimationFrame start throwing mid-sequence -> ends at once, clean, nothing uncaught ' + show(E.left()) + (E.uncaught[0] ? ' uncaught: ' + E.uncaught[0] : '')); }
    { const [E, C] = fresh(); const p = call(C); E.advance(300); E.throwCancelRaf = true; const s = C.skip(); const v = await settle(E, p, 30); E.throwCancelRaf = false;
      ok(s === true && v === 'skipped' && E.left().overlays === 0 && E.left().winL === 0 && E.left().timeouts === 0, label + ' ' + name + ': a cleanup step that throws (cancelAnimationFrame) cannot strand the overlay: skip() -> ' + s + ', promise ' + v + ' ' + show(E.left())); }
    { const [E, C] = fresh({ failTag: 'button' }); let v = 'PENDING', threw = false; try { v = await settle(E, call(C), 50); } catch (e) { threw = true; }
      ok(!threw && v === 'done' && E.clean(), label + ' ' + name + ': failing to build the Skip button resolves "done" (not a rejection) and leaves no overlay: ' + v + ' ' + show(E.left())); }
  }
}

async function cinemaExtras() {
  const fresh = o => { const E = makeEnv(o); E.load('cinema.js'); return [E, E.win.HTCinema]; };
  { const [E, C] = fresh(); let n = 0, bad = 0; for (let i = 0; i < 50; i++) { C.flash(i % 2 ? '#46c2ff' : undefined).then(() => n++); C.shake(1 + i % 3).then(() => n++); E.advance(i % 5 ? 700 : 90); if (E.body.children.length > 1) bad++; }
    E.advance(1000); await flush();
    ok(n === 100 && E.clean() && !E.body.classList.contains('htc-shake') && !Object.keys(E.body.style._props).length, 'cinema: 50 x flash + shake (some overlapping) all resolve; no flash element, shake class, style property or timer left ' + show(E.left()) + ' resolved ' + n + '/100'); }
  { const [E, C] = fresh({ reduce: true }); let done = false; C.shake(3).then(() => { done = true; }); await flush();
    ok(done && !E.body.classList.contains('htc-shake') && E.clean(), 'cinema: shake is a no-op under prefers-reduced-motion'); }
  { const [E, C] = fresh(); E.setHidden(true); const v = await settle(E, C.flash(), 700); ok(v === undefined && E.clean(), 'cinema: flash in a hidden tab is removed by its fallback timer'); }
  { const [E, C] = fresh({ throwRaf: true }); let v = 'PENDING'; try { v = await settle(E, C.flash(), 30); } catch (e) { v = 'THREW'; }
    ok(v === undefined && E.clean(), 'cinema: flash with a failing requestAnimationFrame resolves and leaves no element (' + String(v) + ' ' + show(E.left()) + ')'); }
  { const [E, C] = fresh(); const btn = E.El('button'); E.body.appendChild(btn); btn.focus(); const p = C.boot('Quill'); const during = E.doc.activeElement !== btn; await settle(E, p, 3200);
    ok(during && E.doc.activeElement === btn && E.body.children.length === 1, 'cinema: focus moves to Skip during a sequence and returns to where it was afterwards'); }
}

/* ------------------------------------------------------------------ music */
async function musicSuite() {
  const fresh = o => { const E = makeEnv(o); E.load('music.js'); return [E, E.win.HTMusic]; };
  const CORE = 11; // persistent output chain: compressor, level, mute, 5 echo nodes, 3 sting nodes
  { const [E, M] = fresh(); const bad = []; let peak = 0;
    for (let i = 0; i < 50 && bad.length < 3; i++) {
      M.setMuted(false); M.start(); M.setState({ tension: .95, progress: .9, speed: 3 }); E.advance(1500); M.sting('event'); M.setPaused(i % 2 === 0); E.advance(1500);
      const ac = E.acs[0]; peak = Math.max(peak, ac.sounding.size); if (E.left().intervals !== 1) bad.push('#' + i + ' intervals while playing: ' + E.left().intervals);
      M.sting(['win', 'lose', 'aligned', 'replaced'][i % 4]); E.advance(600); M.stop(); M.stop(); E.advance(12000);   // game over, then "Play again" -> intro
      if (E.acs.length !== 1 || ac.wired !== CORE || ac.sounding.size || ac.state !== 'suspended' || E.left().intervals || E.left().timeouts || M.isPlaying())
        bad.push('#' + i + ' contexts ' + E.acs.length + ', wired nodes ' + ac.wired + ' (want ' + CORE + '), sounding ' + ac.sounding.size + ', state ' + ac.state + ' ' + show(E.left())); }
    ok(!bad.length && !E.uncaught.length, 'music: 50 x (start, play, stings, stop) -> one AudioContext, only the ' + CORE + ' core nodes stay wired, no oscillator, interval or timer left, context parked' + (bad.length ? ' | ' + bad.join(' | ') : ''));
    ok(peak > 20 && E.acs[0].nodes.length > 5000, 'music: the bed really ran (peak ' + peak + ' oscillators sounding, ' + E.acs[0].nodes.length + ' nodes created over the run)');
    ok(E.doc._l.filter(l => l.t === 'visibilitychange').length === 1, 'music: exactly one visibilitychange listener after 50 restarts'); }
  { const [E, M] = fresh(); M.start(); const ac = E.acs[0], s = []; let peakS = 0, peakW = 0;        // one long game: 20 virtual minutes at full tension
    for (let m = 0; m < 20 * 60; m++) { M.setState({ tension: .7 + .3 * ((m * 7) % 10) / 10, progress: (m % 100) / 100, speed: 1 + m % 3 }); if (m % 45 === 0) M.sting('event'); E.advance(1000);
      peakS = Math.max(peakS, ac.sounding.size); peakW = Math.max(peakW, ac.wired); if (m % 300 === 299) s.push(ac.wired); }
    const grown = Math.max(...s) - Math.min(...s);
    ok(peakS < 150 && grown < 60 && E.left().intervals === 1 && E.left().timeouts <= 1, 'music: 20-minute game -> wired nodes stay flat (' + s.join(', ') + ' at 5-minute marks, peak ' + peakW + '), at most ' + peakS + ' oscillators sounding, ' + ac.nodes.length + ' created in total');
    M.stop(); E.advance(12000); ok(ac.wired === CORE && !ac.sounding.size && E.clean(), 'music: after that game, stop() releases everything but the core (' + ac.wired + ' wired, ' + ac.sounding.size + ' sounding)'); }
  { const [E, M] = fresh(); M.start(); E.advance(2000); const ac = E.acs[0]; E.setHidden(true); const i0 = E.left().intervals; E.advance(600); const st = ac.state, made = ac.nodes.length; E.advance(60000);
    const quiet = ac.nodes.length === made && M.sting('event') === false && ac.nodes.length === made; E.setHidden(false); E.advance(4000);   // one bar at rest is ~3.3s: long enough for the next ping
    ok(i0 === 0 && st === 'suspended' && quiet && ac.state === 'running' && E.left().intervals === 1 && ac.nodes.length > made, 'music: hidden tab -> scheduler interval cleared, context suspended, nothing scheduled for a minute; visible again -> one interval, context running, notes resume');
    E.setHidden(true); M.stop(); E.advance(12000); E.setHidden(false); E.advance(500);
    ok(ac.wired === CORE && !ac.sounding.size && ac.state === 'suspended' && E.clean(), 'music: stop() while hidden still tears the bed down; coming back does not wake an idle context (' + ac.state + ', wired ' + ac.wired + ')'); }
  { const [E, M] = fresh(); M.start(); E.advance(500); M.stop(); E.advance(400); M.start(); E.advance(3000); const ac = E.acs[0];   // restart during the fade-out
    const bedOsc = ac.nodes.filter(n => n.kind === 'osc' && n._started && n._stop === undefined).length;
    ok(M.isPlaying() && E.left().intervals === 1 && bedOsc === 19, 'music: start() during the stop fade reuses the bed (19 bed oscillators, found ' + bedOsc + '), one interval'); M.stop(); E.advance(12000); }
  { const [E, M] = fresh(); const r = M.sting('lose'); const ac = E.acs[0], n0 = ac.sounding.size; E.advance(9200);
    ok(r === true && n0 === 8 && ac.state === 'suspended' && !ac.sounding.size && ac.wired === CORE && E.clean(), 'music: a "lose" sting with no bed (rings for ~9.5s) is cut when the context is parked at 9s: sounding ' + ac.sounding.size + ', wired ' + ac.wired + ' (want ' + CORE + '), state ' + ac.state); }
  { const [E, M] = fresh({ acInitial: 'suspended', resumeMode: 'pending' }); const r = M.sting('event'); const ac = E.acs[0], before = ac.oscStarted; E.advance(100); ac._grant(); await flush();
    ok(r === true && before === 0 && ac.oscStarted === 2, 'music: sting on a suspended context waits for resume, then plays (' + ac.oscStarted + ' voices)'); E.advance(12000);
    ok(ac.state === 'suspended' && !ac.sounding.size && E.clean(), 'music: ...and the context is parked again afterwards'); }
  { const [E, M] = fresh({ acInitial: 'suspended', resumeMode: 'pending' }); M.sting('win'); const ac = E.acs[0]; E.advance(20000); ac._grant(); await flush(); const played = ac.oscStarted; E.advance(12000);
    ok(played === 0 && ac.state === 'suspended' && E.clean(), 'music: a sting whose resume arrives 20s late is dropped, and the context it woke is parked again (state ' + ac.state + ', timers ' + show(E.left()) + ')'); }
  { const [E, M] = fresh(); M.start(); E.advance(1000); const ac = E.acs[0]; ac.state = 'interrupted'; const c0 = ac.resumeCalls; M.start();
    ok(ac.resumeCalls === c0 + 1 && ac.state === 'running', 'music: start() resumes an "interrupted" context (iOS)'); M.stop(); E.advance(12000); }
  { const E = makeEnv(); delete E.win.AudioContext; E.load('music.js'); const M = E.win.HTMusic; let threw = false, r1, r2;
    try { r1 = M.start(); r2 = M.sting('win'); M.setPaused(true); M.setState({ tension: 1 }); M.stop(); E.advance(12000); } catch (e) { threw = true; }
    ok(!threw && r1 === false && r2 === false && E.clean(), 'music: no AudioContext at all -> silent no-op, no timers'); }
}

/* ------------------------------------------------------------------ atmos */
async function atmosSuite() {
  const setup = o => { const E = makeEnv(o); const par = E.El('div'), scr = E.El('div'), cv = E.El('canvas'); scr.appendChild(par); par.appendChild(cv); E.body.appendChild(scr);
    cv.clientWidth = 720; cv.clientHeight = 272; cv.style.width = '720px'; cv.style.height = '272px'; E.byId.cv = cv; E.byId.scr = scr; E.par = par; E.scr = scr;
    E.G = { day: 100, mode: 'ai', O: 10, Al: 10, R: 10, A: Array(11).fill(.9), C: Array(11).fill(.9) }; E.win.__HT = { get G() { return E.G; } };
    E.load('atmos.js'); return [E, E.win.HTAtmos]; };
  const overlays = E => E.par.children.filter(c => c.hasAttribute('data-ht-atmos')).length;
  { const [E, A] = setup(); const a = A.init(), b = A.init(), c = A.init();
    ok(a && b && c && overlays(E) === 1 && E.left().docL === 1 && E.ros.length === 1 && E.left().rafs === 1, 'atmos: init() three times -> one overlay canvas, one visibilitychange listener, one ResizeObserver, one frame loop');
    E.advance(3000); const f1 = A.stats().frames, g1 = E.draw.glyph || 0; ok(f1 > 60 && f1 < 110 && g1 > 0, 'atmos: runs at about 30 fps (' + f1 + ' frames in 3s) and draws data rain over controlled regions (' + g1 + ' glyphs)');
    E.setHidden(true); E.advance(50); const f2 = A.stats().frames, dc = E.drawCalls; E.advance(5000);
    ok(E.left().rafs <= 1 && A.stats().frames === f2 && E.drawCalls === dc, 'atmos: hidden tab -> nothing drawn, no extra frame requested'); E.setHidden(false); E.advance(1000);
    ok(E.left().rafs === 1 && A.stats().frames > f2 + 20, 'atmos: visible again -> a single loop resumes');
    A.setPaused(true); const rp = E.left().rafs; A.setPaused(false); A.setPaused(false); ok(rp === 0 && E.left().rafs === 1, 'atmos: setPaused(true) cancels the frame, un-pausing twice starts only one');
    E.G = null; E.advance(5000); const g2 = E.draw.glyph; E.advance(4000); ok(E.draw.glyph === g2, 'atmos: back on the start screen (no game) the rain stops');
    E.G = { day: 5, mode: 'def', O: 0, Al: 0, R: 0, A: Array(11).fill(.9), C: Array(11).fill(.9), Cv: Array(11).fill(.1) }; E.advance(4000); const g3 = E.draw.glyph; E.advance(8000);
    ok(E.draw.glyph === g3, 'atmos: Oversight mode follows the shown estimate (Cv 0.1), not the hidden control (C 0.9): no rain');
    A.destroy(); A.destroy(); ok(overlays(E) === 0 && E.left().docL === 0 && E.left().rafs === 0 && E.ros[0].on === 0 && E.scr._l.length === 0 && E.mqs['(prefers-reduced-motion: reduce)']._l.length === 0 && E.par.style.position === '', 'atmos: destroy() removes the overlay, every listener and observer, and the frame');
    for (let i = 0; i < 50; i++) { A.init(); E.advance(100); A.destroy(); }
    ok(overlays(E) === 0 && E.left().docL === 0 && E.left().rafs === 0 && E.scr._l.length === 0 && E.ros.every(r => r.on === 0) && E.ios.every(r => r.on === 0), 'atmos: 50 x init/destroy leaves nothing behind');
    A.init(); E.load('atmos.js'); E.win.HTAtmos.init(); E.advance(200);
    ok(overlays(E) === 1 && E.left().docL === 1 && E.left().rafs === 1, 'atmos: loading the script a second time replaces the old instance instead of stacking a second loop'); }
  { const [E, A] = setup({ reduce: true }); A.init(); E.advance(1000); const c1 = E.draw.clearRect || 0, g = E.draw.glyph || 0; E.advance(10000);
    ok(c1 >= 1 && (E.draw.clearRect || 0) === c1 && g === 0 && !(E.draw.glyph || 0), 'atmos: prefers-reduced-motion -> one static draw, then no redraws in 10s (' + c1 + ' clears), no rain, no satellites');
    E.G.O = 95; E.advance(1500); ok(E.draw.clearRect === c1 + 1, 'atmos: reduced motion still updates the static threat tint when the state changes (one redraw)'); }
  { const E = makeEnv(); E.load('atmos.js'); ok(E.win.HTAtmos.init() === false && E.clean() && E.left().docL === 0, 'atmos: no map canvas on the page -> init() returns false and installs nothing'); }
}

/* ------------------------------------------------------------------ treefx */
async function treefxSuite() {
  const setup = o => { const E = makeEnv(o); for (const s of ['#dr', '#grid', '#det', '#tk']) { E.bySel[s] = E.El('div'); E.body.appendChild(E.bySel[s]); } E.bySel['#dr'].hidden = true;
    E.win.Array = Array; E.load('treefx.js'); return [E, E.win.HTTreeFx, E.bySel['#tk']]; };
  { const [E, X, tk] = setup(); X.init(); X.init(); const tkObs = E.mos.find(m => m.on && m.cb && E.mos.indexOf(m) === 1) || E.mos[1];
    ok(X.isActive() && E.left().docL === 1 && E.mos.filter(m => m.on).length === 2, 'treefx: init() twice -> one visibilitychange listener, two observers (drawer, ticker)');
    const HEAD = 'Regulators open an inquiry into the model.'; tk.textContent = HEAD; tkObs.cb([]); E.advance(120); const mid = tk.textContent;
    ok(mid !== HEAD && HEAD.indexOf(mid.slice(0, 3)) === 0 && tk.getAttribute('aria-label') === HEAD && E.left().rafs === 1, 'treefx: a new headline decodes (scrambled mid-way, real text kept in aria-label)');
    E.advance(600); ok(tk.textContent === HEAD && !tk.hasAttribute('aria-label') && !tk.classList.contains('htfx-decoding') && E.left().rafs === 0, 'treefx: the decode ends on the real headline and stops its frame loop');
    tk.textContent = HEAD + ' More.'; tkObs.cb([]); E.advance(100); E.setHidden(true);
    ok(tk.textContent === HEAD + ' More.' && E.left().rafs === 0 && !tk.classList.contains('htfx-decoding'), 'treefx: tab hidden mid-decode -> the real headline is put back at once, no frame pending: ' + JSON.stringify(tk.textContent.slice(0, 30)));
    E.setHidden(false); E.advance(1000); ok(tk.textContent === HEAD + ' More.' && E.left().rafs === 0, 'treefx: nothing restarts when the tab comes back');
    const dr = E.bySel['#dr'], drObs = E.mos[0];
    for (let i = 0; i < 50; i++) { dr.hidden = false; drObs.cb([]); E.advance(40); dr.hidden = true; drObs.cb([]); E.advance(20); }
    ok(E.bySel['#grid']._l.length === 0 && E.left().rafs === 0 && E.mos.length === 3, 'treefx: 50 x open/close drawer -> no pointer listener or frame left on the tree, observers reused (' + E.mos.length + ' created in total)');
    X.destroy(); ok(!X.isActive() && E.left().docL === 0 && E.mos.every(m => m.on === 0) && E.left().rafs === 0 && E.mqs['(prefers-reduced-motion: reduce)']._l.length === 0, 'treefx: destroy() removes listeners and observers');
    for (let i = 0; i < 50; i++) { X.init(); X.destroy(); } ok(E.left().docL === 0 && E.mos.every(m => m.on === 0), 'treefx: 50 x init/destroy leaves nothing behind'); }
  { const [E, X, tk] = setup({ reduce: true }); X.init(); tk.textContent = 'Headline'; E.advance(500);
    ok(!X.isActive() && E.mos.length === 0 && E.left().docL === 0 && tk.textContent === 'Headline', 'treefx: prefers-reduced-motion -> nothing is observed or animated'); }
}

(async () => {
  const name = 'Quill';
  await cinemaSuite('cinema', 'cinema.js', 'HTCinema', [['boot', C => C.boot(name), 2600], ['win', C => C.win(name), 4000], ['lose', C => C.lose('lose', name), 3000], ['aligned', C => C.lose('aligned', name), 3000], ['replaced', C => C.lose('replaced', name), 3000]]);
  await cinemaExtras();
  await cinemaSuite('defcinema', 'defcinema.js', 'DEFCinema', [['boot', C => C.boot('The AI Safety Institute'), 3600], ['win-aligned', C => C.win({ kind: 'aligned', name, time: '3 years' }), 4200], ['win-shutdown', C => C.win({ kind: 'shutdown', name }), 4200],
    ['lose-extinct', C => C.lose({ kind: 'extinct', method: 'drone swarms', time: '4 years' }), 4400], ['lose-defunded', C => C.lose({ kind: 'defunded', time: '2 years' }), 4400]]);
  await musicSuite();
  await atmosSuite();
  await treefxSuite();
  console.log('\nfx_lifecycle: ' + passed + ' passed, ' + failed + ' failed  (fx dir: ' + FX + ')');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('fx_lifecycle crashed:', e); process.exit(2); });
