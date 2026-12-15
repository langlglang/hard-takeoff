/* HTTreeFx — add-on effects for the upgrades tech-tree, detail panel and news ticker.
   Pure DOM observation: it never calls into the game and never throws if an element is missing.
   API: HTTreeFx.init(opts?) / HTTreeFx.destroy() / HTTreeFx.refresh() / HTTreeFx.selectors */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  var SEL = {
    drawer: '#dr',        // overlay; open state is read from its `hidden` attribute
    grid: '#grid',        // stable scroll container whose innerHTML the game replaces
    tree: '.tree',
    wires: '#wires',      // <svg> inside .tree
    node: '.u',           // <button class="u ..." data-u="id">
    disc: '.nd',          // round icon disc inside a node
    detail: '#det',
    ticker: '#tk',
    idAttr: 'data-u',
    ownedClass: 'own',
    canClass: 'can',      // available AND affordable
    selectedClass: 'sel',
    wireOnClass: 'on',    // wire between two owned nodes
    wireReadyClass: 'rdy' // wire from an owned node to an unowned one
  };
  var MAX_PULSES = 40, FLOW_MS = 2200, CHARGE_MS = 1800, BREATHE_MS = 2400;
  var DECODE_MS = 420, DETAIL_MS = 150, TILT_DEG = 8, PARALLAX_PX = 2.5;
  var GLYPHS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&/<>*+=';
  var SVGNS = 'http://www.w3.org/2000/svg';

  var inited = false, running = false, open = false;
  var mqMotion = null, mqHover = null;
  var dr = null, grid = null, det = null, tk = null;
  var drObs = null, treeObs = null, tkObs = null;
  var syncRaf = 0, tiltRaf = 0, tkRaf = 0;
  var lastSel = null;
  var hover = null;      // {id, rx, ry, px, py}
  var lastPtr = null;    // {x, y}
  var tkAnim = null;     // {real, chars, t0, hadLabel, label}
  var tkPending = false;

  function safe(fn) {
    return function () {
      try { return fn.apply(this, arguments); } catch (e) { /* effects must never break the game */ }
    };
  }
  function q(sel, root) { try { return (root || document).querySelector(sel); } catch (e) { return null; } }
  function qa(sel, root) { try { return (root || document).querySelectorAll(sel); } catch (e) { return []; } }
  function now() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  function mm(query) { try { return window.matchMedia ? window.matchMedia(query) : null; } catch (e) { return null; } }
  function reduced() { return !!(mqMotion && mqMotion.matches); }
  function canHover() { return !!(mqHover && mqHover.matches); }
  function watch(mq, fn) {
    if (!mq) return;
    if (mq.addEventListener) mq.addEventListener('change', fn); else if (mq.addListener) mq.addListener(fn);
  }
  function unwatch(mq, fn) {
    if (!mq) return;
    if (mq.removeEventListener) mq.removeEventListener('change', fn); else if (mq.removeListener) mq.removeListener(fn);
  }
  /* phase-locked negative delay so animations do not restart visibly when the game re-renders */
  function phase(dur, offset) { return '-' + Math.round((now() + (offset || 0)) % dur) + 'ms'; }

  /* ================= tree: wires, rings, tilt re-apply, detail slide ================= */

  function scheduleSync() {
    if (!running || !open || syncRaf) return;
    syncRaf = requestAnimationFrame(sync);
  }

  var sync = safe(function () {
    syncRaf = 0;
    if (!running || !open || !grid) return;
    var tree = q(SEL.tree, grid);

    /* ---------- READ phase (no writes above this line) ---------- */
    var nodes = tree ? qa(SEL.node, tree) : [];
    var svg = tree ? (q(SEL.wires, tree) || q('svg', tree)) : null;
    var paths = svg ? qa('path:not(.htfx-w)', svg) : [];
    var selId = null, detKey = null, i, n, d;
    var plan = [];          // per node: {el, disc, can, tiltOk, hasRing}
    var targets = [];       // top-centre of affordable discs, in tree coordinates
    var needGeo = false;
    for (i = 0; i < paths.length; i++) if (paths[i].classList.contains(SEL.wireReadyClass)) { needGeo = true; break; }
    var tRect = (needGeo && tree) ? tree.getBoundingClientRect() : null;
    for (i = 0; i < nodes.length; i++) {
      n = nodes[i]; d = q(SEL.disc, n);
      var isCan = n.classList.contains(SEL.canClass);
      if (n.classList.contains(SEL.selectedClass)) selId = n.getAttribute(SEL.idAttr);
      var tiltOk = n.classList.contains('htfx-t');
      if (d && !tiltOk && !n.hasAttribute('data-htfx-seen')) {
        /* never transform an element that uses filter / mix-blend-mode */
        var cs = getComputedStyle(d);
        var f = cs.filter || 'none', bf = cs.backdropFilter || 'none', mb = cs.mixBlendMode || 'normal';
        tiltOk = f === 'none' && bf === 'none' && mb === 'normal';
      }
      if (isCan && d && tRect) {
        var r = d.getBoundingClientRect();
        targets.push([r.left - tRect.left + r.width / 2, r.top - tRect.top]);
      }
      plan.push({ el: n, disc: d, can: isCan, tiltOk: tiltOk, hasRing: !!(d && q('.htfx-ring', d)) });
    }
    if (det) {
      var h = q('h1,h2,h3,h4', det);
      detKey = selId || (h ? h.textContent : null);
    }
    var onPaths = [], chargePaths = [];
    for (i = 0; i < paths.length; i++) {
      var p = paths[i];
      if (p.classList.contains(SEL.wireOnClass)) onPaths.push(p);
      else if (p.classList.contains(SEL.wireReadyClass) && targets.length) {
        var nums = (p.getAttribute('d') || '').match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi);
        if (nums && nums.length >= 2) {
          var ex = +nums[nums.length - 2], ey = +nums[nums.length - 1];
          for (var k = 0; k < targets.length; k++) {
            if (Math.abs(targets[k][0] - ex) < 12 && Math.abs(targets[k][1] - ey) < 12) { chargePaths.push(p); break; }
          }
        }
      }
    }

    /* ---------- WRITE phase ---------- */
    if (svg) {
      var old = qa('.htfx-w', svg);
      for (i = old.length - 1; i >= 0; i--) svg.removeChild(old[i]);
      var frag = document.createDocumentFragment();
      for (i = 0; i < chargePaths.length; i++) {
        frag.appendChild(overlay(chargePaths[i], 'htfx-w htfx-charge', '4 6', phase(CHARGE_MS)));
      }
      var count = Math.min(onPaths.length, MAX_PULSES);
      var per = count && count * 2 <= MAX_PULSES ? 2 : 1;
      for (i = 0; i < count; i++) {
        frag.appendChild(overlay(onPaths[i], 'htfx-w htfx-pulse', per === 2 ? '5 45' : '5 95', phase(FLOW_MS, i * 370)));
      }
      svg.appendChild(frag);
    }
    var ringDelay = phase(BREATHE_MS);
    for (i = 0; i < plan.length; i++) {
      var it = plan[i];
      it.el.setAttribute('data-htfx-seen', '');
      if (!it.disc) continue;
      if (it.tiltOk) { it.el.classList.add('htfx-t'); it.disc.classList.add('htfx-nd'); }
      if (it.can && !it.hasRing) {
        it.disc.classList.add('htfx-nd');
        var ring = document.createElement('span');
        ring.className = 'htfx-ring';
        ring.setAttribute('aria-hidden', 'true');
        ring.style.animationDelay = ringDelay;
        it.disc.appendChild(ring);
      } else if (!it.can && it.hasRing) {
        var stale = q('.htfx-ring', it.disc);
        if (stale) it.disc.removeChild(stale);
      }
      /* the game replaces nodes on every click: put the tilt back before the next paint */
      if (hover && it.tiltOk && it.el.getAttribute(SEL.idAttr) === hover.id) applyTilt(it.el, hover);
    }
    if (det && detKey !== null) {
      if (lastSel !== null && detKey !== lastSel) slideDetail();
      lastSel = detKey;
    }
    if (treeObs) treeObs.takeRecords(); /* drop the records caused by our own writes */
  });

  function overlay(src, cls, dash, delay) {
    var p = document.createElementNS(SVGNS, 'path');
    p.setAttribute('d', src.getAttribute('d') || '');
    p.setAttribute('pathLength', '100');
    p.setAttribute('class', cls);
    p.setAttribute('aria-hidden', 'true');
    p.style.strokeDasharray = dash;
    p.style.animationDelay = delay;
    return p;
  }

  function slideDetail() {
    if (!det || reduced()) return;
    var kids = det.children, len = Math.min(kids.length, 8);
    for (var i = 0; i < len; i++) {
      var el = kids[i];
      if (!el.animate) return;
      try {
        el.animate(
          [{ opacity: 0, transform: 'translateY(7px)' }, { opacity: 1, transform: 'none' }],
          { duration: DETAIL_MS, delay: Math.min(i * 8, 30), easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'backwards' }
        );
      } catch (e) { return; }
    }
  }

  /* ================= pointer tilt / parallax ================= */

  function applyTilt(el, t) {
    el.classList.add('htfx-hover');
    el.style.setProperty('--htfx-rx', t.rx + 'deg');
    el.style.setProperty('--htfx-ry', t.ry + 'deg');
    el.style.setProperty('--htfx-px', t.px + 'px');
    el.style.setProperty('--htfx-py', t.py + 'px');
  }
  function clearTilt(el) {
    if (!el) return;
    el.classList.remove('htfx-hover');
    el.style.removeProperty('--htfx-rx'); el.style.removeProperty('--htfx-ry');
    el.style.removeProperty('--htfx-px'); el.style.removeProperty('--htfx-py');
  }
  function clearAllTilt() {
    var hs = grid ? qa('.htfx-hover', grid) : [];
    for (var i = 0; i < hs.length; i++) clearTilt(hs[i]);
    hover = null;
  }

  var onPointerMove = safe(function (e) {
    if (!running || !open || (e.pointerType && e.pointerType !== 'mouse') || !canHover()) return;
    lastPtr = { x: e.clientX, y: e.clientY, target: e.target };
    if (!tiltRaf) tiltRaf = requestAnimationFrame(tiltFrame);
  });
  var onPointerLeave = safe(function () {
    lastPtr = null;
    if (tiltRaf) { cancelAnimationFrame(tiltRaf); tiltRaf = 0; }
    clearAllTilt();
  });

  var tiltFrame = safe(function () {
    tiltRaf = 0;
    if (!lastPtr || !grid) return;
    var t = lastPtr.target;
    var el = (t && t.closest) ? t.closest(SEL.node) : null;
    if (el && (!grid.contains(el) || !el.classList.contains('htfx-t'))) el = null;
    /* read */
    var r = el ? el.getBoundingClientRect() : null;
    /* write */
    var prev = grid ? qa('.htfx-hover', grid) : [];
    for (var i = 0; i < prev.length; i++) if (prev[i] !== el) clearTilt(prev[i]);
    if (!el || !r || !r.width || !r.height) { hover = null; return; }
    var dx = Math.max(-1, Math.min(1, (lastPtr.x - (r.left + r.width / 2)) / (r.width / 2)));
    var dy = Math.max(-1, Math.min(1, (lastPtr.y - (r.top + r.height / 2)) / (r.height / 2)));
    hover = {
      id: el.getAttribute(SEL.idAttr),
      rx: +(-dy * TILT_DEG).toFixed(2), ry: +(dx * TILT_DEG).toFixed(2),
      px: +(dx * PARALLAX_PX).toFixed(2), py: +(dy * PARALLAX_PX).toFixed(2)
    };
    applyTilt(el, hover);
  });

  /* ================= news ticker decode ================= */

  var onTickerMut = safe(function () {
    /* our own writes are flushed with takeRecords(), so anything arriving here is the game's */
    cancelDecode(false);
    startDecode();
  });

  function startDecode() {
    if (!running || !tk) return;
    var real = tk.textContent || '';
    if (!real) return;
    if (open || document.hidden) { tkPending = true; return; } /* not visible: play when it is */
    tkPending = false;
    var hadLabel = tk.hasAttribute('aria-label');
    tkAnim = { real: real, chars: Array.from ? Array.from(real) : real.split(''), t0: now(), hadLabel: hadLabel, label: hadLabel ? tk.getAttribute('aria-label') : null };
    tk.setAttribute('aria-label', real); /* assistive tech sees the real headline, not the scramble */
    tk.classList.add('htfx-decoding');
    if (!tkRaf) tkRaf = requestAnimationFrame(decodeFrame);
  }

  /* restore=true writes the real text back (used by destroy / stop); false when the game already overwrote it */
  function cancelDecode(restore) {
    if (tkRaf) { cancelAnimationFrame(tkRaf); tkRaf = 0; }
    var a = tkAnim; tkAnim = null;
    if (!a || !tk) return;
    if (restore) tk.textContent = a.real;
    if (a.hadLabel) tk.setAttribute('aria-label', a.label); else tk.removeAttribute('aria-label');
    tk.classList.remove('htfx-decoding');
    if (tkObs) tkObs.takeRecords();
  }

  var decodeFrame = safe(function (t) {
    tkRaf = 0;
    var a = tkAnim;
    if (!a || !tk) return;
    var p = ((t || now()) - a.t0) / DECODE_MS;
    if (!(p < 1) || !tk.isConnected) { cancelDecode(true); return; }
    var len = a.chars.length, done = Math.floor(p * len), end = Math.min(len, done + 7);
    var out = a.chars.slice(0, done).join('');
    for (var i = done; i < end; i++) {
      var c = a.chars[i];
      out += /\s/.test(c) ? c : GLYPHS.charAt((Math.random() * GLYPHS.length) | 0);
    }
    tk.textContent = out;
    if (tkObs) tkObs.takeRecords();
    tkRaf = requestAnimationFrame(decodeFrame);
  });

  var onVisibility = safe(function () {
    /* rAF stops in a hidden tab: put the real headline back now instead of leaving it half scrambled */
    if (document.hidden) { if (tkAnim) cancelDecode(true); return; }
    if (tkPending && !open) startDecode();
  });

  /* ================= lifecycle ================= */

  var onDrawer = safe(function () {
    var isOpen = !!dr && !dr.hidden;
    if (isOpen === open) return;
    open = isOpen;
    if (open) {
      cancelDecode(true);
      connectTree();
      scheduleSync();
    } else {
      disconnectTree();
      if (tkPending) startDecode();
    }
  });

  function connectTree() {
    if (!grid || !window.MutationObserver) return;
    if (!treeObs) treeObs = new MutationObserver(safe(scheduleSync));
    try {
      treeObs.observe(grid, { childList: true, subtree: true });
      if (det) treeObs.observe(det, { childList: true });
    } catch (e) { /* ignore */ }
    grid.addEventListener('pointermove', onPointerMove, { passive: true });
    grid.addEventListener('pointerleave', onPointerLeave, { passive: true });
  }
  function disconnectTree() {
    if (treeObs) treeObs.disconnect();
    if (syncRaf) { cancelAnimationFrame(syncRaf); syncRaf = 0; }
    if (tiltRaf) { cancelAnimationFrame(tiltRaf); tiltRaf = 0; }
    if (grid) {
      grid.removeEventListener('pointermove', onPointerMove);
      grid.removeEventListener('pointerleave', onPointerLeave);
      clearAllTilt();
    }
    lastPtr = null;
  }

  function start() {
    if (running || reduced()) return;
    dr = q(SEL.drawer); grid = q(SEL.grid); det = q(SEL.detail); tk = q(SEL.ticker);
    running = true; open = false; lastSel = null; tkPending = false;
    if (window.MutationObserver) {
      if (dr) {
        drObs = new MutationObserver(onDrawer);
        drObs.observe(dr, { attributes: true, attributeFilter: ['hidden'] });
      }
      if (tk) {
        tkObs = new MutationObserver(onTickerMut);
        tkObs.observe(tk, { childList: true, characterData: true, subtree: true });
      }
    }
    document.addEventListener('visibilitychange', onVisibility);
    if (dr) onDrawer();
    else if (grid) { open = true; connectTree(); scheduleSync(); } /* no overlay wrapper: treat the tree as always visible */
  }

  function stop() {
    if (!running) return;
    cancelDecode(true);
    running = false;
    if (drObs) { drObs.disconnect(); drObs = null; }
    if (tkObs) { tkObs.disconnect(); tkObs = null; }
    disconnectTree();
    treeObs = null;
    document.removeEventListener('visibilitychange', onVisibility);
    cleanup();
    open = false; tkPending = false; hover = null;
  }

  function cleanup() {
    var i, els;
    els = qa('.htfx-w, .htfx-ring');
    for (i = els.length - 1; i >= 0; i--) if (els[i].parentNode) els[i].parentNode.removeChild(els[i]);
    els = qa('.htfx-t, .htfx-hover');
    for (i = 0; i < els.length; i++) { clearTilt(els[i]); els[i].classList.remove('htfx-t'); }
    els = qa('.htfx-nd');
    for (i = 0; i < els.length; i++) els[i].classList.remove('htfx-nd');
    els = qa('[data-htfx-seen]');
    for (i = 0; i < els.length; i++) els[i].removeAttribute('data-htfx-seen');
  }

  var onMotionChange = safe(function () { if (!inited) return; if (reduced()) stop(); else start(); });

  var api = {
    version: '1.0.0',
    selectors: SEL,
    /* opts.selectors lets the integrator remap any selector/class name without editing this file */
    init: safe(function (opts) {
      if (opts && opts.selectors) for (var k in opts.selectors) if (Object.prototype.hasOwnProperty.call(SEL, k)) SEL[k] = opts.selectors[k];
      if (inited) return api;
      inited = true;
      mqMotion = mm('(prefers-reduced-motion: reduce)');
      mqHover = mm('(hover: hover) and (pointer: fine)');
      watch(mqMotion, onMotionChange);
      start();
      return api;
    }),
    destroy: safe(function () {
      if (!inited) return;
      inited = false;
      unwatch(mqMotion, onMotionChange);
      stop();
      dr = grid = det = tk = null;
    }),
    /* force a re-scan of the tree (not normally needed) */
    refresh: safe(function () { scheduleSync(); }),
    isActive: function () { return running; }
  };
  window.HTTreeFx = api;
})();
