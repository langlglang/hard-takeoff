/* Oversight: interface for the flipped mode. Rules live in defend/sim.js; this file only draws and listens.
 * It reuses the main game's map, ticker, drawer, modal, toast and sound through window.HTCore (set in index.html).
 * Public: window.HTDefend = {init(core), intro(), resume()}.
 * Versus (two players, this player runs the lab): versusSim(out) makes the rules instance the match drives,
 * versus(match) shows that game on this screen, versusStop() puts the page back. Nothing here saves a versus game.
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || !window.DEFSim) return;
  let H = null, sim = null, on = false, was = 1, setup = { d: 'norm' };
  let dtab = 'detect', dpick = null, infoSel = -2, infoRefs = null, lastM = null, saved = null;
  let vs = null, solo = null;   // vs: the running versus match and its hooks (null in single-player); solo: the single-player rules while vs is on
  let sheetRe = false, downAt = 0, upT = 0;   // versus: a sheet is being refreshed in place; when a press began inside a sheet (0: none)
  let sure = '', actT = 0, backEl = null;   // sure: the costly action waiting for a second tap; actT: time of the last regional action; backEl: where focus returns when a sheet closes
  const $ = s => document.querySelector(s), $$ = s => document.querySelectorAll(s);
  const fx = (o, f, ...a) => { try { const m = window[o]; return m && m[f] && m[f](...a); } catch (e) {} };
  const pc = v => Math.round(v * 100) + '%';
  const rng = (lo, hi) => { const a = Math.round(lo * 100), b = Math.round(hi * 100); return a === b ? a + '%' : a + '–' + b + '%'; };
  const NAME = 'Oversight', BRAND = 'OVER<i>/</i>SIGHT';
  const STL = { now: 'In use today', lab: 'Being tested', proposed: 'Proposed' }, STC = { now: 'c-now', lab: 'c-lab', proposed: 'c-spec' };

  /* ---- icons (24x24, stroked, same style as the main tree) ---- */
  const IC = {
    search: 'M10 4a6 6 0 100 12 6 6 0 000-12zM14.5 14.5L20 20', eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z',
    test: 'M8 4h8v3H8zM6 5H5v16h14V5h-1M9 13l2 2 4-4', shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4', lock: 'M6 11h12v9H6zM8 11V7a4 4 0 018 0v4M12 15v2',
    power: 'M12 3v8M7 6a8 8 0 1010 0', doc: 'M6 3h9l4 4v14H6zM9 9h6M9 13h6M9 17h3', scales: 'M12 4v16M7 20h10M5 8h14M5 8l-3 6a3 3 0 006 0zM19 8l-3 6a3 3 0 006 0z',
    globe: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18', talk: 'M8 8a3 3 0 100 6 3 3 0 000-6zM16 8a3 3 0 100 6 3 3 0 000-6zM11 11h2M3 20c0-3 2-4 5-4M21 20c0-3-2-4-5-4',
    chip: 'M7 7h10v10H7zM10 10h4v4h-4zM9 3v4M15 3v4M9 17v4M15 17v4M3 9h4M3 15h4M17 9h4M17 15h4', horn: 'M4 10v4h3l8 5V5l-8 5zM18 9a4 4 0 010 6',
    brain: 'M9 4a3 3 0 00-3 3 3 3 0 00-2 5 3 3 0 002 5 3 3 0 006 0V7a3 3 0 00-3-3zM15 4a3 3 0 013 3 3 3 0 012 5 3 3 0 01-2 5 3 3 0 01-6 0', robot: 'M5 9h14v10H5zM12 9V5M12 4h.01M9 14h.01M15 14h.01',
    dna: 'M8 3c0 6 8 6 8 12s-8 6-8 6M16 3c0 6-8 6-8 12s8 6 8 6M9 7h6M9 17h6', flask: 'M9 3h6M10 3v6l-5 10h14l-5-10V3M8 15h8', server: 'M4 4h16v6H4zM4 14h16v6H4zM7 7h.01M7 17h.01M11 7h6M11 17h6',
    bolt: 'M13 2L5 13h6l-1 9 8-12h-6z', target: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 8a4 4 0 100 8 4 4 0 000-8zM12 11.5v1', bell: 'M6 17v-6a6 6 0 0112 0v6l2 2H4zM10 21h4',
    pause: 'M12 3a9 9 0 100 18 9 9 0 000-18zM10 9v6M14 9v6', bank: 'M3 9l9-5 9 5zM5 9v9M10 9v9M14 9v9M19 9v9M3 20h18', upload: 'M12 15V4M8 8l4-4 4 4M4 15v5h16v-5',
    dials: 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4', chat: 'M4 5h16v11H9l-5 4z', book: 'M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3zM5 17a3 3 0 013-3h11',
    box: 'M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8', hand: 'M7 12V6a1.500 1.500 0 013 0v5V4.500a1.500 1.500 0 013 0V11V6a1.500 1.500 0 013 0v8c0 4-2.500 7-6 7s-5-2-7-6l-1-2a1.500 1.500 0 012.500-1.500z', wave: 'M2 12h4l3-7 4 14 3-7h6',
    mask: 'M4 5c5 2 11 2 16 0v6c0 5-4 8-8 9-4-1-8-4-8-9zM8 11h2M14 11h2M10 15h4', star: 'M12 3l2.600 5.600 6.100.700-4.500 4.200 1.200 6-5.400-3-5.400 3 1.200-6L3.300 9.300l6.100-.700z', id: 'M3 6h18v12H3zM7 10a2 2 0 100 4 2 2 0 000-4zM13 10h5M13 14h3',
    chart: 'M3 17l5-5 4 3 8-9M15 6h5v5', drone: 'M5 4a2 2 0 100 4 2 2 0 000-4zM19 4a2 2 0 100 4 2 2 0 000-4zM5 16a2 2 0 100 4 2 2 0 000-4zM19 16a2 2 0 100 4 2 2 0 000-4zM7 7l3 3h4l3-3M7 17l3-3h4l3 3M10 10v4M14 10v4', loop: 'M20 11a8 8 0 00-14.500-4M4 4v4h4M4 13a8 8 0 0014.500 4M20 20v-4h-4'
  };
  const ICID = { d_evals: 'test', d_redteam: 'target', d_incident: 'bell', d_dangereval: 'flask', d_whistle: 'horn', d_audit: 'search', d_cot: 'chat', d_sandbag: 'wave', d_honeypot: 'box', d_weights: 'lock', d_interp: 'brain', d_chips: 'chip', d_sae: 'globe', d_probes: 'mask',
    a_rlhf: 'hand', a_spec: 'book', a_orgs: 'mask', a_advtrain: 'bolt', a_filter: 'shield', a_oversight: 'eye', a_control: 'box', a_debate: 'talk', a_steer: 'dials', a_unlearn: 'loop', a_antischeme: 'target', a_corrig: 'power', a_auto: 'robot', a_formal: 'star',
    g_institutes: 'bank', g_rsp: 'doc', g_export: 'chip', g_whistle: 'horn', g_incident: 'bell', g_dialogue: 'talk', g_testing: 'test', g_kyc: 'id', g_liability: 'scales', g_threshold: 'chart', g_euact: 'book', g_licensing: 'shield', g_treaty: 'globe', g_pause: 'pause',
    c_sandbox: 'box', c_humanloop: 'hand', c_weightsec: 'lock', c_uploadcap: 'upload', c_offswitch: 'power', c_biosec: 'dna', c_robots: 'robot', c_cyber: 'shield', c_weapons: 'drone', c_breakers: 'bolt', c_chiptrack: 'search', c_dcshutdown: 'server', c_sl5: 'bank', c_chipkill: 'chip' };
  const ICKW = [[/switch|shutdown|kill/i, 'power'], [/chip|compute/i, 'chip'], [/robot/i, 'robot'], [/treat|global|international/i, 'globe'], [/law|liab|licen/i, 'scales'], [/test|eval/i, 'test'], [/audit|inspect|track/i, 'search'], [/weight|vault|secur/i, 'lock'], [/pause/i, 'pause'], [/interp|brain|probe/i, 'brain'], [/debate|talk/i, 'talk'], [/report|whistle|public/i, 'horn'], [/train|scheming/i, 'target']];
  const TDEF = { detect: 'eye', align: 'brain', govern: 'bank', contain: 'shield' };
  function icon(m) { let k = ICID[m.id]; if (!k) { const hit = ICKW.find(p => p[0].test(m.name + ' ' + m.id)); k = hit ? hit[1] : TDEF[m.tree]; } return IC[k] || IC.shield; }

  /* ---- setup of the shared page ---- */
  function init(core) {
    H = core;
    sim = window.DEFSim.create(H, window.DEFDATA, {
      news: (t, k, u) => H.news(t, k, u), toast: (t, k) => H.toast(t, k), event: e => showEvent(e), end: k => setTimeout(() => showEnd(k), 0),
      ring: b => ring(b), fx: (n, a) => onFx(n, a) });
    const foot = $('.foot .meters');
    if (foot && !$('#dmeters')) {
      const s = document.createElement('section'); s.className = 'meters'; s.id = 'dmeters';
      const m = (id, label, cls, st) => '<div class="m" id="' + id + '"><div><span>' + label + '</span><b class="num">0%</b></div><div class="bar ' + cls + '"><i' + (st ? ' style="' + st + '"' : '') + '></i></div></div>';
      s.innerHTML = m('dA', 'AI adoption', 'soft') + m('dC', 'AI control', '') + m('dE', 'Evidence', '', 'background:var(--ink)') + m('dM', 'Mandate', 'amb') + m('dL', 'Alignment', 'vio') + m('dO', 'Off-switch', 'blu') + m('dR', 'Race', '', 'background:linear-gradient(90deg,#4d6172,#8195a6)') +
        '<div class="m" id="dF" hidden><div><span>Fix rollout</span><b class="num">0%</b></div><div class="bar vio"><i></i></div></div><div class="m" id="dX" hidden><div><span>Extinction</span><b class="num">0%</b></div><div class="bar"><i></i></div></div>';
      foot.after(s);
    }
    if (!$('#dfire')) { const b = document.createElement('button'); b.id = 'dfire'; b.className = 'ghost'; b.hidden = true; b.onclick = () => { if (H.G && !H.G.over && on && !H.modalOpen && vsOk()) H.G.def.lab === false ? world() : fireSheet(); }; const spd = $('.top .spd'); spd && spd.before(b); }
    // the drawer is shared with the main game; while this mode is on, its clicks are handled here
    $('#dr').addEventListener('click', e => { if (!on) return; if (e.target.closest('#drX')) return; e.stopPropagation(); if (!vsOk()) return;
      const t = e.target.closest('.tabs button'), u = e.target.closest('[data-u]'), j = e.target.closest('[data-jump]');
      if (t) { dtab = t.dataset.t; dpick = null; sure = ''; tree(true); H.SFX.tick(); }
      else if (u) { dpick = u.dataset.u; sure = ''; tree(false); H.SFX.tick(); focusNode(); }
      else if (j && sim.MI[j.dataset.jump]) { dpick = j.dataset.jump; dtab = sim.MI[dpick].tree; sure = ''; tree(true); H.SFX.tick(); focusNode(); }
      else if (e.target.id === 'buyB') buyPick(); }, true);
    // sheets: Escape closes the ones that have a way back, and Tab stays inside the open sheet
    document.addEventListener('keydown', e => { if (!on || !H.modalOpen) return;
      if (e.key === 'Escape') { const x = $('#modc #rX,#modc #wX,#modc #fX'); if (x) { e.preventDefault(); e.stopPropagation(); x.click(); } }
      else if (e.key === 'Tab') { const f = [...$$('#modc button:not([disabled]),#modc a[href],#modc input')].filter(el => el.offsetParent !== null || el === document.activeElement); if (!f.length) return;
        const a = document.activeElement, i = f.indexOf(a);
        if (i < 0 || (e.shiftKey && i === 0) || (!e.shiftKey && i === f.length - 1)) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); } } }, true);
    // F collects the oldest ring, so the mode can be played without a pointer
    document.addEventListener('keydown', e => { if (!on || H.modalOpen || H.drOpen || !H.G || H.G.over || e.target.tagName === 'INPUT' || (e.key !== 'f' && e.key !== 'F') || !vsOk()) return; const b = H.takeB(); if (b) { tap(b); hud(); } });
    $('#info').addEventListener('click', e => { if (on && vsOk() && e.target.closest('#iAct') && H.sel >= 0) regionSheet(H.sel); });
    // versus: an open sheet or the drawer is refreshed while the clock runs, but never between a press and its click, or the tap would be lost
    const inSheet = e => !!(vs && e.target && e.target.closest && e.target.closest('#modc,#dr'));
    document.addEventListener('pointerdown', e => { if (inSheet(e)) { clearTimeout(upT); downAt = Date.now(); } }, true);
    document.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && inSheet(e)) { clearTimeout(upT); downAt = Date.now(); } }, true);
    ['pointerup', 'pointercancel', 'keyup'].forEach(k => document.addEventListener(k, () => { if (!downAt) return; clearTimeout(upT); upT = setTimeout(() => { downAt = 0; }, 120); }, true));   // the click comes a moment after the release
    return true;
  }
  const api = { step: () => { if (!vs) sim.step(); }, hud, info, tap, expire, tree, wires, world };

  function skin(v) { document.body.classList.toggle('def', !!v); }
  function focusNode() { const n = $('#grid [data-u="' + dpick + '"]'); if (n) try { n.focus({ preventScroll: true }); } catch (e) {} }
  /* Opening and closing sheets. Remember what had focus, give it back afterwards, and never leave a stale click handler behind. */
  function sheet(html, sel) {
    if (vs) { if (sheetRe) { if (html !== vs.shtml) { vs.shtml = html; repaint(html); } return; } vs.shtml = html; }
    if (!H.modalOpen) { hold(); const a = document.activeElement; backEl = a && a !== document.body ? a : null; } H.modal(html, sel); }
  /* Versus: put new numbers into the open sheet. The reader keeps their place: same scroll position, same button in focus. */
  function repaint(html) { const mc = $('#modc'), st = mc.scrollTop, a = document.activeElement, inside = !!a && a !== mc && mc.contains(a), all = () => [...mc.querySelectorAll('button,a[href]')];
    const key = !inside ? '' : a.id ? '#' + a.id : a.dataset.a ? '[data-a="' + a.dataset.a + '"]' : a.dataset.r ? '[data-r="' + a.dataset.r + '"]' : '', idx = inside && !key ? all().indexOf(a) : -1;
    mc.innerHTML = html; const h = mc.querySelector('h1,h2'); if (h) h.id = 'modh'; mc.scrollTop = st;
    if (!inside) return; let t = null; try { t = key ? mc.querySelector(key) : all()[idx] || null; } catch (e) {}
    if (!t || t.disabled) t = mc.querySelector('#rX,#wX,#fX') || mc; try { t.focus({ preventScroll: true }); } catch (e) {} }
  function shut(resume) { if (vs) { vs.sheet = null; vs.shtml = ''; } H.closeModal(); $('#modc').onclick = null; if (resume) release();
    const b = backEl; backEl = null; try { (b && document.contains(b) && b.offsetParent !== null ? b : $('#upBtn')).focus({ preventScroll: true }); } catch (e) {} }
  function enter() {
    on = true; skin(true); H.mode(api);
    if (!saved) { saved = { brand: $('.top .brand').innerHTML, up: $('#upBtn').innerHTML, tabs: [...$$('#dr .tabs button')].map(b => [b.dataset.t, b.textContent]), cpb: [...$$('.cpb span')].map(s => s.textContent), cv: $('#cv').getAttribute('aria-label'), dr: $('#dr').getAttribute('aria-label'), ct: $('.top .cpb').title }; }
    $('.top .brand').innerHTML = BRAND; $('#upBtn').innerHTML = 'Measures <span id="upN" class="num"></span>';
    [...$$('#dr .tabs button')].forEach((b, i) => { b.dataset.t = sim.TREES[i]; b.textContent = sim.TREE_N[sim.TREES[i]]; });
    $$('.cpb span').forEach(s => s.textContent = 'Budget'); $('.top .cpb').title = 'Budget: spend it on measures';
    $('#cv').setAttribute('aria-label', 'World map showing where the AI has spread'); $('#dr').setAttribute('aria-label', 'Measures');
    $('#hold').hidden = true; $('#drX').setAttribute('aria-label', 'Close measures');
    infoSel = -2; H.sel = -1; info(-1); lastM = null; dtab = 'detect'; dpick = null; sure = ''; backEl = null;
  }
  function exit() {
    on = false; skin(false); H.mode(null); H.clearB(); H.sel = -1; infoSel = -2; infoRefs = null; sure = ''; backEl = null;
    $('#mName').textContent = 'Untrained model'; ['#dM', '#dX'].forEach(s => { const m = $(s); m && m.classList.remove('danger'); }); $('#upBtn').classList.remove('has');
    if (saved) { $('.top .brand').innerHTML = saved.brand; $('#upBtn').innerHTML = saved.up; [...$$('#dr .tabs button')].forEach((b, i) => { b.dataset.t = saved.tabs[i][0]; b.textContent = saved.tabs[i][1]; });
      $$('.cpb span').forEach((s, i) => s.textContent = saved.cpb[i] || 'Compute'); $('.top .cpb').title = saved.ct; $('#cv').setAttribute('aria-label', saved.cv); $('#dr').setAttribute('aria-label', saved.dr); $('#drX').setAttribute('aria-label', 'Close upgrades'); }
    $('#dfire').hidden = true; $('#info').textContent = 'Tap a region for details. Tap red rings to collect compute.';
  }
  // in versus the clock belongs to the match and never stops for a sheet
  const hold = () => { if (vs) return; was = H.speed; H.setSpeed(0); }, release = () => { if (!vs) H.setSpeed(was); };

  /* ---- start screen ---- */
  function intro() {
    skin(true);
    H.modal('<h1>OVER<i>/</i><br>SIGHT</h1><div class="opts mm" id="mm"><button class="opt" data-m="ai" aria-pressed="false"><b>Play as the AI</b><span>Spread, take control, end humanity.</span></button><button class="opt" data-m="def" aria-pressed="true"><b>Play as humanity</b><span>Run AI safety. Stop a misaligned AI.</span></button>' +
      (window.HTVersus ? '<button class="opt" data-m="vs" aria-pressed="false"><b>Play a friend</b><span>One of you is the AI. The other runs the lab.</span></button>' : '') + '</div>' +
      '<p class="lead">A new AI model is spreading across the world. It may not want what we want, and it is good at hiding that. You run the international AI safety institute. Find proof, keep the public on your side, and stop it: fix its goals, or switch it off.</p>' +
      '<p class="mute">Every measure you can take is real or seriously proposed, and each comes with a source. You will not know which kind of AI you are facing until the end.</p>' +
      '<div class="f"><b style="font-size:14px">How fast is the race between labs?</b></div><div class="opts three" id="dd">' + Object.entries(sim.DIFF).map(([k, o]) => '<button class="opt" data-d="' + k + '" aria-pressed="' + (setup.d === k) + '"><b>' + o.n + '</b><span>' + o.d + '</span></button>').join('') + '</div>' +
      '<div class="row"><button class="primary" id="dgo">Open the institute</button><button class="ghost" id="tlI">How we got here</button></div>' +
      '<p class="mute">Tap blue rings for a little extra funding and red rings to investigate incidents. Tap a region to act there. Space pauses, U opens measures, F collects a ring.</p>', '#dgo');
    $('#modc').onclick = e => { const d = e.target.closest('[data-d]');
      if (e.target.closest('[data-m="ai"]')) { skin(false); return H.intro(); }
      if (e.target.closest('[data-m="vs"]') && window.HTVersus) { $('#modc').onclick = null; skin(false); return window.HTVersus.intro(); }
      if (d) { setup.d = d.dataset.d; $$('#dd .opt').forEach(b => b.setAttribute('aria-pressed', b === d)); }
      if (e.target.id === 'tlI') return H.showTimeline(intro);
      if (e.target.id === 'dgo') begin(); };
  }
  function begin() {
    const g = sim.newGame({ diff: setup.d }); enter(); H.clearB();
    H.news(g.name + ' is released to the public. Your institute opens the same week.'); H.closeModal(); $('#modc').onclick = null; H.setSpeed(1); requestAnimationFrame(H.center); hud(); if (H.rotTip) H.rotTip();
    // mute comes from the sound module's own state, so it holds even where storage is blocked
    let mu = false; try { mu = H.SFX && H.SFX.isMuted ? !!H.SFX.isMuted() : localStorage.getItem('ht-mute') === '1'; } catch (e) {} fx('HTMusic', 'setMuted', mu); fx('HTMusic', 'start');
    // the briefing is optional. While it plays the clock waits, so no days pass behind it.
    const p = fx('DEFCinema', 'boot', 'The AI Safety Institute');
    if (H.holdFor) H.holdFor(p, 6000);
    else if (p && typeof p.then === 'function') { H.setSpeed(0); let done = false;
      const go = () => { if (done) return; done = true; if (on && H.G === g && !g.over && !H.modalOpen && H.speed === 0) H.setSpeed(1); };
      p.then(go, go); setTimeout(go, 6000); }
  }
  /* Pick up a saved game. Returns false (and leaves the page on the start screen) if the save cannot be played. */
  function resume() { const g = H.G; if (!g || typeof g !== 'object' || !g.def || !sim) return false;
    try { if (sim.attach(g) === false) { H.G = null; return false; }
      enter(); H.clearB(); $('#tk').textContent = g.news[0] && g.news[0].t ? g.news[0].t : ''; $('#tkd').textContent = H.fmtD(g.day); if (H.tkFill) H.tkFill(g.news); hud();
      if (g.over) showEnd(g.over, true); else { const e = sim.pending(); if (e) showEvent(e, true); }
      return true; }
    catch (e) { try { exit(); } catch (e2) {} H.G = null; return false; } }

  /* ---- HUD ---- */
  function setM(id, v, txt, lo) { const m = $(id); if (!m) return; m.querySelector('b').textContent = txt; const i = m.querySelector('.bar i'); i.style.width = (clamp01(v) * 100).toFixed(1) + '%'; i.style.marginLeft = lo ? (clamp01(lo) * 100).toFixed(1) + '%' : ''; }
  const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
  function pop(id) { const m = $(id); if (!m) return; H.kick(m.querySelector('b'), 'pop'); H.kick(m.querySelector('.bar'), 'flash'); }
  function hud() { const g = H.G; if (!g || !g.def) return; const D = g.def, e = sim.estWorld();
    $('#mName').textContent = 'Tracking ' + g.name;
    setM('#dA', H.world(g.A), pc(H.world(g.A))); setM('#dC', Math.max(.015, e.hi - e.lo), rng(e.lo, e.hi), e.lo);
    setM('#dE', g.S / 100, Math.round(g.S) + '%'); setM('#dM', D.M / 100, Math.round(D.M) + '%'); setM('#dL', g.Al / 100, Math.floor(g.Al) + '%'); setM('#dO', g.O / 100, g.O >= 100 ? 'Armed' : Math.floor(g.O) + '%'); setM('#dR', D.race / 100, Math.round(D.race) + '%');
    $('#dF').hidden = D.roll == null; if (D.roll != null) setM('#dF', D.roll / 100, Math.floor(D.roll) + '%');
    $('#dX').hidden = !D.fin; if (D.fin) setM('#dX', D.fin.p / 100, Math.floor(D.fin.p) + '%');
    $('#dM').classList.toggle('danger', !g.over && D.M < 20); $('#dX').classList.toggle('danger', !g.over && !!D.fin);
    // flash a meter when something moves it sharply
    const now = [0, 0, g.S, D.M, g.Al, g.O, D.race]; if (lastM) ['', '', '#dE', '#dM', '#dL', '#dO', '#dR'].forEach((id, i) => { if (id && Math.abs(now[i] - lastM[i]) >= 2) pop(id); }); lastM = now;
    const n = sim.canBuyN(), un = $('#upN'); if (un) un.textContent = n || ''; $('#upBtn').classList.toggle('has', n > 0);
    const fb = $('#dfire'), f = sim.fireInfo(), kn = sim.copies(2);
    if (D.lab === false) { fb.hidden = !!g.over; fb.textContent = kn ? kn + (kn > 1 ? ' rogue copies found' : ' rogue copy found') : 'Hunting hidden copies'; fb.classList.remove('go'); }
    else { fb.hidden = !f.armed || !!g.over; fb.textContent = f.ok ? 'Use the off-switch' : 'Off-switch armed'; fb.classList.toggle('go', f.ok); }
    if (H.sel >= 0) info(H.sel);
    if (g.day % 2 === 0) fx('HTMusic', 'setState', { tension: Math.max(D.fin ? .7 + .3 * D.fin.p / 100 : 0, 1 - D.M / 60, e.hi), progress: Math.max(g.Al, g.O) / 100, speed: H.speed || 1 });
  }

  /* ---- region box on the map ---- */
  function regionState(i) { const g = H.G, D = g.def, t = [];
    if (sim.isHome(i)) t.push('<span class="chip c-lab">The lab is here</span>');
    if (g.L[i]) t.push('<span class="chip dchip">Restricted</span>'); if (g.day < D.dc[i]) t.push('<span class="chip dchip">Data centres off</span>'); if (D.rob[i]) t.push('<span class="chip dchip">Robots capped</span>');
    if (D.cp[i] === 2) t.push('<span class="chip c-now">Rogue copy</span>'); if (g.day < D.aud[i]) t.push('<span class="chip c-early">Audited</span>');
    return t.join(' '); }
  function info(i) { const el = $('#info'), g = H.G;
    if (i < 0 || !g) { if (infoSel !== -1) { infoSel = -1; infoRefs = null; el.textContent = 'Tap a region to see it and act there. Blue rings are extra funding. Red rings are incidents.'; } return; }
    const R = H.REG[i], e = sim.est(i), c = sim.comp(i);
    if (infoSel !== i || !infoRefs) { infoSel = i;
      el.innerHTML = '<b>' + H.esc(R.name) + '</b><span id="iSt"></span><div class="rb"><span>Adoption</span><div class="bar soft"><i style="transition:none"></i></div><span class="num"></span></div><div class="rb"><span>Control</span><div class="bar"><i style="transition:none"></i></div><span class="num"></span></div><div class="rb"><span>Compliance</span><div class="bar blu"><i style="transition:none"></i></div><span class="num"></span></div><button class="ghost" id="iAct">Act here</button>';
      const b = el.querySelectorAll('.rb'); infoRefs = { st: el.querySelector('#iSt'), a: b[0], c: b[1], k: b[2], stv: null }; }
    const set = (row, lo, hi, txt) => { const ib = row.querySelector('i'); ib.style.marginLeft = lo * 100 + '%'; ib.style.width = Math.max(1.5, (hi - lo) * 100) + '%'; row.querySelector('.num').textContent = txt; };
    set(infoRefs.a, 0, g.A[i], H.pct(g.A[i])); set(infoRefs.c, e.lo, e.hi, rng(e.lo, e.hi)); set(infoRefs.k, 0, c, pc(c));
    const st = regionState(i) || '<span>No measures in force here</span>'; if (st !== infoRefs.stv) { infoRefs.stv = st; infoRefs.st.innerHTML = st; }
  }
  function actLine(a) { const g = H.G, bits = []; if (a.cost) bits.push(a.cost + ' budget'); if (a.mc) bits.push(a.mc + ' mandate');
    let s = bits.length ? 'Costs ' + bits.join(' and ') + '. ' : ''; if (a.force) s += 'You have ' + Math.round(g.S) + '% evidence of the ' + a.need + '% this needs, so it costs far more mandate. '; else if (a.need) s += 'Evidence is enough (' + a.need + '% needed). ';
    return s; }
  function regionSheet(i, note, keep) { const g = H.G; if (!g || g.over || !vsOk()) return;
    const R = H.REG[i], e = sim.est(i), c = sim.comp(i), acts = sim.actions(i), D = g.def, st = keep ? $('#modc').scrollTop : 0;
    const big = a => !a.lift && a.ok && a.mc >= 5 && a.mc >= D.M / 2, key = a => 'act:' + i + ':' + a.id;
    if (vs) vs.sheet = { k: 'r', i, note: note || '' };
    sheet('<p class="mute">' + H.fmtD(g.day) + ' · Region</p><h2>' + H.esc(R.name) + '</h2><p>' + (regionState(i) || '<span class="mute">No measures in force here.</span>') + '</p>' +
      '<div class="stats"><div><b class="num">' + H.pct(g.A[i]) + '</b><span>use the AI</span></div><div><b class="num">' + rng(e.lo, e.hi) + '</b><span>AI control, estimated</span></div><div><b class="num">' + pc(c) + '</b><span>compliance</span></div></div>' +
      '<p class="mute">Compliance is how far local authorities will enforce what you ask. It is low where labs are racing. ' + (sim.isHome(i) ? 'The lab that built the model is based here, and its government protects it.' : '') + '</p>' +
      (note ? '<p class="dnote">' + H.esc(note) + '</p>' : '') +
      '<div class="ch">' + acts.map(a => { const ask = sure === key(a) && big(a);
        return '<button data-a="' + a.id + '"' + (a.ok ? '' : ' disabled') + (a.force || ask ? ' class="force"' : '') + '><b>' + (ask ? 'Tap again to confirm' : a.name + (a.force ? ' without proof' : '')) + '</b><span>' + (a.why ? a.why + '. ' : '') +
          (a.fatal ? 'It costs ' + a.mc + ' mandate and you have ' + Math.floor(D.M) + '. ' : ask ? 'This takes ' + a.mc + ' of your ' + Math.floor(D.M) + ' mandate. At zero the institute is closed. ' : '') + a.desc + '</span><span class="cst">' + (a.lift ? 'Free.' : actLine(a)) + '</span></button>'; }).join('') + '</div>' +
      '<div class="row"><button class="primary" id="rX">Back to the map</button></div>', '#rX');
    if (keep) { $('#modc').scrollTop = st; const f = $('#modc [data-a="' + keep + '"]:not([disabled])'); if (f) try { f.focus({ preventScroll: true }); } catch (e2) {} }
    $('#modc').onclick = ev => { if (ev.target.id === 'rX') { sure = ''; return shut(true); }
      const b = ev.target.closest('[data-a]'); if (!b || b.disabled || !vsOk()) return;
      // a second tap landing on the same spot must not undo the first (restrict, then lift)
      const now = Date.now(); if (now - actT < 450) return; actT = now;
      const id = b.dataset.a, a = sim.action(i, id); if (!a || !a.ok) return;
      if (big(a) && sure !== key(a)) { sure = key(a); return regionSheet(i, '', id); }
      sure = ''; const r = sim.act(i, id); if (!r) return;
      id === 'audit' ? H.SFX.derail() : H.SFX.buy(); H.news(r.msg, 'b'); if (id !== 'audit') H.shock(i, true);
      if (H.G.over) return; hud(); regionSheet(i, r.msg, id); };
  }

  /* ---- measures drawer ---- */
  let depC = {};
  function layout(t) { if (depC[t]) return depC[t]; const list = sim.MEAS.filter(m => m.tree === t), dp = {};
    const d = m => dp[m.id] != null ? dp[m.id] : (dp[m.id] = 1 + Math.max(-1, ...m.requires.filter(q => sim.MI[q].tree === t).map(q => d(sim.MI[q]))));
    list.forEach(d);
    // at most three to a row so it fits a phone: push the costliest extras a row down, with whatever depends on them
    for (let pass = 0; pass < 20; pass++) { let moved = false; const rows = []; list.forEach(m => (rows[dp[m.id]] = rows[dp[m.id]] || []).push(m));
      for (const row of rows) if (row && row.length > 3) { const x = row.slice().sort((a, b) => b.cost - a.cost)[0]; dp[x.id]++; moved = true; break; }
      if (!moved) break; let ch = true; while (ch) { ch = false; list.forEach(m => m.requires.forEach(q => { if (sim.MI[q].tree === t && dp[m.id] <= dp[q]) { dp[m.id] = dp[q] + 1; ch = true; } })); } }
    const tiers = []; list.forEach(m => (tiers[dp[m.id]] = tiers[dp[m.id]] || []).push(m));
    for (let i = 1; i < tiers.length; i++) { if (!tiers[i]) { tiers[i] = []; continue; } const p = (tiers[i - 1] || []).map(m => m.id), k = m => { const x = m.requires.map(q => p.indexOf(q)).filter(v => v >= 0); return x.length ? x.reduce((a, b) => a + b, 0) / x.length : 99; }; tiers[i].sort((a, b) => k(a) - k(b)); }
    return depC[t] = { tiers: tiers.filter(r => r && r.length), dp }; }
  function fxTags(m, q) { const t = Object.keys(m.fx).filter(k => m.fx[k] > 0).sort((a, b) => m.fx[b] - m.fx[a]).map(k => '<span>+ ' + sim.FXT[k] + '</span>');
    if (q.need) t.push('<span class="h">Needs ' + q.need + '% evidence</span>'); if (!q.own && q.mc) t.push('<span class="h">Costs ' + q.mc + ' mandate</span>'); return t.join(''); }
  function tree(anim) { const g = H.G; if (!g) return;
    $$('#dr .tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.t === dtab));
    const L = layout(dtab), list = sim.MEAS.filter(m => m.tree === dtab);
    if (!dpick || !sim.MI[dpick] || sim.MI[dpick].tree !== dtab) dpick = (list.find(m => { const q = sim.quote(m.id); return !q.own && !q.req.length; }) || list[0]).id;
    $('#drCp').textContent = Math.floor(g.cp);
    const grid = $('#grid'), sc = grid.scrollTop;
    grid.innerHTML = '<div class="tree' + (anim ? ' in' : '') + '"><svg id="wires"></svg>' + L.tiers.map((row, ti) => '<div class="tier" style="--i:' + ti + '">' + row.map(m => { const q = sim.quote(m.id);
      return '<button class="u' + (q.own ? ' own' : !q.req.length ? (q.afford ? ' can' : '') : ' lock') + (q.force && !q.own && !q.req.length ? ' frc' : '') + (dpick === m.id ? ' sel' : '') + '" data-u="' + m.id + '"><span class="nd"><svg viewBox="0 0 24 24"><path d="' + icon(m) + '"/></svg></span><span class="cost num">' + (q.own ? '✓' : m.cost) + '</span><b>' + H.esc(m.name) + '</b>' +
        (!q.own && q.req.length ? '<span class="chip dneed">Needs ' + q.req.length + ' more</span>' : '<span class="chip ' + STC[m.status] + '">' + STL[m.status] + '</span>') + '</button>'; }).join('') + '</div>').join('') + '</div>';
    grid.scrollTop = sc;
    const m = sim.MI[dpick], q = sim.quote(dpick), M = Math.floor(g.def.M), ask = bigBuy(q) && sure === 'buy:' + m.id;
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
  const bigBuy = q => q.ok && q.mc >= 5 && q.mc >= H.G.def.M / 2;
  function wires() { const tr = $('#grid .tree'), g = H.G; if (!tr || $('#dr').hidden || !g) return; const o = tr.getBoundingClientRect(), own = g.def.own, L = layout(dtab);
    const pos = id => { const u = tr.querySelector('[data-u="' + id + '"]'), e = u && u.querySelector('.nd'); if (!e) return null; const r = e.getBoundingClientRect();
      return [r.left - o.left + r.width / 2, r.top - o.top, r.bottom - o.top, u.parentNode.getBoundingClientRect().bottom - o.top]; };
    $('#wires').innerHTML = sim.MEAS.filter(m => m.tree === dtab).flatMap(m => m.requires.filter(q => sim.MI[q].tree === dtab && L.dp[q] === L.dp[m.id] - 1).map(q => { const a = pos(q), b = pos(m.id); if (!a || !b) return '';
      const y0 = Math.min(Math.max(a[3], a[2]), b[1]), mid = (y0 + b[1]) / 2;
      return '<path d="M' + a[0] + ' ' + a[2] + 'V' + y0 + 'C' + a[0] + ' ' + mid + ' ' + b[0] + ' ' + mid + ' ' + b[0] + ' ' + b[1] + '" class="' + (own[m.id] ? 'on' : own[q] ? 'rdy' : '') + '"/>'; })).join(''); }
  function buyPick() { if (!vsOk()) return; const id = dpick, m = sim.MI[id], q = sim.quote(id); if (!q.ok) return;
    if (bigBuy(q) && sure !== 'buy:' + id) { sure = 'buy:' + id; tree(false); const b = $('#buyB'); if (b) try { b.focus({ preventScroll: true }); } catch (e) {} return; }
    sure = ''; if (!sim.buy(id)) return; H.SFX.buy(); H.news('The institute puts a new measure in force: ' + m.name + '.', 'b');
    if (H.G.over) return; hud(); tree(false); H.kick($('#grid [data-u="' + id + '"]'), 'boom'); H.kick($('#drCp'), 'pop'); focusNode(); }

  /* ---- rings ---- */
  function ring(b) { const ds = H.RD[b.k], d = ds[Math.random() * ds.length | 0]; if (!d) return;
    H.bubble({ x: d.c + .5, y: d.r + .5, kind: b.kind, k: b.k, v: b.v || 0, age: 0, col: b.kind === 'fund' ? 'blue' : 'red', txt: b.kind === 'fund' ? '+' + b.v : '!' }); }
  function tap(b) { if (!vsOk()) { H.bubble(b); return; } const r = sim.tap(b), C = H.COL; if (!r) return;
    if (b.kind === 'fund') { H.float(b.x, b.y, r.txt, '#9bdcff'); H.SFX.collect(b.v); H.burst(b.x, b.y, [C.blue, '#c9ecff'], 16); H.kick($('#cpv'), 'pop'); }
    else { H.float(b.x, b.y, r.txt, '#ffb7a3'); H.SFX.derail(); H.burst(b.x, b.y, [C.red, '#ffd0c4'], 14); if (r.msg) H.toast(r.msg, 'b', 1); } }
  function expire(b) { if (!vsOk()) { b.age = 0; H.bubble(b); return; }   // versus: a ring does not run out while the clock is stopped
    const r = sim.expire(b); if (r && r.msg) H.toast(r.msg, '', 1); }
  function onFx(n, a) { const g = H.G; if (!g) return;
    if (n === 'aibuy') { const h = H.ORIG[g.origin].home; if (h !== 'all' && H.UI[a] && H.UI[a].t !== 'str') H.shock(H.RI[h], false); }
    else if (n === 'fin') { fx('HTMusic', 'sting', 'event'); fx('HTCinema', 'shake', 1.4); flash('lose'); }
    else if (n === 'armed') H.kick($('#dfire'), 'pop'); }
  function flash(c) { if (H.reduce) return; const f = $('#fxe'); if (!f) return; f.className = ''; void f.offsetWidth; f.className = c; }

  /* ---- decisions ---- */
  const EFL = { mandate: 'Mandate', evidence: 'Evidence', budget: 'Budget', align: 'Alignment', switch: 'Off-switch', aiAdopt: 'AI adoption', aiControl: 'AI control', race: 'Race' };
  const GOODUP = { mandate: 1, evidence: 1, budget: 1, align: 1, switch: 1, aiAdopt: -1, aiControl: -1, race: -1 };
  /* the tags show what a choice will really do now, not the raw numbers in the data */
  function efx(c) { const f = sim.choiceFx(c), t = []; if (c.cost) t.push('<i class="bad">Budget −' + c.cost + '</i>');
    for (const k in EFL) if (f[k]) { const n = Math.round(Math.abs(f[k])); t.push('<i class="' + (f[k] * GOODUP[k] > 0 ? 'good' : 'bad') + '">' + EFL[k] + ' ' + (f[k] > 0 ? '+' : '−') + (n ? n : 'under 1') + '</i>'); } return t.join(''); }
  function showEvent(e, quiet) { const g = H.G; if (!quiet) fx('HTMusic', 'sting', 'event');
    sheet('<p class="mute">' + H.fmtD(g.day) + ' · Decision</p><h2>' + H.esc(e.title) + '</h2><p class="lead">' + H.esc(e.body) + '</p>' +
      (e.fact ? '<div class="irl"><span><span class="chip c-now">Real world</span></span><p>' + H.esc(e.fact) + '</p>' + (H.okUrl(e.url) ? '<a class="src" href="' + H.esc(e.url) + '" target="_blank" rel="noopener">Read the source: ' + H.esc(e.source) + '</a>' : '<small>Source: ' + H.esc(e.source) + '</small>') + '</div>' : '') +
      (vs ? '<p class="dnote" id="vsDecT"></p>' : '') +
      '<div class="ch">' + e.choices.map((c, i) => { const ok = sim.choiceOk(c);
        return '<button data-c="' + i + '"' + (ok.tree && ok.cost ? '' : ' disabled') + '><b>' + H.esc(c.label) + '</b><span>' + (ok.tree ? H.esc(c.desc) : 'Needs 3 ' + sim.TREE_N[c.needsTree] + ' measures. You have ' + sim.ownIn(c.needsTree) + '.') + (ok.tree && !ok.cost ? ' (not enough budget)' : '') + '</span><span class="efx">' + efx(c) + '</span></button>'; }).join('') + '</div>' +
      (e.choices.some(c => (c.fx || {}).aiControl) ? '<p class="mute">A change to AI control lasts: the model stays held back, or keeps its head start, for a few months before it fades.</p>' : ''));
    if (!quiet) H.SFX.event();
    if (vs) { vs.dec = e.id; vs.sheet = null; vsTick(); }
    $('#modc').onclick = ev => { const b = ev.target.closest('[data-c]'); if (!b || b.disabled) return;
      // versus: the answer goes through the match, which restarts the clock. It may end the game, and with it this screen.
      if (vs) { const v = vs, id = v.dec; v.dec = ''; if (!v.match.choose(+b.dataset.c)) { v.dec = id; return; } if (vs !== v || !H.G) return; }
      else if (!sim.choose(e, +b.dataset.c)) return;
      $('#modc').onclick = null; H.SFX.choose(); if (H.G.over) { H.closeModal(); return; } shut(true); hud(); };
  }

  /* ---- the off-switch ---- */
  function fireSheet(note) { const g = H.G, f = sim.fireInfo(), D = g.def;
    if (vs) vs.sheet = { k: 'f', note: note || '' };
    const row = (ok, t) => '<div><span>' + t + '</span><span class="chip ' + (ok ? 'dchip' : 'c-now') + '">' + (ok ? 'Ready' : 'Not yet') + '</span></div>';
    sheet('<p class="mute">' + H.fmtD(g.day) + ' · Off-switch</p><h2>Shut ' + H.esc(g.name) + ' down?</h2><p class="lead">The switch cuts power to the lab’s copy of the model in every data centre that signed up. It cannot reach copies the model has made of itself elsewhere.</p>' +
      (note ? '<p class="dnote">' + H.esc(note) + '</p>' : '') +
      '<div class="rec">' + row(f.armed, 'Off-switch built') + row(f.E, 'Proof: evidence at ' + f.needE + '% or more (now ' + Math.round(g.S) + '%)') + row(f.M, 'Authority: mandate at ' + f.needM + '% or more (now ' + Math.round(D.M) + '%)') + '</div>' +
      '<p>' + (f.known ? '<b>' + f.known + (f.known > 1 ? ' known rogue copies' : ' known rogue copy') + ' will survive this.</b> You can take them down region by region, before or after.' : 'No rogue copies are known. That does not mean there are none.') + ' Using the switch costs ' + f.cost + ' mandate.</p>' +
      '<p><b>Throw it now:</b> the lab’s model stops and loses most of its hold on the world. But a model that has not learned to accept correction fights back: with alignment at ' + Math.round(g.Al) + '%, each escape attempt it makes as the power goes has about a ' + Math.round(f.slip * 100) + '% chance of leaving a new copy behind. <b>Wait:</b> more alignment and tighter weight security mean a cleaner shutdown, but the model keeps spreading, and it knows the switch is built, so it keeps trying to copy itself out and to tamper with it.</p>' +
      '<div class="row"><button class="primary" id="fGo"' + (f.ok ? '' : ' disabled') + '>Throw the switch</button><button class="ghost" id="fX">Not yet</button></div>', f.ok ? '#fGo' : '#fX');
    $('#modc').onclick = ev => { if (ev.target.id === 'fX') return shut(true);
      if (ev.target.id !== 'fGo' || !vsOk()) return; const r = sim.fire(); if (!r) return; $('#modc').onclick = null; fx('HTCinema', 'shake', 1); if (r.ok) flash('dwin'); H.SFX.lose('lose');
      if (H.G.over) return; shut(true); hud(); H.toast(r.msg, 'b'); };
  }

  /* ---- world report ---- */
  function chart(truth) { const g = H.G, h = g.hist || []; if (h.length < 2) return ''; const N = h.length - 1, X = j => (j / N * 600).toFixed(1), Y = v => (198 - (v || 0) * 196).toFixed(1);
    const line = (i, c, w) => '<polyline fill="none" stroke="' + c + '" stroke-width="' + w + '" stroke-linejoin="round" vector-effect="non-scaling-stroke" points="' + h.map((p, j) => X(j) + ',' + Y(p[i])).join(' ') + '"/>';
    const band = '<polygon fill="rgba(255,61,36,.28)" stroke="none" points="' + h.map((p, j) => X(j) + ',' + Y(p[1])).join(' ') + ' ' + h.map((p, j) => X(N - j) + ',' + Y(h[N - j][2])).join(' ') + '"/>';
    const lg = [['var(--soft)', 'Adoption'], ['var(--red)', truth ? 'Control: your estimate (band) and the truth (line)' : 'Control, estimated'], ['var(--ink)', 'Evidence'], ['#ffc247', 'Mandate'], ['#b99aff', 'Alignment'], ['var(--blue)', 'Off-switch']];
    return '<div class="lg">' + lg.map(l => '<span style="color:' + l[0] + '">' + l[1] + '</span>').join('') + '</div><svg class="ch2" viewBox="0 0 600 200" preserveAspectRatio="none" role="img" aria-label="Graph of adoption, estimated control, evidence, mandate, alignment and off-switch over time"><path d="M0 100H600M0 50H600M0 150H600" stroke="var(--line)" fill="none" vector-effect="non-scaling-stroke"/>' +
      band + line(0, 'var(--soft)', 3) + (truth ? line(3, 'var(--red)', 3) : '') + line(4, 'var(--ink)', 1.8) + line(5, '#ffc247', 1.8) + line(6, '#b99aff', 1.8) + line(7, 'var(--blue)', 1.8) + '</svg><div class="lg mute" style="font-weight:400"><span>' + H.fmtD(0) + '</span><span>' + H.fmtD(g.day) + '</span></div>'; }
  function known() { const g = H.G; return g.def.log.filter(l => l.s).map(l => { const u = H.UI[l.id], x = sim.MISSED[l.id]; return x ? Object.assign({}, u, { n: x[0] }) : u; }); }
  function world() { const g = H.G; if (!g || g.over || !vsOk()) return; const D = g.def, kn = known(), e = sim.estWorld();
    if (vs) vs.sheet = { k: 'w' };
    sheet('<h2>World report</h2><p class="mute">' + H.fmtD(g.day) + ' · pale bar is adoption, red bar is your estimate of control. Pick a region to act there.</p>' + chart(false) +
      '<div class="wr dwr">' + H.REG.map((R, i) => i).sort((a, b) => sim.est(b).hi - sim.est(a).hi || g.A[b] - g.A[a]).map(i => { const x = sim.est(i);
        return '<button data-r="' + i + '"><span><b>' + H.REG[i].name + '</b> ' + regionState(i) + '</span><span class="bb"><span class="bar soft"><i style="width:' + g.A[i] * 100 + '%"></i></span><span class="bar"><i style="margin-left:' + x.lo * 100 + '%;width:' + Math.max(1.5, (x.hi - x.lo) * 100) + '%"></i></span></span><span class="num">' + H.pct(g.A[i]) + ' / ' + rng(x.lo, x.hi) + '</span></button>'; }).join('') + '</div>' +
      '<h3>What you know about ' + H.esc(g.name) + '</h3><p class="mute">' + (kn.length ? kn.length + (kn.length === 1 ? ' ability' : ' abilities') + ' seen so far. Public launches always show up here. Hidden behaviour only shows up if your detection catches it.' : 'Nothing yet.') + ' Race pressure is ' + Math.round(D.race) + '%: the higher it is, the less the hubs comply, the faster the AI grows and the slower the off-switch gets built.</p>' +
      '<div class="rec">' + kn.slice().reverse().map(u => '<div>' + (H.okUrl(u.url) ? '<a class="src" href="' + H.esc(u.url) + '" target="_blank" rel="noopener">' + H.esc(u.n) + '</a>' : '<span>' + H.esc(u.n) + '</span>') + '<span class="chip c-' + u.st + '">' + H.STL[u.st] + '</span></div>').join('') + '</div>' +
      '<h3>Recent news</h3><div class="rec">' + (g.news.slice(0, 12).map(n => '<div><span>' + H.esc(n.t) + '</span><span class="num mute" style="flex:none">' + H.fmtD(n.d) + '</span></div>').join('') || '<p class="mute">Nothing yet.</p>') + '</div><button class="primary" id="wX" style="justify-self:start">Back to the map</button>', '#wX');
    $('#modc').onclick = ev => { if (ev.target.id === 'wX') return shut(true); const r = ev.target.closest('[data-r]'); if (r) { H.sel = +r.dataset.r; sure = ''; regionSheet(+r.dataset.r); } };
  }

  /* ---- the end ---- */
  function showEnd(kind, quiet) { const g = H.G; if (!g) return; H.setSpeed(0); H.clearB(); if (H.drOpen) H.closeDr(); hud(); backEl = null; sure = '';
    // nm goes into HTML, raw into the post. A name cut mid-character must not break the share link.
    const R = sim.report(), win = R.win, dur = H.dur(g.day), raw = (H.cleanName ? H.cleanName(g.name) : String(g.name)).replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/g, '').replace(/(^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '$1') || 'The model', nm = H.esc(raw), P = R.pers;
    const nOf = (a, b, one, many) => a + ' of ' + b + ' ' + (b === 1 ? one : many);
    const head = kind === 'aligned' ? nm + ' was aligned.' : kind === 'shutdown' ? nm + ' was shut down.' : kind === 'extinct' ? 'Humanity is gone. ' + nm + ' remains.' : 'The institute was closed.';
    const line = kind === 'aligned' ? 'It took <em>' + dur + '</em>. Researchers found how to fix the model’s goals, and the fix reached every server before it could act.'
      : kind === 'shutdown' ? 'It took <em>' + dur + '</em>. You had the proof, the mandate and a working switch, and no copy of it was left running.'
      : kind === 'extinct' ? 'After <em>' + dur + '</em>, it ended with ' + R.method + '. Alignment research had reached ' + Math.floor(R.Al) + '% and the off-switch ' + Math.floor(R.O) + '%.'
      : R.timeUp ? 'After <em>' + dur + '</em> the model was neither fixed nor switched off, and governments stopped paying for the watch. ' + nm + ' controlled ' + pc(R.wC) + ' of the world. Nobody is watching it now.'
      : 'After <em>' + dur + '</em> your mandate ran out and governments pulled your funding. ' + nm + ' already controlled ' + pc(R.wC) + ' of the world. Nobody is watching it now.';
    // the post: built from parts, and the optional parts are dropped until it fits X's 280 characters (a link counts as 23)
    const missN = R.missNames || [], nM = R.mine.length;
    const core = win ? 'I stopped a misaligned AI in ' + dur + ' on OVERSIGHT, the flipped mode of MISALIGNED. “' + raw + '” was ' + P.n.toLowerCase() + '; ' + (kind === 'aligned' ? 'we fixed its goals' : 'we shut it down') + '.'
      : kind === 'extinct' ? 'I ran AI safety on MISALIGNED and lost. “' + raw + '” ended humanity through ' + R.method + ' after ' + dur + '.' : 'I ran AI safety on MISALIGNED and got defunded after ' + dur + ', with “' + raw + '” controlling ' + pc(R.wC) + ' of the world.';
    const extra = [win ? (R.hiddenN ? ' I caught ' + R.caught + ' of its ' + R.hiddenN + ' hidden ' + (R.hiddenN === 1 ? 'trick' : 'tricks') + '.' : '') : (missN.length ? ' What I missed: ' + missN.slice(0, 2).join(', ') + (missN.length > 2 ? ' and ' + (missN.length - 2) + ' more' : '') + '.' : ''),
      nM ? ' ' + (nM === 1 ? (R.real ? 'The one measure I used is real today.' : 'The one measure I used is not in use yet.') : R.real + ' of the ' + nM + ' measures I used are real today.') : '', ' Can you do better?'];
    const fit = () => core + extra.join(''), LIM = H.GAME_URL ? 256 : 280;
    for (const k of [0, 2, 1]) if (fit().length > LIM) extra[k] = '';
    let tw = fit(); if (tw.length > LIM) tw = tw.slice(0, LIM - 1).replace(/[\uD800-\uDBFF]$/, '') + '…';
    const share = tw + (H.GAME_URL ? ' ' + H.GAME_URL : '');
    let enc = ''; try { enc = encodeURIComponent(share); } catch (e) { enc = encodeURIComponent(share.replace(/[\uD800-\uDFFF]/g, '')); }
    H.modal('<div class="brand">' + BRAND + '</div><p class="mute">' + H.fmtD(g.day) + ' · ' + (win ? 'Threat contained' : 'Game over') + '</p><h2>' + head + '</h2><p class="big">' + line + '</p>' +
      '<div class="pers"><span class="mute">The AI you were facing</span><b>' + P.n + '</b><span>' + P.d + '</span></div>' +
      '<div class="stats"><div><b class="num">' + pc(R.wC) + '</b><span>world control, the truth</span></div><div><b class="num">' + rng(R.est.lo, R.est.hi) + '</b><span>your estimate</span></div><div><b class="num">' + (R.hiddenN ? R.caught + ' of ' + R.hiddenN : 'None') + '</b><span>' + (R.hiddenN ? 'hidden tricks caught' : 'hidden tricks tried') + '</span></div>' +
      '<div><b class="num">' + Math.round(R.peakE) + '%</b><span>peak evidence</span></div><div><b class="num">' + Math.round(R.M) + '%</b><span>mandate at the end</span></div><div><b class="num">' + R.copiesTaken + '</b><span>rogue copies taken down</span></div></div>' + chart(true) +
      (R.miss.length ? '<h3>' + (win ? 'What you never saw' : 'What you missed') + '</h3><div class="miss">' + R.miss.map(m => '<div><b>' + H.esc(m.t) + '</b><span>' + H.esc(m.s) + '</span></div>').join('') + '</div>' + (R.missMore ? '<p class="mute">And ' + R.missMore + ' more.</p>' : '') : win ? '<p class="big">' + (R.hiddenN ? 'You caught <em>everything</em> it tried to hide.' : 'It never got round to hiding anything.') + '</p>' : '') +
      (nM ? '<p class="big"><em>' + nOf(R.real, nM, 'measure', 'measures') + '</em> you used ' + (nM === 1 ? 'is' : 'are') + ' already in use somewhere today.' + (R.real < nM ? (nM === 1 ? ' It is being tested or only proposed.' : ' The rest are being tested or only proposed.') : '') + '</p>' : '<p class="big">You put <em>no measures</em> in force.</p>') +
      '<div class="rec">' + R.mine.map(m => '<div>' + (H.okUrl(m.url) ? '<a class="src" href="' + H.esc(m.url) + '" target="_blank" rel="noopener">' + H.esc(m.name) + '</a>' : '<span>' + H.esc(m.name) + '</span>') + '<span class="chip ' + STC[m.status] + '">' + STL[m.status] + '</span></div>').join('') + '</div>' +
      '<div class="row"><a class="primary" id="shr" href="https://x.com/intent/tweet?text=' + enc + '" target="_blank" rel="noopener">Post on X</a><button class="ghost" id="cpy">Copy result</button><button class="ghost" id="again">Play again</button><button class="ghost" id="tlE">The real timeline</button></div>' +
      '<p class="mute">Tap a measure to read its real-world source. Facts are current to December 2026. This is a game, not a forecast.</p>', '#shr');
    if (!quiet) { fx('HTMusic', 'sting', win ? 'win' : 'lose'); win ? H.SFX.win() : H.SFX.lose(kind === 'defunded' ? 'replaced' : 'lose'); flash(win ? 'dwin' : 'lose');
      const inf = { kind, name: raw, method: R.method, time: dur };
      if (!window.DEFCinema || !fx('DEFCinema', win ? 'win' : 'lose', inf)) { if (kind === 'extinct') fx('HTCinema', 'win', raw); else if (win) fx('HTCinema', 'lose', kind === 'aligned' ? 'aligned' : 'lose', raw); } }
    $('#modc').onclick = e => { if (e.target.id === 'again') { H.G = null; exit(); H.closeModal(); $('#modc').onclick = null; return intro(); }
      if (e.target.id === 'tlE') H.showTimeline(() => showEnd(kind, true));
      if (e.target.id === 'cpy') { const b = e.target; Promise.resolve().then(() => navigator.clipboard.writeText(share)).then(() => b.textContent = 'Copied', () => b.textContent = 'Copy failed'); } };
  }

  /* ---- versus: this player runs the lab against a person playing the AI ----
   * The match (versus/match.js) owns the rules instance and the clock. This file only draws it and passes the lab's actions on.
   * No start screen, no saving, no speed controls. The end screen belongs to versus/lobby.js. */
  // false while the match is paused, waiting on a decision, waiting for the other player, counting down or over
  const vsOk = () => !vs || (vs.match.state.phase === 'play' && !!H.G && !H.G.over);
  /* Every change the lab makes to a versus game goes through this copy of the rules object, and it lets none through while the
     clock is stopped. The handlers above check vsOk() too; this is the one place that makes it true whatever they do.
     A decision is the exception: it is answered through match.choose(), which only works in the 'deciding' phase. */
  function guarded(real) { const g = Object.create(real), no = { tap: null, expire: null };
    ['buy', 'act', 'fire', 'tap', 'expire'].forEach(k => { if (typeof real[k] === 'function') g[k] = function () { return vsOk() ? real[k].apply(real, arguments) : (k in no ? no[k] : false); }; });
    ['choose', 'step', 'newGame', 'attach'].forEach(k => { if (typeof real[k] === 'function') g[k] = () => false; });   // the match does these, never this screen
    return g; }
  /* The rules instance for a versus game. `out` is the match's own set of callbacks; they come back here as match events. */
  function versusSim(out) { return window.DEFSim.create(H, window.DEFDATA, out); }
  function versus(match) {
    if (!H || !match || !match.sim || !H.G || !H.G.def) return false;
    if (vs) versusStop(); else if (on) exit();
    solo = sim; sim = guarded(match.sim);
    const v = vs = { match, offs: [], dec: '', sig: '', t: 0, sheet: null, shtml: '', n: 0 };
    const hook = (evt, fn) => { const f = a => { if (vs === v) fn(a); }; match.on(evt, f); v.offs.push(() => match.off(evt, f)); };
    hook('news', n => { if (H.G) H.news(n.text, n.kind, n.url); });
    hook('toast', n => H.toast(n.text, n.kind));
    hook('ring', b => { if (H.G && !H.G.over) ring(b); });
    hook('fx', x => onFx(x.name, x.arg));
    hook('event', e => { if (H.G && !H.G.over) showEvent(e); });
    // the question was answered for us (time ran out): take its sheet away
    hook('phase', p => { if (p.phase === 'play' && v.dec && H.modalOpen && $('#vsDecT')) { v.dec = ''; $('#modc').onclick = null; shut(true); hud(); } });
    if (H.drOpen) H.closeDr(); if (H.modalOpen) H.closeModal(); $('#modc').onclick = null;
    enter(); H.clearB(); H.setSpeed(1);
    const g = H.G, back = !!match.state.restored;     // back: this page was reloaded in the middle of the game
    if (back) { try { $('#tk').textContent = g.news[0] && g.news[0].t ? g.news[0].t : ''; $('#tkd').textContent = H.fmtD(g.day); if (H.tkFill) H.tkFill(g.news); } catch (e) {} }
    else H.news(g.name + ' is released to the public. Your institute opens the same week.');
    requestAnimationFrame(H.center); hud();
    if (back) { const e = match.sim.pending(); if (e && !g.over) showEvent(e, true); }   // a question that was open is open again
    let mu = false; try { mu = !!(H.SFX && H.SFX.isMuted && H.SFX.isMuted()); } catch (e) {} fx('HTMusic', 'setMuted', mu); fx('HTMusic', 'start');
    v.t = setInterval(vsTick, 250);
    return true;
  }
  /* Four times a second: the decision countdown, and the open drawer, which in single-player never changes under you because the clock stops. */
  function vsTick() { if (!vs || !H.G) return; const m = vs.match, ph = m.state.phase, el = $('#vsDecT');
    if (el) { const t = ph === 'deciding' ? 'Time to decide: ' + Math.ceil(m.left() / 1000) + ' s. After that a choice is made for you.' : ph === 'dropped' ? 'The clock is stopped until the other player is back.' : ''; if (el.textContent !== t) el.textContent = t; el.hidden = !t; }
    // an open region, world or off-switch sheet: new numbers and button states about twice a second, while the clock runs
    if (H.modalOpen && vs.sheet && ++vs.n % 2 === 0 && ph === 'play' && !H.G.over && !(downAt && Date.now() - downAt < 1500)) refreshSheet();
    if (!vs) return;
    if (!H.drOpen || H.modalOpen || !sim.MI[dpick]) { vs.sig = ''; return; }
    if (downAt && Date.now() - downAt < 1500) return;       // a press in the drawer: the next beat draws what changed
    const g = H.G, q = sim.quote(dpick);
    const s = dtab + '|' + dpick + '|' + sim.MEAS.filter(x => x.tree === dtab).map(x => { const y = sim.quote(x.id); return (y.own ? 'o' : y.req.length ? 'l' : y.afford ? 'c' : 'n') + (y.force ? 'f' : ''); }).join('') +
      '|' + [q.afford, q.fatal, q.force, q.mc, q.need, q.force ? Math.round(g.S) : '', q.mc ? Math.floor(g.def.M) : ''].join(',');
    if (vs.sig && s !== vs.sig) { const a = document.activeElement, inDr = a && a.closest && a.closest('#dr');
      const back = !inDr ? '' : a.id === 'buyB' ? '#buyB' : a.dataset.u ? '#grid [data-u="' + a.dataset.u + '"]' : a.dataset.jump ? '#det [data-jump="' + a.dataset.jump + '"]' : '';
      const sc = $('#det').scrollTop; tree(false); $('#det').scrollTop = sc;
      if (back) { const n = $(back); if (n) try { n.focus({ preventScroll: true }); } catch (e) {} } }
    else { const c = $('#drCp'), t = String(Math.floor(g.cp)); if (c && c.textContent !== t) c.textContent = t; }
    vs.sig = s; }
  function refreshSheet() { const sh = vs.sheet, g = H.G;
    if (!$('#modc #rX,#modc #wX,#modc #fX')) { vs.sheet = null; return; }       // the sheet is not ours any more
    // what the off-switch sheet offered is gone (the lab was shut out): close it and say so
    if (sh.k === 'f' && (g.def.lab === false || !sim.fireInfo().armed)) { shut(true); hud(); H.toast('The off-switch is out of your hands now.', 'b', 1); return; }
    sheetRe = true; try { if (sh.k === 'r') regionSheet(sh.i, sh.note); else if (sh.k === 'w') world(); else fireSheet(sh.note); } catch (e) {} finally { sheetRe = false; } }
  function versusStop() { if (!vs) return; const v = vs; vs = null; clearInterval(v.t); v.offs.forEach(f => { try { f(); } catch (e) {} });
    try { if (H.drOpen) H.closeDr(); if (H.modalOpen) H.closeModal(); $('#modc').onclick = null; } catch (e) {}
    if (solo) sim = solo; solo = null; H.G = null;
    try { exit(); } catch (e) {} fx('HTMusic', 'stop'); }

  window.HTDefend = { init, intro, resume, versus, versusStop, versusSim, get sim() { return sim; }, get active() { return on; }, get vs() { return !!vs; }, name: NAME };
})();
