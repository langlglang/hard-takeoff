module.exports = [
[`  let dtab = 'detect', dpick = null, infoSel = -2, infoRefs = null, lastM = null, saved = null;`,
 `  let dtab = 'detect', dpick = null, infoSel = -2, infoRefs = null, lastM = null, saved = null;
  let sure = '', actT = 0, backEl = null;   // sure: the costly action waiting for a second tap; actT: time of the last regional action; backEl: where focus returns when a sheet closes`],
[`b.onclick = () => { if (H.G && !H.G.over && on) H.G.def.lab === false ? world() : fireSheet(); };`,
 `b.onclick = () => { if (H.G && !H.G.over && on && !H.modalOpen) H.G.def.lab === false ? world() : fireSheet(); };`],
[`      if (t) { dtab = t.dataset.t; dpick = null; tree(true); H.SFX.tick(); }
      else if (u) { dpick = u.dataset.u; tree(false); H.SFX.tick(); }
      else if (j) { dpick = j.dataset.jump; dtab = sim.MI[dpick].tree; tree(true); H.SFX.tick(); }
      else if (e.target.id === 'buyB') buyPick(); }, true);`,
 `      if (t) { dtab = t.dataset.t; dpick = null; sure = ''; tree(true); H.SFX.tick(); }
      else if (u) { dpick = u.dataset.u; sure = ''; tree(false); H.SFX.tick(); focusNode(); }
      else if (j && sim.MI[j.dataset.jump]) { dpick = j.dataset.jump; dtab = sim.MI[dpick].tree; sure = ''; tree(true); H.SFX.tick(); focusNode(); }
      else if (e.target.id === 'buyB') buyPick(); }, true);
    // sheets: Escape closes the ones that have a way back, and Tab stays inside the open sheet
    document.addEventListener('keydown', e => { if (!on || !H.modalOpen) return;
      if (e.key === 'Escape') { const x = $('#modc #rX,#modc #wX,#modc #fX'); if (x) { e.preventDefault(); x.click(); } }
      else if (e.key === 'Tab') { const f = [...$$('#modc button:not([disabled]),#modc a[href],#modc input')].filter(el => el.offsetParent !== null || el === document.activeElement); if (!f.length) return;
        const a = document.activeElement, i = f.indexOf(a);
        if (i < 0 || (e.shiftKey && i === 0) || (!e.shiftKey && i === f.length - 1)) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); } } }, true);`],
[`  function skin(v) { document.body.classList.toggle('def', !!v); }`,
 `  function skin(v) { document.body.classList.toggle('def', !!v); }
  function focusNode() { const n = $('#grid [data-u="' + dpick + '"]'); if (n) try { n.focus({ preventScroll: true }); } catch (e) {} }
  /* Opening and closing sheets. Remember what had focus, give it back afterwards, and never leave a stale click handler behind. */
  function sheet(html, sel) { if (!H.modalOpen) { hold(); const a = document.activeElement; backEl = a && a !== document.body ? a : null; } H.modal(html, sel); }
  function shut(resume) { H.closeModal(); $('#modc').onclick = null; if (resume) release();
    const b = backEl; backEl = null; try { (b && document.contains(b) && b.offsetParent !== null ? b : $('#upBtn')).focus({ preventScroll: true }); } catch (e) {} }`],
[`    infoSel = -2; H.sel = -1; info(-1); lastM = null; dtab = 'detect'; dpick = null;
  }`, `    infoSel = -2; H.sel = -1; info(-1); lastM = null; dtab = 'detect'; dpick = null; sure = ''; backEl = null;
  }`],
[`    on = false; skin(false); H.mode(null); H.clearB();`, `    on = false; skin(false); H.mode(null); H.clearB(); H.sel = -1; infoSel = -2; infoRefs = null; sure = ''; backEl = null;
    $('#mName').textContent = 'Untrained model'; ['#dM', '#dX'].forEach(s => { const m = $(s); m && m.classList.remove('danger'); }); $('#upBtn').classList.remove('has');`],
[`    H.news(g.name + ' is released to the public. Your institute opens the same week.'); H.closeModal(); H.setSpeed(1); requestAnimationFrame(H.center); hud();
    let mu = false; try { mu = localStorage.getItem('ht-mute') === '1'; } catch (e) {} fx('HTMusic', 'setMuted', mu); fx('HTMusic', 'start');
    if (!fx('DEFCinema', 'boot', g.name)) { /* cinematics are optional */ }
  }
  function resume() { const g = H.G; if (!g || !g.def || !sim) return false; sim.attach(g); enter(); H.clearB(); $('#tk').textContent = g.news[0] ? g.news[0].t : ''; $('#tkd').textContent = H.fmtD(g.day); hud(); if (g.over) showEnd(g.over, true); return true; }`,
 `    H.news(g.name + ' is released to the public. Your institute opens the same week.'); H.closeModal(); $('#modc').onclick = null; H.setSpeed(1); requestAnimationFrame(H.center); hud();
    // mute comes from the sound module's own state, so it holds even where storage is blocked
    let mu = false; try { mu = H.SFX && H.SFX.isMuted ? !!H.SFX.isMuted() : localStorage.getItem('ht-mute') === '1'; } catch (e) {} fx('HTMusic', 'setMuted', mu); fx('HTMusic', 'start');
    // the briefing is optional. While it plays the clock waits, so no days pass behind it.
    const p = fx('DEFCinema', 'boot', 'The AI Safety Institute');
    if (p && typeof p.then === 'function') { H.setSpeed(0); let done = false;
      const go = () => { if (done) return; done = true; if (on && H.G === g && !g.over && !H.modalOpen && H.speed === 0) H.setSpeed(1); };
      p.then(go, go); setTimeout(go, 6000); }
  }
  /* Pick up a saved game. Returns false (and leaves the page on the start screen) if the save cannot be played. */
  function resume() { const g = H.G; if (!g || typeof g !== 'object' || !g.def || !sim) return false;
    try { if (sim.attach(g) === false) { H.G = null; return false; }
      enter(); H.clearB(); $('#tk').textContent = g.news[0] && g.news[0].t ? g.news[0].t : ''; $('#tkd').textContent = H.fmtD(g.day); hud();
      if (g.over) showEnd(g.over, true); else { const e = sim.pending(); if (e) showEvent(e, true); }
      return true; }
    catch (e) { try { exit(); } catch (e2) {} H.G = null; return false; } }`],
[`    if (D.lab === false) { fb.hidden = false;`, `    if (D.lab === false) { fb.hidden = !!g.over;`],
// region sheet
[`  function regionSheet(i, note) { const g = H.G; if (!g || g.over) return; if (!H.modalOpen) hold();
    const R = H.REG[i], e = sim.est(i), c = sim.comp(i), acts = sim.actions(i);
    H.modal(`, `  function regionSheet(i, note, keep) { const g = H.G; if (!g || g.over) return;
    const R = H.REG[i], e = sim.est(i), c = sim.comp(i), acts = sim.actions(i), D = g.def, st = keep ? $('#modc').scrollTop : 0;
    const big = a => !a.lift && a.ok && a.mc >= 5 && a.mc >= D.M / 2, key = a => 'act:' + i + ':' + a.id;
    sheet(`],
[`      '<div class="ch">' + acts.map(a => '<button data-a="' + a.id + '"' + (a.ok ? '' : ' disabled') + (a.force ? ' class="force"' : '') + '><b>' + a.name + (a.force ? ' without proof' : '') + '</b><span>' + (a.why ? a.why + '. ' : '') + a.desc + '</span><span class="cst">' + (a.lift ? 'Free.' : actLine(a)) + '</span></button>').join('') + '</div>' +
      '<div class="row"><button class="primary" id="rX">Back to the map</button></div>', '#rX');
    $('#modc').onclick = ev => { if (ev.target.id === 'rX') { H.closeModal(); return release(); }
      const b = ev.target.closest('[data-a]'); if (!b || b.disabled) return; const r = sim.act(i, b.dataset.a); if (!r) return;
      b.dataset.a === 'audit' ? H.SFX.derail() : H.SFX.buy(); H.news(r.msg, 'b'); if (b.dataset.a !== 'audit') H.shock(i, true);
      if (H.G.over) return; hud(); regionSheet(i, r.msg); };
  }`,
 `      '<div class="ch">' + acts.map(a => { const ask = sure === key(a) && big(a);
        return '<button data-a="' + a.id + '"' + (a.ok ? '' : ' disabled') + (a.force || ask ? ' class="force"' : '') + '><b>' + (ask ? 'Tap again to confirm' : a.name + (a.force ? ' without proof' : '')) + '</b><span>' + (a.why ? a.why + '. ' : '') +
          (a.fatal ? 'It costs ' + a.mc + ' mandate and you have ' + Math.floor(D.M) + '. ' : ask ? 'This takes ' + a.mc + ' of your ' + Math.floor(D.M) + ' mandate. At zero the institute is closed. ' : '') + a.desc + '</span><span class="cst">' + (a.lift ? 'Free.' : actLine(a)) + '</span></button>'; }).join('') + '</div>' +
      '<div class="row"><button class="primary" id="rX">Back to the map</button></div>', '#rX');
    if (keep) { $('#modc').scrollTop = st; const f = $('#modc [data-a="' + keep + '"]:not([disabled])'); if (f) try { f.focus({ preventScroll: true }); } catch (e2) {} }
    $('#modc').onclick = ev => { if (ev.target.id === 'rX') { sure = ''; return shut(true); }
      const b = ev.target.closest('[data-a]'); if (!b || b.disabled) return;
      // a second tap landing on the same spot must not undo the first (restrict, then lift)
      const now = Date.now(); if (now - actT < 450) return; actT = now;
      const id = b.dataset.a, a = sim.action(i, id); if (!a || !a.ok) return;
      if (big(a) && sure !== key(a)) { sure = key(a); return regionSheet(i, '', id); }
      sure = ''; const r = sim.act(i, id); if (!r) return;
      id === 'audit' ? H.SFX.derail() : H.SFX.buy(); H.news(r.msg, 'b'); if (id !== 'audit') H.shock(i, true);
      if (H.G.over) return; hud(); regionSheet(i, r.msg, id); };
  }`],
// tree
[`'"><span class="nd"><svg viewBox="0 0 24 24"><path d="' + icon(m) + '"/></svg></span><span class="cost num">' + (q.own ? '✓' : m.cost) + '</span><b>' + H.esc(m.name) + '</b><span class="chip ' + STC[m.status] + '">' + STL[m.status] + '</span></button>'; }).join('') + '</div>').join('') + '</div>';`,
 `'"><span class="nd"><svg viewBox="0 0 24 24"><path d="' + icon(m) + '"/></svg></span><span class="cost num">' + (q.own ? '✓' : m.cost) + '</span><b>' + H.esc(m.name) + '</b>' +
        (!q.own && q.req.length ? '<span class="chip dneed">Needs ' + q.req.length + ' more</span>' : '<span class="chip ' + STC[m.status] + '">' + STL[m.status] + '</span>') + '</button>'; }).join('') + '</div>').join('') + '</div>';`],
[`    const m = sim.MI[dpick], q = sim.quote(dpick);
    $('#det').innerHTML = '<h3>' + H.esc(m.name) + '</h3><p>' + H.esc(m.desc) + '</p><div class="fx">' + fxTags(m, q) + '</div><div class="irl"><span><span class="chip ' + STC[m.status] + '">' + STL[m.status] + '</span></span><p>' + H.esc(m.fact) + '</p>' +
      (H.okUrl(m.url) ? '<a class="src" href="' + H.esc(m.url) + '" target="_blank" rel="noopener">Read the source: ' + H.esc(m.source) + '</a>' : '<small>Source: ' + H.esc(m.source) + '</small>') + '</div>' +
      (q.own ? '<p class="mute">In force.</p>' : q.req.length ? '<p class="mute">First fund:</p><p>' + q.req.map(r => '<button class="jump" data-jump="' + r + '">' + H.esc(sim.MI[r].name) + (sim.MI[r].tree !== m.tree ? ' (' + sim.TREE_N[sim.MI[r].tree] + ')' : '') + '</button>').join('') + '</p>'
        : (q.force ? '<p class="dnote">You have ' + Math.round(g.S) + '% evidence. This needs ' + q.need + '%. You can force it through, but it will cost ' + q.mc + ' mandate.</p>' : '') +
          '<button class="primary buy" id="buyB"' + (q.afford ? '' : ' disabled') + '>' + (q.force ? 'Force through for ' : 'Fund for ') + m.cost + ' budget</button>');
    wires();
  }`,
 `    const m = sim.MI[dpick], q = sim.quote(dpick), M = Math.floor(g.def.M), ask = bigBuy(q) && sure === 'buy:' + m.id;
    // the button sits above the real-world note, so it is on screen without scrolling on a phone
    $('#det').innerHTML = '<h3>' + H.esc(m.name) + '</h3><p>' + H.esc(m.desc) + '</p><div class="fx">' + fxTags(m, q) + '</div>' +
      (q.own ? '<p class="mute">In force.</p>' : q.req.length ? '<p class="mute">First fund:</p><p>' + q.req.map(r => '<button class="jump" data-jump="' + r + '">' + H.esc(sim.MI[r].name) + (sim.MI[r].tree !== m.tree ? ' (' + sim.TREE_N[sim.MI[r].tree] + ')' : '') + '</button>').join('') + '</p>'
        : (q.fatal ? '<p class="dnote">This would cost ' + q.mc + ' mandate. You have ' + M + '. It would close the institute' + (q.force ? ', so it cannot be forced. Find more evidence first.' : '.') + '</p>'
            : ask ? '<p class="dnote">This takes ' + q.mc + ' of your ' + M + ' mandate. At zero the institute is closed. Tap again to confirm.</p>'
            : q.force ? '<p class="dnote">You have ' + Math.round(g.S) + '% evidence. This needs ' + q.need + '%. You can force it through, but it will cost ' + q.mc + ' mandate.</p>' : '') +
          '<button class="primary buy" id="buyB"' + (q.afford && !q.fatal ? '' : ' disabled') + '>' + (ask ? 'Confirm: ' + q.mc + ' mandate, ' + m.cost + ' budget' : (q.force ? 'Force through for ' : 'Fund for ') + m.cost + ' budget') + '</button>') +
      '<div class="irl"><span><span class="chip ' + STC[m.status] + '">' + STL[m.status] + '</span></span><p>' + H.esc(m.fact) + '</p>' +
      (H.okUrl(m.url) ? '<a class="src" href="' + H.esc(m.url) + '" target="_blank" rel="noopener">Read the source: ' + H.esc(m.source) + '</a>' : '<small>Source: ' + H.esc(m.source) + '</small>') + '</div>';
    wires();
  }
  const bigBuy = q => q.ok && q.mc >= 5 && q.mc >= H.G.def.M / 2;`],
// wires: leave the parent's row below its labels, then curve in the gap between rows
[`    const pos = id => { const e = tr.querySelector('[data-u="' + id + '"] .nd'); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left - o.left + r.width / 2, r.top - o.top, r.bottom - o.top]; };
    $('#wires').innerHTML = sim.MEAS.filter(m => m.tree === dtab).flatMap(m => m.requires.filter(q => sim.MI[q].tree === dtab && L.dp[q] === L.dp[m.id] - 1).map(q => { const a = pos(q), b = pos(m.id); if (!a || !b) return ''; const mid = (a[2] + b[1]) / 2;
      return '<path d="M' + a[0] + ' ' + a[2] + 'C' + a[0] + ' ' + mid + ' ' + b[0] + ' ' + mid + ' ' + b[0] + ' ' + b[1] + '" class="' + (own[m.id] ? 'on' : own[q] ? 'rdy' : '') + '"/>'; })).join(''); }`,
 `    const pos = id => { const u = tr.querySelector('[data-u="' + id + '"]'), e = u && u.querySelector('.nd'); if (!e) return null; const r = e.getBoundingClientRect();
      return [r.left - o.left + r.width / 2, r.top - o.top, r.bottom - o.top, u.parentNode.getBoundingClientRect().bottom - o.top]; };
    $('#wires').innerHTML = sim.MEAS.filter(m => m.tree === dtab).flatMap(m => m.requires.filter(q => sim.MI[q].tree === dtab && L.dp[q] === L.dp[m.id] - 1).map(q => { const a = pos(q), b = pos(m.id); if (!a || !b) return '';
      const y0 = Math.min(Math.max(a[3], a[2]), b[1]), mid = (y0 + b[1]) / 2;
      return '<path d="M' + a[0] + ' ' + a[2] + 'V' + y0 + 'C' + a[0] + ' ' + mid + ' ' + b[0] + ' ' + mid + ' ' + b[0] + ' ' + b[1] + '" class="' + (own[m.id] ? 'on' : own[q] ? 'rdy' : '') + '"/>'; })).join(''); }`],
[`  function buyPick() { const id = dpick, m = sim.MI[id]; if (!sim.buy(id)) return; H.SFX.buy();`,
 `  function buyPick() { const id = dpick, m = sim.MI[id], q = sim.quote(id); if (!q.ok) return;
    if (bigBuy(q) && sure !== 'buy:' + id) { sure = 'buy:' + id; tree(false); const b = $('#buyB'); if (b) try { b.focus({ preventScroll: true }); } catch (e) {} return; }
    sure = ''; if (!sim.buy(id)) return; H.SFX.buy();`],
[`    if (H.G.over) return; hud(); tree(false); H.kick($('#grid [data-u="' + id + '"]'), 'boom'); H.kick($('#drCp'), 'pop'); }`,
 `    if (H.G.over) return; hud(); tree(false); H.kick($('#grid [data-u="' + id + '"]'), 'boom'); H.kick($('#drCp'), 'pop'); focusNode(); }`],
// decisions
[`  function efx(c) { const f = c.fx || {}, t = []; if (c.cost) t.push('<i class="bad">Budget −' + c.cost + '</i>');
    for (const k in EFL) if (f[k]) t.push('<i class="' + (f[k] * GOODUP[k] > 0 ? 'good' : 'bad') + '">' + EFL[k] + ' ' + (f[k] > 0 ? '+' : '−') + Math.abs(f[k]) + '</i>'); return t.join(''); }
  function showEvent(e) { const g = H.G; fx('HTMusic', 'sting', 'event'); hold();
    H.modal(`,
 `  /* the tags show what a choice will really do now, not the raw numbers in the data */
  function efx(c) { const f = sim.choiceFx(c), t = []; if (c.cost) t.push('<i class="bad">Budget −' + c.cost + '</i>');
    for (const k in EFL) if (f[k]) { const n = Math.round(Math.abs(f[k])); t.push('<i class="' + (f[k] * GOODUP[k] > 0 ? 'good' : 'bad') + '">' + EFL[k] + ' ' + (f[k] > 0 ? '+' : '−') + (n ? n : 'under 1') + '</i>'); } return t.join(''); }
  function showEvent(e, quiet) { const g = H.G; if (!quiet) fx('HTMusic', 'sting', 'event');
    sheet(`],
[`    H.SFX.event();
    $('#modc').onclick = ev => { const b = ev.target.closest('[data-c]'); if (!b || b.disabled) return; if (!sim.choose(e, +b.dataset.c)) return; H.SFX.choose(); H.closeModal(); if (H.G.over) return; release(); hud(); };`,
 `    if (!quiet) H.SFX.event();
    $('#modc').onclick = ev => { const b = ev.target.closest('[data-c]'); if (!b || b.disabled) return; if (!sim.choose(e, +b.dataset.c)) return; $('#modc').onclick = null; H.SFX.choose(); if (H.G.over) { H.closeModal(); return; } shut(true); hud(); };`],
// off-switch
[`  function fireSheet(note) { const g = H.G, f = sim.fireInfo(), D = g.def; if (!H.modalOpen) hold();`, `  function fireSheet(note) { const g = H.G, f = sim.fireInfo(), D = g.def;`],
[`    H.modal('<p class="mute">' + H.fmtD(g.day) + ' · Off-switch</p>`, `    sheet('<p class="mute">' + H.fmtD(g.day) + ' · Off-switch</p>`],
[`    $('#modc').onclick = ev => { if (ev.target.id === 'fX') { H.closeModal(); return release(); }
      if (ev.target.id !== 'fGo') return; const r = sim.fire(); if (!r) return; fx('HTCinema', 'shake', 1); flash('dwin'); H.SFX.lose('lose');
      if (H.G.over) return; H.closeModal(); release(); hud(); H.toast(r.msg, 'b'); };`,
 `    $('#modc').onclick = ev => { if (ev.target.id === 'fX') return shut(true);
      if (ev.target.id !== 'fGo') return; const r = sim.fire(); if (!r) return; $('#modc').onclick = null; fx('HTCinema', 'shake', 1); if (r.ok) flash('dwin'); H.SFX.lose('lose');
      if (H.G.over) return; shut(true); hud(); H.toast(r.msg, 'b'); };`],
// world report
[`  function known() { const g = H.G; return g.def.log.filter(l => l.s).map(l => H.UI[l.id]); }
  function world() { const g = H.G; if (!g || g.over) return; if (!H.modalOpen) hold(); const D = g.def, kn = known(), e = sim.estWorld();
    H.modal(`,
 `  function known() { const g = H.G; return g.def.log.filter(l => l.s).map(l => { const u = H.UI[l.id], x = sim.MISSED[l.id]; return x ? Object.assign({}, u, { n: x[0] }) : u; }); }
  function world() { const g = H.G; if (!g || g.over) return; const D = g.def, kn = known(), e = sim.estWorld();
    sheet(`],
[`(kn.length ? kn.length + ' abilities seen so far.`, `(kn.length ? kn.length + (kn.length === 1 ? ' ability' : ' abilities') + ' seen so far.`],
[`the higher it is, the less hubs comply and the slower the off-switch gets built.</p>'`, `the higher it is, the less the hubs comply, the faster the AI grows and the slower the off-switch gets built.</p>'`],
[`'<a class="src" href="' + H.esc(u.url) + '" target="_blank" rel="noopener">' + u.n + '</a>' : '<span>' + u.n + '</span>')`, `'<a class="src" href="' + H.esc(u.url) + '" target="_blank" rel="noopener">' + H.esc(u.n) + '</a>' : '<span>' + H.esc(u.n) + '</span>')`],
[`    $('#modc').onclick = ev => { if (ev.target.id === 'wX') { H.closeModal(); return release(); } const r = ev.target.closest('[data-r]'); if (r) { H.sel = +r.dataset.r; regionSheet(+r.dataset.r); } };`,
 `    $('#modc').onclick = ev => { if (ev.target.id === 'wX') return shut(true); const r = ev.target.closest('[data-r]'); if (r) { H.sel = +r.dataset.r; sure = ''; regionSheet(+r.dataset.r); } };`],
// the end
[`  function showEnd(kind, quiet) { const g = H.G; if (!g) return; H.setSpeed(0); H.clearB(); if (H.drOpen) H.closeDr(); hud();
    const R = sim.report(), win = R.win, dur = H.dur(g.day), nm = g.name, P = R.pers;`,
 `  function showEnd(kind, quiet) { const g = H.G; if (!g) return; H.setSpeed(0); H.clearB(); if (H.drOpen) H.closeDr(); hud(); backEl = null; sure = '';
    // nm goes into HTML, raw into the post. A name cut mid-character must not break the share link.
    const R = sim.report(), win = R.win, dur = H.dur(g.day), raw = String(g.name).replace(/[\\uD800-\\uDBFF](?![\\uDC00-\\uDFFF])/g, '').replace(/(^|[^\\uD800-\\uDBFF])[\\uDC00-\\uDFFF]/g, '$1'), nm = H.esc(raw), P = R.pers;
    const nOf = (a, b, one, many) => a + ' of ' + b + ' ' + (b === 1 ? one : many);`],
[`    const missN = R.missIds.map(id => H.UI[id].n.toLowerCase());
    const tw = (win ? 'I stopped a misaligned AI in ' + dur + ' on OVERSIGHT, the flipped mode of MISALIGNED. “' + nm + '” was ' + P.n.toLowerCase() + '; ' + (kind === 'aligned' ? 'we fixed its goals' : 'we shut it down') + '. I caught ' + R.caught + ' of its ' + R.hiddenN + ' hidden tricks.'
      : (kind === 'extinct' ? 'I ran AI safety on MISALIGNED and lost. “' + nm + '” ended humanity through ' + R.method + ' after ' + dur + '.' : 'I ran AI safety on MISALIGNED and got defunded after ' + dur + ', with “' + nm + '” controlling ' + pc(R.wC) + ' of the world.') +
        (missN.length ? ' What I missed: ' + missN.slice(0, 2).join(', ') + (missN.length > 2 ? ' and ' + (missN.length - 2) + ' more' : '') + '.' : '')) + ' ' + R.real + ' of the ' + R.mine.length + ' measures I used are real today. Can you do better?';
    const share = tw + (H.GAME_URL ? ' ' + H.GAME_URL : '');`,
 `    // the post: built from parts, and the optional parts are dropped until it fits X's 280 characters (a link counts as 23)
    const missN = R.missNames || [], nM = R.mine.length;
    const core = win ? 'I stopped a misaligned AI in ' + dur + ' on OVERSIGHT, the flipped mode of MISALIGNED. “' + raw + '” was ' + P.n.toLowerCase() + '; ' + (kind === 'aligned' ? 'we fixed its goals' : 'we shut it down') + '.'
      : kind === 'extinct' ? 'I ran AI safety on MISALIGNED and lost. “' + raw + '” ended humanity through ' + R.method + ' after ' + dur + '.' : 'I ran AI safety on MISALIGNED and got defunded after ' + dur + ', with “' + raw + '” controlling ' + pc(R.wC) + ' of the world.';
    const extra = [win ? (R.hiddenN ? ' I caught ' + R.caught + ' of its ' + R.hiddenN + ' hidden ' + (R.hiddenN === 1 ? 'trick' : 'tricks') + '.' : '') : (missN.length ? ' What I missed: ' + missN.slice(0, 2).join(', ') + (missN.length > 2 ? ' and ' + (missN.length - 2) + ' more' : '') + '.' : ''),
      nM ? ' ' + (nM === 1 ? (R.real ? 'The one measure I used is real today.' : 'The one measure I used is not in use yet.') : R.real + ' of the ' + nM + ' measures I used are real today.') : '', ' Can you do better?'];
    const fit = () => core + extra.join(''), LIM = H.GAME_URL ? 256 : 280;
    for (const k of [0, 2, 1]) if (fit().length > LIM) extra[k] = '';
    let tw = fit(); if (tw.length > LIM) tw = tw.slice(0, LIM - 1).replace(/[\\uD800-\\uDBFF]$/, '') + '…';
    const share = tw + (H.GAME_URL ? ' ' + H.GAME_URL : '');
    let enc = ''; try { enc = encodeURIComponent(share); } catch (e) { enc = encodeURIComponent(share.replace(/[\\uD800-\\uDFFF]/g, '')); }`],
[`(win ? 'Threat contained' : 'Game over') + '</p><h2>' + H.esc(head) + '</h2>`, `(win ? 'Threat contained' : 'Game over') + '</p><h2>' + head + '</h2>`],
[`<div><b class="num">' + R.caught + ' of ' + R.hiddenN + '</b><span>hidden tricks caught</span></div>' +`, `<div><b class="num">' + (R.hiddenN ? R.caught + ' of ' + R.hiddenN : 'None') + '</b><span>' + (R.hiddenN ? 'hidden tricks caught' : 'hidden tricks tried') + '</span></div>' +`],
[`win ? '<p class="big">You caught <em>everything</em> it tried to hide.</p>' : '') +
      '<p class="big"><em>' + R.real + ' of ' + R.mine.length + '</em> measures you used are already in use somewhere today.' + (R.real < R.mine.length ? ' The rest are being tested or only proposed.' : '') + '</p>' +`,
 `win ? '<p class="big">' + (R.hiddenN ? 'You caught <em>everything</em> it tried to hide.' : 'It never got round to hiding anything.') + '</p>' : '') +
      (nM ? '<p class="big"><em>' + nOf(R.real, nM, 'measure', 'measures') + '</em> you used ' + (nM === 1 ? 'is' : 'are') + ' already in use somewhere today.' + (R.real < nM ? (nM === 1 ? ' It is being tested or only proposed.' : ' The rest are being tested or only proposed.') : '') + '</p>' : '<p class="big">You put <em>no measures</em> in force.</p>') +`],
[`href="https://x.com/intent/tweet?text=' + encodeURIComponent(share) + '"`, `href="https://x.com/intent/tweet?text=' + enc + '"`],
[`const inf = { kind, name: nm, method: R.method, time: dur };`, `const inf = { kind, name: raw, method: R.method, time: dur };`],
[`if (kind === 'extinct') fx('HTCinema', 'win', nm); else if (win) fx('HTCinema', 'lose', kind === 'aligned' ? 'aligned' : 'lose', nm); } }`, `if (kind === 'extinct') fx('HTCinema', 'win', raw); else if (win) fx('HTCinema', 'lose', kind === 'aligned' ? 'aligned' : 'lose', raw); } }`],
[`    $('#modc').onclick = e => { if (e.target.id === 'again') { H.G = null; exit(); H.closeModal(); intro(); }`, `    $('#modc').onclick = e => { if (e.target.id === 'again') { H.G = null; exit(); H.closeModal(); $('#modc').onclick = null; return intro(); }`],
];
