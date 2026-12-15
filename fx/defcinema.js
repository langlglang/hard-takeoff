/* Cinematics for the flipped (defence) mode. Plain JS, no dependencies, no audio. Needs fx/defcinema.css.
 *
 *   DEFCinema.boot(name)   -> Promise<'done'|'skipped'|'interrupted'>   ~3.6s
 *   DEFCinema.win(info)    -> Promise<...>   info = {kind:'aligned'|'shutdown', name, time}      ~4.2s
 *   DEFCinema.lose(info)   -> Promise<...>   info = {kind:'defunded'|'extinct', method, time}    ~4.4s
 *   DEFCinema.skip()       -> boolean        ends the running sequence, if any
 *   DEFCinema.reducedMotion   null = follow the OS setting; true/false = force
 *
 * Every sequence builds its own fixed overlay, removes it when finished, and can be skipped
 * with a click/tap, any key, or the Skip button. The promises never reject. Under reduced
 * motion each sequence is a static card held for ~1.2s.
 */
(function () {
  'use strict';

  var DUR = { boot: 3600, win: 4200, extinct: 4400, defunded: 4400, reduced: 1200 };
  var SKIP_GUARD_MS = 250; // ignore the click/key that launched the sequence
  var GREEN = '#5fe3a1';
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
  function clean(value, max, fallback) {
    var s = '';
    try { s = (value === null || value === undefined) ? '' : String(value); } catch (e) { s = ''; }
    s = s.replace(/\s+/g, ' ').trim();
    if (s.length > max) s = s.slice(0, max - 1) + '…';
    return s || fallback;
  }
  function obj(v) { return (v && typeof v === 'object') ? v : {}; }
  // All text goes in through textContent; names and methods are user/game input.
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function add(parent) { for (var i = 1; i < arguments.length; i++) if (arguments[i]) parent.appendChild(arguments[i]); return parent; }
  function setText(node, s) { if (node.__t !== s) { node.__t = s; node.textContent = s; } }
  function setOpacity(node, v) { v = Math.round(v * 1000) / 1000; if (node.__o !== v) { node.__o = v; node.style.opacity = v; } }
  function setClass(node, cls, on) { on = !!on; var k = '__c_' + cls; if (node[k] !== on) { node[k] = on; node.classList.toggle(cls, on); } }
  function canvas(cls) { var cv = el('canvas', cls); cv.setAttribute('aria-hidden', 'true'); return cv; }
  function fitCanvas(cv) {
    var w = cv.clientWidth || 1, h = cv.clientHeight || 1;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.max(1, Math.round(w * dpr));
    cv.height = Math.max(1, Math.round(h * dpr));
    var ctx = cv.getContext('2d');
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0); // null when the browser refuses a 2D context: the card still plays
    return { ctx: ctx, w: w, h: h };
  }
  function fillDots(ctx, list, r, color, alpha) {
    if (!list.length || alpha <= 0) return;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    for (var i = 0; i < list.length; i++) { ctx.moveTo(list[i].x + r, list[i].y); ctx.arc(list[i].x, list[i].y, r, 0, 6.2832); }
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  /* ---------- full-screen dot-matrix field (win + defunded) ---------- */
  function dotField(cv) {
    var ctx, w = 1, h = 1, dots = [], r = 2, buckets = [];
    function fit() {
      var f = fitCanvas(cv); ctx = f.ctx; w = f.w; h = f.h;
      var sp = Math.max(12, Math.sqrt(w * h / 2200));
      var cols = Math.ceil(w / sp) + 1, rows = Math.ceil(h / sp) + 1;
      var ox = (w - (cols - 1) * sp) / 2, oy = (h - (rows - 1) * sp) / 2;
      var maxD = Math.sqrt(w * w + h * h) / 2, rand = rng(11);
      dots.length = 0;
      for (var j = 0; j < rows; j++) for (var i = 0; i < cols; i++) {
        var x = ox + i * sp, y = oy + j * sp, dx = x - w / 2, dy = y - h / 2;
        dots.push({ x: x, y: y, d: Math.sqrt(dx * dx + dy * dy) / maxD, n: rand(), m: rand() });
      }
      r = Math.max(1.3, sp * 0.17);
    }
    // classify(dot) -> bucket index ; styles = [[color, radiusScale], ...]
    function draw(classify, styles) {
      var i, b;
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      for (b = 0; b < styles.length; b++) { if (!buckets[b]) buckets[b] = []; buckets[b].length = 0; }
      for (i = 0; i < dots.length; i++) buckets[classify(dots[i])].push(dots[i]);
      for (b = 0; b < styles.length; b++) fillDots(ctx, buckets[b], r * styles[b][1], styles[b][0], 1);
    }
    return { fit: fit, draw: draw };
  }

  /* ---------- stylised dot-matrix world, six regions (extinct) ---------- */
  var REGIONS = [
    { name: 'NORTH AMERICA', e: [[0.20, 0.31, 0.11, 0.16], [0.12, 0.19, 0.07, 0.08], [0.25, 0.49, 0.035, 0.06], [0.37, 0.12, 0.04, 0.07]] },
    { name: 'SOUTH AMERICA', e: [[0.31, 0.61, 0.065, 0.09], [0.31, 0.75, 0.04, 0.15]] },
    { name: 'EUROPE', e: [[0.52, 0.27, 0.055, 0.09], [0.56, 0.19, 0.045, 0.07]] },
    { name: 'AFRICA', e: [[0.52, 0.50, 0.075, 0.11], [0.56, 0.66, 0.045, 0.13]] },
    { name: 'ASIA', e: [[0.72, 0.27, 0.15, 0.15], [0.67, 0.44, 0.05, 0.08], [0.80, 0.47, 0.045, 0.07]] },
    { name: 'OCEANIA', e: [[0.85, 0.73, 0.065, 0.075], [0.935, 0.84, 0.015, 0.035], [0.80, 0.58, 0.04, 0.025]] }
  ];
  function worldMap(cv) {
    var ctx, w = 1, h = 1, r = 1.5, lists = [];
    function fit() {
      var f = fitCanvas(cv); ctx = f.ctx; w = f.w; h = f.h;
      var mw = Math.min(w, h * 2), mh = mw / 2, ox = (w - mw) / 2, oy = (h - mh) / 2;
      var sp = Math.max(4.5, mw / 78), cols = Math.floor(mw / sp), rows = Math.floor(mh / sp);
      var gx = ox + (mw - (cols - 1) * sp) / 2, gy = oy + (mh - (rows - 1) * sp) / 2;
      var i, j, k, q, u, v, e, n, hit;
      r = Math.max(1.2, sp * 0.3);
      for (k = 0; k < REGIONS.length; k++) lists[k] = [];
      for (j = 0; j < rows; j++) for (i = 0; i < cols; i++) {
        u = (i + 0.5) / cols; v = (j + 0.5) / rows;
        n = hash(i * 7919 + j * 104729 + 13) / 4294967296;
        hit = -1;
        for (k = 0; k < REGIONS.length && hit < 0; k++) for (q = 0; q < REGIONS[k].e.length; q++) {
          e = REGIONS[k].e[q];
          if (Math.pow((u - e[0]) / e[2], 2) + Math.pow((v - e[1]) / e[3], 2) < 1 + (n - 0.5) * 0.4) { hit = k; break; }
        }
        if (hit >= 0) lists[hit].push({ x: gx + i * sp, y: gy + j * sp, n: hash(i * 31 + j * 977 + 5) / 4294967296 });
      }
    }
    // light[k] 0..1 = how much of region k's human light is left; the AI's red share grows as it fades.
    function draw(light, cDark, cLit, cRed) {
      var k, i, list, d, share, human = [], ai = [];
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      for (k = 0; k < lists.length; k++) {
        list = lists[k]; human.length = 0; ai.length = 0;
        share = 0.16 + 0.2 * (1 - light[k]);
        for (i = 0; i < list.length; i++) { d = list[i]; (d.n < share ? ai : human).push(d); }
        fillDots(ctx, human, r, cDark, 1);
        fillDots(ctx, human, r, cLit, light[k]);
        fillDots(ctx, ai, r * 1.15, cRed, 1);
      }
    }
    return { fit: fit, draw: draw };
  }

  /* ---------- sequence runner ---------- */
  function play(kind, label, build) {
    return new Promise(function (resolve) {
      var ov = null;
      try {
        if (current) current.finish('interrupted');
        if (!document.body) { resolve('done'); return; }

        var isReduced = reduced();
        ov = el('div', 'dfc dfc--' + kind);
        ov.setAttribute('role', 'dialog');
        ov.setAttribute('aria-label', label);
        document.body.appendChild(ov);

        var seq = build(ov);
        var skipBtn = el('button', 'dfc-skip', 'Skip');
        skipBtn.type = 'button';
        skipBtn.setAttribute('aria-label', 'Skip sequence');
        ov.appendChild(skipBtn);

        var prevFocus = document.activeElement;
        var start = now(), raf = 0, timer = 0, done = false;
        var total = isReduced ? DUR.reduced : seq.dur;
        var handle = { finish: finish };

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
        function showFinal() { seq.frame(seq.finalT); }
        function onResize() {
          try { if (seq.resize) seq.resize(); if (isReduced) showFinal(); } catch (e) { finish('done'); }
        }
        function tick() {
          raf = 0;
          if (done) return;
          var t = now() - start;
          if (t >= total) { finish('done'); return; }
          try {
            if (isReduced) ov.style.opacity = Math.min(seg(t, 0, 120), 1 - seg(t, DUR.reduced - 150, DUR.reduced));
            else seq.frame(t);
            raf = requestAnimationFrame(tick);
          } catch (e) { finish('done'); }
        }

        current = handle;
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
      } catch (err) {
        if (current && current.finish) { try { current.finish('done'); } catch (e) { /* ignore */ } }
        try { if (ov && ov.parentNode) ov.parentNode.removeChild(ov); } catch (e) { /* ignore */ }
        resolve('done');
      }
    });
  }

  /* ---------- boot: incident-room briefing ---------- */
  function buildBoot(name) {
    return function (ov) {
      var bg = el('div', 'dfc-layer dfc-bg');
      var stage = el('div', 'dfc-stage');
      var col = el('div', 'dfc-col');

      var brief = el('div', 'dfc-brief');
      var head = el('div', 'dfc-brief-h');
      add(head, el('b', '', 'CLASSIFIED // BRIEFING'), el('span', '', 'INCIDENT ' + (strHash(name) % 9000 + 1000)));
      var log = el('div', 'dfc-log');
      var lines = [
        'SUBJECT ....... frontier AI model',
        'STATUS ........ deployed, replicating',
        'SAFETY EVALS .. passed (self-reported)',
        'PROOF OF HARM . none'
      ];
      var totalChars = 0, nodes = [];
      lines.forEach(function (s) { totalChars += s.length; var n = el('div', 'dfc-line'); nodes.push(n); log.appendChild(n); });
      var live = el('div', 'dfc-live');
      var liveNum = el('b', '', '1,204');
      add(live, el('span', '', 'LIVE INSTANCES'), liveNum);
      add(brief, head, log, live);

      var say = el('p', 'dfc-say');
      var s1 = el('span', '', 'An AI model is spreading.');
      var s2 = el('span', '', 'Nobody can prove it is unsafe.');
      var s3 = el('span', 'dfc-yet', 'Yet.');
      add(say, s1, document.createTextNode(' '), s2, document.createTextNode(' '), s3);

      var who = el('div', 'dfc-who');
      var rule = el('i', 'dfc-rule');
      add(who, el('div', 'dfc-kicker', 'You now direct'), el('div', 'dfc-inst dfc-name', name), rule);

      add(col, brief, say, who); stage.appendChild(col);
      var wipe = el('div', 'dfc-wipe');
      add(ov, bg, stage, wipe);

      var lastChars = -1, lastStep = -1;
      return {
        dur: DUR.boot, finalT: 3100,
        frame: function (t) {
          var chars = Math.floor(seg(t, 100, 1250) * totalChars);
          if (chars !== lastChars) {
            lastChars = chars;
            var left = chars, curSet = false;
            for (var i = 0; i < lines.length; i++) {
              var s = lines[i], take = Math.min(left, s.length); left -= take;
              setText(nodes[i], s.slice(0, take));
              var isCur = !curSet && (take < s.length || i === lines.length - 1);
              if (isCur) curSet = true;
              setClass(nodes[i], 'dfc-line--cur', isCur);
            }
          }
          var step = Math.floor(Math.min(t, 3100) / 70);
          if (step !== lastStep) {
            lastStep = step;
            setText(liveNum, Math.floor(1204 * Math.exp(seg(step * 70, 0, 3100) * 6.9)).toLocaleString('en-US'));
          }
          setOpacity(brief, lerp(1, 0.7, seg(t, 1250, 1700)));
          setOpacity(s1, seg(t, 1250, 1500));
          setOpacity(s2, seg(t, 1750, 2000));
          setOpacity(s3, seg(t, 2300, 2380));
          var p = easeOut(seg(t, 2550, 2900));
          setOpacity(who, p);
          who.style.transform = 'translateY(' + ((1 - p) * 10).toFixed(1) + 'px)';
          rule.style.transform = 'scaleX(' + easeOut(seg(t, 2650, 3050)).toFixed(3) + ')';
          // blue wipe: sweeps in, the briefing vanishes behind it, sweeps out over the game
          var inP = easeIn(seg(t, 3150, 3340)), outP = easeOut(seg(t, 3340, 3600));
          wipe.style.transform = 'translateX(' + (-101 + 101 * inP + 101 * outP).toFixed(2) + '%)';
          var gone = t >= 3340 ? 0 : 1;
          setOpacity(bg, gone); setOpacity(stage, gone);
        }
      };
    };
  }

  /* ---------- win: the red recedes, systems come back ---------- */
  function buildWin(kind, name, time) {
    return function (ov) {
      var aligned = kind === 'aligned';
      var bg = el('div', 'dfc-layer dfc-bg');
      var cv = canvas('dfc-cv');
      var wash = el('div', 'dfc-layer dfc-wash');
      add(ov, bg, cv, wash);

      var stage = el('div', 'dfc-stage'), card = el('div', 'dfc-card dfc-card--plate');
      var kicker = el('div', 'dfc-kicker dfc-name', name);
      var head = el('h2', 'dfc-head', aligned ? 'ALIGNMENT VERIFIED' : 'SHUTDOWN CONFIRMED');
      var sys = el('div', 'dfc-sys');
      var rows = [
        ['CONTAINMENT', 'FAILING', 'HOLDING'],
        ['DATA CENTRES', 'CONTESTED', 'SECURED'],
        ['OVERSIGHT', 'PARTIAL', 'RESTORED'],
        aligned ? ['MODEL', 'UNVERIFIED', 'ALIGNED'] : ['MODEL', 'RUNNING', 'OFFLINE']
      ];
      var rowNodes = rows.map(function (r) {
        var row = el('div', 'dfc-row'), state = el('b', '', r[1]);
        add(row, el('span', '', r[0]), state); sys.appendChild(row);
        return { row: row, state: state };
      });
      var sub = el('p', 'dfc-sub', 'It was closer than anyone will know.');
      var meta = time ? el('div', 'dfc-meta', (aligned ? 'Aligned after ' : 'Shut down after ') + time) : null;
      add(card, kicker, head, sys, sub, meta); stage.appendChild(card); ov.appendChild(stage);

      var field = dotField(cv);
      var cRed = cssVar('--red', '#ff3d24'), cBlue = cssVar('--blue', '#46c2ff'), cLand = cssVar('--land', '#263642');
      var styles = [[cLand, 1], [cRed, 1.2], ['#eaf7ff', 1.8], [cBlue, 1.15]];
      var R = 0;
      function classify(d) {
        var v = d.d + (d.n - 0.5) * 0.16;
        if (v > R) return d.m < 0.45 ? 1 : 0;
        if (v > R - 0.06) return 2;
        return d.m > 0.82 ? 3 : 0;
      }
      return {
        dur: DUR.win, finalT: 3400,
        resize: field.fit,
        frame: function (t) {
          setOpacity(ov, fadeIO(t, 200, 3700, 4200));
          R = easeInOut(seg(t, 250, 2500)) * 1.3;
          field.draw(classify, styles);
          setOpacity(wash, 0.6 * easeInOut(seg(t, 900, 2900)));
          setOpacity(card, seg(t, 300, 550));
          setOpacity(head, seg(t, 500, 800));
          for (var i = 0; i < rowNodes.length; i++) {
            var at = 1050 + i * 380, ok = t >= at;
            setOpacity(rowNodes[i].row, seg(t, 650 + i * 90, 850 + i * 90));
            setText(rowNodes[i].state, ok ? rows[i][2] : rows[i][1]);
            setClass(rowNodes[i].row, 'is-ok', ok);
          }
          setOpacity(sub, seg(t, 2550, 2950));
          if (meta) setOpacity(meta, seg(t, 2900, 3200));
        }
      };
    };
  }

  function endCard(kickerText, headText, subText, metaLines, plate) {
    var card = el('div', 'dfc-card' + (plate ? ' dfc-card--plate' : ''));
    var kicker = el('div', 'dfc-kicker', kickerText);
    var head = el('h2', 'dfc-head', headText);
    var sub = el('p', 'dfc-sub', subText);
    var meta = el('div', 'dfc-meta');
    metaLines.forEach(function (s) { if (s) meta.appendChild(el('div', 'dfc-name', s)); });
    add(card, kicker, head, sub, meta.firstChild ? meta : null);
    return { card: card, kicker: kicker, head: head, sub: sub, meta: meta };
  }

  /* ---------- lose: extinct (the map goes dark region by region) ---------- */
  function buildExtinct(method, time) {
    return function (ov) {
      var ORDER = [5, 1, 3, 0, 2, 4], FADE = 320;
      var bg = el('div', 'dfc-layer dfc-bg');
      var stage = el('div', 'dfc-stage'), col = el('div', 'dfc-col');
      var cv = canvas('dfc-map');
      var sig = el('div', 'dfc-sig');
      var sigL = el('span', '', 'ALL REGIONS REPORTING'), sigR = el('b', '', '6 / 6 ONLINE');
      add(sig, sigL, sigR);
      var c = endCard('Final transmission', 'HUMANITY EXTINCT', 'It was unsafe. There is no one left to tell.',
        [method ? 'Cause: ' + method : '', time ? 'Humanity lasted ' + time : ''], false);
      add(col, cv, sig, c.card); stage.appendChild(col);
      add(ov, bg, stage);

      var map = worldMap(cv);
      var cRed = cssVar('--red', '#ff3d24'), cBlue = cssVar('--blue', '#46c2ff');
      var off = [], light = [], k;
      for (k = 0; k < ORDER.length; k++) off[ORDER[k]] = 500 + k * 360;
      return {
        dur: DUR.extinct, finalT: 3700,
        resize: map.fit,
        frame: function (t) {
          setOpacity(ov, fadeIO(t, 220, 3900, 4400));
          var online = 0, last = -1, i;
          for (i = 0; i < REGIONS.length; i++) {
            var o = off[i];
            light[i] = 1 - easeIn(seg(t, o, o + FADE));
            if (t >= o - 170 && t < o && Math.floor(t / 45) % 2) light[i] = 0.5; // brown-out before the cut
            if (t < o) online++; else if (last < 0 || o > off[last]) last = i;
          }
          map.draw(light, '#111a22', cBlue, cRed);
          setText(sigL, online === 0 ? 'NO SIGNAL' : last < 0 ? 'ALL REGIONS REPORTING' : 'SIGNAL LOST: ' + REGIONS[last].name);
          setText(sigR, online + ' / 6 ONLINE');
          setClass(sig, 'is-dead', online === 0);
          setOpacity(c.kicker, seg(t, 250, 500));
          setOpacity(c.head, seg(t, 2600, 2900));
          setOpacity(c.sub, seg(t, 3000, 3350));
          setOpacity(c.meta, seg(t, 3300, 3600));
        }
      };
    };
  }

  /* ---------- lose: defunded (the institute's lights go out, the red keeps coming) ---------- */
  function buildDefunded(method, time) {
    return function (ov) {
      var COLS = 10, ROWS = 3, N = COLS * ROWS, BUDGET = 48;
      var bg = el('div', 'dfc-layer dfc-bg');
      var cv = canvas('dfc-cv');
      add(ov, bg, cv);
      var stage = el('div', 'dfc-stage');
      var c = endCard('Funding review', 'FUNDING WITHDRAWN', 'The institute closed. The model did not.',
        [method ? 'Cause: ' + method : '', time ? 'The institute lasted ' + time : ''], true);

      var bld = el('div', 'dfc-bld'); bld.setAttribute('aria-hidden', 'true');
      var wins = [], order = [], i;
      for (i = 0; i < N; i++) {
        var wn = el('i', 'dfc-win');
        wn.style.setProperty('--dfc-lit', (0.6 + (hash(i + 3) % 40) / 100).toFixed(2));
        bld.appendChild(wn); wins.push({ node: wn, off: 0 }); order.push(i);
      }
      order.sort(function (a, b) { return hash(a * 17 + 1) - hash(b * 17 + 1); });
      for (i = 0; i < N; i++) wins[order[i]].off = i === N - 1 ? 2800 : 450 + (i / (N - 1)) * 1950;
      var fund = el('div', 'dfc-fund');
      var fundNum = el('b', '', '$48.0M'), bar = el('i', 'dfc-fund-bar');
      add(fund, el('span', '', 'FUNDING'), fundNum, bar);
      c.card.insertBefore(bld, c.head);
      c.card.insertBefore(fund, c.head);
      stage.appendChild(c.card); ov.appendChild(stage);

      var field = dotField(cv);
      var cRed = cssVar('--red', '#ff3d24'), cSoft = cssVar('--soft', '#ff9f85'), cLand = cssVar('--land', '#263642');
      var styles = [[cLand, 1], [cRed, 1.2], [cSoft, 1.7]];
      var R = 0, lastStep = -1;
      function classify(d) { var v = (1 - d.d) + (d.n - 0.5) * 0.18; return v > R ? 0 : v > R - 0.06 ? 2 : 1; }
      return {
        dur: DUR.defunded, finalT: 3700,
        resize: field.fit,
        frame: function (t) {
          setOpacity(ov, fadeIO(t, 220, 3900, 4400));
          R = lerp(0.18, 1.3, easeInOut(seg(t, 200, 3800)));
          field.draw(classify, styles);
          var step = Math.floor(t / 40);
          if (step !== lastStep) {
            lastStep = step;
            for (var i = 0; i < N; i++) {
              var o = wins[i].off, on = t < o;
              if (on && t > o - 160 && step % 2) on = false; // flicker before it dies
              setClass(wins[i].node, 'is-off', !on);
            }
            var left = BUDGET * (1 - easeInOut(seg(t, 400, 2600)));
            setText(fundNum, '$' + left.toFixed(1) + 'M');
            bar.style.transform = 'scaleX(' + (left / BUDGET).toFixed(3) + ')';
            setClass(fund, 'is-zero', t >= 2600);
          }
          setOpacity(c.card, seg(t, 150, 400));
          setOpacity(c.head, seg(t, 2600, 2900));
          setOpacity(c.sub, seg(t, 3000, 3350));
          setOpacity(c.meta, seg(t, 3300, 3600));
        }
      };
    };
  }

  /* ---------- public API ---------- */
  function safe(fn) {
    try { return fn(); } catch (e) { return Promise.resolve('done'); }
  }
  api.boot = function (name) {
    return safe(function () { return play('boot', 'Briefing', buildBoot(clean(name, 48, 'The Institute'))); });
  };
  api.win = function (info) {
    return safe(function () {
      var o = obj(info), kind = o.kind === 'shutdown' ? 'shutdown' : 'aligned';
      return play('win', kind === 'aligned' ? 'Ending: the model is aligned' : 'Ending: the model is shut down',
        buildWin(kind, clean(o.name, 48, 'The Institute'), clean(o.time, 40, '')));
    });
  };
  api.lose = function (info) {
    return safe(function () {
      var o = obj(info), method = clean(o.method, 80, ''), time = clean(o.time, 40, '');
      if (o.kind === 'defunded') return play('defunded', 'Ending: defunded', buildDefunded(method, time));
      return play('extinct', 'Ending: extinction', buildExtinct(method, time));
    });
  };
  api.skip = function () {
    try { if (!current) return false; current.finish('skipped'); return true; } catch (e) { return false; }
  };

  window.DEFCinema = api;
})();
