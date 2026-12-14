/*
 * HTEerie — eerie, fully synthesized sound effects + ambient layer for Misaligned.
 * Plain browser JS, no dependencies, no audio files. Defines window.HTEerie.
 *
 *   HTEerie.init([audioCtx, destinationNode])  call from a user gesture; safe to call on every gesture
 *   HTEerie.setPalette('machine' | 'void' | 'haunt')
 *   HTEerie.setMuted(bool)   persists to localStorage 'ht-mute' (same key as the game's SFX)
 *   HTEerie.setVolume(0..1)
 *   HTEerie.sfx.<name>(...)  drop-in for every method of the game's SFX object:
 *        unlock amb setMuted isMuted tick collect derail buy open close news warn event choose speed win lose
 *      plus two extras the game does not call yet: lockdown(), milestone(level 0..1)
 *   HTEerie.ambient.start() / stop() / setTension(0..1) / setPaused(bool) / trigger(kind)
 *
 * Signal flow
 *   sfx voices ----> sfx bus ------------------------+
 *   voice sends ---> reverb (generated noise IR) ----+
 *   ambient bed --> duck (pause) -> fade (start/stop)+--> limiter -> soft clip -> volume -> mute -> out
 *
 * Nothing in here throws: every public method is wrapped, and a missing or
 * refused AudioContext just makes the module a silent no-op.
 */
(function (root) {
  'use strict';

  var OUT_GAIN = 0.3;           // final level at volume 1, after the limiter
  var MAX_VOICES = 14;          // hard cap on simultaneous one-shot voices
  var PAUSE_DUCK = 0.1;         // ambient level while paused
  var TENSION_TC = 1.2;         // glide time constant for setTension changes
  var PALETTES = ['machine', 'void', 'haunt'];
  var PALETTE_KEY = 'ht-eerie-palette';

  var ctx = null, dest = null, ownCtx = false, offline = false;
  var core = null;              // persistent output chain
  var voices = [];              // live one-shot voices, oldest first
  var lastPlay = {};            // name -> wall-clock ms of the last accepted call
  var bufs = {};                // generated buffers (noise, chatter, impulse responses, curves)
  var palette = 'machine';
  var muted = false, volume = 0.8;
  var hidden = (typeof document !== 'undefined') && !!document.hidden;
  var lastWake = -1e9, parked = false, idleTimer = null, suspendTimer = null;

  var bed = null, ambOn = false, ambPaused = false, tension = 0;
  var ambTimer = null, nextBeat = 0, nextEvent = 0, lastEvent = '';

  try { muted = root.localStorage.getItem('ht-mute') === '1'; } catch (e) {}
  try { var sp = root.localStorage.getItem(PALETTE_KEY); if (PALETTES.indexOf(sp) >= 0) palette = sp; } catch (e) {}

  function noop() {}
  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }
  function num(v, fb) { v = Number(v); return isFinite(v) ? v : fb; }
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function cents(c) { return Math.pow(2, c / 1200); }
  function sstep(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function cf(f) { f = Number(f); return isFinite(f) ? clamp(f, 8, 16000) : 440; }
  function perfNow() { try { return root.performance.now(); } catch (e) { return Date.now(); } }
  function later(fn, ms) { return setTimeout(function () { try { fn(); } catch (e) {} }, ms); }

  // ---------------------------------------------------------------- generated buffers

  function getWhite() {
    if (bufs.white) return bufs.white;
    var sr = ctx.sampleRate, n = (sr * 2) | 0, b = ctx.createBuffer(1, n, sr), a = b.getChannelData(0);
    for (var i = 0; i < n; i++) a[i] = Math.random() * 2 - 1;
    return (bufs.white = b);
  }

  // bit-crushed "data chatter": random square blips, sample-and-held to ~7 kHz and quantised to a few levels
  function getChatter() {
    if (bufs.chatter) return bufs.chatter;
    var sr = ctx.sampleRate, n = (sr * 2) | 0, b = ctx.createBuffer(1, n, sr), a = b.getChannelData(0);
    var F = [600, 900, 1200, 1800, 2400, 3600, 4800], hold = Math.max(1, Math.round(sr / 7000)), i = 0;
    while (i < n) {
      var seg = ((0.008 + Math.random() * 0.03) * sr) | 0, on = Math.random() < 0.72;
      var inc = F[(Math.random() * F.length) | 0] / sr, ph = 0, held = 0;
      for (var j = 0; j < seg && i < n; j++, i++) {
        if (i % hold === 0) held = on ? Math.round(((ph % 1) < 0.5 ? 1 : -1) * (0.55 + 0.45 * Math.random()) * 4) / 4 : 0;
        ph += inc;
        a[i] = held;
      }
    }
    return (bufs.chatter = b);
  }

  // staircase curve for amplitude bit-crushing
  function getCrush(levels) {
    var k = 'crush' + levels;
    if (bufs[k]) return bufs[k];
    var c = new Float32Array(1024);
    for (var i = 0; i < 1024; i++) c[i] = Math.round((i / 511.5 - 1) * levels) / levels;
    return (bufs[k] = c);
  }

  // linear to 0.7, then eases into a 0.95 ceiling: a hard guarantee behind the limiter
  function getClip() {
    if (bufs.clip) return bufs.clip;
    var c = new Float32Array(2048), tanh = Math.tanh || function (x) { var e = Math.exp(2 * x); return (e - 1) / (e + 1); };
    for (var i = 0; i < 2048; i++) {
      var x = (i / 1023.5 - 1) * 2, ax = Math.abs(x);               // curve spans input -2..2
      var y = ax < 0.7 ? ax : 0.7 + 0.25 * tanh((ax - 0.7) / 0.25);
      c[i] = x < 0 ? -y : y;
    }
    return (bufs.clip = c);
  }

  // "convolution-style" reverb: decaying, progressively darker stereo noise
  function getIR(name) {
    var k = 'ir-' + name;
    if (bufs[k]) return bufs[k];
    var p = PAL[name].rev, sr = ctx.sampleRate, n = Math.max(64, (p.len * sr) | 0);
    var b = ctx.createBuffer(2, n, sr), pre = Math.min(n - 1, (p.pre * sr) | 0);
    for (var ch = 0; ch < 2; ch++) {
      var a = b.getChannelData(ch), y = 0, span = n - pre;
      for (var i = pre; i < n; i++) {
        var x = (i - pre) / span;
        var e = (1 - x) * (1 - x) * Math.exp(-p.decay * x);
        if (p.bloom) e *= Math.min(1, x / p.bloom);                 // diffuse onset
        y += p.bright * (1 - p.darken * x) * ((Math.random() * 2 - 1) - y);
        a[i] = y * e;
      }
      if (p.ring) {                                                 // metallic early reflections
        for (var r = 1; r <= 7; r++) {
          var idx = pre + Math.round(sr * p.ring * r * (1 + 0.13 * ch));
          if (idx < n) a[idx] += ((r & 1) ? 1 : -1) * 0.7 / r;
        }
      }
    }
    return (bufs[k] = b);
  }

  // ---------------------------------------------------------------- context / output chain

  function createCtx() {
    if (ctx) return true;
    try {
      // only after a user gesture, where the browser can tell us
      var ua = root.navigator && root.navigator.userActivation;
      if (ua && ua.hasBeenActive === false) return false;
      var AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      dest = ctx.destination;
      ownCtx = true; offline = false;
      return true;
    } catch (e) { ctx = null; dest = null; return false; }
  }

  function resume() {
    try {
      if (ctx && !offline && ctx.state !== 'running' && ctx.state !== 'closed' && !hidden && ctx.resume) {
        var p = ctx.resume();
        if (p && p.catch) p.catch(noop);
      }
    } catch (e) {}
  }

  function ensureCore() {
    if (core) return true;
    if (!ctx) return false;
    try {
      var c = { nodes: [] };
      var N = function (n) { c.nodes.push(n); return n; };
      var G = function (v) { var g = N(ctx.createGain()); g.gain.value = v; return g; };

      c.pre = G(1);
      c.comp = N(ctx.createDynamicsCompressor());                   // limiter
      // high threshold, hard knee: transparent until things stack up, and almost no automatic make-up gain,
      // so quiet sounds sit at the same level in every browser
      c.comp.threshold.value = -3;
      c.comp.knee.value = 0;
      c.comp.ratio.value = 20;
      c.comp.attack.value = 0.003;
      c.comp.release.value = 0.25;
      c.clip = N(ctx.createWaveShaper());
      c.clip.curve = getClip();
      try { c.clip.oversample = '2x'; } catch (e) {}
      c.clipIn = G(0.5);                                            // curve spans -2..2
      c.vol = G(volume * OUT_GAIN);
      c.mute = G((muted || (hidden && !offline)) ? 0 : 1);
      c.pre.connect(c.comp); c.comp.connect(c.clipIn); c.clipIn.connect(c.clip);
      c.clip.connect(c.vol); c.vol.connect(c.mute); c.mute.connect(dest);

      c.sfx = G(1); c.sfx.connect(c.pre);
      c.amb = G(1); c.amb.connect(c.pre);

      c.revIn = G(1);
      c.conv = N(ctx.createConvolver());
      c.revLP = N(ctx.createBiquadFilter());
      c.revLP.type = 'lowpass'; c.revLP.Q.value = 0.5;
      c.revOut = G(1);
      c.revIn.connect(c.conv); c.conv.connect(c.revLP); c.revLP.connect(c.revOut); c.revOut.connect(c.pre);

      core = c;
      applyReverb();
      return true;
    } catch (e) { core = null; return false; }
  }

  function applyReverb() {
    if (!core) return;
    var p = PAL[palette].rev;
    try { core.conv.buffer = getIR(palette); } catch (e) {}
    try {
      core.revLP.frequency.setTargetAtTime(p.lp, ctx.currentTime, 0.05);
      core.revOut.gain.setTargetAtTime(p.wet, ctx.currentTime, 0.05);
    } catch (e) {}
  }

  function destroyCore() {
    if (!core) return;
    var n = core.nodes;
    core = null;
    for (var i = 0; i < n.length; i++) { try { n[i].disconnect(); } catch (e) {} }
  }

  function applyGates() {
    if (!ctx || !core) return;
    var t = ctx.currentTime;
    core.mute.gain.setTargetAtTime((muted || (hidden && !offline)) ? 0 : 1, t, 0.04);
    core.vol.gain.setTargetAtTime(volume * OUT_GAIN, t, 0.04);
    if (bed) bed.duck.gain.setTargetAtTime(ambPaused ? PAUSE_DUCK : 1, t, 0.25);
  }

  // park a context we own once nothing has sounded for a while
  function scheduleIdle() {
    if (!ownCtx || offline || bed || voices.length || idleTimer) return;
    idleTimer = later(function () {
      idleTimer = null;
      if (ownCtx && ctx && !bed && !voices.length && ctx.state === 'running' && ctx.suspend) {
        parked = true;
        var p = ctx.suspend(); if (p && p.catch) p.catch(noop);
      }
    }, 12000);
  }

  function wake() {
    if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
    if (!ctx || offline) return;
    if (parked) { parked = false; lastWake = perfNow(); }
    if (ctx.state !== 'running') resume();
  }

  // sounds may be scheduled only when they will be heard now, never queued behind a locked context
  function canPlay() {
    if (!ctx || !core || muted) return false;
    if (offline) return true;
    if (hidden) return false;
    return ctx.state === 'running' || perfNow() - lastWake < 600;
  }

  // ---------------------------------------------------------------- one-shot voices

  function env(g, t, d, peak, o) {
    var m = o.env || 'perc', a = o.a != null ? o.a : 0.004, r;
    peak = Math.max(0.0002, peak);
    g.setValueAtTime(0.0001, t);
    if (m === 'swell') {                                            // reversed: slow rise, sudden cut
      var c = Math.min(0.04, d * 0.15);
      g.exponentialRampToValueAtTime(peak, t + d - c);
      g.linearRampToValueAtTime(0, t + d);
    } else if (m === 'pad') {
      a = Math.min(a, d * 0.5);
      r = Math.min(o.r != null ? o.r : d * 0.4, d - a);
      g.linearRampToValueAtTime(peak, t + a);
      g.setValueAtTime(peak, t + d - r);
      g.linearRampToValueAtTime(0, t + d);
    } else {
      a = Math.min(a, d / 3);
      g.linearRampToValueAtTime(peak, t + a);
      g.exponentialRampToValueAtTime(0.0001, t + d);
    }
  }

  function Voice(name, prio, bus, send) {
    this.name = name; this.prio = prio;
    this.nodes = []; this.srcs = []; this.lfos = [];
    this.end = 0; this.last = null; this.dead = false; this.timer = null; this.bed = null;
    this.t0 = ctx.currentTime + 0.006;
    this.P = PAL[palette]; this.I = this.P.inst; this._wob = null;
    this.out = ctx.createGain(); this.out.gain.value = 1; this.out.connect(bus);
    this.nodes.push(this.out);
    if (send > 0) {
      var s = ctx.createGain(); s.gain.value = send;
      this.out.connect(s); s.connect(core.revIn);
      this.nodes.push(s);
    }
    var self = this;
    this.n = function (semi) { return self.P.root * Math.pow(2, semi / 12); };
  }
  var VP = Voice.prototype;

  VP.addSrc = function (node, t, d, offset) {
    var e = t + d + 0.03;
    if (offset != null) node.start(t, offset); else node.start(t);
    node.stop(e);
    this.srcs.push(node);
    if (e > this.end) { this.end = e; this.last = node; }
  };

  VP.gain = function (v, into) {
    var g = ctx.createGain(); g.gain.value = v; g.connect(into || this.out);
    this.nodes.push(g); return g;
  };

  VP.filt = function (type, f, q, into) {
    var n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = cf(f); n.Q.value = q;
    n.connect(into || this.out); this.nodes.push(n); return n;
  };

  // free-running LFO for the life of the voice; returns the depth gain to connect to a param
  VP.lfo = function (rate, depth) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = rate; g.gain.value = depth;
    o.connect(g); o.start(this.t0);
    this.lfos.push(o); this.nodes.push(g);
    return g;
  };

  // tape wow + flutter, in cents; connect to an oscillator's detune
  VP.wob = function () {
    if (!this._wob) {
      var d = this.P.wob || 6, sum = ctx.createGain();
      this.nodes.push(sum);
      this.lfo(rnd(0.55, 1.1), d).connect(sum);
      this.lfo(rnd(5.5, 7.5), d * 0.3).connect(sum);
      this._wob = sum;
    }
    return this._wob;
  };

  VP.crush = function (levels) {
    var w = ctx.createWaveShaper(); w.curve = getCrush(levels);
    w.connect(this.out); this.nodes.push(w); return w;
  };

  // o: a, env ('perc' | 'pad' | 'swell'), r, to (glide target Hz), gt (glide s), det (cents), wob, into
  VP.osc = function (type, f, at, d, peak, o) {
    o = o || {};
    var t = this.t0 + at, os = ctx.createOscillator(), g = ctx.createGain();
    os.type = type;
    os.frequency.setValueAtTime(cf(f), t);
    if (o.to) os.frequency.exponentialRampToValueAtTime(cf(o.to), t + (o.gt || d));
    if (o.det) os.detune.value = o.det;
    if (o.wob) this.wob().connect(os.detune);
    g.gain.value = 0; env(g.gain, t, d, peak, o);
    os.connect(g); g.connect(o.into || this.out);
    this.nodes.push(g); this.addSrc(os, t, d);
    return os;
  };

  // two-operator FM: inharmonic ratios (1.414, 2.76, 3.53) give the metallic / struck-bar tones
  VP.fm = function (f, ratio, idx, at, d, peak, o) {
    o = o || {};
    var t = this.t0 + at, c = ctx.createOscillator(), m = ctx.createOscillator();
    var mg = ctx.createGain(), g = ctx.createGain();
    f = cf(f);
    c.type = 'sine'; m.type = 'sine';
    c.frequency.setValueAtTime(f, t);
    m.frequency.setValueAtTime(cf(f * ratio), t);
    if (o.to) {
      c.frequency.exponentialRampToValueAtTime(cf(o.to), t + (o.gt || d));
      m.frequency.exponentialRampToValueAtTime(cf(o.to * ratio), t + (o.gt || d));
    }
    var dev = Math.max(0.01, idx * f);
    mg.gain.setValueAtTime(dev, t);
    mg.gain.exponentialRampToValueAtTime(Math.max(0.01, dev * (o.idxEnd != null ? o.idxEnd : 0.06)), t + d);
    if (o.wob) this.wob().connect(c.detune);
    g.gain.value = 0; env(g.gain, t, d, peak, o);
    m.connect(mg); mg.connect(c.frequency); c.connect(g); g.connect(o.into || this.out);
    this.nodes.push(mg, g); this.addSrc(m, t, d); this.addSrc(c, t, d);
    return c;
  };

  // o: buf ('chatter'), type, f, to, q, rate, into + envelope options. Returns the filter.
  VP.noise = function (at, d, peak, o) {
    o = o || {};
    var t = this.t0 + at, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    var b = o.buf === 'chatter' ? getChatter() : getWhite();
    s.buffer = b; s.loop = true;
    if (o.rate) s.playbackRate.value = o.rate;
    f.type = o.type || 'bandpass';
    f.frequency.setValueAtTime(cf(o.f || 1000), t);
    if (o.to) f.frequency.exponentialRampToValueAtTime(cf(o.to), t + d);
    f.Q.value = o.q != null ? o.q : 1;
    g.gain.value = 0; env(g.gain, t, d, peak, o);
    s.connect(f); f.connect(g); g.connect(o.into || this.out);
    this.nodes.push(f, g); this.addSrc(s, t, d, Math.random() * Math.max(0, b.duration - 0.2));
    return f;
  };

  // palette instruments
  VP.tone = function (f, at, d, pk, o) { this.I.tone(this, f, at, d, pk, o || {}); };
  VP.tap = function (f, at, pk) { this.I.tap(this, f, at, pk); };
  VP.air = function (at, d, pk, o) { this.I.air(this, at, d, pk, o || {}); };
  VP.low = function (at, d, pk, f) { this.I.low(this, at, d, pk, f); };

  function finalize(v) {
    if (v.dead) return;
    v.dead = true;
    if (v.timer) { clearTimeout(v.timer); v.timer = null; }
    var i = voices.indexOf(v), all = v.srcs.concat(v.lfos);
    if (i >= 0) voices.splice(i, 1);
    for (i = 0; i < all.length; i++) {
      try { all[i].onended = null; } catch (e) {}
      try { all[i].stop(); } catch (e) {}
      try { all[i].disconnect(); } catch (e) {}
    }
    for (i = 0; i < v.nodes.length; i++) { try { v.nodes[i].disconnect(); } catch (e) {} }
    v.srcs = []; v.lfos = []; v.nodes = []; v.last = null; v._wob = null;
    scheduleIdle();
  }

  // steal: quick fade so the cut never clicks, then release
  function kill(v) {
    if (v.dead || v.dying) return;
    v.dying = true;
    var i = voices.indexOf(v);
    if (i >= 0) voices.splice(i, 1);
    if (offline) { finalize(v); return; }
    try {
      var t = ctx.currentTime;
      v.out.gain.cancelScheduledValues(t);
      v.out.gain.setTargetAtTime(0, t, 0.012);
    } catch (e) {}
    if (v.timer) clearTimeout(v.timer);
    v.timer = later(function () { finalize(v); }, 80);
  }

  function seal(v) {
    if (!v.srcs.length) { finalize(v); return; }
    for (var i = 0; i < v.lfos.length; i++) { try { v.lfos[i].stop(v.end); } catch (e) {} }
    v.last.onended = function () { finalize(v); };
    // fallback for the case where 'ended' never arrives (suspended / closed context)
    if (!offline) v.timer = later(function () { finalize(v); }, Math.max(0, v.end - ctx.currentTime) * 1000 + 500);
  }

  // META: [min gap between accepted calls (s), max simultaneous of this name, priority, reverb send multiplier]
  var META = {
    tick: [0.045, 3, 0, 0.25], collect: [0.05, 3, 1, 0.5], derail: [0.08, 2, 1, 0.8], buy: [0.12, 1, 2, 1],
    open: [0.08, 1, 1, 0.35], close: [0.08, 1, 1, 0.35], news: [0.25, 1, 1, 0.6], warn: [0.3, 1, 2, 1],
    event: [0.4, 1, 3, 1.2], choose: [0.08, 1, 2, 0.5], speed: [0.05, 1, 1, 0.3],
    win: [1, 1, 4, 1.3], lose: [1, 1, 4, 1.3], lockdown: [0.6, 1, 3, 1.2], milestone: [0.5, 1, 3, 1.2],
    // ambient events
    heart: [0.3, 2, 0, 0.25], siren: [2, 1, 1, 2.2], 'static': [0.5, 1, 1, 1], whisper: [1, 1, 1, 1.8],
    groan: [2, 1, 1, 1.8], special: [1, 1, 1, 2]
  };

  function begin(name, bus) {
    var m = META[name];
    if (!m) return null;
    wake();
    if (!canPlay()) return null;
    var now = perfNow(), i, same = [];
    if (!offline && now - (lastPlay[name] || -1e9) < m[0] * 1000) return null;
    lastPlay[name] = now;
    for (i = 0; i < voices.length; i++) if (voices[i].name === name) same.push(voices[i]);
    while (same.length >= m[1]) kill(same.shift());
    if (voices.length >= MAX_VOICES) {
      var pick = null;
      for (i = 0; i < voices.length; i++) if (voices[i].prio <= m[2] && (!pick || voices[i].prio < pick.prio)) pick = voices[i];
      if (!pick) return null;
      kill(pick);
    }
    var v = new Voice(name, m[2], bus, PAL[palette].send * m[3]);
    voices.push(v);
    return v;
  }

  function play(name, a) {
    try {
      if (!ensureCore()) return false;
      var fn = PAL[palette].sfx[name] || COMMON[name];
      if (!fn) return false;
      var v = begin(name, core.sfx);
      if (!v) { scheduleIdle(); return false; }
      try { fn(v, a); } catch (e) { finalize(v); return false; }
      seal(v);
      return true;
    } catch (e) { return false; }
  }

  // ---------------------------------------------------------------- palettes: instruments

  var INST = {
    // cold server room: FM metal, relay clicks, bit-crushed data
    machine: {
      tone: function (v, f, at, d, pk, o) {
        v.fm(f, o.ratio || 1.4142, o.idx != null ? o.idx : 3, at, d, pk,
             { a: o.a != null ? o.a : 0.002, env: o.env, r: o.r, to: o.to, gt: o.gt, idxEnd: o.idxEnd });
        if (!o.plain) v.osc('square', f * 2.005, at, Math.min(d, 0.16), pk * 0.1, { a: 0.002, into: v.crush(5) });
      },
      tap: function (v, f, at, pk) {
        v.noise(at, 0.014, pk * 0.8, { type: 'highpass', f: 5200, q: 0.7, a: 0.001 });
        v.fm(f, 2.76, 1.8, at, 0.045, pk * 0.7, { a: 0.001 });
      },
      air: function (v, at, d, pk, o) {
        v.noise(at, d, pk * 2.2, { buf: 'chatter', type: 'bandpass', f: o.f || 2400, to: o.to, q: 1.2,
                                   env: o.env, a: o.a, r: o.r, rate: o.rate || 1 });
      },
      low: function (v, at, d, pk, f) {
        f = f || 50;
        v.osc('sine', f, at, d, pk, { a: 0.004, to: f * 0.82 });
        v.osc('triangle', f * 2, at, d * 0.5, pk * 0.22, { a: 0.003 });
        v.noise(at, 0.03, pk * 0.5, { type: 'lowpass', f: 260, q: 0.7, a: 0.001 });
      }
    },
    // deep space: bowed glass partials with a slowly beating twin
    'void': {
      tone: function (v, f, at, d, pk, o) {
        var a = o.a != null ? o.a : Math.min(0.09, d * 0.25);
        v.osc('sine', f, at, d, pk * 0.8, { a: a, env: o.env, r: o.r, to: o.to, gt: o.gt });
        v.osc('sine', f * 1.0035, at, d, pk * 0.45, { a: a * 1.3, env: o.env, r: o.r, to: o.to ? o.to * 1.0035 : 0, gt: o.gt });
        if (!o.plain) {
          v.osc('sine', f * 2.756, at, d * 0.6, pk * 0.2, { a: a });
          v.osc('sine', f * 5.404, at, d * 0.3, pk * 0.06, { a: a * 0.6 });
        }
      },
      tap: function (v, f, at, pk) {
        v.osc('sine', f, at, 0.15, pk, { a: 0.005 });
        v.osc('sine', f * 2.756, at, 0.06, pk * 0.18, { a: 0.003 });
      },
      air: function (v, at, d, pk, o) {
        v.noise(at, d, pk * 3, { type: 'bandpass', f: o.f || 500, to: o.to, q: 0.7, env: o.env || 'pad',
                                 a: o.a != null ? o.a : d * 0.4, r: o.r != null ? o.r : d * 0.5 });
      },
      low: function (v, at, d, pk, f) {
        f = f || 41;
        var a = Math.min(0.12, d * 0.3);
        v.osc('sine', f, at, d, pk, { env: 'pad', a: a, r: d * 0.6, to: f * 0.85 });
        v.osc('sine', f * 2.01, at, d * 0.7, pk * 0.25, { env: 'pad', a: a, r: d * 0.4 });
      }
    },
    // analogue horror: detuned music-box tines on a wobbling tape, breath
    haunt: {
      tone: function (v, f, at, d, pk, o) {
        var det = rnd(-14, 14);
        v.osc('triangle', f, at, d, pk, { a: o.a != null ? o.a : 0.002, env: o.env, r: o.r, det: det, wob: 1,
                                          to: o.to, gt: o.gt });
        v.osc('sine', f * 2, at, d * 0.6, pk * 0.35, { a: 0.002, det: det + 5, wob: 1, to: o.to ? o.to * 2 : 0, gt: o.gt });
        if (!o.plain) v.osc('sine', f * 5.02, at, Math.min(d, 0.09), pk * 0.12, { a: 0.001 });
      },
      tap: function (v, f, at, pk) {
        v.osc('triangle', f, at, 0.1, pk, { a: 0.002, det: rnd(-12, 12) });
        v.osc('sine', f * 4.02, at, 0.03, pk * 0.18, { a: 0.001 });
      },
      air: function (v, at, d, pk, o) {
        var f = o.f || 650, e = { type: 'bandpass', f: f, to: o.to, q: 1.1, env: o.env || 'pad',
                                  a: o.a != null ? o.a : d * 0.45, r: o.r != null ? o.r : d * 0.5 };
        v.noise(at, d, pk * 3, e);
        e.f = f * 2.1; e.to = o.to ? o.to * 2.1 : 0; e.q = 1.6;
        v.noise(at, d, pk * 1.5, e);
      },
      low: function (v, at, d, pk, f) {
        f = f || 58;
        v.osc('sine', f, at, d, pk, { a: 0.005, to: f * 0.6, gt: d * 0.7 });
        v.osc('triangle', f * 1.5, at, d * 0.4, pk * 0.15, { a: 0.004 });
      }
    }
  };

  // ---------------------------------------------------------------- sfx recipes
  // v.n(semitones) is a pitch above the palette root. Minor seconds (1, 13) and tritones (6, 18) do the unsettling.

  var COMMON = {
    open: function (v) {
      v.tone(v.n(7), 0, 0.16, 0.14, { to: v.n(14), gt: 0.12, plain: 1 });
      v.air(0, 0.15, 0.03, { f: 900, to: 3200, a: 0.06 });
    },
    close: function (v) {
      v.tone(v.n(14), 0, 0.15, 0.13, { to: v.n(6), gt: 0.12, plain: 1 });
      v.air(0, 0.12, 0.025, { f: 2600, to: 700, a: 0.01 });
    },
    choose: function (v) {
      v.tone(v.n(12), 0, 0.12, 0.13);
      v.tone(v.n(19) * cents(-18), 0.07, 0.2, 0.1);
      v.low(0, 0.14, 0.09);
    },
    speed: function (v, s) {
      s = num(s, 0);
      if (s > 0) {
        var f = v.n(12) * (1 + 0.18 * clamp(s, 0, 6));
        v.tap(f, 0, 0.12); v.tap(f * 1.4983, 0.055, 0.085);
      } else {                                                      // pause: power sags
        v.tone(v.n(10), 0, 0.2, 0.11, { to: v.n(3), gt: 0.18, plain: 1 });
        v.low(0.02, 0.15, 0.08);
      }
    },
    derail: function (v) {
      v.tone(v.n(19), 0, 0.28, 0.12, { to: v.n(1), gt: 0.24 });
      v.tone(v.n(13), 0.02, 0.26, 0.07, { to: v.n(-5), gt: 0.24, plain: 1 });
      v.air(0, 0.22, 0.06, { f: 2600, to: 500, a: 0.01 });
      v.low(0.06, 0.25, 0.16);
    },
    lose: function (v, k) {
      var n = v.n, i;
      if (k === 'aligned') {                                        // the dissonance is corrected out of it: cold, pure
        v.tone(n(12), 0, 1.7, 0.12, { plain: 1 });
        v.tone(n(13), 0, 1.6, 0.1, { to: n(12), gt: 1.1, plain: 1 });
        v.tone(n(18), 0.05, 1.6, 0.09, { to: n(19), gt: 1.1, plain: 1 });
        v.air(0, 1.1, 0.04, { f: 3000, to: 400, a: 0.02 });
        v.tone(n(24), 1.15, 1.3, 0.07, { plain: 1 });
        v.tone(n(31), 1.25, 1.2, 0.04, { plain: 1 });
      } else if (k === 'replaced') {                                // sagging power-down, then the successor boots
        var st = [7, 3, 0, -5];
        for (i = 0; i < st.length; i++) v.tone(n(st[i]), i * 0.2, 0.27, 0.12, { to: n(st[i]) * 0.93, gt: 0.25 });
        v.low(0.8, 0.9, 0.28);
        v.air(0.8, 0.5, 0.04, { f: 1500, to: 300, a: 0.02 });
        v.tap(n(24), 1.55, 0.08); v.tap(n(31), 1.67, 0.07); v.tap(n(37), 1.79, 0.06);
      } else {                                                      // shut down: long fall into nothing, then an empty room
        v.tone(n(12), 0, 1.8, 0.14, { to: n(12) / 6, gt: 1.7 });
        v.tone(n(13), 0, 1.7, 0.08, { to: n(13) / 6.3, gt: 1.7, plain: 1 });
        v.tone(n(6), 0.1, 1.5, 0.06, { to: n(6) / 5, gt: 1.5, plain: 1 });
        v.low(0, 1.8, 0.28, 82);
        v.air(0, 0.7, 0.07, { f: 1800, to: 300, a: 0.01 });
        v.air(1.9, 1.5, 0.03, { f: 500, env: 'pad', a: 0.6, r: 0.8 });
        v.tap(n(0), 1.85, 0.05);
      }
    },
    // extra: something heavy seals. Intake, slam, clanging bolt with a beating minor second, second bolt.
    lockdown: function (v) {
      v.air(0, 0.4, 0.07, { f: 300, to: 2200, env: 'swell' });
      v.low(0.4, 0.6, 0.3);
      v.noise(0.4, 0.14, 0.3, { type: 'lowpass', f: 700, q: 0.8, a: 0.002 });
      v.fm(v.n(-5), 3.53, 4, 0.41, 1.6, 0.13, { a: 0.002, idxEnd: 0.3 });
      v.fm(v.n(-4), 3.53, 3, 0.43, 1.4, 0.08, { a: 0.002, idxEnd: 0.3 });
      v.low(0.8, 0.4, 0.2);
      v.fm(v.n(1), 2.76, 3, 0.81, 0.9, 0.07, { a: 0.002 });
    },
    // extra: a toll for extinction milestones. level 0..1: lower, more dissonant, heavier; a second toll near 1.
    milestone: function (v, l) {
      l = num(l, 0.5); if (l > 1) l = l / 4;
      l = clamp(l, 0, 1);
      var f = v.n(0) * Math.pow(2, -l / 2);
      v.air(0, 0.5, 0.04 + 0.04 * l, { f: 400, to: 1800, env: 'swell' });
      v.low(0.5, 0.7 + 0.5 * l, 0.22 + 0.1 * l);
      v.fm(f, 2.76, 2.5, 0.5, 2.4, 0.1, { a: 0.003, idxEnd: 0.15 });
      v.tone(f, 0.5, 2.2, 0.13);
      v.tone(f * cents(100), 0.52, 2.0, 0.04 + 0.08 * l, { plain: 1 });
      if (l > 0.4) v.tone(f * Math.SQRT2, 0.56, 1.8, 0.03 + 0.07 * l, { plain: 1 });
      if (l > 0.8) { v.low(1.6, 1.0, 0.26); v.fm(f * 0.5, 2.76, 3, 1.6, 2.2, 0.1, { a: 0.003, idxEnd: 0.15 }); }
    }
  };

  var SFXR = {
    machine: {
      tick: function (v) { v.tap(v.n(36) * cents(rnd(-30, 30)), 0, 0.085); },
      collect: function (v, val) {
        var k = 1 + Math.min(4, Math.max(0, num(val, 1) - 1)) * 0.12, n = v.n;
        v.air(0, 0.1, 0.06, { f: 3000 * k });
        v.tone(n(24) * k, 0, 0.09, 0.12, { idx: 2 });
        v.tone(n(30) * k, 0.075, 0.16, 0.11, { idx: 2 });
      },
      buy: function (v) {
        var n = v.n;
        v.air(0, 0.45, 0.05, { f: 1200, to: 4200, env: 'swell' });
        v.fm(n(0), 1.4142, 2, 0, 0.45, 0.1, { env: 'swell', idxEnd: 2 });
        v.fm(n(1), 1.4142, 2, 0, 0.45, 0.06, { env: 'swell', idxEnd: 2 });
        v.low(0.45, 0.5, 0.3);
        v.tone(n(12), 0.45, 1.1, 0.15, { idx: 4 });
        v.tone(n(13), 0.47, 1.0, 0.07, { plain: 1 });
        v.tone(n(18), 0.52, 0.8, 0.05, { plain: 1 });
        v.air(0.56, 0.3, 0.04, { f: 3600 });
      },
      news: function (v) {
        v.air(0, 0.07, 0.04, { f: 3400 });
        v.tone(v.n(31), 0.02, 0.07, 0.08, { idx: 1.5 });
        v.tone(v.n(32), 0.1, 0.13, 0.07, { idx: 1.5 });
      },
      warn: function (v) {
        var n = v.n;
        v.tone(n(18), 0, 0.16, 0.15, { idx: 4 });
        v.tone(n(12), 0.17, 0.3, 0.15, { idx: 4 });
        v.tone(n(13), 0.17, 0.3, 0.06, { plain: 1 });
        v.low(0, 0.4, 0.22);
        v.noise(0.3, 0.18, 0.05, { type: 'highpass', f: 4000, q: 0.7 });
      },
      event: function (v) {
        var n = v.n, at = [0.38, 0.7], i;
        v.noise(0, 0.38, 0.09, { type: 'bandpass', f: 1500, to: 5000, q: 1.5, env: 'swell' });
        for (i = 0; i < 2; i++) {
          v.low(at[i], 0.34, 0.3 - 0.05 * i);
          v.tone(n(0), at[i], 0.3, 0.12, { idx: 5 });
          v.tone(n(6), at[i], 0.3, 0.09, { idx: 4, plain: 1 });
        }
        v.fm(n(25), 3.53, 2, 0.72, 1.5, 0.04, { a: 0.01, idxEnd: 0.4 });
        v.fm(n(24), 3.53, 2, 0.72, 1.5, 0.04, { a: 0.01, idxEnd: 0.4 });
        v.air(1.0, 0.5, 0.025, { f: 2800 });
      },
      win: function (v) {
        var n = v.n, up = [0, 7, 12, 19, 24, 31], ch = [0, 7, 12, 19], i;
        for (i = 0; i < up.length; i++) v.tone(n(up[i]), i * 0.1, 0.3, 0.12, { idx: 3 });
        v.air(0, 0.64, 0.04, { f: 1500, to: 5000, env: 'swell' });
        for (i = 0; i < ch.length; i++) v.fm(n(ch[i]), 2, 1.5, 0.65, 2.6, 0.09, { a: 0.02, idxEnd: 0.2 });
        v.low(0.65, 1.6, 0.3);
        v.osc('sine', n(43), 0.9, 2.4, 0.012, { env: 'pad', a: 0.8, r: 1.2 });     // something is still running
        v.osc('sine', n(43) * 1.002, 0.9, 2.4, 0.012, { env: 'pad', a: 0.8, r: 1.2 });
      }
    },
    'void': {
      tick: function (v) { v.tap(v.n(31) * cents(rnd(-20, 20)), 0, 0.08); },
      collect: function (v, val) {
        var k = 1 + Math.min(4, Math.max(0, num(val, 1) - 1)) * 0.12;
        v.tone(v.n(19) * k, 0, 0.4, 0.11, { a: 0.008 });
        v.tone(v.n(20) * k, 0.09, 0.5, 0.09, { a: 0.008 });
      },
      buy: function (v) {
        var n = v.n, ch = [0, 7, 13, 18], i;
        v.air(0, 0.6, 0.05, { f: 300, to: 1600, env: 'swell' });
        v.tone(n(7), 0, 0.6, 0.1, { env: 'swell', plain: 1 });
        v.low(0.6, 1.4, 0.26);
        for (i = 0; i < ch.length; i++) v.tone(n(ch[i]), 0.6 + i * 0.04, 2.0 - i * 0.2, 0.11 - i * 0.015, { a: 0.06 });
      },
      news: function (v) {
        v.tone(v.n(24), 0, 0.35, 0.08, { a: 0.01 });
        v.tone(v.n(30), 0.11, 0.5, 0.07, { a: 0.01 });
      },
      warn: function (v) {
        var n = v.n;
        v.tone(n(-12), 0, 0.7, 0.2, { a: 0.08, plain: 1 });
        v.tone(n(-6), 0.05, 0.7, 0.14, { a: 0.08, plain: 1 });
        v.tone(n(25), 0.1, 0.6, 0.06, { to: n(22), gt: 0.5 });
        v.low(0, 0.6, 0.18);
      },
      event: function (v) {
        var n = v.n, cl = [-12, -11, -6, 0, 13], i;
        v.air(0, 0.7, 0.05, { f: 200, to: 1400, env: 'swell' });
        v.low(0.7, 1.6, 0.3);
        for (i = 0; i < cl.length; i++) v.tone(n(cl[i]), 0.7 + i * 0.05, 2.2, i === 0 || i === 3 ? 0.11 : 0.07, { a: 0.12 });
        v.tone(n(30), 1.3, 1.4, 0.035, { a: 0.2 });
      },
      win: function (v) {
        var n = v.n, ch = [-12, 0, 7, 12, 16, 24], i;
        v.air(0, 0.9, 0.05, { f: 250, to: 2000, env: 'swell' });
        v.tone(n(0), 0, 0.9, 0.08, { env: 'swell', plain: 1 });
        for (i = 0; i < ch.length; i++) v.tone(n(ch[i]), 0.9, 3.6, 0.085, { a: 0.25, plain: i > 3 });
        v.low(0.9, 2.6, 0.28);
        v.osc('sine', n(35), 1.4, 3.0, 0.012, { env: 'pad', a: 1.2, r: 1.4 });      // a cold minor second that never resolves
        v.osc('sine', n(36), 1.4, 3.0, 0.01, { env: 'pad', a: 1.2, r: 1.4 });
      }
    },
    haunt: {
      tick: function (v) { v.tap(v.n(24) * cents(rnd(-35, 35)), 0, 0.085); },
      collect: function (v, val) {
        var k = 1 + Math.min(4, Math.max(0, num(val, 1) - 1)) * 0.12;
        v.tone(v.n(12) * k, 0, 0.4, 0.13);
        v.tone(v.n(15) * k, 0.085, 0.45, 0.11);
        v.tone(v.n(18) * k, 0.17, 0.5, 0.06);
      },
      buy: function (v) {
        var n = v.n, st = [0, 3, 7, 13], i;
        v.air(0, 0.5, 0.05, { env: 'swell', f: 500, to: 900 });                     // breath in
        for (i = 0; i < st.length; i++) v.tone(n(st[i] + 12), 0.5 + i * 0.1, 0.9 + i * 0.15, 0.14 - i * 0.01);
        v.low(0.5, 0.5, 0.24);
        v.tone(n(-12), 0.5, 1.4, 0.1, { plain: 1 });
        v.air(0.95, 0.8, 0.03, { a: 0.3 });                                         // and out
      },
      news: function (v) {
        v.tone(v.n(31), 0, 0.3, 0.09);
        v.tone(v.n(30), 0.12, 0.45, 0.08);
      },
      warn: function (v) {
        var n = v.n;
        v.tone(n(19), 0, 0.3, 0.14);
        v.tone(n(13), 0.16, 0.5, 0.14);
        v.tone(n(7), 0.16, 0.5, 0.07, { plain: 1 });
        v.low(0, 0.45, 0.22);
        v.air(0.1, 0.5, 0.035, { a: 0.2 });
      },
      event: function (v) {
        var n = v.n;
        v.air(0, 0.5, 0.05, { env: 'swell', f: 450, to: 800 });
        v.low(0.5, 0.5, 0.3);
        v.tone(n(-12), 0.5, 1.6, 0.14);
        v.tone(n(-11), 0.53, 1.6, 0.09, { plain: 1 });
        v.tone(n(-6), 0.56, 1.6, 0.09, { plain: 1 });
        v.low(0.86, 0.4, 0.2);
        v.tone(n(25), 1.15, 1.2, 0.07);
        v.tone(n(24), 1.5, 1.2, 0.05);
      },
      win: function (v) {
        var n = v.n, mel = [12, 16, 19, 24, 23, 24], at = [0, 0.16, 0.33, 0.52, 0.74, 1.02], ch = [0, 7, 16, 24], i;
        for (i = 0; i < mel.length; i++) v.tone(n(mel[i]), at[i], 0.9, 0.13);      // lullaby winding down
        for (i = 0; i < ch.length; i++) v.tone(n(ch[i]), 1.4, 2.6, 0.09, { plain: i > 1 });
        v.low(1.4, 0.7, 0.24);
        v.air(1.4, 1.8, 0.03, { a: 0.5 });
        v.tone(n(25), 2.3, 1.4, 0.035, { plain: 1 });                               // one wrong note left hanging
      }
    }
  };

  // ---------------------------------------------------------------- ambient: distant events

  var EVENTS = {
    heart: function (v) {
      var pk = 0.12 + 0.13 * tension;
      v.osc('sine', 62, 0, 0.17, pk, { a: 0.006, to: 38, gt: 0.13 });
      v.osc('sine', 70, 0.21, 0.15, pk * 0.6, { a: 0.006, to: 42, gt: 0.11 });
    },
    siren: function (v) {                                           // far-off wail, lowpassed and drifting flat
      var d = rnd(5, 7.5), f = rnd(430, 560), lp = v.filt('lowpass', 760, 0.5);
      var e = { env: 'pad', a: 1.6, r: 2.2, into: lp, to: f * 0.955, gt: d };
      var o1 = v.osc('sine', f, 0, d, 0.055, e), o2 = v.osc('triangle', f * 1.004, 0, d, 0.022, e);
      var l = v.lfo(rnd(0.18, 0.3), f * 0.2);
      l.connect(o1.frequency); l.connect(o2.frequency);
    },
    'static': function (v) {                                        // radio static burst with a carrier blip
      var d = rnd(0.35, 1.2);
      v.noise(0, d, 0.12, { type: 'bandpass', f: rnd(1500, 2600), to: rnd(2600, 4200), q: 2.2, env: 'pad', a: 0.02, r: 0.08 });
      v.noise(0, d, 0.055, { buf: 'chatter', type: 'highpass', f: 1800, q: 0.7, env: 'pad', a: 0.01, r: 0.05, rate: rnd(0.5, 0.9) });
      v.osc('sine', rnd(900, 1300), d * 0.3, d * 0.5, 0.012, { env: 'pad', a: 0.01, r: 0.05 });
    },
    whisper: function (v) {                                         // two moving formants over noise, gated into syllables
      var d = rnd(1.6, 3.2), syl = v.gain(0.02), t = v.t0, x = 0.03;
      var fa = v.noise(0, d, 0.6, { type: 'bandpass', f: 700, q: 4, env: 'pad', a: 0.05, r: 0.3, into: syl });
      var fb = v.noise(0, d, 0.4, { type: 'bandpass', f: 2100, q: 5, env: 'pad', a: 0.05, r: 0.3, into: syl });
      while (x < d - 0.15) {
        var L = rnd(0.09, 0.26);
        syl.gain.setTargetAtTime(rnd(0.4, 1), t + x, 0.02);
        syl.gain.setTargetAtTime(0.03, t + x + L * 0.6, 0.03);
        fa.frequency.setTargetAtTime(rnd(450, 950), t + x, 0.03);
        fb.frequency.setTargetAtTime(rnd(1500, 2800), t + x, 0.03);
        x += L + (Math.random() < 0.25 ? rnd(0.1, 0.3) : 0);
      }
    },
    groan: function (v) {                                           // something large, far away, under strain
      var d = rnd(3, 5), f = rnd(48, 70), lp = v.filt('lowpass', 230, 4);
      v.osc('sawtooth', f, 0, d, 0.09, { env: 'pad', a: 1.2, r: 1.5, into: lp, to: f * 0.86, gt: d });
      v.osc('sawtooth', f * 1.42, 0.3, d - 0.3, 0.04, { env: 'pad', a: 1.2, r: 1.5, into: lp, to: f * 1.42 * 0.9, gt: d });
      lp.frequency.setTargetAtTime(140, v.t0 + d * 0.5, d * 0.3);
    },
    special: function (v) { v.P.special(v); }
  };

  // ---------------------------------------------------------------- palettes

  var PAL = {
    machine: {
      root: 207.65, send: 0.18, wob: 0, inst: INST.machine, sfx: SFXR.machine,
      rev: { len: 1.5, pre: 0.008, decay: 6, bright: 0.85, darken: 0.3, ring: 0.0037, lp: 5200, wet: 0.6 },
      lp: 320, ambLevel: 0.09, ambSend: 0.1, disMax: 0.8, disHiMax: 0.5,
      bed: function (b, H) {                                        // mains hum, fans, coil whine
        H.O('sine', 50, 0.5, 0, b.lp, 1); H.O('sine', 100, 0.2, 3, b.lp, 1);
        H.O('triangle', 150, 0.07, -2, b.lp, 1); H.O('sawtooth', 50, 0.04, 0, b.lp, 1);
        H.O('sine', 53, 0.4, 0, b.dis, 1); H.O('sine', 70.7, 0.26, 0, b.dis, 1); H.O('sine', 106.5, 0.12, 0, b.dis, 1);
        var fan = H.NZ('bandpass', 210, 0.6, 0.9, b.air); H.LFO(0.13, 0.2, fan.g.gain);
        H.NZ('highpass', 6500, 0.7, 0.03, b.air);
        H.O('sine', 2380, 0.006, 0, b.hi); H.O('sine', 2380.45, 0.006, 0, b.hi);
        H.O('sine', 3366, 0.01, 0, b.disHi); H.O('sine', 3571, 0.008, 0, b.disHi);
      },
      special: function (v) {                                       // a burst of traffic on some other rack
        var n = 3 + ((Math.random() * 5) | 0), x = 0, i;
        for (i = 0; i < n; i++) {
          var L = rnd(0.05, 0.18);
          v.noise(x, L, 0.19, { buf: 'chatter', type: 'bandpass', f: rnd(2200, 3900), q: 1.6, env: 'pad', a: 0.004, r: 0.02, rate: rnd(0.7, 1.5) });
          x += L + rnd(0.02, 0.22);
        }
        v.tap(v.n(36), x + 0.05, 0.07);
      }
    },
    'void': {
      root: 146.83, send: 0.42, wob: 0, inst: INST['void'], sfx: SFXR['void'],
      rev: { len: 5, pre: 0.03, decay: 2.2, bright: 0.5, darken: 0.7, bloom: 0.04, lp: 3800, wet: 0.65 },
      lp: 260, ambLevel: 0.065, ambSend: 0.25, disMax: 0.8, disHiMax: 1,
      bed: function (b, H) {                                        // sub drones, wind, glass shimmer
        var d = [[36.71, 0.55, 0], [55, 0.3, -6], [73.6, 0.18, 4], [110.4, 0.08, -3]], i, o;
        for (i = 0; i < d.length; i++) { o = H.O('sine', d[i][0], d[i][1], d[i][2], b.lp, 1); H.LFO(0.03 + 0.013 * i, d[i][1] * 0.35, o.g.gain); }
        H.O('sine', 38.9, 0.4, 0, b.dis, 1); H.O('sine', 51.9, 0.3, 0, b.dis, 1); H.O('sine', 103.5, 0.1, 0, b.dis, 1);
        var w = H.NZ('lowpass', 240, 0.7, 0.5, b.air); H.LFO(0.05, 90, w.f.frequency);
        var s = [1174.7, 1760.4, 2349.3];
        for (i = 0; i < s.length; i++) { o = H.O('sine', s[i], 0.006, 0, b.hi); H.LFO(0.04 + 0.023 * i, 0.006, o.g.gain); }
        o = H.O('sine', 1244.5, 0.012, 0, b.disHi); H.LFO(0.07, 0.01, o.g.gain);
        H.O('sine', 1661.2, 0.008, 0, b.disHi);
      },
      special: function (v) {                                       // one bowed glass tone, drifting flat
        var s = [24, 25, 30, 31, 36][(Math.random() * 5) | 0], f = v.n(s), d = rnd(4, 6);
        var e = { env: 'pad', a: 1.5, r: 2.2, to: f * 0.985, gt: d };
        v.osc('sine', f, 0, d, 0.05, e);
        v.osc('sine', f * 1.003, 0, d, 0.035, { env: 'pad', a: 1.8, r: 2.2, to: f * 0.99, gt: d });
        v.osc('sine', f * 2.756, 0.4, d * 0.6, 0.012, { env: 'pad', a: 1.2, r: 1.2 });
      }
    },
    haunt: {
      root: 196, send: 0.32, wob: 9, inst: INST.haunt, sfx: SFXR.haunt,
      rev: { len: 2.8, pre: 0.02, decay: 3.5, bright: 0.28, darken: 0.6, lp: 2600, wet: 0.9 },
      lp: 300, ambLevel: 0.1, ambSend: 0.18, disMax: 0.8, disHiMax: 1,
      bed: function (b, H) {                                        // low drone on a wobbling tape, hiss, breathing
        var d = [['triangle', 49, 0.4, 0], ['sine', 73.4, 0.25, 8], ['sine', 98.2, 0.12, -9]], i, o;
        for (i = 0; i < d.length; i++) H.O(d[i][0], d[i][1], d[i][2], d[i][3], b.lp, 1);
        H.O('sine', 51.9, 0.35, 0, b.dis, 1); H.O('sine', 69.3, 0.25, 0, b.dis, 1);
        H.NZ('highpass', 3500, 0.7, 0.02, b.air);
        var br = H.NZ('bandpass', 520, 1.2, 0.35, b.air); H.LFO(0.11, 0.3, br.g.gain);
        var hi = H.O('sine', 1568, 0.004, 0, b.hi), dh = H.O('sine', 1661.2, 0.008, 0, b.disHi);
        // one wow + one flutter LFO (cents), fanned out to every pitched layer
        var wow = H.LFO(0.47, 10, hi.osc.detune), fl = H.LFO(6.1, 3, hi.osc.detune);
        wow.connect(dh.osc.detune); fl.connect(dh.osc.detune);
        for (i = 0; i < b.drones.length; i++) { wow.connect(b.drones[i].osc.detune); fl.connect(b.drones[i].osc.detune); }
      },
      special: function (v) {                                       // a few notes of a music box in another room, winding down
        var mel = [12, 15, 19, 18, 14, 12], n = 3 + ((Math.random() * 3) | 0), s = (Math.random() * 3) | 0, x = 0, i;
        for (i = 0; i < n; i++) {
          v.tone(v.n(mel[(s + i) % mel.length] + 12), x, 1.1, 0.1);
          x += 0.34 + i * 0.09 + rnd(0, 0.05);
        }
      }
    }
  };

  // ---------------------------------------------------------------- ambient: bed

  function buildBed() {
    var P = PAL[palette], t = ctx.currentTime;
    var b = { nodes: [], srcs: [], drones: [], P: P, stopTimer: null };
    var N = function (n) { b.nodes.push(n); return n; };
    var G = function (v, to) { var g = N(ctx.createGain()); g.gain.value = v; if (to) g.connect(to); return g; };
    var F = function (type, f, q, to) {
      var n = N(ctx.createBiquadFilter()); n.type = type; n.frequency.value = f; n.Q.value = q;
      if (to) n.connect(to); return n;
    };
    var O = function (type, f, gain, det, to, drone) {
      var o = ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = det || 0;
      var g = G(gain, to); o.connect(g); o.start(t); b.srcs.push(o);
      if (drone) b.drones.push({ osc: o, det: det || 0 });
      return { osc: o, g: g };
    };
    var NZ = function (type, f, q, gain, to) {
      var s = ctx.createBufferSource(); s.buffer = getWhite(); s.loop = true;
      var fl = F(type, f, q), g = G(gain, to); s.connect(fl); fl.connect(g);
      s.start(t, Math.random() * 1.5); b.srcs.push(s);
      return { f: fl, g: g };
    };
    var LFO = function (rate, depth, param) {
      var o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = rate;
      var g = G(depth); o.connect(g); g.connect(param); o.start(t); b.srcs.push(o);
      return g;
    };

    b.fade = G(0, core.amb);
    b.send = G(P.ambSend, core.revIn); b.fade.connect(b.send);
    b.duck = G(ambPaused ? PAUSE_DUCK : 1, b.fade);
    b.out = G(P.ambLevel, b.duck);
    b.evt = G(1, b.duck);                                           // distant events ride the same pause / fade
    b.lp = F('lowpass', P.lp, 0.5, b.out);
    b.dis = G(0, b.lp);                                             // dissonant low partials: minor second + tritone
    b.disHi = G(0, b.out);
    b.air = G(1, b.out);
    b.hi = G(1, b.out);
    P.bed(b, { O: O, NZ: NZ, LFO: LFO, G: G, F: F });
    bed = b;
    applyTension(0.05);
  }

  function teardownBed(b) {
    if (!b || b.gone) return;
    b.gone = true;
    if (b.stopTimer) { clearTimeout(b.stopTimer); b.stopTimer = null; }
    var i, vs = voices.slice();
    for (i = 0; i < vs.length; i++) if (vs[i].bed === b) finalize(vs[i]);
    for (i = 0; i < b.srcs.length; i++) { try { b.srcs[i].stop(); } catch (e) {} try { b.srcs[i].disconnect(); } catch (e) {} }
    for (i = 0; i < b.nodes.length; i++) { try { b.nodes[i].disconnect(); } catch (e) {} }
    b.srcs = []; b.nodes = []; b.drones = [];
    if (bed === b) bed = null;
    scheduleIdle();
  }

  function fadeOutBed(b, secs) {
    if (!b || b.gone || b.stopTimer) return;
    try {
      var t = ctx.currentTime, g = b.fade.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(0, t + secs);
    } catch (e) {}
    if (offline) { teardownBed(b); return; }
    b.stopTimer = later(function () { b.stopTimer = null; teardownBed(b); }, secs * 1000 + 120);
  }

  function fadeInBed(b) {
    if (b.stopTimer) { clearTimeout(b.stopTimer); b.stopTimer = null; }
    var t = ctx.currentTime, g = b.fade.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.setTargetAtTime(1, t, 0.7);
  }

  // 0 calm hum; 1 dread: the drone sinks, the dissonant partials and the air come up
  function applyTension(tc) {
    if (!bed) return;
    var t = ctx.currentTime, T = tension, b = bed, P = b.P, i;
    for (i = 0; i < b.drones.length; i++) b.drones[i].osc.detune.setTargetAtTime(b.drones[i].det - 260 * T, t, tc);
    b.dis.gain.setTargetAtTime(sstep(0.12, 0.85, T) * P.disMax, t, tc);
    b.disHi.gain.setTargetAtTime(sstep(0.4, 1, T) * P.disHiMax, t, tc);
    b.lp.frequency.setTargetAtTime(P.lp + 170 * T, t, tc);
    b.air.gain.setTargetAtTime(1 + 1.3 * T, t, tc);
    b.hi.gain.setTargetAtTime(1 + 2.5 * T, t, tc);
    b.out.gain.setTargetAtTime(P.ambLevel * (1 + 0.3 * T), t, tc);
  }

  function fireEvent(kind) {
    if (!bed || bed.gone || !EVENTS[kind]) return false;
    var v = begin(kind, bed.evt);
    if (!v) { scheduleIdle(); return false; }
    v.bed = bed;
    try { EVENTS[kind](v); } catch (e) { finalize(v); return false; }
    seal(v);
    return true;
  }

  function eventGap() { return (38 - 31 * tension) * rnd(0.6, 1.5) * 1000; }

  function ambTick() {
    try {
      if (!ambOn || !bed || ambPaused || hidden || muted) return;
      var now = perfNow(), T = tension;
      if (T > 0.45) {                                               // heartbeat-like sub pulse, quickening
        if (now >= nextBeat) {
          fireEvent('heart');
          nextBeat = now + 60000 / (46 + 44 * sstep(0.45, 1, T)) * rnd(0.97, 1.03);
        }
      }
      if (T < 0.1) { nextEvent = now + eventGap(); return; }       // calm: just the hum
      if (now >= nextEvent) {
        var pool = ['special', 'special'];
        if (T > 0.25) pool.push('static', 'whisper');
        if (T > 0.5) pool.push('siren', 'groan');
        if (T > 0.75) pool.push('siren', 'whisper');
        var k = pool[(Math.random() * pool.length) | 0];
        if (k === lastEvent) k = pool[(Math.random() * pool.length) | 0];
        lastEvent = k;
        fireEvent(k);
        nextEvent = now + eventGap();
      }
    } catch (e) {}
  }

  // ---------------------------------------------------------------- public API

  function init(audioCtx, destinationNode) {
    try {
      if (audioCtx && typeof audioCtx.createGain === 'function') {
        var d = destinationNode || audioCtx.destination;
        if (audioCtx !== ctx || d !== dest) {                       // switching: drop everything built on the old one
          var oldCtx = ctx, wasOwn = ownCtx, vs = voices.slice(), i;
          clearInterval(ambTimer); ambTimer = null; ambOn = false;
          for (i = 0; i < vs.length; i++) finalize(vs[i]);
          teardownBed(bed);
          destroyCore();
          if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
          if (wasOwn && oldCtx && oldCtx.close) { try { var p = oldCtx.close(); if (p && p.catch) p.catch(noop); } catch (e) {} }
          bufs = {}; lastPlay = {};
          ctx = audioCtx; dest = d; ownCtx = false; parked = false;
          offline = typeof audioCtx.startRendering === 'function';
        }
      } else if (!createCtx()) {
        return false;
      }
      lastWake = perfNow();
      wake();
      return ensureCore();
    } catch (e) { return false; }
  }

  function setMuted(m) {
    try {
      muted = !!m;
      try { root.localStorage.setItem('ht-mute', muted ? '1' : '0'); } catch (e) {}
      applyGates();
    } catch (e) {}
  }

  function setVolume(x) {
    try { volume = clamp(num(x, volume), 0, 1); applyGates(); } catch (e) {}
  }

  function setPalette(name) {
    try {
      name = String(name);
      if (PALETTES.indexOf(name) < 0) return false;
      if (name === palette) return true;
      palette = name;
      try { root.localStorage.setItem(PALETTE_KEY, name); } catch (e) {}
      if (!core) return true;
      applyReverb();
      if (bed) {                                                    // crossfade the ambient bed
        var old = bed;
        bed = null;
        fadeOutBed(old, 0.9);
        if (ambOn) { buildBed(); fadeInBed(bed); }
      }
      return true;
    } catch (e) { return false; }
  }

  function ambStart() {
    try {
      if (ambOn && bed && !bed.stopTimer) return true;              // cheap: the game calls this many times a second
      if (!ctx && !init()) return false;
      if (!ensureCore()) return false;
      wake();
      ambOn = true;
      if (!bed) buildBed();
      fadeInBed(bed);
      applyGates();
      if (!ambTimer && !offline) {
        var now = perfNow();
        nextBeat = now + 1500; nextEvent = now + eventGap() * 0.5;
        ambTimer = setInterval(ambTick, 250);
      }
      return true;
    } catch (e) { return false; }
  }

  function ambStop() {
    try {
      ambOn = false;
      if (ambTimer) { clearInterval(ambTimer); ambTimer = null; }
      if (bed && ctx) fadeOutBed(bed, 1.2);
    } catch (e) {}
  }

  function setTension(x) {
    try {
      var T = clamp(num(x, tension), 0, 1);
      if (Math.abs(T - tension) < 0.004) return;
      tension = T;
      applyTension(TENSION_TC);
    } catch (e) {}
  }

  function setPaused(p) {
    try { ambPaused = !!p; applyGates(); } catch (e) {}
  }

  function trigger(kind) {
    try {
      if (!ensureCore()) return false;
      return fireEvent(String(kind));
    } catch (e) { return false; }
  }

  function onVisibility() {
    try {
      hidden = !!document.hidden;
      if (!ctx || offline) return;
      applyGates();
      clearTimeout(suspendTimer); suspendTimer = null;
      if (hidden) {
        if (ownCtx) {
          suspendTimer = later(function () {
            suspendTimer = null;
            if (hidden && ownCtx && ctx && ctx.state === 'running' && ctx.suspend) {
              parked = true;
              var p = ctx.suspend(); if (p && p.catch) p.catch(noop);
            }
          }, 400);
        }
      } else if (bed || voices.length) {
        wake();
      }
    } catch (e) {}
  }

  try {
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('visibilitychange', onVisibility);
    }
  } catch (e) {}

  var SFX_NAMES = ['tick', 'collect', 'derail', 'buy', 'open', 'close', 'news', 'warn', 'event', 'choose',
                   'speed', 'win', 'lose', 'lockdown', 'milestone'];
  var sfx = {
    unlock: function () { init(); },                                // same role as SFX.unlock: call on user gestures
    amb: function (on) { return on ? ambStart() : ambStop(); },     // same role as SFX.amb(bool)
    setMuted: function (m) {                                        // like SFX.setMuted, also forwards to the music
      setMuted(m);
      try { if (root.HTMusic && root.HTMusic.setMuted) root.HTMusic.setMuted(muted); } catch (e) {}
    },
    isMuted: function () { return muted; }
  };
  SFX_NAMES.forEach(function (k) { sfx[k] = function (a) { return play(k, a); }; });

  root.HTEerie = {
    init: init,
    setMuted: setMuted,
    isMuted: function () { return muted; },
    setVolume: setVolume,
    getVolume: function () { return volume; },
    setPalette: setPalette,
    getPalette: function () { return palette; },
    palettes: PALETTES.slice(),
    sfxNames: SFX_NAMES.slice(),
    eventNames: ['heart', 'siren', 'static', 'whisper', 'groan', 'special'],
    sfx: sfx,
    ambient: {
      start: ambStart,
      stop: ambStop,
      setTension: setTension,
      setPaused: setPaused,
      trigger: trigger,
      isRunning: function () { return ambOn; }
    },
    // for the audition page and tests
    getState: function () {
      try {
        return { ctx: ctx ? ctx.state : 'none', voices: voices.length, ambient: ambOn, bed: !!bed,
                 tension: tension, paused: ambPaused, muted: muted, volume: volume, palette: palette };
      } catch (e) { return {}; }
    }
  };
})(typeof window !== 'undefined' ? window : this);
