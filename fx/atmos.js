/* fx/atmos.js — ambient atmosphere overlay for the world map.
   Read-only with respect to the game: it never writes to window.__HT or G.
   API: HTAtmos.init() -> bool, HTAtmos.setPaused(bool), HTAtmos.destroy()
        HTAtmos.stats() -> {ms, frames, running} (debug only) */
(function () {
  'use strict';
  if (window.HTAtmos && typeof window.HTAtmos.destroy === 'function') {
    try { window.HTAtmos.destroy(); } catch (e) {}
  }

  var TAU = Math.PI * 2;
  var FRAME = 1000 / 30;        // 30 fps cap
  var SAMPLE_MS = 250;          // how often game state is re-read
  var MAXS = 10, TRAIL = 6;     // satellites / packets
  var MAXM = 72, NG = 16;       // glyph motes, glyphs in atlas
  var GLYPHS = '0123456789ABCDEF';
  var DAYS_PER_CROSSING = 48;   // terminator: game days per full lap of the map
  var THREAT_AT = 70;

  // ---- lifecycle state
  var inited = false, paused = false, onScreen = true, reduced = false, raf = 0;
  var cv = null, scr = null, el = null, ctx = null;
  var ro = null, io = null, mq = null, parentPosTouched = false;
  var W = 0, H = 0, dpr = 1, cell = 4, viewX = 0, viewW = 0;
  var lastTs = 0, sampleAt = -1e9, time = 0;
  var costMs = 0, frames = 0, lastKey = '';

  // ---- map constants (mirrored from the page at runtime when reachable)
  var COLS_ = 180, ROWS_ = 68, NREG = 11;
  var regDots = null;           // RD from the page: per-region [{c,r}]
  var regPop = null;
  // fallback region centres in cell coords (col,row), used only if RD is unreachable
  // (order: na latam europe russia mideast africa sasia china jk sea oceania), half-extents, pops
  var FALLBACK_CEN = [34, 16, 54, 46, 89, 15, 124, 11, 108, 26, 94, 38, 123, 28, 136, 21, 152, 21, 139, 37, 153, 52];
  var FALLBACK_EXT = [16, 9, 9, 12, 8, 6, 22, 6, 8, 5, 11, 11, 6, 6, 10, 6, 4, 5, 9, 6, 9, 6];
  var FALLBACK_POP = [.38, .66, .6, .22, .42, 1.45, 1.95, 1.41, .2, .7, .045];

  // ---- sampled game state (typed, no per-frame allocation)
  var hasGame = false, adoption = 0, day = 0, dayF = -1;
  var ctl = new Float32Array(16);
  var threatIdx = -1, threatAmt = 0, tintA = 0, tintIdx = 0;

  // ---- colours
  var cBlue = '#4aa8ff', cInk = '#e8f1f7', cSoft = '#ff9f85', cRed = '#ff3d24';
  var VIOLET = '#b99aff', AMBER = '#ffc247';

  // ---- sprites
  var sweepSpr = null, nightSpr = null, atlas = null, tintSpr = [null, null, null];
  var gs = 8, gsd = 16;

  // ---- satellites
  var su = new Float32Array(MAXS), sv = new Float32Array(MAXS), samp = new Float32Array(MAXS),
      sf = new Float32Array(MAXS), sp = new Float32Array(MAXS), sa = new Float32Array(MAXS),
      sk = new Uint8Array(MAXS);
  var satN = 0;

  // ---- motes
  var mx = new Float32Array(MAXM), my = new Float32Array(MAXM), mv = new Float32Array(MAXM),
      ml = new Float32Array(MAXM), mL = new Float32Array(MAXM), mg = new Uint8Array(MAXM);
  var acc = new Float32Array(16), mNext = 0;

  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function num(v) { return typeof v === 'number' && v === v ? v : 0; }

  function cssVar(name, fb) {
    try {
      var v = getComputedStyle(document.documentElement).getPropertyValue(name);
      v = v && v.trim();
      return v || fb;
    } catch (e) { return fb; }
  }
  var probe = null;
  function rgb(str, fb) {
    try {
      if (!probe) probe = document.createElement('canvas').getContext('2d');
      probe.fillStyle = '#000'; probe.fillStyle = str;
      var s = probe.fillStyle, m;
      if (s.charAt(0) === '#' && s.length === 7) {
        return [parseInt(s.substr(1, 2), 16), parseInt(s.substr(3, 2), 16), parseInt(s.substr(5, 2), 16)];
      }
      m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(s);
      if (m) return [+m[1], +m[2], +m[3]];
    } catch (e) {}
    return fb;
  }
  function rgba(c, a) { return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }
  function mk(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

  function readPageConstants() {
    // The page's script is block-scoped today, so COLS/ROWS/REG/RD are normally unreachable
    // and the fallbacks above apply. If the page ever exposes them (on __HT or as globals)
    // they are used instead. Cell size itself is always measured from #cv, never assumed.
    var h = null, c = 0, r = 0, d = null, g = null, i;
    try { h = window.__HT; } catch (e) {}
    try { c = (h && h.COLS) || (typeof COLS === 'number' ? COLS : 0); } catch (e) {}
    try { r = (h && h.ROWS) || (typeof ROWS === 'number' ? ROWS : 0); } catch (e) {}
    try { d = (h && h.RD) || (typeof RD !== 'undefined' ? RD : null); } catch (e) {}
    try { g = (h && h.REG) || (typeof REG !== 'undefined' ? REG : null); } catch (e) {}
    if (typeof c === 'number' && c > 0) COLS_ = c;
    if (typeof r === 'number' && r > 0) ROWS_ = r;
    if (d && d.length && d[0] && d[0].length && typeof d[0][0].c === 'number') regDots = d;
    regPop = new Float32Array(16);
    for (i = 0; i < 16; i++) regPop[i] = FALLBACK_POP[i] || 1;
    if (g && g.length) {
      NREG = Math.min(16, g.length);
      for (i = 0; i < NREG; i++) regPop[i] = num(g[i] && g[i].pop) || 1;
    }
  }

  function readColours() {
    cBlue = cssVar('--blue', '#4aa8ff');
    cInk = cssVar('--ink', '#e8f1f7');
    cSoft = cssVar('--soft', '#ff9f85');
    cRed = cssVar('--red', '#ff3d24');
  }

  function buildSprites() {
    var g, x, i, c, b = rgb(cBlue, [74, 168, 255]), ink = rgb(cInk, [232, 241, 247]);

    // scan sweep: 64x1 strip, soft tail -> brighter leading edge
    sweepSpr = mk(64, 1); x = sweepSpr.getContext('2d');
    g = x.createLinearGradient(0, 0, 64, 0);
    g.addColorStop(0, rgba(b, 0)); g.addColorStop(.9, rgba(b, .06));
    g.addColorStop(.97, rgba(ink, .13)); g.addColorStop(1, rgba(ink, 0));
    x.fillStyle = g; x.fillRect(0, 0, 64, 1);

    // night band: 128x1 strip with soft dusk/dawn shoulders
    nightSpr = mk(128, 1); x = nightSpr.getContext('2d');
    g = x.createLinearGradient(0, 0, 128, 0);
    g.addColorStop(0, 'rgba(1,5,12,0)'); g.addColorStop(.22, 'rgba(1,5,12,.24)');
    g.addColorStop(.78, 'rgba(1,5,12,.24)'); g.addColorStop(1, 'rgba(1,5,12,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 1);

    // threat edge tints: tiny 96x48 frames, stretched at draw time
    var cols = [b, rgb(VIOLET, [185, 154, 255]), rgb(AMBER, [255, 194, 71])];
    for (i = 0; i < 3; i++) {
      c = cols[i]; tintSpr[i] = mk(96, 48); x = tintSpr[i].getContext('2d');
      g = x.createLinearGradient(0, 0, 18, 0); g.addColorStop(0, rgba(c, 0)); g.addColorStop(.2, rgba(c, .26)); g.addColorStop(1, rgba(c, 0));
      x.fillStyle = g; x.fillRect(0, 0, 18, 48);
      g = x.createLinearGradient(96, 0, 78, 0); g.addColorStop(0, rgba(c, 0)); g.addColorStop(.2, rgba(c, .26)); g.addColorStop(1, rgba(c, 0));
      x.fillStyle = g; x.fillRect(78, 0, 18, 48);
      g = x.createLinearGradient(0, 0, 0, 12); g.addColorStop(0, rgba(c, 0)); g.addColorStop(.22, rgba(c, .2)); g.addColorStop(1, rgba(c, 0));
      x.fillStyle = g; x.fillRect(0, 0, 96, 12);
      g = x.createLinearGradient(0, 48, 0, 36); g.addColorStop(0, rgba(c, 0)); g.addColorStop(.22, rgba(c, .2)); g.addColorStop(1, rgba(c, 0));
      x.fillStyle = g; x.fillRect(0, 36, 96, 12);
    }

    // glyph atlas for data rain
    gs = Math.max(6, Math.min(11, Math.round(cell * 1.7)));
    gsd = Math.ceil(gs * dpr);
    atlas = mk(gsd * NG, gsd); x = atlas.getContext('2d');
    x.font = '600 ' + gsd + 'px ui-monospace,Menlo,Consolas,monospace';
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = cSoft;
    for (i = 0; i < NG; i++) x.fillText(GLYPHS.charAt(i), gsd * i + gsd / 2, gsd / 2 + gsd * .06);
  }

  function seedSats() {
    for (var i = 0; i < MAXS; i++) {
      sk[i] = i % 3 === 2 ? 1 : 0;                       // every third is a fast "packet"
      var dir = i % 4 === 1 ? -1 : 1;
      sv[i] = dir * (sk[i] ? 1 / (14 + Math.random() * 8) : 1 / (38 + Math.random() * 40));
      samp[i] = sk[i] ? .08 + Math.random() * .12 : .2 + Math.random() * .2;
      sf[i] = .8 + Math.random() * .7;
      sp[i] = Math.random();
      su[i] = Math.random();
      sa[i] = 0;
    }
    for (i = 0; i < MAXM; i++) ml[i] = 0;
  }

  // ---- geometry sync ----------------------------------------------------
  function readView() {
    if (!scr) { viewX = 0; viewW = W; return; }
    viewX = scr.scrollLeft || 0;
    viewW = Math.min(W, scr.clientWidth || W);
    if (viewX + viewW > W) viewX = Math.max(0, W - viewW);
    lastKey = '';
  }
  function sync() {
    if (!inited || !cv || !el) return;
    var w = cv.clientWidth, h = cv.clientHeight;
    if (!w || !h) return;
    // the game sizes #cv in fractional CSS px (COLS*cell); prefer that exact inline size
    var fw = parseFloat(cv.style.width), fh = parseFloat(cv.style.height);
    if (fw > 0 && Math.abs(fw - w) < 1.5) w = fw;
    if (fh > 0 && Math.abs(fh - h) < 1.5) h = fh;
    var d = Math.min(2, window.devicePixelRatio || 1);
    var l = cv.offsetLeft, t = cv.offsetTop;
    el.style.left = l + 'px'; el.style.top = t + 'px';
    if (w !== W || h !== H || d !== dpr) {
      W = w; H = h; dpr = d; cell = W / COLS_;
      el.style.width = W + 'px'; el.style.height = H + 'px';
      el.width = Math.round(W * dpr); el.height = Math.round(H * dpr);
      buildSprites();
    }
    readView();
    kick();
  }

  // ---- game state sampling (4 Hz) ---------------------------------------
  function sample() {
    var G = null, i, a = 0, p = 0, w;
    try { G = window.__HT && window.__HT.G; } catch (e) { G = null; }
    hasGame = !!G;
    if (!G) { adoption = 0; satN = 0; threatIdx = -1; threatAmt = 0; for (i = 0; i < NREG; i++) ctl[i] = 0; return; }   // start screen: satellites fade out with the rest
    // Oversight mode hides the AI's true control: G.Cv is the estimate the map shows, so the
    // data rain must follow it too or it gives the hidden value away. AI mode has no Cv.
    var A = G.A, C = G.Cv || G.C;
    for (i = 0; i < NREG; i++) {
      w = regPop ? regPop[i] : 1;
      a += clamp01(num(A && A[i])) * w; p += w;
      ctl[i] = clamp01(num(C && C[i]));
    }
    adoption = p ? a / p : 0;
    var d = num(G.day);
    if (dayF < 0 || d < dayF - 1) dayF = d;      // first read or a new game: snap
    day = d;
    // In Oversight the off-switch and alignment meters are the player's own progress, not threats.
    var def = G.mode === 'def';
    var o = def ? 0 : num(G.O), al = def ? 0 : num(G.Al), r = num(G.R), m = o, k = 0;
    if (al > m) { m = al; k = 1; }
    if (r > m) { m = r; k = 2; }
    if (m > THREAT_AT) { threatIdx = k; threatAmt = clamp01((m - THREAT_AT) / (100 - THREAT_AT)); }
    else { threatIdx = -1; threatAmt = 0; }
    satN = Math.min(MAXS, 2 + Math.round(adoption * (MAXS - 2)));
  }

  // ---- effects -----------------------------------------------------------
  function drawTerminator(dt) {
    if (!hasGame) return;
    dayF += (day - dayF) * (1 - Math.exp(-dt * 1.6));     // glide between day ticks
    var f = dayF / DAYS_PER_CROSSING; f -= Math.floor(f);
    var bw = W * .44, x0 = W * (1 - f) - bw / 2;          // night drifts westward
    var k = .22 * Math.sin(TAU * dayF / 365);             // seasonal tilt
    ctx.setTransform(dpr, 0, k * dpr, dpr, -k * H * .5 * dpr, 0);
    ctx.globalAlpha = 1;
    ctx.drawImage(nightSpr, x0, 0, bw, H);
    if (x0 < H * .2) ctx.drawImage(nightSpr, x0 + W, 0, bw, H);
    if (x0 + bw > W - H * .2) ctx.drawImage(nightSpr, x0 - W, 0, bw, H);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function drawSweep() {
    var period = 19, t = time % period, run = 13;
    if (t > run) return;
    var sw = Math.max(60, W * .09), x = -sw + (W + sw) * (t / run);
    ctx.globalAlpha = 1;
    ctx.drawImage(sweepSpr, x, 0, sw, H);
  }

  function spawnMote(k) {
    var i = mNext, n, x, y, d;
    for (n = 0; n < MAXM; n++) { if (ml[i] <= 0) break; i = i + 1 === MAXM ? 0 : i + 1; }
    if (n === MAXM) return;
    mNext = i + 1 === MAXM ? 0 : i + 1;
    d = regDots && regDots[k];
    if (d && d.length) {
      d = d[(Math.random() * d.length) | 0];
      x = (d.c + .5) * cell; y = (d.r + .5) * cell;
    } else {
      if (k * 2 + 1 >= FALLBACK_CEN.length) return;
      x = (FALLBACK_CEN[k * 2] + (Math.random() + Math.random() - 1) * FALLBACK_EXT[k * 2]) * cell;
      y = (FALLBACK_CEN[k * 2 + 1] + (Math.random() + Math.random() - 1) * FALLBACK_EXT[k * 2 + 1]) * cell;
    }
    mx[i] = x - gs / 2; my[i] = y - gs - Math.random() * cell * 2;
    mv[i] = (5 + Math.random() * 9) * (cell / 5);
    mL[i] = ml[i] = 1.8 + Math.random() * 1.6;
    mg[i] = (Math.random() * NG) | 0;
  }

  function drawMotes(dt) {
    var i, k, c, f;
    if (hasGame) {
      for (k = 0; k < NREG; k++) {
        c = ctl[k];
        if (c > .55) {
          acc[k] += dt * (.6 + 4.2 * (c - .55) / .45);
          while (acc[k] >= 1) { acc[k] -= 1; spawnMote(k); }
        }
      }
    }
    for (i = 0; i < MAXM; i++) {
      if (ml[i] <= 0) continue;
      ml[i] -= dt; my[i] += mv[i] * dt;
      if (ml[i] <= 0) continue;
      f = ml[i] / mL[i];
      ctx.globalAlpha = .42 * Math.sin(Math.PI * f);
      // flicker the glyph occasionally without allocating
      if (Math.random() < .04) mg[i] = (mg[i] + 1 + ((Math.random() * 3) | 0)) % NG;
      ctx.drawImage(atlas, mg[i] * gsd, 0, gsd, gsd, mx[i], my[i], gs, gs);
    }
  }

  function drawSats(dt) {
    var i, j, u, x, y, a, tgt, dir, step, ease = Math.min(1, dt * .9);
    for (i = 0; i < MAXS; i++) {
      tgt = i < satN ? 1 : 0;
      sa[i] += (tgt - sa[i]) * ease;
      su[i] += sv[i] * dt;
      if (su[i] > 1.06) { su[i] = -.06; sp[i] = Math.random(); }
      else if (su[i] < -.06) { su[i] = 1.06; sp[i] = Math.random(); }
      a = sa[i];
      if (a < .02) continue;
      dir = sv[i] < 0 ? -1 : 1;
      step = (sk[i] ? 5 : 3.5) / W * dir;
      ctx.fillStyle = sk[i] ? cSoft : cInk;
      for (j = TRAIL; j >= 0; j--) {
        u = su[i] - j * step;
        x = u * W;
        if (x < -4 || x > W + 4) continue;
        y = H * (.5 + samp[i] * Math.sin(TAU * (sf[i] * u + sp[i])));
        if (j === 0) {
          // satellites blink, packets stay lit
          ctx.globalAlpha = a * (sk[i] ? .7 : (Math.sin(time * 2.6 + i * 1.7) > .2 ? .8 : .4));
          ctx.fillRect(x - 1, y - 1, sk[i] ? 3 : 2, 2);
        } else {
          ctx.globalAlpha = a * .3 * (1 - j / (TRAIL + 1));
          ctx.fillRect(x - .5, y - .5, 1, 1);
        }
      }
    }
  }

  function drawTint(dt, steady) {
    var tgt = 0;
    if (threatIdx >= 0) { tgt = .4 + .6 * threatAmt; tintIdx = threatIdx; }
    if (steady) tintA = tgt * .7;
    else tintA += (tgt - tintA) * Math.min(1, dt * 1.2);
    if (tintA < .01) return;
    var pulse = steady ? 1 : .62 + .38 * Math.sin(time * TAU / (4.2 - 1.6 * threatAmt));
    ctx.globalAlpha = tintA * pulse;
    ctx.drawImage(tintSpr[tintIdx], viewX, 0, viewW, H);
  }

  // ---- loop ---------------------------------------------------------------
  function shouldRun() {
    return inited && !paused && onScreen && !document.hidden && W > 0;
  }
  function kick() {
    if (!raf && shouldRun()) { lastTs = 0; raf = requestAnimationFrame(tick); }
  }
  function tick(ts) {
    raf = 0;
    if (!shouldRun()) return;
    raf = requestAnimationFrame(tick);
    if (!lastTs) lastTs = ts - FRAME;
    var el_ = ts - lastTs, need = reduced ? 400 : FRAME;
    if (el_ < need - 1.5) return;
    lastTs = (el_ > need * 4 || el_ < need) ? ts : ts - (el_ % need);
    var dt = Math.min(.1, el_ / 1000);
    var t0 = performance.now();
    try { frame(ts, dt); } catch (e) { /* never let ambience break the game */ }
    costMs += (performance.now() - t0 - costMs) * .05;
    frames++;
  }
  function frame(ts, dt) {
    if (ts - sampleAt > SAMPLE_MS || ts < sampleAt) { sample(); sampleAt = ts; }
    if (reduced) {
      // static only: redraw just when the tint actually changes
      var key = threatIdx + ':' + Math.round(threatAmt * 20) + ':' + W + ':' + H + ':' + viewX + ':' + viewW;
      if (key === lastKey) return;
      lastKey = key;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      drawTint(dt, true);
      ctx.globalAlpha = 1;
      return;
    }
    time += dt;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    drawTerminator(dt);
    drawSweep();
    drawMotes(dt);
    drawSats(dt);
    drawTint(dt, false);
    ctx.globalAlpha = 1;
  }

  // ---- listeners ------------------------------------------------------------
  function onVis() { kick(); }
  function onScroll() { readView(); }
  function onMq() {
    reduced = !!(mq && mq.matches); lastKey = '';
    if (ctx && W) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, el.width, el.height); }
    kick();
  }

  function init() {
    if (inited) return true;
    try {
      cv = document.getElementById('cv');
      if (!cv || !cv.parentNode || !window.__HT) { cv = null; return false; }
      var par = cv.parentNode;
      scr = document.getElementById('scr') || par;
      el = document.createElement('canvas');
      ctx = el.getContext('2d');
      if (!ctx) { el = cv = scr = null; return false; }
      el.setAttribute('aria-hidden', 'true');
      el.setAttribute('data-ht-atmos', '');
      // static scanlines + vignette live in CSS on the overlay itself: zero per-frame cost
      el.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;display:block;' +
        'background:radial-gradient(ellipse at 50% 50%,transparent 58%,rgba(0,0,0,.2) 100%),' +
        'repeating-linear-gradient(0deg,transparent 0 2px,rgba(0,0,0,.13) 2px 3px,transparent 3px 4px);';
      // the overlay must scroll with the map, so its parent has to be a containing block
      if (getComputedStyle(par).position === 'static') { par.style.position = 'relative'; parentPosTouched = true; }
      par.insertBefore(el, cv.nextSibling);

      readPageConstants(); readColours(); seedSats();
      mq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
      reduced = !!(mq && mq.matches);
      if (mq) { if (mq.addEventListener) mq.addEventListener('change', onMq); else if (mq.addListener) mq.addListener(onMq); }

      inited = true; W = H = 0; dayF = -1; time = 0; sampleAt = -1e9; lastKey = ''; costMs = 0; frames = 0; tintA = 0;
      if (window.ResizeObserver) { ro = new ResizeObserver(sync); ro.observe(cv); if (scr !== cv) ro.observe(scr); }
      else window.addEventListener('resize', sync);
      if (window.IntersectionObserver) {
        io = new IntersectionObserver(function (es) {
          onScreen = es[es.length - 1].isIntersecting; kick();
        });
        io.observe(el);
      }
      document.addEventListener('visibilitychange', onVis);
      scr.addEventListener('scroll', onScroll, { passive: true });
      sync();
      return true;
    } catch (e) {
      try { destroy(); } catch (e2) {}
      return false;
    }
  }

  function setPaused(p) {
    paused = !!p;
    if (paused) { if (raf) { cancelAnimationFrame(raf); raf = 0; } }
    else kick();
  }

  function destroy() {
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (ro) { ro.disconnect(); ro = null; } else window.removeEventListener('resize', sync);
    if (io) { io.disconnect(); io = null; }
    if (mq) { if (mq.removeEventListener) mq.removeEventListener('change', onMq); else if (mq.removeListener) mq.removeListener(onMq); mq = null; }
    document.removeEventListener('visibilitychange', onVis);
    if (scr) scr.removeEventListener('scroll', onScroll);
    if (el && el.parentNode) {
      if (parentPosTouched) el.parentNode.style.position = '';
      el.parentNode.removeChild(el);
    }
    parentPosTouched = false;
    el = ctx = cv = scr = null;
    inited = false; paused = false; onScreen = true; W = H = 0;
    sweepSpr = nightSpr = atlas = null; tintSpr[0] = tintSpr[1] = tintSpr[2] = null;
  }

  window.HTAtmos = {
    init: init,
    setPaused: setPaused,
    destroy: destroy,
    stats: function () { return { ms: +costMs.toFixed(3), frames: frames, running: !!raf, reduced: reduced, w: W, h: H, dpr: dpr }; }
  };
})();
