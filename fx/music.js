/*
 * HTMusic — adaptive, fully synthesized soundtrack for Misaligned.
 * Plain browser JS, no dependencies, no audio files. Defines window.HTMusic.
 *
 *   HTMusic.init(audioCtx, destinationNode)   optional; share the game's context / bus
 *   HTMusic.start()                           call from a user gesture
 *   HTMusic.stop()                            ~1s fade, then all bed nodes are released
 *   HTMusic.setMuted(bool)
 *   HTMusic.setPaused(bool)                   ducks the bed to near silence
 *   HTMusic.setState({tension, progress, speed})
 *   HTMusic.sting(kind)                       'win' | 'lose' | 'aligned' | 'replaced' | 'event'
 *
 * Signal flow
 *   bed layers -> mix -> dip (sting duck) -> duck (pause) -> fade (start/stop) -+
 *   stings -> lowpass -> stingBus ----------------------------------------------+-> compressor
 *   echo (shared feedback delay) -----------------------------------------------+
 *   compressor -> level (MUSIC_GAIN) -> mute (mute / tab hidden) -> destination
 *
 * Nothing in here throws: every public method is wrapped, and a missing or
 * refused AudioContext just makes the module a silent no-op.
 */
(function (root) {
  'use strict';

  var MUSIC_GAIN = 0.12;        // final level, after the compressor
  var TICK_MS = 25;             // scheduler interval
  var AHEAD = 0.1;              // seconds scheduled ahead of audioCtx.currentTime
  var STEPS_PER_CHORD = 32;     // 16th-note steps: two 4/4 bars per chord
  var PAUSE_DUCK = 0.06;        // bed level while paused
  var STATE_TC = 0.7;           // glide time constant for setState changes

  // A minor: i - VI - iv - v.  MIDI note numbers.
  var CHORDS = [
    { sub: 33, pad: [45, 52, 57, 60], arp: [57, 60, 64, 69, 72, 76] },   // Am
    { sub: 29, pad: [41, 53, 57, 60], arp: [57, 60, 65, 69, 72, 77] },   // F
    { sub: 26, pad: [38, 53, 57, 62], arp: [57, 62, 65, 69, 74, 77] },   // Dm
    { sub: 28, pad: [40, 52, 55, 59], arp: [55, 59, 64, 67, 71, 76] }    // Em
  ];
  var TOTAL_STEPS = STEPS_PER_CHORD * CHORDS.length;
  // Which 8th-note slots of a bar the arpeggio fills first as progress grows.
  var ARP_RANK = [0, 7, 4, 1, 3, 6, 2, 5];
  var ARP_WALK = [0, 2, 1, 3, 2, 4, 3, 5];

  var ctx = null, dest = null, ownCtx = false;
  var core = null;              // persistent output chain (compressor, level, mute, echo, sting bus)
  var bed = null;               // the looping bed; exists only between start() and the end of stop()
  var live = new Set();         // one-shot voices currently alive
  var running = false, timer = null, stopTimer = null, suspendTimer = null, idleTimer = null;
  var step = 0, nextTime = 0, bpm = 72, arpCount = 0, arpRot = 0;
  var muted = false, paused = false;
  var hidden = (typeof document !== 'undefined') && !!document.hidden;
  var S = { tension: 0, progress: 0, speed: 1 };

  function noop() {}
  function mtof(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }
  function sstep(a, b, x) { var t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function num(v, fallback) { v = Number(v); return isFinite(v) ? v : fallback; }

  function targetBpm() {
    var sp = clamp(S.speed, 1, 4);
    var mult = 1 + 0.08 * (Math.log(sp) / Math.LN2);       // x1, x1.08, x1.16
    return clamp((72 + 12 * S.tension) * mult, 70, 100);
  }

  // ---------------------------------------------------------------- context

  function ensureCtx() {
    if (ctx) return true;
    try {
      var AC = root.AudioContext || root.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      dest = ctx.destination;
      ownCtx = true;
      return true;
    } catch (e) { ctx = null; dest = null; return false; }
  }

  function resume() {
    try {
      // 'interrupted' is what iOS Safari reports after a call or a switch to another app
      if (ctx && (ctx.state === 'suspended' || ctx.state === 'interrupted') && !hidden && ctx.resume) {
        var p = ctx.resume();
        if (p && p.catch) p.catch(noop);
      }
    } catch (e) {}
  }

  function ensureCore() {
    if (core) return true;
    if (!ensureCtx()) return false;
    try {
      var c = { nodes: [] };
      var N = function (n) { c.nodes.push(n); return n; };
      var G = function (v) { var g = N(ctx.createGain()); g.gain.value = v; return g; };

      c.comp = N(ctx.createDynamicsCompressor());
      c.comp.threshold.value = -18;
      c.comp.knee.value = 12;
      c.comp.ratio.value = 3;
      c.comp.attack.value = 0.02;
      c.comp.release.value = 0.3;
      c.level = G(MUSIC_GAIN);
      c.mute = G((muted || hidden) ? 0 : 1);
      c.comp.connect(c.level); c.level.connect(c.mute); c.mute.connect(dest);

      // shared echo: fixed delay time so tempo changes never warble the pitch
      c.fxIn = G(1);
      c.delay = N(ctx.createDelay(1));
      c.delay.delayTime.value = 0.44;
      c.fbLP = N(ctx.createBiquadFilter());
      c.fbLP.type = 'lowpass'; c.fbLP.frequency.value = 1500; c.fbLP.Q.value = 0.5;
      c.fb = G(0.36);
      c.fxOut = G(0.3);
      c.fxIn.connect(c.delay);
      c.delay.connect(c.fbLP); c.fbLP.connect(c.fb); c.fb.connect(c.delay);
      c.delay.connect(c.fxOut); c.fxOut.connect(c.comp);

      // stings bypass the bed's fade / pause duck so they still sound after stop()
      c.stingIn = N(ctx.createBiquadFilter());
      c.stingIn.type = 'lowpass'; c.stingIn.frequency.value = 2400; c.stingIn.Q.value = 0.5;
      c.stingBus = G(2.2);
      c.stingSend = G(0.3);
      c.stingIn.connect(c.stingBus); c.stingBus.connect(c.comp);
      c.stingBus.connect(c.stingSend); c.stingSend.connect(c.fxIn);

      core = c;
      return true;
    } catch (e) { core = null; return false; }
  }

  function destroyCore() {
    if (!core) return;
    var n = core.nodes;
    core = null;
    for (var i = 0; i < n.length; i++) { try { n[i].disconnect(); } catch (e) {} }
  }

  // ---------------------------------------------------------------- one-shot voices

  function release(rec) {
    if (!live.has(rec)) return;
    live.delete(rec);
    try { rec.osc.onended = null; } catch (e) {}
    try { rec.osc.disconnect(); } catch (e) {}
    try { rec.g.disconnect(); } catch (e) {}
  }

  function killVoices(stingsToo) {
    live.forEach(function (rec) {
      if (rec.sting && !stingsToo) return;
      try { rec.osc.stop(); } catch (e) {}
      release(rec);
    });
  }

  // o: { type, f, t, peak, a (attack s), h (hold s), tc (decay time constant s),
  //      to (glide target Hz), gt (glide time s), det (cents), sting }
  function voice(out, o) {
    var osc = ctx.createOscillator(), g = ctx.createGain();
    var t = Math.max(o.t, ctx.currentTime), a = o.a || 0.008, h = o.h || 0;
    osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f, t);
    if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + (o.gt || 0.1));
    if (o.det) osc.detune.value = o.det;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(o.peak, t + a);
    if (h) g.gain.setValueAtTime(o.peak, t + a + h);
    g.gain.setTargetAtTime(0, t + a + h, o.tc);
    osc.connect(g); g.connect(out);
    var rec = { osc: osc, g: g, sting: !!o.sting };
    live.add(rec);
    osc.onended = function () { release(rec); };
    try {
      osc.start(t);
      osc.stop(t + a + h + o.tc * 7 + 0.02);    // -60 dB by then: no click
    } catch (e) { release(rec); throw e; }      // a voice that never starts never ends: do not keep it
  }

  // ---------------------------------------------------------------- bed

  function buildBed() {
    var t = ctx.currentTime, c0 = CHORDS[0];
    var b = { nodes: [], oscs: [], padOscs: [] };
    var N = function (n) { b.nodes.push(n); return n; };
    var G = function (v) { var g = N(ctx.createGain()); g.gain.value = v; return g; };
    var O = function (type, f, det) {
      var o = N(ctx.createOscillator());
      o.type = type; o.frequency.value = f; if (det) o.detune.value = det;
      b.oscs.push(o); return o;
    };
    var LP = function (f, q) {
      var n = N(ctx.createBiquadFilter());
      n.type = 'lowpass'; n.frequency.value = f; n.Q.value = q; return n;
    };
    var i, o;

    b.mix = G(1.5); b.dip = G(1); b.duck = G(paused ? PAUSE_DUCK : 1); b.fade = G(0);
    b.mix.connect(b.dip); b.dip.connect(b.duck); b.duck.connect(b.fade); b.fade.connect(core.comp);

    // sub drone: root sine + quiet octave so it survives small speakers
    b.subA = O('sine', mtof(c0.sub));
    b.subB = O('sine', mtof(c0.sub + 12));
    var gA = G(0.30), gB = G(0.11);
    b.subA.connect(gA); gA.connect(b.mix);
    b.subB.connect(gB); gB.connect(b.mix);

    // pad: 4 voices x 2 detuned saws -> lowpass; chord changes glide the oscillators
    b.padPre = G(0.25);
    b.padFilter = LP(260, 0.6);
    b.padGain = G(0.26);
    b.padPre.connect(b.padFilter); b.padFilter.connect(b.padGain); b.padGain.connect(b.mix);
    for (i = 0; i < 4; i++) {
      for (var d = -1; d <= 1; d += 2) {
        o = O('sawtooth', mtof(c0.pad[i]), d * (6 + i));
        o.connect(b.padPre);
        b.padOscs.push({ osc: o, voice: i });
      }
    }
    var lfo = O('sine', 0.045), lfoG = G(160);          // +-160 cents of slow filter drift
    lfo.connect(lfoG); lfoG.connect(b.padFilter.detune);

    // dissonant high partials (b2 and b5 over the tonic), each pair beating slowly
    b.disBus = G(0);
    b.disBus.connect(b.mix);
    var disF = [mtof(82), mtof(82) * 1.0025, mtof(87), mtof(87) * 1.002];
    for (i = 0; i < disF.length; i++) {
      o = O('sine', disF[i]);
      var pg = G(0.5), pl = O('sine', 0.05 + 0.027 * i), plg = G(0.5);
      o.connect(pg); pg.connect(b.disBus);
      pl.connect(plg); plg.connect(pg.gain);
    }

    // buses the scheduler fires one-shot voices into
    b.pingBus = G(1); b.pingSend = G(0.3);
    b.pingBus.connect(b.mix); b.pingBus.connect(b.pingSend); b.pingSend.connect(core.fxIn);

    b.arpFilter = LP(800, 0.8); b.arpBus = G(0); b.arpSend = G(0.4);
    b.arpFilter.connect(b.arpBus); b.arpBus.connect(b.mix);
    b.arpBus.connect(b.arpSend); b.arpSend.connect(core.fxIn);

    b.heartBus = G(0);
    b.heartBus.connect(b.mix);

    b.pulseFilter = LP(600, 0.7); b.pulseBus = G(0);
    b.pulseFilter.connect(b.pulseBus); b.pulseBus.connect(b.mix);

    b.alarmFilter = LP(1100, 0.7); b.alarmBus = G(0); b.alarmSend = G(0.2);
    b.alarmFilter.connect(b.alarmBus); b.alarmBus.connect(b.mix);
    b.alarmBus.connect(b.alarmSend); b.alarmSend.connect(core.fxIn);

    for (i = 0; i < b.oscs.length; i++) b.oscs[i].start(t);

    bed = b;
    step = 0; arpCount = 0; arpRot = 0; bpm = targetBpm();
    applyState(0.02);
  }

  function teardownBed() {
    stopTimer = null;
    var b = bed;
    bed = null;
    killVoices(false);
    if (b) {
      var i;
      for (i = 0; i < b.oscs.length; i++) { try { b.oscs[i].stop(); } catch (e) {} }
      for (i = 0; i < b.nodes.length; i++) { try { b.nodes[i].disconnect(); } catch (e) {} }
    }
    // let any sting ring out, then park a context we own
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () {
      idleTimer = null;
      try {
        if (ownCtx && ctx && !bed) {
          if (live.size) killVoices(true);
          if (ctx.suspend) { var p = ctx.suspend(); if (p && p.catch) p.catch(noop); }
        }
      } catch (e) {}
    }, 9000);
  }

  function applyState(tc) {
    if (!bed) return;
    var t = ctx.currentTime, T = S.tension, P = S.progress;
    var set = function (p, v) { p.setTargetAtTime(v, t, tc); };
    set(bed.padFilter.frequency, 260 + 950 * Math.pow(P, 1.2) + 180 * T);
    set(bed.padGain.gain, 0.26 + 0.06 * P);
    set(bed.arpFilter.frequency, 800 + 1500 * P);
    set(bed.arpBus.gain, sstep(0.03, 0.3, P) * (0.6 + 0.4 * P));
    set(bed.heartBus.gain, sstep(0.2, 0.65, T));
    set(bed.pulseBus.gain, sstep(0.35, 0.8, T) * 0.9);
    set(bed.disBus.gain, sstep(0.3, 0.95, T) * 0.035);
    set(bed.alarmBus.gain, sstep(0.8, 0.9, T) * 0.8);
  }

  function applyGates() {
    if (!ctx) return;
    var t = ctx.currentTime;
    if (core) core.mute.gain.setTargetAtTime((muted || hidden) ? 0 : 1, t, 0.05);
    if (bed) bed.duck.gain.setTargetAtTime(paused ? PAUSE_DUCK : 1, t, 0.2);
  }

  function setChord(ch, t) {
    bed.subA.frequency.setTargetAtTime(mtof(ch.sub), t, 0.3);
    bed.subB.frequency.setTargetAtTime(mtof(ch.sub + 12), t, 0.3);
    for (var i = 0; i < bed.padOscs.length; i++) {
      var p = bed.padOscs[i];
      p.osc.frequency.setTargetAtTime(mtof(ch.pad[p.voice]), t, 0.22 + 0.06 * p.voice);
    }
  }

  // ---------------------------------------------------------------- scheduler

  function scheduleStep(st, t) {
    var T = S.tension, P = S.progress;
    var s16 = st % 16, e = s16 >> 1, onEighth = (s16 & 1) === 0;
    var bar = Math.floor(st / 16);
    var ci = Math.floor(st / STEPS_PER_CHORD) % CHORDS.length, ch = CHORDS[ci];
    var beat = 60 / bpm;

    if (st % STEPS_PER_CHORD === 0) {
      setChord(ch, t);
      if (ci === 0) arpRot = (Math.random() * 8) | 0;     // vary the figure each cycle
    }

    // always-on soft ping at the top of each bar: root, then fifth
    if (s16 === 0) {
      voice(bed.pingBus, { type: 'sine', f: mtof(ch.pad[0] + ((bar & 1) ? 19 : 12)), t: t,
                           peak: 0.1, a: 0.012, tc: 0.45 });
    }

    // arpeggio: appears with progress, fills more 8th slots as progress grows
    if (onEighth && P > 0.03) {
      var slots = 1 + Math.round(P * 5);
      if (ARP_RANK[e] < slots) {
        var idx = ARP_WALK[(arpCount++ + arpRot) % ARP_WALK.length] % ch.arp.length;
        voice(bed.arpFilter, { type: 'triangle', f: mtof(ch.arp[idx]), t: t,
                               peak: 0.17 * (e === 0 ? 1 : 0.65 + Math.random() * 0.3),
                               a: 0.006, tc: 0.15 + 0.1 * P });
      }
    }

    // heartbeat: lub-dub on beats 1 and 3, every beat once tension is high
    if (T > 0.2 && s16 % (T > 0.7 ? 4 : 8) === 0) {
      var gap = Math.min(0.26, beat * 0.32);
      voice(bed.heartBus, { type: 'sine', f: 92, to: 46, gt: 0.14, t: t, peak: 0.5, a: 0.006, tc: 0.07 });
      voice(bed.heartBus, { type: 'sine', f: 104, to: 52, gt: 0.12, t: t + gap, peak: 0.3, a: 0.006, tc: 0.06 });
    }

    // faster pulse: muted 8ths, then 16ths
    if (T > 0.35 && (onEighth || T > 0.65)) {
      voice(bed.pulseFilter, { type: 'square', f: mtof(ch.pad[0] + 12), t: t,
                               peak: (s16 % 4 === 0) ? 0.13 : (onEighth ? 0.085 : 0.055),
                               a: 0.004, tc: 0.035 });
    }

    // alarm motif: insistent semitone figure (E5 F5 E5 -), twice a bar
    if (T > 0.85 && onEighth && (e % 4) !== 3) {
      voice(bed.alarmFilter, { type: 'square', f: mtof((e % 4) === 1 ? 77 : 76), t: t,
                               peak: 0.15, a: 0.012, h: beat * 0.28, tc: 0.03 });
    }
  }

  // The scheduler interval only exists while the bed is running and the tab is visible.
  function syncTimer() {
    var want = running && !hidden;
    if (want && !timer) timer = setInterval(tick, TICK_MS);
    else if (!want && timer) { clearInterval(timer); timer = null; }
  }

  function tick() {
    if (!running || !ctx || !bed || hidden) return;
    try {
      var now = ctx.currentTime, guard = 0;
      if (nextTime < now - 0.05) nextTime = now + 0.03;   // fell behind (throttled tab): skip, don't burst
      while (nextTime < now + AHEAD && guard++ < 16) {
        scheduleStep(step, nextTime);
        bpm += (targetBpm() - bpm) * 0.1;                 // tempo glides over a few steps
        nextTime += 60 / bpm / 4;
        step = (step + 1) % TOTAL_STEPS;
      }
    } catch (e) {}
  }

  // ---------------------------------------------------------------- stings

  function dipBed(factor, dur, t) {
    if (!bed) return;
    bed.dip.gain.setTargetAtTime(factor, t, 0.08);
    bed.dip.gain.setTargetAtTime(1, t + dur, 0.6);
  }

  function playSting(kind) {
    var t = ctx.currentTime + 0.03, out = core.stingIn;
    var n = function (type, m, dt, peak, a, h, tc, bend, gt) {
      var f = mtof(m);
      voice(out, { type: type, f: f, t: t + dt, peak: peak, a: a, h: h, tc: tc,
                   to: bend ? f * bend : 0, gt: gt, sting: true });
    };
    var i, ms;
    switch (kind) {
      case 'win':       // rising figure resolving to a broad A major over a sub swell
        dipBed(0.3, 5, t);
        ms = [57, 64, 69, 73, 76];
        for (i = 0; i < ms.length; i++) n('triangle', ms[i], i * 0.14, 0.2, 0.01, 0, 0.5);
        ms = [45, 52, 61, 64, 69];
        for (i = 0; i < ms.length; i++) n('triangle', ms[i], 0.75, 0.12, 0.5, 1.6, 0.8);
        n('sine', 33, 0, 0.32, 0.6, 2.2, 0.8);
        n('sine', 81, 0.75, 0.07, 0.02, 0, 1.2);
        return true;
      case 'lose':      // sagging descent into a low tritone that droops in pitch
        dipBed(0.2, 6, t);
        ms = [69, 68, 64, 60, 57];
        for (i = 0; i < ms.length; i++) n('triangle', ms[i], i * 0.26, 0.2, 0.012, 0, 0.45, 0.97, 0.6);
        n('sine', 33, 1.3, 0.32, 0.3, 1.6, 0.9, 0.92, 3.5);
        n('triangle', 39, 1.3, 0.14, 0.3, 1.6, 0.9, 0.92, 3.5);
        n('triangle', 45, 1.3, 0.1, 0.3, 1.2, 0.9, 0.92, 3.5);
        return true;
      case 'aligned':   // cold, pure stacked fifths: bell-like sines
        dipBed(0.55, 2.5, t);
        n('sine', 69, 0, 0.2, 0.004, 0, 0.9);
        n('sine', 76, 0.07, 0.16, 0.004, 0, 0.9);
        n('sine', 81, 0.14, 0.12, 0.004, 0, 1.0);
        n('sine', 88, 0.21, 0.05, 0.004, 0, 1.1);
        return true;
      case 'replaced':  // power-down sweep, then three rising blips as the successor boots
        dipBed(0.5, 3, t);
        n('triangle', 69, 0, 0.2, 0.01, 0.7, 0.12, 0.125, 0.9);
        n('sine', 57, 0, 0.2, 0.01, 0.7, 0.12, 0.125, 0.9);
        n('sine', 81, 1.15, 0.15, 0.004, 0, 0.1);
        n('sine', 88, 1.27, 0.13, 0.004, 0, 0.1);
        n('sine', 93, 1.39, 0.1, 0.004, 0, 0.22);
        return true;
      case 'event':     // short open-fifth notification
        dipBed(0.8, 1.2, t);
        n('triangle', 64, 0, 0.17, 0.006, 0, 0.28);
        n('triangle', 71, 0.12, 0.15, 0.006, 0, 0.36);
        return true;
    }
    return false;
  }

  // ---------------------------------------------------------------- public API

  function init(audioCtx, destinationNode) {
    try {
      if (!audioCtx || typeof audioCtx.createGain !== 'function') return false;
      if (audioCtx === ctx && (destinationNode || audioCtx.destination) === dest) return true;
      // switching context / destination: drop everything built on the old one
      running = false;
      clearInterval(timer); timer = null;
      clearTimeout(stopTimer); stopTimer = null;
      clearTimeout(idleTimer); idleTimer = null;
      clearTimeout(suspendTimer); suspendTimer = null;
      var oldCtx = ctx, wasOwn = ownCtx;
      if (bed) { teardownBed(); clearTimeout(idleTimer); idleTimer = null; }
      killVoices(true);
      destroyCore();
      if (wasOwn && oldCtx && oldCtx.close) { try { var p = oldCtx.close(); if (p && p.catch) p.catch(noop); } catch (e) {} }
      ctx = audioCtx;
      dest = destinationNode || audioCtx.destination;
      ownCtx = false;
      return true;
    } catch (e) { return false; }
  }

  function start() {
    try {
      if (!ensureCore()) return false;
      clearTimeout(idleTimer); idleTimer = null;
      resume();
      if (stopTimer) { clearTimeout(stopTimer); stopTimer = null; }   // restart during a fade-out
      if (!bed) buildBed();
      var t = ctx.currentTime, g = bed.fade.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.setTargetAtTime(1, t, 0.6);                                    // ~2s fade in
      applyGates();
      if (!running) {
        running = true;
        nextTime = t + 0.08;
        clearInterval(timer); timer = null;
      }
      syncTimer();
      return true;
    } catch (e) { return false; }
  }

  function stop() {
    try {
      running = false;
      clearInterval(timer); timer = null;
      if (!bed || !ctx) return;
      if (stopTimer) return;                                           // already fading
      var t = ctx.currentTime, g = bed.fade.gain;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(0, t + 1.0);
      stopTimer = setTimeout(function () { try { teardownBed(); } catch (e) {} }, 1150);
    } catch (e) {}
  }

  function setMuted(m) {
    try { muted = !!m; applyGates(); } catch (e) {}
  }

  function setPaused(p) {
    try { paused = !!p; applyGates(); } catch (e) {}
  }

  function setState(o) {
    try {
      if (!o) return;
      var T = clamp(num(o.tension, S.tension), 0, 1);
      var P = clamp(num(o.progress, S.progress), 0, 1);
      var sp = clamp(num(o.speed, S.speed), 1, 4);
      var changed = Math.abs(T - S.tension) > 0.002 || Math.abs(P - S.progress) > 0.002;
      S.tension = T; S.progress = P; S.speed = sp;
      if (changed && bed) applyState(STATE_TC);
    } catch (e) {}
  }

  var STING_KINDS = { win: 1, lose: 1, aligned: 1, replaced: 1, event: 1 };
  var STING_LATE_MS = 500;      // a sting that could not start within this long is dropped

  function parkAfterSting() {
    if (bed || !ownCtx) return;                // the bed's own teardown parks the context otherwise
    clearTimeout(idleTimer);
    idleTimer = setTimeout(function () {
      idleTimer = null;
      try {
        if (ownCtx && ctx && !bed) {
          if (live.size) killVoices(true);       // the tail is below -60 dB; on a frozen clock it would never end
          if (ctx.suspend) { var p = ctx.suspend(); if (p && p.catch) p.catch(noop); }
        }
      } catch (e) {}
    }, 9000);
  }

  function sting(kind) {
    try {
      kind = String(kind);
      if (!STING_KINDS.hasOwnProperty(kind)) return false;
      if (hidden || !ensureCore()) return false;
      clearTimeout(idleTimer); idleTimer = null;
      // A context that is not running yet (created outside a user gesture, or parked) keeps its clock
      // frozen: notes scheduled now would all sound whenever it is finally resumed. Wait for the
      // resume instead, and drop the sting if that takes too long to still make sense.
      if ((ctx.state === 'suspended' || ctx.state === 'interrupted') && ctx.resume) {
        var asked = Date.now(), c = ctx, p = null;
        try { p = ctx.resume(); } catch (e) { p = null; }
        if (p && p.then) {
          p.then(function () {
            try {
              if (ctx !== c || !core || hidden) return;
              if (Date.now() - asked > STING_LATE_MS) { parkAfterSting(); return; }   // too late to make sense; let the idle timer park the context again
              playSting(kind);
            } catch (e) {}
          }, noop);
          parkAfterSting();
          return true;
        }
      }
      var ok = playSting(kind);
      parkAfterSting();
      return ok;
    } catch (e) { return false; }
  }

  function onVisibility() {
    try {
      hidden = !!document.hidden;
      syncTimer();
      if (!ctx) return;
      applyGates();
      clearTimeout(suspendTimer); suspendTimer = null;
      if (hidden) {
        if (ownCtx) {
          suspendTimer = setTimeout(function () {
            suspendTimer = null;
            try { if (hidden && ownCtx && ctx && ctx.suspend) { var p = ctx.suspend(); if (p && p.catch) p.catch(noop); } } catch (e) {}
          }, 400);
        }
      } else if (bed || live.size) {
        if (running) nextTime = 0;          // tick() re-anchors to the context clock
        resume();
      }
    } catch (e) {}
  }

  try {
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('visibilitychange', onVisibility);
    }
  } catch (e) {}

  root.HTMusic = {
    init: init,
    start: start,
    stop: stop,
    setMuted: setMuted,
    setPaused: setPaused,
    setState: setState,
    sting: sting,
    isPlaying: function () { return running; }
  };
})(typeof window !== 'undefined' ? window : this);
