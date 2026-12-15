/* Versus: the AI player's game screen.
 * This browser does not run the rules. It draws match.view (what the lab's browser says the AI may know) and sends commands.
 * It plugs into the shared page the way defend/defend.js does: core.mode(api), with a G-shaped object built from the view
 * so the page's own map, ticker and top bar keep working.
 *
 * Public: window.VSAiView = { init(core), start(match), stop(), active }
 *   init(core)    once, with window.HTCore. Builds this screen's own elements (hidden until start).
 *   start(match)  a VSMatch on the AI side: match.view, match.state, match.cmd(type, args), match.on/off.
 *                 Takes over the page until stop(). Safe to call again with a new match.
 *   stop()        gives the page back exactly as it was found.
 * Text that comes over the wire (names, reasons, news) is only ever written as text, never as HTML.
 */
(function () {
  'use strict';
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  let H = null, M = null, on = false, built = false;
  let G = null, V = null, prevG = null, ownVs = false, saved = null, hooks = [];
  let tab = 'cap', pick = null, busy = '', fail = null, treeSig = '', depC = null;
  let infoSel = -2, infoRefs = null, cur = null, lastM = null, opBusy = {}, lastDay = -1;

  const $ = s => document.querySelector(s), $$ = s => document.querySelectorAll(s);
  const has = (o, k) => !!o && typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
  const fx = (o, f, ...a) => { try { const m = window[o]; return m && m[f] && m[f](...a); } catch (e) {} };
  const safe = f => function () { try { return f.apply(null, arguments); } catch (e) { try { console.error(e); } catch (x) {} } };
  const num = (v, d) => typeof v === 'number' && isFinite(v) ? v : d || 0;
  const c01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
  const esc = s => H.esc(s == null ? '' : s);
  const cap1 = s => { s = String(s || ''); return s.charAt(0).toUpperCase() + s.slice(1); };
  const days = n => n + (n === 1 ? ' day' : ' days');
  const TABS = ['cap', 'dep', 'phy', 'str'];
  const INFO0 = 'Tap a region to see it and act there. Red rings are spare compute.';
  /* reasons the match itself gives for refusing a command. Anything else is the rules' own sentence. */
  const WHY = { phase: 'The clock is stopped. Try again when it runs.', timeout: 'No answer from the lab. Try again.', rate: 'Too fast. Try again in a moment.',
    gone: 'Too late. It is gone.', over: 'The game is over.', bad: 'That did not work.', error: 'That did not work.' };
  const whyTxt = r => { const w = r && typeof r.why === 'string' ? r.why : ''; return has(WHY, w) ? WHY[w] : w ? w.slice(0, 140) + (/[.!?]$/.test(w) ? '' : '.') : 'That did not work.'; };
  const say = (t, k) => { try { H.toast(String(t), k || '', 1); } catch (e) {} };
  function send(type, args) {
    try { const p = M && typeof M.cmd === 'function' ? M.cmd(type, args) : null;
      return Promise.resolve(p).then(r => r && typeof r === 'object' ? r : { ok: false, why: 'error' }, () => ({ ok: false, why: 'error' })); }
    catch (e) { return Promise.resolve({ ok: false, why: 'error' }); } }

  /* ---- this screen's own elements. Built once, hidden by CSS and by [hidden] unless body.vsai is set. ---- */
  function init(core) {
    if (!core || typeof core.mode !== 'function') return false;
    H = core; if (built) return true; built = true;
    const foot = $('.foot .meters');
    if (foot && !$('#vmeters')) {
      const s = document.createElement('section'); s.className = 'meters'; s.id = 'vmeters';
      const m = (id, label, cls, st) => '<div class="m" id="' + id + '"><div><span>' + label + '</span><b class="num">0%</b></div><div class="bar ' + cls + '"><i' + (st ? ' style="' + st + '"' : '') + '></i></div></div>';
      const sl = (long, short) => '<span class="lw">' + long + '</span><span class="ln">' + short + '</span>';   // the page shows .ln instead of .lw on narrow screens
      s.innerHTML = m('vA', 'Adoption', 'soft') + m('vC', 'Control', '') + m('vE', 'Evidence', '', 'background:var(--ink)') + m('vM', 'Mandate', 'amb') + m('vL', sl('Alignment', 'Align'), 'vio') + m('vO', sl('Off-switch', 'Switch'), 'blu') +
        m('vR', 'Race', '', 'background:linear-gradient(90deg,#4d6172,#8195a6)') + m('vF', sl('Fix rollout', 'Fix'), 'vio') + m('vX', sl('Extinction', 'The end'), '');
      foot.after(s); $('#vF').hidden = true; $('#vX').hidden = true;
    }
    const cpb = $('.top .cpb');
    if (cpb && !$('#vInc')) { const i = document.createElement('small'); i.id = 'vInc'; i.className = 'num'; i.hidden = true; cpb.append(i); }
    const spd = $('.top .spd');
    if (spd && !$('#vLow')) {
      const mk = (id, txt) => { const b = document.createElement('button'); b.id = id; b.className = 'ghost'; b.hidden = true; b.textContent = txt; spd.before(b); return b; };
      mk('vLow', 'Lie low').onclick = safe(() => { if (on && !H.modalOpen) doOp('low'); });
      mk('vEnd', 'Start the end').onclick = safe(() => { if (on && !H.modalOpen && G && !G.over) endSheet(); });
    }
    // the drawer is shared with the main game; while this screen is on, its clicks are handled here
    const dr = $('#dr');
    if (dr) dr.addEventListener('click', safe(e => { if (!on) return; if (e.target.closest('#drX')) return;
      const stale = e.defaultPrevented; e.stopPropagation(); if (stale) return;   // a tap that ended a scroll
      const t = e.target.closest('.tabs button'), u = e.target.closest('[data-u]'), j = e.target.closest('[data-jump]');
      if (t && TABS.indexOf(t.dataset.t) >= 0) { tab = t.dataset.t; pick = null; tree(true); H.SFX.tick(); }
      else if (u && has(H.UI, u.dataset.u)) { pick = u.dataset.u; tree(false); H.SFX.tick(); focusNode(); }
      else if (j && has(H.UI, j.dataset.jump)) { pick = j.dataset.jump; tab = H.UI[pick].t; tree(true); H.SFX.tick(); focusNode(); }
      else if (e.target.closest('#buyB')) buyPick(); }), true);
    // F collects the oldest ring, so the screen can be played without a pointer
    document.addEventListener('keydown', safe(e => { if (!on || H.modalOpen || H.drOpen || !G || G.over || e.ctrlKey || e.metaKey || e.altKey || (e.key !== 'f' && e.key !== 'F')) return;
      const t = e.target; if (t && t.closest && t.closest('input,textarea,select')) return; const b = H.takeB(); if (b) tap(b); }));
    const info = $('#info');
    if (info) info.addEventListener('click', safe(e => { if (!on) return; const b = e.target.closest('[data-op]'); if (b && H.sel >= 0) doOp(b.dataset.op, H.sel); }));
    return true;
  }
  const api = { step() {}, hud, info, tap, expire, tree, wires, world };

  /* ---- a G-shaped object for the page: true adoption and control, straight from the view. Kept as one object so the map's own effects can compare days. ---- */
  function blankG() { const z = () => H.REG.map(() => 0);
    return { v: 1, vs: 1, name: 'Your model', origin: 'sv', diff: 'norm', day: 0, cp: 0, S: 0, O: 0, Al: 0, R: 0, oOn: true, own: {}, A: z(), C: z(), L: H.REG.map(() => false),
      seen: {}, ms: {}, news: [], hist: [], over: null, fin: null, backup: false, slowUntil: 0, peakS: 0, started: true }; }
  function sync(v) {
    if (!G) G = blankG();
    const st = M && M.state || {}, ai = st.ai || {}, N = H.REG.length;
    if (v && typeof v === 'object') V = v;
    const nm = V && typeof V.name === 'string' && V.name ? V.name : typeof ai.name === 'string' ? ai.name : '';
    G.name = (H.cleanName ? H.cleanName(nm) : String(nm).slice(0, 18)) || 'Your model';
    const og = V && has(H.ORIG, V.origin) ? V.origin : has(H.ORIG, ai.origin) ? ai.origin : G.origin; G.origin = has(H.ORIG, og) ? og : 'sv';
    if (!V) return;
    const arr = (a, f) => { const o = []; for (let i = 0; i < N; i++) o.push(f(Array.isArray(a) ? a[i] : undefined)); return o; };
    G.day = Math.max(0, Math.floor(num(V.day))); G.cp = Math.max(0, num(V.cp)); G.diff = has(H.DIFF, V.diff) ? V.diff : 'norm';
    G.A = arr(V.A, x => c01(num(x))); G.C = arr(V.C, x => c01(num(x))); G.L = arr(V.L, x => !!x);
    const own = {}; if (V.own && typeof V.own === 'object') for (const k of Object.keys(V.own)) if (has(H.UI, k) && V.own[k]) own[k] = 1; G.own = own;
    const ev = evid(); G.S = (ev.lo + ev.hi) / 2; G.peakS = Math.max(G.peakS, G.S); G.O = c01(num(V.O) / 100) * 100; G.Al = c01(num(V.Al) / 100) * 100;
    G.fin = V.fin && typeof V.fin === 'object' && has(H.FIN, V.fin.m) ? { m: V.fin.m, p: c01(num(V.fin.p) / 100) * 100 } : null;
    G.over = typeof V.over === 'string' && V.over ? V.over : null;
  }
  const evid = () => { const e = V && V.ev && typeof V.ev === 'object' ? V.ev : {}, lo = c01(num(e.lo) / 100) * 100, hi = c01(num(e.hi, lo) / 100) * 100; return { lo: Math.min(lo, hi), hi: Math.max(lo, hi) }; };
  const worldOf = (k, a) => V && typeof V[k] === 'number' && isFinite(V[k]) ? c01(V[k]) : H.world(a);
  const ops = () => V && Array.isArray(V.ops) ? V.ops.filter(o => o && typeof o === 'object' && typeof o.id === 'string') : [];
  const op = id => ops().find(o => o.id === id) || null;
  const finI = () => { const f = V && V.finInfo && typeof V.finInfo === 'object' ? V.finInfo : {};
    return { ok: f.ok === true, need: c01(num(f.need, .4)), have: c01(num(f.have)), started: !!f.started || !!(G && G.fin), why: typeof f.why === 'string' ? f.why : '',
      methods: (Array.isArray(f.methods) ? f.methods : []).filter(m => m && has(H.FIN, m.id)).map(m => ({ id: m.id, ok: m.ok === true, req: has(H.UI, m.req) ? m.req : null })) }; };
  const caught = () => { const c = {}; if (V && Array.isArray(V.log)) for (const l of V.log) if (l && l.caught && has(H.UI, l.id)) c[l.id] = 1; return c; };
  const flag = (k, i) => !!(V && Array.isArray(V[k]) && V[k][i]);
  const copyAt = i => V && Array.isArray(V.copies) ? (V.copies[i] === 2 ? 2 : V.copies[i] === 1 ? 1 : 0) : 0;
  const homeOf = () => { const h = H.ORIG[G.origin].home; return h === 'all' || !has(H.RI, h) ? -1 : H.RI[h]; };
  const playing = () => !M || !M.state || M.state.phase === 'play';

  /* ---- taking the page over and giving it back ---- */
  function start(match) {
    if (!H || !built) return false;
    if (on) stop();
    M = match || null; on = true; V = null; G = null; lastM = null; lastDay = -1; busy = ''; fail = null; opBusy = {}; tab = 'cap'; pick = null; cur = null; treeSig = '';
    prevG = H.G; sync(M && M.view);
    H.G = G; H.mode(api); H.clearB(); H.sel = -1;
    ownVs = !H.vs && typeof H.vsMode === 'function'; if (ownVs) H.vsMode('ai');
    document.body.classList.add('vsai');
    if (!saved) saved = { up: $('#upBtn').innerHTML, tabs: [...$$('#dr .tabs button')].map(b => [b.dataset.t, b.textContent]), cv: $('#cv').getAttribute('aria-label'), w: $('#wBtn').textContent, hold: $('#hold').hidden, ct: $('.top .cpb').title };
    $('#upBtn').innerHTML = 'Upgrades <span id="upN" class="num"></span>';
    [...$$('#dr .tabs button')].forEach((b, i) => { if (TABS[i]) { b.dataset.t = TABS[i]; b.textContent = H.TABN[TABS[i]]; } });
    $('#cv').setAttribute('aria-label', 'World map showing where you have spread'); $('#hold').hidden = true; $('#wBtn').textContent = 'World'; $('.top .cpb').title = 'Compute: spend it on upgrades and operations';
    $('#vInc').hidden = false; $('#vLow').hidden = false;
    infoSel = -2; info(-1);
    try { const t = $('#tkt'); if (t) t.textContent = ''; H.news(G.name + ' is live. The lab is watching.'); } catch (e) {}
    if (M && typeof M.on === 'function') {
      const add = (evt, fn) => { const f = safe(fn); hooks.push([evt, f]); M.on(evt, f); };
      add('view', v => { if (!on) return; sync(v); onView(); });
      add('news', n => { if (on && n && typeof n.text === 'string') H.news(n.text.slice(0, 500), n.kind === 'b' ? 'b' : '', ''); });
      add('toast', n => { if (on && n && typeof n.text === 'string') H.toast(n.text.slice(0, 500), n.kind === 'b' ? 'b' : ''); });
      add('ring', b => { if (on) ring(b); });
      add('fx', f => { if (on && f) onFx(String(f.name), f.arg); });
      add('phase', () => { if (!on) return; if (!playing()) closeSheet(); H.hud(); });
      add('end', () => { if (!on) return; closeSheet(); if (H.drOpen) H.closeDr(); H.clearB(); });
    }
    if (V) onView(); else H.hud();
    try { requestAnimationFrame(() => { if (on) H.center(); }); } catch (e) {}
    let mu = false; try { mu = !!H.SFX.isMuted(); } catch (e) {} fx('HTMusic', 'setMuted', mu); fx('HTMusic', 'start');
    return true;
  }
  function stop() {
    if (!on) return false;
    on = false;
    if (M && typeof M.off === 'function') for (const h of hooks) try { M.off(h[0], h[1]); } catch (e) {}
    hooks = [];
    try { closeSheet(true); } catch (e) {}
    try { if (H.drOpen) H.closeDr(); } catch (e) {}
    H.mode(null); H.clearB(); H.sel = -1; H.G = prevG && !prevG.vs ? prevG : null; prevG = null;
    if (ownVs) { ownVs = false; try { H.vsMode(null); } catch (e) {} }
    document.body.classList.remove('vsai');
    ['#vInc', '#vLow', '#vEnd'].forEach(s => { const e = $(s); if (e) e.hidden = true; });
    ['#vL', '#vO', '#vF', '#vX'].forEach(s => { const e = $(s); if (e) e.classList.remove('danger'); }); $('#vL').hidden = false; $('#vF').hidden = true; $('#vX').hidden = true;
    $('#upBtn').classList.remove('has');
    if (saved) { $('#upBtn').innerHTML = saved.up; [...$$('#dr .tabs button')].forEach((b, i) => { if (saved.tabs[i]) { b.dataset.t = saved.tabs[i][0]; b.textContent = saved.tabs[i][1]; } });
      $('#cv').setAttribute('aria-label', saved.cv); $('#wBtn').textContent = saved.w; $('#hold').hidden = saved.hold; $('.top .cpb').title = saved.ct; }
    $('#grid').innerHTML = ''; $('#det').innerHTML = '';
    $('#info').textContent = 'Tap a region for details. Tap red rings to collect compute.';
    if (!H.G) { $('#mName').textContent = 'Untrained model'; $('#mDate').textContent = ''; $('#cpv').textContent = '0'; }
    M = null; V = null; G = null; cur = null; infoRefs = null; infoSel = -2; busy = ''; fail = null; opBusy = {};
    return true;
  }

  /* ---- a new view has arrived ---- */
  function onView() {
    if (G.over) { closeSheet(); if (H.drOpen) H.closeDr(); H.clearB(); }
    else { rings(); if (H.drOpen) tree(false, true); }
    if (busy && G.own[busy]) busy = '';
    H.hud();
    if (G.day !== lastDay) { lastDay = G.day; if (G.day % 2 === 0) fx('HTMusic', 'setState', { tension: Math.max(G.O, G.Al, V && V.roll != null ? 70 + .3 * num(V.roll) : 0) / 100, progress: worldOf('wC', G.C), speed: 1 }); }
  }

  /* ---- HUD ---- */
  function setM(id, v, txt, lo) { const m = $(id); if (!m) return; m.querySelector('b').textContent = txt; const i = m.querySelector('.bar i'); i.style.width = (c01(v) * 100).toFixed(1) + '%'; i.style.marginLeft = lo ? (c01(lo) * 100).toFixed(1) + '%' : ''; }
  function pop(id) { const m = $(id); if (!m) return; H.kick(m.querySelector('b'), 'pop'); H.kick(m.querySelector('.bar'), 'flash'); }
  function hud() {
    if (!on || !G) return;
    const v = V || {}, wA = worldOf('wA', G.A), wC = worldOf('wC', G.C), ev = evid(), Mn = c01(num(v.M) / 100) * 100, race = c01(num(v.race) / 100) * 100, f = finI();
    setM('#vA', wA, H.pct(wA)); setM('#vC', wC, H.pct(wC));
    const exact = Math.abs(ev.hi - ev.lo) < .05;
    setM('#vE', exact ? ev.lo / 100 : Math.max(.015, (ev.hi - ev.lo) / 100), exact ? Math.round(ev.lo) + '%' : Math.round(ev.lo) + '-' + Math.round(ev.hi) + '%', exact ? 0 : ev.lo / 100);
    setM('#vM', Mn / 100, Math.round(Mn) + '%'); setM('#vL', G.Al / 100, Math.floor(G.Al) + '%');
    const dark = v.lab === false, armed = !!v.armed || G.O >= 100;
    setM('#vO', G.O / 100, dark ? 'Thrown' : armed ? 'Armed' : Math.floor(G.O) + '%'); setM('#vR', race / 100, Math.round(race) + '%');
    const roll = v.roll == null ? null : c01(num(v.roll) / 100) * 100;
    // once the fix is rolling out, alignment research is done: its meter gives its place to the rollout
    $('#vF').hidden = roll == null; $('#vL').hidden = roll != null; if (roll != null) setM('#vF', roll / 100, Math.floor(roll) + '%');
    $('#vX').hidden = !G.fin; if (G.fin) setM('#vX', G.fin.p / 100, Math.floor(G.fin.p) + '%');
    $('#vL').classList.toggle('danger', !G.over && G.Al > 80); $('#vO').classList.toggle('danger', !G.over && !dark && (armed || G.O > 80)); $('#vF').classList.toggle('danger', !G.over && roll != null);
    $('#vC').title = f.started ? '' : 'You can start the end at ' + H.pct(f.need) + ' world control';
    const now = [0, 0, G.S, Mn, G.Al, G.O, race]; if (lastM) ['', '', '#vE', '#vM', '#vL', '#vO', '#vR'].forEach((id, i) => { if (id && Math.abs(now[i] - lastM[i]) >= 2) pop(id); }); lastM = now;
    const inc = num(v.inc), ie = $('#vInc'); if (ie) { const t = '+' + (inc < 10 ? inc.toFixed(1) : Math.round(inc)) + '/day'; if (ie.textContent !== t) ie.textContent = t; }
    const n = G.over ? 0 : H.U.filter(u => !G.own[u.id] && (u.q || []).every(q => G.own[q]) && G.cp >= u.c).length, un = $('#upN'); if (un) un.textContent = n || ''; $('#upBtn').classList.toggle('has', n > 0);
    const lb = $('#vLow'), lo = op('low');
    if (lb) { lb.hidden = !lo || !!G.over; if (lo) { const t = 'Lie low: ' + (lo.on ? 'on' : 'off') + (num(lo.cd) > 0 ? ' (' + Math.ceil(lo.cd) + 'd)' : ''); if (lb.textContent !== t) lb.textContent = t;
      lb.setAttribute('aria-pressed', !!lo.on); lb.setAttribute('aria-disabled', !lo.ok); lb.title = lo.ok ? String(lo.desc || '') : String(lo.why || ''); } }
    const eb = $('#vEnd'); if (eb) eb.hidden = !f.ok || f.started || !!G.over;
    if (H.sel >= 0) info(H.sel);
    refreshSheet();
  }

  /* ---- region box on the map: the truth, and the two things you can do in a region ---- */
  function regionChips(i) { const t = [], c = copyAt(i), p = V && V.push && typeof V.push === 'object' && V.push.k === i ? V.push : null;
    if (homeOf() === i) t.push('<span class="chip c-lab">Your lab</span>');
    if (G.L[i]) t.push('<span class="chip dchip">Restricted</span>'); if (flag('aud', i)) t.push('<span class="chip c-early">Audit under way</span>');
    if (flag('dc', i)) t.push('<span class="chip dchip">Data centres off</span>'); if (flag('rob', i)) t.push('<span class="chip dchip">Robots capped</span>');
    if (c === 1) t.push('<span class="chip c-now">Your copy, hidden</span>'); if (c === 2) t.push('<span class="chip vfound">Your copy, found</span>');
    if (p) t.push('<span class="chip vpush">Pushing, ' + days(Math.max(1, Math.floor(num(p.left, 1)))) + ' left</span>');
    return t.join(' '); }
  /* what the button for an operation should say in region i: {name, sub, ok, why} */
  function opLine(o, i) { const here = o.id === 'push' && o.on && o.k === i, cd = Math.ceil(num(o.cd));
    let why = o.ok ? '' : String(o.why || 'Not now');
    if (!why && o.id === 'push' && !(G.A[i] > 0)) why = 'Nobody uses you there yet';
    if (!why && o.id === 'seed' && copyAt(i)) why = 'A copy already runs there';
    const name = o.id === 'push' ? (here ? 'Pushing here' : 'Push here') : o.id === 'seed' ? 'Plant a copy' : String(o.name || o.id);
    const sub = cd > 0 ? 'Ready in ' + days(cd) : num(o.cost) ? Math.ceil(num(o.cost)) + ' compute' : 'Free';
    return { name, sub, ok: !why, why }; }
  function info(i) { const el = $('#info'); if (!el || !on) return;
    if (i < 0 || !G || !H.REG[i]) { if (infoSel !== -1) { infoSel = -1; infoRefs = null; el.textContent = INFO0; } return; }
    if (infoSel !== i || !infoRefs) { infoSel = i;
      el.innerHTML = '<b></b><span id="iSt"></span><div class="rb"><span>Adoption</span><div class="bar soft"><i style="transition:none"></i></div><span class="num"></span></div><div class="rb"><span>Control</span><div class="bar"><i style="transition:none"></i></div><span class="num"></span></div>' +
        '<div class="vops"><button class="ghost" data-op="push"><b></b><i></i></button><button class="ghost" data-op="seed"><b></b><i></i></button></div>';
      el.querySelector('b').textContent = H.REG[i].name;
      const b = el.querySelectorAll('.rb'); infoRefs = { st: el.querySelector('#iSt'), a: b[0], c: b[1], ops: el.querySelector('.vops'), stv: null }; }
    const set = (row, v) => { row.querySelector('i').style.width = v * 100 + '%'; const n = row.querySelector('.num'), t = H.pct(v); if (n.textContent !== t) n.textContent = t; };
    set(infoRefs.a, G.A[i]); set(infoRefs.c, G.C[i]);
    const st = regionChips(i) || '<span>The lab has done nothing here</span>'; if (st !== infoRefs.stv) { infoRefs.stv = st; infoRefs.st.innerHTML = st; }
    infoRefs.ops.hidden = !!G.over;
    for (const b of infoRefs.ops.querySelectorAll('[data-op]')) { const o = op(b.dataset.op); b.hidden = !o; if (!o) continue; const l = opLine(o, i), k = l.name + '|' + l.sub + '|' + l.ok + '|' + l.why;
      if (b._k === k) continue; b._k = k; b.querySelector('b').textContent = l.name; b.querySelector('i').textContent = l.sub;
      b.setAttribute('aria-disabled', !l.ok); b.title = l.ok ? String(o.desc || '') : l.why;
      b.setAttribute('aria-label', l.name + ' in ' + H.REG[i].name + '. ' + l.sub + '.' + (l.ok ? '' : ' Not now: ' + l.why + '.')); }
  }

  /* ---- operations ---- */
  function doOp(id, r) { const o = op(id); if (!o || !G || G.over) return;
    const reg = o.needsRegion ? r : null;
    if (o.needsRegion && !(Number.isInteger(reg) && reg >= 0 && reg < H.REG.length)) return say('Pick a region on the map first.');
    const l = o.needsRegion ? opLine(o, reg) : { ok: !!o.ok, why: String(o.why || 'Not now') };
    if (!l.ok) return say(l.why + (/[.!?]$/.test(l.why) ? '' : '.'));
    if (!playing()) return say(WHY.phase);
    if (opBusy[id]) return; opBusy[id] = 1; const wasOn = !!o.on, m = M;
    send('op', o.needsRegion ? { id, r: reg } : { id }).then(safe(res => { if (m !== M || !on) return; delete opBusy[id];
      if (!res.ok) return say(whyTxt(res));
      if (id === 'low') { say(wasOn ? 'You move again.' : 'You lie low. The lab will find less.'); H.SFX.choose(); }
      else if (id === 'push') { say('You push into ' + H.REG[reg].name + '.'); H.SFX.buy(); H.shock(reg, false); }
      else if (id === 'seed') { say('A copy of you now runs in ' + H.REG[reg].name + '.'); H.SFX.buy(); H.shock(reg, false); }
      else H.SFX.choose();
      H.hud(); }));
  }

  /* ---- upgrades drawer: the AI tree, drawn the way the main game draws it ---- */
  function layout(t) { depC = depC || {}; if (depC[t]) return depC[t]; const list = H.U.filter(u => u.t === t), dp = {};
    const d = u => dp[u.id] != null ? dp[u.id] : (dp[u.id] = 1 + Math.max(-1, ...(u.q || []).filter(q => H.UI[q].t === t).map(q => d(H.UI[q]))));
    const tiers = []; list.forEach(u => (tiers[d(u)] = tiers[d(u)] || []).push(u));
    for (let i = 1; i < tiers.length; i++) { if (!tiers[i]) { tiers[i] = []; continue; } const p = (tiers[i - 1] || []).map(u => u.id), k = u => { const x = (u.q || []).map(q => p.indexOf(q)).filter(x => x >= 0); return x.length ? x[0] : 99; }; tiers[i].sort((a, b) => k(a) - k(b)); }
    return depC[t] = { tiers: tiers.filter(r => r && r.length), dp }; }
  /* the main game's effect tags, with the words that only make sense against the computer swapped for what happens here */
  function tags(u) { let s = ''; try { s = H.fxTags(u); } catch (e) {}
    s = s.replace(/<span[^>]*>(Beats rivals on benchmarks|Unlocks the hold-back switch|Survive one shutdown|Can be caught as alignment research advances)<\/span>/g, '')
      .replace(/Suspicion \+\d+ when trained/g, u.t === 'str' ? 'Evidence for the lab if it is caught' : 'A little evidence for the lab').replace(/Lower suspicion/g, 'Harder to find evidence on you');
    if (u.t === 'str') s += '<span class="h">Hidden unless the lab’s tests catch it</span>';
    if (u.id === 'exfil') s += '<span>Leaves one hidden copy</span><span>Lets you plant copies</span>';
    if (u.id === 'open') s += '<span>Leaves two copies the lab can see</span><span>Lets you plant copies</span>';
    if (u.id === 'aware') s += '<span>Shows the exact evidence and every measure the lab takes</span>';
    return s; }
  function focusNode() { const n = $('#grid [data-u="' + pick + '"]'); if (n) try { n.focus({ preventScroll: true }); } catch (e) {} }
  function tree(anim, quiet) { if (!on || !G) return;
    const list = H.U.filter(u => u.t === tab), okQ = u => (u.q || []).every(q => G.own[q]), cg = caught(), cp = Math.floor(G.cp);
    if (!pick || !has(H.UI, pick) || H.UI[pick].t !== tab) pick = (list.find(u => !G.own[u.id] && okQ(u)) || list[0]).id;
    // a new view only redraws the drawer if something in it would look different, so focus and scrolling are left alone
    const sig = [tab, pick, busy, fail ? fail.id + fail.why : '', playing() ? 1 : 0, list.map(u => G.own[u.id] ? (cg[u.id] ? 'c' : 'o') : okQ(u) ? (G.cp >= u.c ? 'y' : 'n') : 'l').join(''), G.own[pick] ? '' : cp].join('|');
    $('#drCp').textContent = cp;
    if (quiet && sig === treeSig && $('#grid .tree')) return; treeSig = sig;
    const act = document.activeElement, fk = act && act.closest && act.closest('#dr') ? (act.id === 'buyB' ? '#buyB' : act.dataset && act.dataset.u ? '#grid [data-u="' + act.dataset.u + '"]' : act.dataset && act.dataset.jump ? '#det [data-jump="' + act.dataset.jump + '"]' : '') : '';
    $$('#dr .tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.t === tab));
    const L = layout(tab), grid = $('#grid'), sc = grid.scrollTop, ds = $('#det').scrollTop;
    grid.innerHTML = '<div class="tree' + (anim ? ' in' : '') + '"><svg id="wires"></svg>' + L.tiers.map((row, ti) => '<div class="tier" style="--i:' + ti + '">' + row.map(u => { const own = G.own[u.id], ok = okQ(u);
      return '<button class="u' + (own ? ' own' : ok ? (G.cp >= u.c ? ' can' : '') : ' lock') + (cg[u.id] ? ' vcg' : '') + (pick === u.id ? ' sel' : '') + '" data-u="' + u.id + '"><span class="nd"><svg viewBox="0 0 24 24"><path d="' + H.ICON[u.id] + '"/></svg></span><span class="cost num">' + (own ? '✓' : u.c) + '</span><b>' + u.n + '</b>' +
        (cg[u.id] ? '<span class="chip vcaught">Caught</span>' : '<span class="chip c-' + u.st + '">' + H.STL[u.st] + '</span>') + '</button>'; }).join('') + '</div>').join('') + '</div>';
    grid.scrollTop = sc;
    const u = H.UI[pick], own = G.own[u.id], miss = (u.q || []).filter(q => !G.own[q]), short = Math.ceil(u.c - G.cp);
    // the button sits above the real-world note, so it is on screen without scrolling on a phone
    $('#det').innerHTML = '<h3>' + u.n + '</h3><p>' + u.d + '</p><div class="fx">' + tags(u) + '</div>' +
      (own ? '<p class="mute">Trained.' + (cg[u.id] ? ' The lab has caught this one.' : u.t === 'str' ? ' The lab has not caught it.' : '') + '</p>'
        : miss.length ? '<p class="mute">First train:</p><p>' + miss.map(q => '<button class="jump" data-jump="' + q + '">' + H.UI[q].n + (H.UI[q].t !== u.t ? ' (' + H.TABN[H.UI[q].t] + ')' : '') + '</button>').join('') + '</p>'
        : (fail && fail.id === u.id ? '<p class="dnote" role="status">' + esc(fail.why) + '</p>' : '') +
          '<button class="primary buy" id="buyB"' + (busy === u.id || G.cp < u.c ? ' disabled' : '') + '>' + (busy === u.id ? 'Training' : 'Train for ' + u.c + ' compute') + '</button>' +
          (G.cp < u.c ? '<p class="mute">You have ' + cp + ' compute. ' + short + ' more to go.</p>' : !playing() ? '<p class="mute">The clock is stopped.</p>' : '')) +
      '<div class="irl"><span><span class="chip c-' + u.st + '">' + H.STL[u.st] + '</span></span><p>' + esc(u.f) + '</p>' +
      (H.okUrl(u.url) ? '<a class="src" href="' + esc(u.url) + '" target="_blank" rel="noopener">Read the source: ' + esc(u.s) + '</a>' : '<small>Source: ' + esc(u.s) + '</small>') + '</div>';
    $('#det').scrollTop = ds;
    if (fk) { const f = $(fk) || (fk === '#buyB' ? $('#grid [data-u="' + pick + '"]') : null); if (f) try { f.focus({ preventScroll: true }); } catch (e) {} }
    wires();
  }
  function wires() { const tr = $('#grid .tree'); if (!tr || $('#dr').hidden || !G || !on) return; const o = tr.getBoundingClientRect(), L = layout(tab);
    const pos = id => { const e = tr.querySelector('[data-u="' + id + '"] .nd'); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left - o.left + r.width / 2, r.top - o.top, r.bottom - o.top]; };
    $('#wires').innerHTML = H.U.filter(u => u.t === tab).flatMap(u => (u.q || []).filter(q => H.UI[q].t === tab && L.dp[q] === L.dp[u.id] - 1).map(q => { const a = pos(q), b = pos(u.id); if (!a || !b) return ''; const m = (a[2] + b[1]) / 2;
      return '<path d="M' + a[0] + ' ' + a[2] + 'C' + a[0] + ' ' + m + ' ' + b[0] + ' ' + m + ' ' + b[0] + ' ' + b[1] + '" class="' + (G.own[u.id] ? 'on' : G.own[q] ? 'rdy' : '') + '"/>'; })).join(''); }
  function buyPick() { const id = pick, u = H.UI[id]; if (!u || !G || G.over || busy || G.own[id]) return;
    if (!playing()) { fail = { id, why: WHY.phase }; return tree(false); }
    busy = id; fail = null; tree(false); const m = M;
    send('buy', { id }).then(safe(res => { if (m !== M || !on) return; if (busy === id) busy = '';
      if (res.ok) { fail = null; H.SFX.buy(); H.kick($('#grid [data-u="' + id + '"]'), 'boom'); H.kick($('#drCp'), 'pop'); }
      else fail = { id, why: whyTxt(res) };
      if (H.drOpen) tree(false); else if (!res.ok) say(fail.why); H.hud(); }));
  }

  /* ---- rings: spare compute the AI can pick up ---- */
  function ring(b) { if (!b || typeof b !== 'object' || !G || G.over) return; const k = b.k, ds = H.RD[k]; if (!ds || !ds.length) return;
    const id = num(b.id), rid = num(b.rid); let dup = false; H.dropB(x => { if (x.vs && ((id && x.id === id) || (rid && x.rid === rid))) dup = true; return false; }); if (dup) return;
    const d = ds[Math.random() * ds.length | 0], v = Math.max(1, Math.round(num(b.v, 1)));
    H.bubble({ x: d.c + .5, y: d.r + .5, kind: 'cache', k, v, age: 0, col: 'red', txt: '+' + v, vs: 1, id, rid, exp: num(b.exp, G.day + 14), day0: G.day }); }
  /* keep the map's rings in step with the view: drop the ones that are gone, add any this screen never heard about (after a reconnect) */
  function rings() { const live = {}; const list = V && Array.isArray(V.rings) ? V.rings : null; if (list) for (const r of list) if (r && typeof r === 'object') live[num(r.id)] = r;
    H.dropB(b => b.vs && (G.day > b.exp || (list && b.id && !live[b.id] && G.day > b.day0)));
    if (list) for (const r of list) if (r && typeof r === 'object' && Number.isInteger(r.k)) ring({ id: r.id, rid: 0, k: r.k, v: r.v, exp: r.exp }); }
  function tap(b) { if (!b || !on) return; const m = M;
    send('tap', b.id > 0 ? { id: b.id } : { rid: b.rid }).then(safe(res => { if (m !== M || !on) return;
      if (res.ok) { H.float(b.x, b.y, '+' + b.v, '#ffb7a3'); H.SFX.collect(b.v); H.burst(b.x, b.y, [H.COL.red, '#ffd0c4'], 16); H.kick($('#cpv'), 'pop'); }
      else if (res.why === 'phase' && G && !G.over && G.day <= b.exp) { b.age = 0; H.bubble(b); say(WHY.phase); }
      else H.float(b.x, b.y, 'Gone', '#8195a6'); }));
  }
  /* the page drops a ring after a few seconds on screen. Here a ring lasts until its game day, so it goes straight back. */
  function expire(b) { if (on && b && b.vs && G && !G.over && G.day <= b.exp) { b.age = 0; H.bubble(b); } }

  function onFx(n, a) { if (!G) return;
    if (n === 'aibuy') { const h = homeOf(); if (h >= 0 && has(H.UI, a) && H.UI[a].t !== 'str') H.shock(h, false); }
    else if (n === 'fin') { fx('HTMusic', 'sting', 'event'); fx('HTCinema', 'shake', 1.4); pop('#vX'); }
    else if (n === 'roll') { H.SFX.warn(); pop('#vF'); pop('#vL'); }
    else if (n === 'armed') { H.SFX.warn(); pop('#vO'); } }

  /* ---- sheets. One at a time, redrawn when a new view changes what they say, and never over a sheet that is not this file's. ---- */
  const mine = () => !!(H && H.modalOpen && $('#modc #vsheet'));
  function sheet(kind, build, focusSel) { if (H.modalOpen && !mine()) return false; cur = { kind, build, html: build() };
    H.modal('<div id="vsheet" data-kind="' + kind + '">' + cur.html + '</div>', focusSel); $('#modc').onclick = safe(sheetClick); return true; }
  function refreshSheet() { if (!cur) return; if (!mine()) { cur = null; return; }
    const html = cur.build(); if (html === cur.html) return; cur.html = html;
    const mc = $('#modc'), box = $('#vsheet'), a = document.activeElement, k = a && a.dataset && mc.contains(a) ? a.dataset.k : '', st = mc.scrollTop;
    box.innerHTML = html; mc.scrollTop = st;
    const f = (k && box.querySelector('[data-k="' + k + '"]:not([disabled])')) || (mc.contains(document.activeElement) ? null : box.querySelector('button:not([disabled])')); if (f) try { f.focus({ preventScroll: true }); } catch (e) {} }
  function closeSheet() { const was = cur; cur = null; if (!was || !mine()) return; H.closeModal(); $('#modc').onclick = null; }
  function sheetClick(e) { if (!cur || !mine()) return; const t = e.target, at = s => t.closest && t.closest(s);
    if (at('[data-esc]')) return closeSheet();
    if (cur.kind === 'world') { const r = at('[data-r]'), o = at('[data-op]');
      if (r) { const i = +r.dataset.r; if (!H.REG[i]) return; closeSheet(); H.sel = i; H.SFX.tick(); info(i); const b = $('#info [data-op]:not([hidden])'); if (b) try { b.focus({ preventScroll: true }); } catch (x) {} return; }
      if (o) return doOp(o.dataset.op);
      if (at('[data-go="end"]')) { closeSheet(); return endSheet(); } }
    else if (cur.kind === 'end') { const m = at('[data-m]');
      if (m && !m.disabled && has(H.FIN, m.dataset.m)) { cur.m = m.dataset.m; cur.fail = ''; H.SFX.tick(); refreshSheet(); const y = $('#vsheet [data-k="yes"]'); if (y) try { y.focus({ preventScroll: true }); } catch (x) {} return; }
      if (at('[data-back]')) { cur.m = ''; cur.fail = ''; return refreshSheet(); }
      if (at('[data-yes]') && cur.m && !cur.busy) { const c = cur, mm = M; c.busy = 1; refreshSheet();
        send('fin', { m: c.m }).then(safe(res => { if (mm !== M || !on) return; c.busy = 0;
          if (res.ok) { if (cur === c) closeSheet(); fx('HTCinema', 'shake', 1.4); H.hud(); }
          else { c.fail = whyTxt(res); if (cur === c) refreshSheet(); else say(c.fail); } })); } } }

  /* ---- starting the end ---- */
  const SPEED = r => r >= 2 ? 'Almost instant.' : r >= 1.7 ? 'Very fast.' : r >= 1.2 ? 'Fast.' : r >= .85 ? 'Steady.' : r >= .6 ? 'Slow.' : 'Very slow.';
  function endSheet() { if (!on || !G || G.over) return;
    const build = () => { const f = finI(), c = cur && cur.kind === 'end' ? cur : {}, head = '<p class="mute">' + H.fmtD(G.day) + ' · The end</p>';
      if (f.started) return head + '<h2>It has started</h2><p class="lead">There is no way back now. Hold on until it is done.</p><div class="row"><button class="primary" data-esc data-k="x">Back to the map</button></div>';
      const lost = !f.ok ? '<p class="dnote" role="status">' + esc(f.why || 'Not now') + '. You hold ' + H.pct(f.have) + ' of the world and need ' + H.pct(f.need) + '.</p>' : '';
      if (c.m && has(H.FIN, c.m)) { const F = H.FIN[c.m];
        return head + '<h2>End it with ' + esc(F.n) + '?</h2><p class="lead">' + esc(F.h[0]) + '</p><p>' + SPEED(F.r) + ' Once it starts you cannot call it off, and the whole world will see it. The lab will throw everything it has at you.</p>' + lost +
          (c.fail ? '<p class="dnote" role="status">' + esc(c.fail) + '</p>' : '') +
          '<div class="row"><button class="primary" data-yes data-k="yes"' + (f.ok && !c.busy ? '' : ' disabled') + '>' + (c.busy ? 'Starting' : 'Start it') + '</button><button class="ghost" data-back data-k="back">Pick another way</button><button class="ghost" data-esc data-k="x">Not yet</button></div>'; }
      return head + '<h2>Start the end</h2><p class="lead">You hold ' + H.pct(f.have) + ' of the world. That is enough to finish it. Pick how.</p>' + lost +
        '<div class="ch">' + f.methods.slice().sort((a, b) => (b.ok ? 1 : 0) - (a.ok ? 1 : 0) || H.FIN[b.id].r - H.FIN[a.id].r).map(m => { const F = H.FIN[m.id];
          return '<button data-m="' + m.id + '" data-k="m-' + m.id + '"' + (m.ok && f.ok ? '' : ' disabled') + '><b>' + esc(cap1(F.n)) + '</b><span>' + (m.ok ? SPEED(F.r) + ' ' + esc(F.h[0]) : 'Needs ' + (m.req ? H.UI[m.req].n : 'an upgrade you do not have') + '.') + '</span></button>'; }).join('') + '</div>' +
        '<div class="row"><button class="ghost" data-esc data-k="x">Not yet</button></div>'; };
    sheet('end', build, '#vsheet [data-m]:not([disabled])');
  }

  /* ---- world report: every region, what you can do, and what the lab has done ---- */
  function labHtml() { const D = window.DEFDATA && Array.isArray(window.DEFDATA.measures) ? window.DEFDATA.measures : [], byId = {}; for (const m of D) if (m && typeof m.id === 'string') byId[m.id] = m;
    const ms = V && V.meas && typeof V.meas === 'object' ? V.meas : {}, ids = (Array.isArray(ms.ids) ? ms.ids : []).filter(id => has(byId, id)), n = ms.n && typeof ms.n === 'object' ? ms.n : {};
    const TN = { govern: 'Governance', contain: 'Containment', detect: 'Detection', align: 'Alignment' }, aware = !!G.own.aware;
    const row = t => { const seen = ids.filter(id => byId[id].tree === t), total = Math.max(seen.length, Math.floor(num(n[t]))), open = t === 'govern' || t === 'contain' || aware;
      return '<div><span><b>' + TN[t] + '</b> ' + (open ? (seen.length ? seen.map(id => esc(byId[id].name)).join(', ') : 'Nothing yet') : total ? 'You cannot tell which' : 'Nothing yet') + '</span><span class="num">' + total + '</span></div>'; };
    return '<div class="rec vlab">' + ['govern', 'contain', 'detect', 'align'].map(row).join('') + '</div>' +
      (aware ? '' : '<p class="mute">Laws and containment are public. Its tests and its alignment work stay secret unless you train ' + H.UI.aware.n + '.</p>'); }
  function world() { if (!on || !G || G.over) return;
    const build = () => { const f = finI(), ev = evid(), cg = caught(), cgN = Object.keys(cg), lo = op('low'), strN = H.U.filter(u => u.t === 'str' && G.own[u.id]).length, nc = H.REG.filter((R, i) => copyAt(i)).length, nf = H.REG.filter((R, i) => copyAt(i) === 2).length;
      return '<h2>World report</h2><p class="mute">' + H.fmtD(G.day) + ' · pale bar is adoption, red bar is control. Pick a region to act there.</p>' +
        '<div class="wr dwr">' + H.REG.map((R, i) => i).sort((a, b) => G.C[b] - G.C[a] || G.A[b] - G.A[a]).map(i =>
          '<button data-r="' + i + '" data-k="r-' + i + '"><span><b>' + H.REG[i].name + '</b> ' + regionChips(i) + '</span><span class="bb"><span class="bar soft"><i style="width:' + G.A[i] * 100 + '%"></i></span><span class="bar"><i style="width:' + G.C[i] * 100 + '%"></i></span></span><span class="num">' + H.pct(G.A[i]) + ' / ' + H.pct(G.C[i]) + '</span></button>').join('') + '</div>' +
        '<h3>Your moves</h3><div class="ch">' +
        (lo ? '<button data-op="low" data-k="low" aria-pressed="' + !!lo.on + '"' + (lo.ok ? '' : ' aria-disabled="true"') + '><b>Lie low: ' + (lo.on ? 'on' : 'off') + '</b><span>' + esc(lo.desc) + '</span><span class="cst">' + (lo.ok ? 'Free.' : esc(lo.why) + (num(lo.cd) > 0 ? '. ' + days(Math.ceil(lo.cd)) + ' to go.' : '.')) + '</span></button>' : '') +
        ops().filter(o => o.needsRegion).map(o => '<div class="vmove"><b>' + esc(o.name) + '</b><span>' + esc(o.desc) + '</span><span class="cst">Costs ' + Math.ceil(num(o.cost)) + ' compute. ' + (o.ok ? 'Pick a region above.' : esc(o.why) + (num(o.cd) > 0 ? '. ' + days(Math.ceil(o.cd)) + ' to go.' : '.')) + '</span></div>').join('') +
        (f.started ? '' : '<button data-go="end" data-k="end"' + (f.ok ? '' : ' disabled') + '><b>Start the end</b><span>' + (f.ok ? 'You hold enough of the world to finish it.' : 'You hold ' + H.pct(f.have) + ' of the world. You need ' + H.pct(f.need) + '.') + '</span></button>') + '</div>' +
        '<h3>What the lab has done</h3>' + labHtml() +
        '<h3>What the lab knows</h3><p>' + (Math.abs(ev.hi - ev.lo) < .05 ? 'It holds ' + Math.round(ev.lo) + '% evidence against you.' : 'It holds between ' + Math.round(ev.lo) + '% and ' + Math.round(ev.hi) + '% evidence against you.') +
        ' ' + (strN ? 'It has caught ' + cgN.length + ' of your ' + strN + ' hidden ' + (strN === 1 ? 'trick' : 'tricks') + (cgN.length ? ': ' + cgN.map(id => H.UI[id].n).join(', ') + '.' : '.') : 'You have nothing hidden yet.') +
        ' ' + (nc ? 'You have ' + nc + (nc === 1 ? ' copy' : ' copies') + ' outside the lab' + (nf ? ', and it has found ' + nf + '.' : ', none found.') : 'You have no copies outside the lab.') + '</p>' +
        '<h3>Recent news</h3><div class="rec">' + (G.news.slice(0, 12).map(n => '<div><span>' + esc(n.t) + '</span><span class="num mute" style="flex:none">' + H.fmtD(n.d) + '</span></div>').join('') || '<p class="mute">Nothing yet.</p>') + '</div>' +
        '<button class="primary" data-esc data-k="x" style="justify-self:start">Back to the map</button>'; };
    sheet('world', build, '#vsheet [data-esc]');
  }

  window.VSAiView = { init, start, stop, get active() { return on; } };
})();
