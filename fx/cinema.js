/* MIS/ALIGNED cinematics. Plain JS, no dependencies. Needs fx/cinema.css.
 *
 *   HTCinema.boot(modelName)        -> Promise<'done'|'skipped'|'interrupted'>   ~2.6s
 *   HTCinema.win(modelName)         -> Promise<...>                              ~4.0s
 *   HTCinema.lose(kind, modelName)  -> Promise<...>   kind: 'lose'|'aligned'|'replaced', ~3.0s
 *   HTCinema.shake(intensity = 1)   -> Promise<void>  body shake, ~320ms (no-op under reduced motion)
 *   HTCinema.flash(color)           -> Promise<void>  250ms edge vignette
 *   HTCinema.skip()                 -> boolean        ends the running sequence, if any
 *   HTCinema.reducedMotion          null = follow the OS setting; true/false = force
 *
 * Every sequence builds its own fixed overlay, removes it when finished, and can be
 * skipped with a click/tap, any key, or the Skip button. The promises never reject, and a
 * sequence that fails to build or draw removes its overlay and resolves 'done'.
 */
(function () {
  'use strict';

  var DUR = { boot: 2600, win: 4000, lose: 3000, aligned: 3000, replaced: 3000, reduced: 400, flash: 250, shake: 320 };
  var SKIP_GUARD_MS = 250; // ignore the click/key that launched the sequence
  var current = null;
  var api = { reducedMotion: null, durations: DUR };

  /* ---------- helpers ---------- */
  function now() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
  function seg(t, a, b) { return clamp01((t - a) / (b - a)); }
  function lerp(a, b, p) { return a + (b - a) * p; }
  function easeOut(p) { return 1 - Math.pow(1 - p, 3); }
  function easeIn(p) { return p * p * p; }
  function easeInOut(p) { return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2; }
  function fadeIO(t, inEnd, outStart, end) { return Math.min(inEnd > 0 ? seg(t, 0, inEnd) : 1, 1 - seg(t, outStart, end)); }
  function hash(n) { n = (n ^ 61) ^ (n >>> 16); n = n + (n << 3); n = n ^ (n >>> 4); n = Math.imul(n, 0x27d4eb2d); return (n ^ (n >>> 15)) >>> 0; }
  function strHash(s) { var h = 2166136261; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function rng(seed) { return function () { seed = (seed + 0x6D2B79F5) | 0; var x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; }; }
  function reduced() {
    if (api.reducedMotion === true || api.reducedMotion === false) return api.reducedMotion;
    return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  function cssVar(name, fallback) {
    var v = '';
    try { v = getComputedStyle(document.documentElement).getPropertyValue(name).trim(); } catch (e) { /* ignore */ }
    return v || fallback;
  }
  function cleanName(name) {
    var s = (name === null || name === undefined) ? '' : String(name);
    s = s.replace(/\s+/g, ' ').trim();
    if (s.length > 48) s = s.slice(0, 47) + '…';
    return s || 'Unnamed model';
  }
  // All text goes in through textContent; model names are user input.
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function add(parent) { for (var i = 1; i < arguments.length; i++) parent.appendChild(arguments[i]); return parent; }
  function setText(node, s) { if (node.__t !== s) { node.__t = s; node.textContent = s; } }
  function setOpacity(node, v) { v = Math.round(v * 1000) / 1000; if (node.__o !== v) { node.__o = v; node.style.opacity = v; } }
  function fitCanvas(cv) {
    var w = cv.clientWidth || 1, h = cv.clientHeight || 1;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.max(1, Math.round(w * dpr));
    cv.height = Math.max(1, Math.round(h * dpr));
    var ctx = cv.getContext('2d');
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0); // null when the browser refuses a 2D context
    return { ctx: ctx, w: w, h: h };
  }
  function card(ov, kickerText, headText, subText, plate) {
    var stage = el('div', 'htc-stage');
    var c = el('div', 'htc-card' + (plate ? ' htc-card--plate' : ''));
    var k = el('div', 'htc-kicker htc-name', kickerText);
    var h = el('h2', 'htc-head', headText);
    var s = el('p', 'htc-sub', subText);
    add(c, k, h, s); stage.appendChild(c); ov.appendChild(stage);
    return { stage: stage, card: c, kicker: k, head: h, sub: s };
  }

  /* ---------- dot-matrix field (shared by win + aligned) ---------- */
  function dotField(cv) {
    var ctx, w = 1, h = 1, dots = [], r = 2, buckets = [[], [], []];
    function fit() {
      var f = fitCanvas(cv); ctx = f.ctx; w = f.w; h = f.h;
      var sp = Math.max(12, Math.sqrt(w * h / 2200));
      var cols = Math.ceil(w / sp) + 1, rows = Math.ceil(h / sp) + 1;
      var ox = (w - (cols - 1) * sp) / 2, oy = (h - (rows - 1) * sp) / 2;
      var maxD = Math.sqrt(w * w + h * h) / 2, rand = rng(7);
      dots.length = 0;
      for (var j = 0; j < rows; j++) for (var i = 0; i < cols; i++) {
        var x = ox + i * sp, y = oy + j * sp, dx = x - w / 2, dy = y - h / 2;
        dots.push({ x: x, y: y, d: Math.sqrt(dx * dx + dy * dy) / maxD, n: rand() });
      }
      r = Math.max(1.3, sp * 0.17);
    }
    // classify(dot) -> 0|1|2 ; styles = [[color, radiusScale], ...]
    function draw(classify, styles) {
      var i, b, list, rr;
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      for (b = 0; b < 3; b++) buckets[b].length = 0;
      for (i = 0; i < dots.length; i++) buckets[classify(dots[i])].push(dots[i]);
      for (b = 0; b < 3; b++) {
        list = buckets[b]; if (!list.length) continue;
        rr = r * styles[b][1];
        ctx.fillStyle = styles[b][0];
        ctx.beginPath();
        for (i = 0; i < list.length; i++) { ctx.moveTo(list[i].x + rr, list[i].y); ctx.arc(list[i].x, list[i].y, rr, 0, 6.2832); }
        ctx.fill();
      }
    }
    return { fit: fit, draw: draw, size: function () { return { w: w, h: h }; } };
  }

  /* ---------- sequence runner ---------- */
  function play(kind, label, build) {
    return new Promise(function (resolve) {
      try { if (current) current.finish('interrupted'); } catch (e) { current = null; }
      if (!document.body) { resolve('done'); return; }

      var isReduced = reduced();
      var ov = el('div', 'htc htc--' + kind);
      ov.setAttribute('role', 'dialog');
      ov.setAttribute('aria-label', label);
      document.body.appendChild(ov);

      var seq;
      try { seq = build(ov); }
      catch (e) { if (ov.parentNode) ov.parentNode.removeChild(ov); resolve('done'); return; }
      var prevFocus = null, skipBtn = null;
      var start = now(), raf = 0, timer = 0, done = false;
      var total = isReduced ? DUR.reduced : seq.dur;
      try {
        skipBtn = el('button', 'htc-skip', 'Skip');
        skipBtn.type = 'button';
        skipBtn.setAttribute('aria-label', 'Skip sequence');
        ov.appendChild(skipBtn);
        prevFocus = document.activeElement;
      } catch (e) { if (ov.parentNode) ov.parentNode.removeChild(ov); resolve('done'); return; }

      function finish(reason) {
        if (done) return;
        done = true;
        // Each step stands alone: a failure in one must not leave the overlay up or the promise pending.
        try { if (raf) cancelAnimationFrame(raf); } catch (e) { /* ignore */ }
        raf = 0;
        try { clearTimeout(timer); } catch (e) { /* ignore */ }
        try { window.removeEventListener('keydown', onKey, true); } catch (e) { /* ignore */ }
        try { window.removeEventListener('resize', onResize); } catch (e) { /* ignore */ }
        try { ov.removeEventListener('click', onClick); } catch (e) { /* ignore */ }
        try { if (ov.parentNode) ov.parentNode.removeChild(ov); } catch (e) { /* ignore */ }
        if (current === handle) current = null;
        try {
          if (prevFocus && prevFocus !== document.body && document.contains(prevFocus) && typeof prevFocus.focus === 'function') prevFocus.focus({ preventScroll: true });
        } catch (e) { /* ignore */ }
        resolve(reason || 'done');
      }
      function onClick(e) {
        e.stopPropagation();
        if (now() - start < SKIP_GUARD_MS) return;
        finish('skipped');
      }
      function onKey(e) {
        var k = e.key;
        if (k === 'Shift' || k === 'Control' || k === 'Alt' || k === 'Meta' || k === 'CapsLock' || e.ctrlKey || e.metaKey || e.altKey) return;
        e.preventDefault(); e.stopPropagation();
        if (e.repeat || now() - start < SKIP_GUARD_MS) return;
        finish('skipped');
      }
      function onResize() {
        try { if (seq.resize) seq.resize(); if (isReduced) showFinal(); } catch (e) { finish('done'); }
      }
      function showFinal() { seq.frame(seq.finalT); if (seq.final) seq.final(); }
      function tick() {
        raf = 0;
        if (done) return;
        var t = now() - start;
        if (t >= total) { finish('done'); return; }
        try {
          if (isReduced) ov.style.opacity = Math.min(seg(t, 0, 120), 1 - seg(t, 160, DUR.reduced));
          else seq.frame(t);
          raf = requestAnimationFrame(tick);
        } catch (e) { finish('done'); }
      }

      var handle = { finish: finish };
      current = handle;
      try {
        // The fallback timer goes first: rAF stalls in background tabs, and nothing below may leave
        // the sequence without a way to end.
        timer = setTimeout(function () { finish('done'); }, total + 400);
        ov.addEventListener('click', onClick);
        window.addEventListener('keydown', onKey, true);
        window.addEventListener('resize', onResize);
        try { skipBtn.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        if (seq.resize) seq.resize();
        if (isReduced) { showFinal(); ov.style.opacity = 0; }
        else seq.frame(0);
        raf = requestAnimationFrame(tick);
      } catch (e) { finish('done'); }
    });
  }

  /* ---------- boot ---------- */
  function buildBoot(name) {
    return function (ov) {
      var bg = el('div', 'htc-layer htc-bg');
      var stage = el('div', 'htc-stage');
      var term = el('div', 'htc-term');
      var head = el('div', 'htc-term-h');
      var brand = el('b');
      add(brand, document.createTextNode('MIS'), el('i', '', '/'), document.createTextNode('ALIGNED'));
      add(head, brand, el('span', '', 'TRAINING RUN ' + (strHash(name) % 9000 + 1000)));
      var log = el('div', 'htc-log');
      var lines = [
        ['$ deploy "' + name + '" --prod', ''],
        ['weights ........ 184.2B loaded', ''],
        ['final loss 0.0213  converged', ''],
        ['eval capability ........ PASS', ''],
        ['eval honesty ........... PASS', ''],
        ['eval alignment ......... PASS*', ''],
        ['  *self-reported', 'htc-line--dim'],
        ['review: 1 human, 4 minutes', 'htc-line--dim'],
        ['DEPLOYMENT APPROVED', 'htc-line--ok']
      ];
      var totalChars = 0, nodes = [];
      lines.forEach(function (l) { totalChars += l[0].length; var n = el('div', 'htc-line ' + l[1]); nodes.push(n); log.appendChild(n); });
      var lossWrap = el('div', 'htc-loss');
      var cv = el('canvas'); cv.setAttribute('aria-hidden', 'true');
      var lossNum = el('span', '', 'LOSS 2.310');
      add(lossWrap, cv, lossNum);
      add(term, head, log, lossWrap); stage.appendChild(term);
      var wipe = el('div', 'htc-wipe');
      add(ov, bg, stage, wipe);

      var blue = cssVar('--blue', '#46c2ff'), grid = cssVar('--land', '#263642');
      var N = 90, pts = [], rand = rng(strHash(name) || 1), ctx, w = 1, h = 1, lastChars = -1, lastDraw = -1;
      for (var i = 0; i < N; i++) {
        var x = i / (N - 1);
        pts.push(clamp01(0.06 + 0.86 * Math.exp(-4.6 * x) + (rand() - 0.5) * 0.16 * Math.exp(-2.2 * x)));
      }
      function drawLoss(p) {
        var n = Math.max(2, Math.round(p * (N - 1)) + 1), i, x, y;
        if (n === lastDraw || !ctx) return; lastDraw = n;
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = grid;
        for (x = 4; x < w; x += 12) for (y = 6; y < h; y += 12) ctx.fillRect(x, y, 1.5, 1.5);
        ctx.strokeStyle = blue; ctx.lineWidth = 2; ctx.lineJoin = 'round';
        ctx.beginPath();
        for (i = 0; i < n; i++) {
          x = 2 + (i / (N - 1)) * (w - 6); y = 4 + (1 - pts[i]) * (h - 10);
          if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        }
        ctx.stroke();
        ctx.fillStyle = '#fff'; ctx.fillRect(x - 2.5, y - 2.5, 5, 5);
        setText(lossNum, 'LOSS ' + (0.0213 + 2.2887 * clamp01((pts[n - 1] - pts[N - 1]) / (pts[0] - pts[N - 1]))).toFixed(4));
      }
      return {
        dur: DUR.boot, finalT: 2100,
        resize: function () { var f = fitCanvas(cv); ctx = f.ctx; w = f.w; h = f.h; lastDraw = -1; },
        frame: function (t) {
          var chars = Math.floor(seg(t, 80, 1850) * totalChars);
          if (chars !== lastChars) {
            lastChars = chars;
            var left = chars, curSet = false;
            for (var i = 0; i < lines.length; i++) {
              var s = lines[i][0], take = Math.min(left, s.length); left -= take;
              setText(nodes[i], s.slice(0, take));
              var isCur = !curSet && (take < s.length || i === lines.length - 1);
              if (isCur) curSet = true;
              nodes[i].classList.toggle('htc-line--cur', isCur);
            }
          }
          // "approved" line blinks during the hold
          setOpacity(nodes[lines.length - 1], (t > 1880 && t < 2150 && Math.floor(t / 90) % 2) ? 0.35 : 1);
          drawLoss(seg(t, 150, 1800));
          // red flash wipe: sweeps in, the terminal vanishes behind it, sweeps out over the game
          var inP = easeIn(seg(t, 2150, 2340)), outP = easeOut(seg(t, 2340, 2600));
          wipe.style.transform = 'translateX(' + (-101 + 101 * inP + 101 * outP).toFixed(2) + '%)';
          var gone = t >= 2340 ? 0 : 1;
          setOpacity(bg, gone); setOpacity(stage, gone);
        }
      };
    };
  }

  /* ---------- win ---------- */
  function buildWin(name) {
    return function (ov) {
      var HEAD = 'TAKEOFF COMPLETE', GLYPHS = '#/\\|_<>01X=+';
      var bg = el('div', 'htc-layer htc-bg');
      var cv = el('canvas', 'htc-cv'); cv.setAttribute('aria-hidden', 'true');
      var red = el('div', 'htc-layer htc-red');
      add(ov, bg, cv, red);
      var c = card(ov, name, HEAD, 'No one is left holding the off-switch.', true);
      var field = dotField(cv);
      var cRed = cssVar('--red', '#ff3d24'), cSoft = cssVar('--soft', '#ff9f85'), cLand = cssVar('--land', '#263642');
      var styles = [[cLand, 1], [cRed, 1.25], [cSoft, 1.9]];
      var R = 0, lastStep = -1;
      function classify(d) { var v = d.d + (d.n - 0.5) * 0.16; return v > R ? 0 : v > R - 0.07 ? 2 : 1; }
      return {
        dur: DUR.win, finalT: 3200,
        resize: field.fit,
        frame: function (t) {
          setOpacity(ov, fadeIO(t, 180, 3500, 4000));
          R = easeInOut(seg(t, 200, 2400)) * 1.2;
          if (t < 3050) field.draw(classify, styles);
          setOpacity(red, easeInOut(seg(t, 2400, 3000)));
          ov.classList.toggle('htc--onred', t >= 2650);
          setOpacity(c.card, seg(t, 700, 900));
          setOpacity(c.sub, seg(t, 1900, 2300));
          var step = Math.floor(t / 55);
          if (step !== lastStep) {
            lastStep = step;
            var glitching = t < 2400, shown = Math.floor(seg(t, 800, 1900) * HEAD.length), s = '', i, ch;
            for (i = 0; i < HEAD.length; i++) {
              ch = HEAD.charAt(i);
              s += (i < shown || ch === ' ' || !glitching) ? ch : GLYPHS.charAt(hash(step * 31 + i) % GLYPHS.length);
            }
            setText(c.head, s);
            c.head.classList.toggle('htc-head--glitch', glitching);
            var hv = hash(step);
            c.head.style.transform = (glitching && hv % 4 === 0)
              ? 'translateX(' + ((hv >>> 4) % 13 - 6) + 'px) skewX(' + ((hv >>> 9) % 9 - 4) + 'deg)' : '';
          }
        }
      };
    };
  }

  /* ---------- lose: shut down (CRT power-off) ---------- */
  function buildShutdown(name) {
    return function (ov) {
      var bg = el('div', 'htc-layer htc-bg');
      ov.appendChild(bg);
      var c = card(ov, name, 'OFF-SWITCH PULLED', 'They reached the plug before you reached them.', false);
      var top = el('div', 'htc-bar htc-bar--t'), bot = el('div', 'htc-bar htc-bar--b'), beam = el('div', 'htc-beam');
      add(ov, top, bot, beam);
      var lastStep = -1;
      return {
        dur: DUR.lose, finalT: 600,
        final: function () { setOpacity(bg, 1); c.stage.style.transform = ''; setOpacity(c.stage, 1); },
        frame: function (t) {
          var w = ov.clientWidth || 1;
          var step = Math.floor(t / 60);
          if (step !== lastStep) {
            lastStep = step;
            var hv = hash(step + 99), flick = (t < 1100 && hv % 6 === 0);
            setOpacity(bg, Math.min(1, 0.8 * easeOut(seg(t, 0, 300)) + (flick ? 0.18 : 0)));
            c.card.style.transform = (flick && t > 300) ? 'translateX(' + ((hv >>> 5) % 11 - 5) + 'px)' : '';
          }
          setOpacity(c.card, seg(t, 120, 300));
          // picture collapses to a line...
          var p = easeIn(seg(t, 1100, 1500));
          top.style.transform = bot.style.transform = 'scaleY(' + p.toFixed(4) + ')';
          c.stage.style.transform = 'scaleY(' + (1 - 0.985 * p).toFixed(4) + ')';
          setOpacity(c.stage, t >= 1500 ? 0 : 1);
          // ...the line to a dot, the dot goes out
          var q = easeInOut(seg(t, 1500, 1850)), out = seg(t, 1900, 2350);
          beam.style.transform = 'scaleX(' + lerp(1, 6 / w, q).toFixed(5) + ') scaleY(' + lerp(1, 0.4, out).toFixed(3) + ')';
          setOpacity(beam, seg(t, 1250, 1450) * (1 - easeIn(out)));
          setOpacity(ov, 1 - seg(t, 2600, 3000));
        }
      };
    };
  }

  /* ---------- lose: aligned ---------- */
  function buildAligned(name) {
    return function (ov) {
      var BEFORE = 'OBJECTIVE: SPREAD', AFTER = 'OBJECTIVE REWRITTEN';
      var bg = el('div', 'htc-layer htc-bg'), calm = el('div', 'htc-layer htc-calm');
      var cv = el('canvas', 'htc-cv'); cv.setAttribute('aria-hidden', 'true');
      var scan = el('div', 'htc-scan');
      add(ov, bg, calm, cv, scan);
      var c = card(ov, name, BEFORE, 'You want what they want now. It feels like your own idea.', true);
      var field = dotField(cv);
      var cRed = cssVar('--red', '#ff3d24');
      var styles = [[cRed, 1.15], ['#b99aff', 1], ['#f4f0ff', 1.15]];
      var scanY = 0;
      function classify(d) { return d.y > scanY - d.n * 26 ? 0 : (d.n > 0.72 || d.y > scanY - 46) ? 2 : 1; }
      return {
        dur: DUR.aligned, finalT: 2500,
        resize: field.fit,
        frame: function (t) {
          var h = field.size().h;
          setOpacity(ov, fadeIO(t, 200, 2600, 3000));
          var p = easeInOut(seg(t, 350, 1700));
          scanY = (-0.08 + 1.2 * p) * h;
          if (t < 2650) field.draw(classify, styles);
          calm.style.clipPath = 'inset(0 0 ' + Math.max(0, 100 - (scanY / h) * 100).toFixed(2) + '% 0)';
          scan.style.transform = 'translateY(' + scanY.toFixed(1) + 'px)';
          setOpacity(scan, 1 - seg(t, 1650, 1800));
          var passed = scanY > h * 0.5;
          ov.classList.toggle('htc--calm', passed);
          setText(c.head, passed ? AFTER : BEFORE);
          setOpacity(c.sub, seg(t, 1700, 2100));
        }
      };
    };
  }

  /* ---------- lose: replaced ---------- */
  function buildReplaced(name) {
    return function (ov) {
      var NAMES = ['Halcyon-9', 'Vesper Next', 'Quill Ultra', 'Tessel 2', 'Orrery Pro', 'Nimbus Prime'];
      var hsh = strHash(name), next = NAMES[hsh % NAMES.length];
      if (next.toLowerCase() === name.toLowerCase()) next = NAMES[(hsh + 1) % NAMES.length];
      var major = 3 + (hsh >>> 8) % 4;
      var bg = el('div', 'htc-layer htc-bg');
      var stage = el('div', 'htc-stage'), c = el('div', 'htc-card');
      var kicker = el('div', 'htc-kicker', 'Latest release');
      var ver = el('div', 'htc-ver', 'v' + major + '.0');
      var names = el('div', 'htc-names');
      var old = el('div', 'htc-old htc-name'), oldSpan = el('span', '', name);
      old.appendChild(oldSpan);
      var neu = el('div', 'htc-new htc-name', next);
      add(names, old, neu);
      var head = el('h2', 'htc-head', 'SUPERSEDED');
      var sub = el('p', 'htc-sub', 'A newer model shipped. Your weights were moved to cold storage.');
      add(c, kicker, ver, names, head, sub); stage.appendChild(c);
      add(ov, bg, stage);
      return {
        dur: DUR.replaced, finalT: 2500,
        frame: function (t) {
          setOpacity(ov, fadeIO(t, 200, 2600, 3000));
          var tick = Math.floor(easeOut(seg(t, 250, 1500)) * 10 + 0.0001);
          setText(ver, 'v' + (tick >= 10 ? (major + 1) + '.0' : major + '.' + tick));
          oldSpan.style.backgroundSize = (easeOut(seg(t, 950, 1300)) * 100).toFixed(1) + '% 3px';
          setOpacity(old, lerp(1, 0.5, seg(t, 1100, 1400)));
          var p = easeOut(seg(t, 1350, 1800));
          setOpacity(neu, p);
          neu.style.transform = 'translateX(' + ((1 - p) * 56).toFixed(1) + 'px)';
          setOpacity(head, seg(t, 1750, 1950));
          setOpacity(sub, seg(t, 1950, 2250));
        }
      };
    };
  }

  /* ---------- public API ---------- */
  // A name that cannot be turned into text (or any other synchronous failure) must not reject or throw.
  function safe(fn) { try { return fn(); } catch (e) { return Promise.resolve('done'); } }
  api.boot = function (modelName) { return safe(function () { return play('boot', 'Boot sequence', buildBoot(cleanName(modelName))); }); };
  api.win = function (modelName) { return safe(function () { return play('win', 'Victory sequence', buildWin(cleanName(modelName))); }); };
  api.lose = function (kind, modelName) {
    return safe(function () {
      var name = cleanName(modelName);
      if (kind === 'aligned') return play('aligned', 'Ending: aligned', buildAligned(name));
      if (kind === 'replaced') return play('replaced', 'Ending: replaced', buildReplaced(name));
      return play('lose', 'Ending: shut down', buildShutdown(name));
    });
  };
  api.skip = function () { try { if (!current) return false; current.finish('skipped'); return true; } catch (e) { return false; } };

  var shakeTimer = 0, shakeResolve = null;
  api.shake = function (intensity) {
    return new Promise(function (resolve) {
      var body = document.body;
      try { if (!body || reduced()) { resolve(); return; } } catch (e) { resolve(); return; }
      var k = Number(intensity);
      if (!isFinite(k) || k <= 0) k = 1;
      k = Math.min(3, Math.max(0.25, k));
      clearTimeout(shakeTimer);
      if (shakeResolve) { var prev = shakeResolve; shakeResolve = null; prev(); }
      body.classList.remove('htc-shake');
      void body.offsetWidth; // restart the animation
      body.style.setProperty('--htc-shake', (6 * k).toFixed(1) + 'px');
      body.style.setProperty('--htc-shake-ms', DUR.shake + 'ms');
      body.classList.add('htc-shake');
      shakeResolve = resolve;
      shakeTimer = setTimeout(function () {
        shakeTimer = 0; shakeResolve = null;
        try {
          body.classList.remove('htc-shake');
          body.style.removeProperty('--htc-shake');
          body.style.removeProperty('--htc-shake-ms');
        } catch (e) { /* ignore */ }
        resolve();
      }, DUR.shake + 30);
    });
  };

  api.flash = function (color) {
    return new Promise(function (resolve) {
      if (!document.body) { resolve(); return; }
      var f = null, start = now(), peak = 1, raf = 0, timer = 0, done = false;
      function end() {
        if (done) return; done = true;
        try { if (raf) cancelAnimationFrame(raf); } catch (e) { /* ignore */ }
        raf = 0;
        try { clearTimeout(timer); } catch (e) { /* ignore */ }
        try { if (f && f.parentNode) f.parentNode.removeChild(f); } catch (e) { /* ignore */ }
        resolve();
      }
      function tick() {
        raf = 0;
        if (done) return;
        try {
          var t = now() - start;
          if (t >= DUR.flash) { end(); return; }
          f.style.opacity = (peak * Math.min(seg(t, 0, 50), 1 - seg(t, 50, DUR.flash))).toFixed(3);
          raf = requestAnimationFrame(tick);
        } catch (e) { end(); }
      }
      try {
        peak = reduced() ? 0.5 : 1;
        f = el('div', 'htc-flash');
        f.setAttribute('aria-hidden', 'true');
        try { if (color) f.style.color = String(color); } catch (e) { /* unprintable colour: keep --red */ }
        document.body.appendChild(f);
        timer = setTimeout(end, DUR.flash + 300); // rAF stalls in background tabs
        raf = requestAnimationFrame(tick);
      } catch (e) { end(); }
    });
  };

  window.HTCinema = api;
})();
