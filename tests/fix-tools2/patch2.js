const fs=require('fs'),p=require('path');
const F=n=>p.join(__dirname,'..','..','fx',n);
const rep=(f,a,b)=>{let s=fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n');const n=s.split(a).length-1;if(n!==1)throw new Error(n+' matches in '+f+': '+a.slice(0,70));s=s.replace(a,()=>b);fs.writeFileSync(f,s)};
/* ---------------- cinema.js ---------------- */
let f=F('cinema.js');
// finish(): every cleanup step is independent and the promise always settles
rep(f,`        done = true;
        if (raf) cancelAnimationFrame(raf);
        clearTimeout(timer);
        window.removeEventListener('keydown', onKey, true);
        window.removeEventListener('resize', onResize);
        ov.removeEventListener('click', onClick);
        if (ov.parentNode) ov.parentNode.removeChild(ov);
        if (current === handle) current = null;
        if (prevFocus && prevFocus !== document.body && document.contains(prevFocus) && typeof prevFocus.focus === 'function') {
          try { prevFocus.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
        }
        resolve(reason || 'done');`,
`        done = true;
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
        resolve(reason || 'done');`);
// anything thrown while wiring the sequence up (after build) used to reject the promise and strand the overlay
rep(f,`      var skipBtn = el('button', 'htc-skip', 'Skip');
      skipBtn.type = 'button';
      skipBtn.setAttribute('aria-label', 'Skip sequence');
      ov.appendChild(skipBtn);

      var prevFocus = document.activeElement;
      var start = now(), raf = 0, timer = 0, done = false;
      var total = isReduced ? DUR.reduced : seq.dur;
`,
`      var prevFocus = null, skipBtn = null;
      var start = now(), raf = 0, timer = 0, done = false;
      var total = isReduced ? DUR.reduced : seq.dur;
      try {
        skipBtn = el('button', 'htc-skip', 'Skip');
        skipBtn.type = 'button';
        skipBtn.setAttribute('aria-label', 'Skip sequence');
        ov.appendChild(skipBtn);
        prevFocus = document.activeElement;
      } catch (e) { if (ov.parentNode) ov.parentNode.removeChild(ov); resolve('done'); return; }
`);
rep(f,`      var handle = { finish: finish };
      current = handle;
      ov.addEventListener('click', onClick);
      window.addEventListener('keydown', onKey, true);
      window.addEventListener('resize', onResize);
      try { skipBtn.focus({ preventScroll: true }); } catch (e) { /* ignore */ }

      try {
        if (seq.resize) seq.resize();
        if (isReduced) { showFinal(); ov.style.opacity = 0; }
        else seq.frame(0);
      } catch (e) { finish('done'); return; }
      raf = requestAnimationFrame(tick);
      // rAF stalls in background tabs; make sure the promise still settles.
      timer = setTimeout(function () { finish('done'); }, total + 400);`,
`      var handle = { finish: finish };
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
      } catch (e) { finish('done'); }`);
// tick: a throwing requestAnimationFrame must end the sequence, not leave it to the timer
rep(f,`        } catch (e) { finish('done'); return; }
        raf = requestAnimationFrame(tick);
      }

      var handle`,`          raf = requestAnimationFrame(tick);
        } catch (e) { finish('done'); }
      }

      var handle`);
// flash: never reject, never strand
rep(f,`      var f = el('div', 'htc-flash');
      f.setAttribute('aria-hidden', 'true');
      if (color) f.style.color = String(color); // invalid values are ignored by the browser -> falls back to --red
      document.body.appendChild(f);
      var start = now(), peak = reduced() ? 0.5 : 1, raf = 0, timer = 0, done = false;
      function end() {
        if (done) return; done = true;
        if (raf) cancelAnimationFrame(raf);
        clearTimeout(timer);
        if (f.parentNode) f.parentNode.removeChild(f);
        resolve();
      }
      function tick() {
        var t = now() - start;
        if (t >= DUR.flash) { end(); return; }
        f.style.opacity = (peak * Math.min(seg(t, 0, 50), 1 - seg(t, 50, DUR.flash))).toFixed(3);
        raf = requestAnimationFrame(tick);
      }
      raf = requestAnimationFrame(tick);
      timer = setTimeout(end, DUR.flash + 300);`,
`      var f = null, start = now(), peak = 1, raf = 0, timer = 0, done = false;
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
      } catch (e) { end(); }`);
// shake: never reject
rep(f,`      var body = document.body;
      if (!body || reduced()) { resolve(); return; }`,`      var body = document.body;
      try { if (!body || reduced()) { resolve(); return; } } catch (e) { resolve(); return; }`);
rep(f,`      shakeResolve = resolve;
      shakeTimer = setTimeout(function () {
        body.classList.remove('htc-shake');
        body.style.removeProperty('--htc-shake');
        body.style.removeProperty('--htc-shake-ms');
        shakeResolve = null;
        resolve();
      }, DUR.shake + 30);`,`      shakeResolve = resolve;
      shakeTimer = setTimeout(function () {
        shakeTimer = 0; shakeResolve = null;
        try {
          body.classList.remove('htc-shake');
          body.style.removeProperty('--htc-shake');
          body.style.removeProperty('--htc-shake-ms');
        } catch (e) { /* ignore */ }
        resolve();
      }, DUR.shake + 30);`);
rep(f,`      if (shakeResolve) shakeResolve();
      body.classList.remove('htc-shake');`,`      if (shakeResolve) { var prev = shakeResolve; shakeResolve = null; prev(); }
      body.classList.remove('htc-shake');`);
/* ---------------- defcinema.js ---------------- */
f=F('defcinema.js');
rep(f,`    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, w: w, h: h };`,`    var ctx = cv.getContext('2d');
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0); // null when the browser refuses a 2D context: the card still plays
    return { ctx: ctx, w: w, h: h };`);
rep(f,`          done = true;
          if (raf) cancelAnimationFrame(raf);
          clearTimeout(timer);
          window.removeEventListener('keydown', onKey, true);
          window.removeEventListener('resize', onResize);
          ov.removeEventListener('click', onClick);
          if (ov.parentNode) ov.parentNode.removeChild(ov);
          if (current === handle) current = null;`,`          done = true;
          // Each step stands alone: a failure in one must not leave the overlay up or the promise pending.
          try { if (raf) cancelAnimationFrame(raf); } catch (e) { /* ignore */ }
          raf = 0;
          try { clearTimeout(timer); } catch (e) { /* ignore */ }
          try { window.removeEventListener('keydown', onKey, true); } catch (e) { /* ignore */ }
          try { window.removeEventListener('resize', onResize); } catch (e) { /* ignore */ }
          try { ov.removeEventListener('click', onClick); } catch (e) { /* ignore */ }
          try { if (ov.parentNode) ov.parentNode.removeChild(ov); } catch (e) { /* ignore */ }
          if (current === handle) current = null;`);
rep(f,`          } catch (e) { finish('done'); return; }
          raf = requestAnimationFrame(tick);
        }

        current = handle;
        ov.addEventListener('click', onClick);`,`            raf = requestAnimationFrame(tick);
          } catch (e) { finish('done'); }
        }

        current = handle;
        // The fallback timer goes first: rAF stalls in background tabs, and nothing below may leave
        // the sequence without a way to end.
        timer = setTimeout(function () { finish('done'); }, total + 400);
        ov.addEventListener('click', onClick);`);
rep(f,`        raf = requestAnimationFrame(tick);
        // rAF stalls in background tabs; make sure the promise still settles.
        timer = setTimeout(function () { finish('done'); }, total + 400);
      } catch (err) {
        if (current && current.finish) { try { current.finish('done'); } catch (e) { /* ignore */ } }
        if (ov && ov.parentNode) ov.parentNode.removeChild(ov);
        resolve('done');`,`        raf = requestAnimationFrame(tick);
      } catch (err) {
        if (current && current.finish) { try { current.finish('done'); } catch (e) { /* ignore */ } }
        try { if (ov && ov.parentNode) ov.parentNode.removeChild(ov); } catch (e) { /* ignore */ }
        resolve('done');`);
/* ---------------- music.js ---------------- */
f=F('music.js');
rep(f,`      if (ctx && ctx.state === 'suspended' && !hidden && ctx.resume) {`,`      // 'interrupted' is what iOS Safari reports after a call or a switch to another app
      if (ctx && (ctx.state === 'suspended' || ctx.state === 'interrupted') && !hidden && ctx.resume) {`);
rep(f,`    var rec = { osc: osc, g: g, sting: !!o.sting };
    live.add(rec);
    osc.onended = function () { release(rec); };
    osc.start(t);
    osc.stop(t + a + h + o.tc * 7 + 0.02);      // -60 dB by then: no click`,`    var rec = { osc: osc, g: g, sting: !!o.sting };
    live.add(rec);
    osc.onended = function () { release(rec); };
    try {
      osc.start(t);
      osc.stop(t + a + h + o.tc * 7 + 0.02);    // -60 dB by then: no click
    } catch (e) { release(rec); throw e; }      // a voice that never starts never ends: do not keep it`);
// park: a sting longer than the idle delay ('lose' rings for ~9.5s) must not sit in 'live' on a frozen clock
rep(f,`      try { if (ownCtx && ctx && !bed && ctx.suspend) { var p = ctx.suspend(); if (p && p.catch) p.catch(noop); } } catch (e) {}
    }, 9000);
  }`,`      try {
        if (ownCtx && ctx && !bed) {
          if (live.size) killVoices(true);       // the tail is below -60 dB; on a frozen clock it would never end
          if (ctx.suspend) { var p = ctx.suspend(); if (p && p.catch) p.catch(noop); }
        }
      } catch (e) {}
    }, 9000);
  }`);
// a sting dropped for being late must not leave a bed-less context running for good
rep(f,`              if (ctx !== c || !core || hidden || Date.now() - asked > STING_LATE_MS) return;
              playSting(kind);`,`              if (ctx !== c || !core || hidden) return;
              if (Date.now() - asked > STING_LATE_MS) { parkAfterSting(); return; }   // too late to make sense; let the idle timer park the context again
              playSting(kind);`);
/* ---------------- atmos.js ---------------- */
f=F('atmos.js');
rep(f,`    if (!G) { adoption = 0; threatIdx = -1; threatAmt = 0; for (i = 0; i < NREG; i++) ctl[i] = 0; return; }`,
`    if (!G) { adoption = 0; satN = 0; threatIdx = -1; threatAmt = 0; for (i = 0; i < NREG; i++) ctl[i] = 0; return; }   // start screen: satellites fade out with the rest`);
/* ---------------- treefx.js ---------------- */
f=F('treefx.js');
rep(f,`  var onVisibility = safe(function () {
    if (!document.hidden && tkPending && !open) startDecode();`,`  var onVisibility = safe(function () {
    /* rAF stops in a hidden tab: put the real headline back now instead of leaving it half scrambled */
    if (document.hidden) { if (tkAnim) cancelDecode(true); return; }
    if (tkPending && !open) startDecode();`);
