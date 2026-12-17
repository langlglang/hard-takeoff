'use strict';
/* Firefox pass over Versus (prefix ff). Every case runs on the engine in FF_ENGINE (default 'firefox'); the same cases run on
 * chromium (FF_ENGINE=chromium) to prove the spec and to make the screenshots and layout numbers Firefox is compared with.
 *   FF_ENGINE=firefox|chromium     FF_CHANNEL=chrome  (optional: launch chromium through an installed channel)
 *   npx playwright test specs/ff.spec.js --workers=1 -g "local:"       the cases on the same-browser transport
 *   npx playwright test specs/ff.spec.js --workers=1 -g "peer:"        the cases over the real broker (few, one at a time)
 *   npx playwright test specs/ff.spec.js --workers=1 -g "mixed:"       one player on firefox, one on chromium
 * Screenshots and layout numbers go to out/ff/<engine>/<width>x<height>/.
 *
 * Worked around here, not in lib.js:
 *   - lib.speedUp() no longer moves the clock: in a versus game window.HTDefend.sim is a guarded copy whose step() and choose()
 *     do nothing (defend/defend.js guarded()). speed() below reaches the real rules instance through the prototype of that copy.
 */
const fs = require('fs');
const path = require('path');
const lib = require('../lib');
const { test, expect, L, SEL, state, sleep } = lib;

const ENG = process.env.FF_ENGINE || 'firefox';
const CH = process.env.FF_CHANNEL || '';
const OUTD = path.join(lib.OUT, 'ff');
const launchFor = eng => (eng === 'chromium' && CH ? { channel: CH } : {});
const T = `[${ENG}]`;

test.setTimeout(300000);

/* ------------------------------------------------------------------ helpers */
async function open2(rig, o) {
  o = o || {};
  const eng = o.eng || ENG;
  const s = await rig.twoPlayers({ browserType: eng, transport: o.transport || 'local', contextOptions: o.contextOptions,
    launchOptions: Object.assign({}, launchFor(eng), o.launchOptions || {}), ignoreErrors: o.ignoreErrors });
  s.vp = o.vp || '1280x800'; s.eng = eng;
  for (const p of s.pages) { p.setDefaultTimeout(20000); p.setDefaultNavigationTimeout(45000); }     // a click on something that went away fails, it does not hang
  return s;
}
/* a creates, b joins, both ready, both in play. o.aiIs 'a' (default) | 'b'; o.link: join by link; o.pace */
async function toPlay(s, o) {
  o = o || {};
  const { a, b } = s;
  const code = await lib.createRoom(a, { name: 'Ada' });
  await lib.joinRoom(b, code, { name: 'Bob', viaLink: !!o.link });
  await lib.waitLinked(a);
  await lib.setRole(a, o.aiIs === 'b' ? 'lab' : 'ai');
  if (o.pace) await lib.setSettings(a, { pace: o.pace });
  await lib.ready(a); await lib.ready(b);
  await Promise.all([lib.waitForPlay(a), lib.waitForPlay(b)]);
  const sd = await lib.sides(a, b);
  await noOverlay(a); await noOverlay(b);
  return { code, ai: sd.ai, lab: sd.lab };
}
const noOverlay = (page, timeout) => expect(page.locator('#vsOv'), 'no full-screen versus state').toBeHidden({ timeout: timeout || 15000 });
const day = page => page.evaluate(() => (window.HTCore && window.HTCore.G ? window.HTCore.G.day : null));
const gOf = page => page.evaluate(() => { const G = window.HTCore && window.HTCore.G; if (!G) return null;
  return { day: G.day, cp: G.cp, over: G.over || null, own: Object.keys(G.own || {}).filter(k => G.own[k]), name: G.name, origin: G.origin, fin: G.fin || null }; });
const labView = lab => lab.evaluate(() => window.HTDefend.sim.ai.view());
const labDef = lab => lab.evaluate(() => { const G = window.HTCore.G, D = G.def || {}; const o = {}; for (const k of Object.keys(D)) if (typeof D[k] === 'number' || typeof D[k] === 'boolean') o[k] = D[k]; o.day = G.day; o.budget = G.cp; return o; });
const aiCp = lab => lab.evaluate(() => window.HTCore.G.def.aicp);   // on the lab page G.cp is the lab's budget; the AI's compute is G.def.aicp
const bubbles = page => page.evaluate(() => { const o = []; window.HTCore.dropB(x => { o.push({ x: x.x, y: x.y, id: x.id || 0, rid: x.rid || 0, v: x.v, kind: x.kind, vs: !!x.vs }); return false; }); return o; });
async function inStep(ai, lab, tol, timeout) {
  await expect.poll(async () => Math.abs((await day(ai)) - (await day(lab))), { timeout: timeout || 10000, message: 'the AI page shows the lab page\'s day' }).toBeLessThanOrEqual(tol == null ? 2 : tol);
}
/* speed(labPage, { days, untilOver, decide, until: 'pending'|'ring'|'fin', batch, gap, max }) -> { stepped, day, over, hit, pending }
 * Steps the real rules instance of the running versus game from the test side (see the note at the top). */
async function speed(page, o) {
  o = Object.assign({ days: 30, untilOver: false, decide: true, until: '', batch: 5, gap: 60, max: 4000 }, o || {});
  const want = o.untilOver || o.until ? o.max : o.days;
  let stepped = 0, r = null, idle = 0;
  while (stepped < want) {
    r = await page.evaluate(a => {
      const D = window.HTDefend, H = window.HTCore, G = H && H.G;
      if (!D || !D.vs || !D.sim || !G) return { gone: true, n: 0 };
      const gs = D.sim, sim = Object.prototype.hasOwnProperty.call(gs, 'step') ? Object.getPrototypeOf(gs) : gs;
      let n = 0, dec = 0, hit = false;
      for (let i = 0; i < a.n && !G.over; i++) {
        const e = sim.pending();
        if (e) { if (!a.decide) { hit = a.until === 'pending'; break; }
          const k = e.choices.findIndex(c => { const ok = sim.choiceOk(c); return ok && ok.tree && ok.cost; }); if (k < 0 || !sim.choose(e, k)) break; dec++; continue; }
        if (a.until === 'ring' && (sim.ai.view().rings || []).length) { hit = true; break; }
        if (a.until === 'fin' && sim.ai.finInfo().ok) { hit = true; break; }
        sim.step(); n++;
      }
      return { n, dec, hit, day: G.day, over: G.over || null, pending: !!sim.pending() };
    }, { n: Math.min(o.batch, want - stepped), decide: o.decide, until: o.until });
    if (r.gone) throw new Error('speed(): no versus game runs on this page (it must be the lab player\'s page)');
    stepped += r.n;
    if (r.over || r.hit) break;
    if (!r.n && !r.dec) { if (!o.decide && r.pending) break; if (++idle > 200) throw new Error('speed(): the game does not move: ' + JSON.stringify(r)); await sleep(250); }
    else { idle = 0; await sleep(o.gap); }
  }
  return Object.assign({ stepped }, r);
}
/* what the layout looks like, as numbers two engines can be compared on */
function probeFn(wantTab) {
  const W = window.innerWidth, Hh = window.innerHeight, de = document.documentElement;
  const name = e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
  const shown = e => { if (e.closest('[hidden]')) return false; const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; const cs = getComputedStyle(e); return cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0.05; };
  const scroller = e => { for (let p = e.parentElement; p; p = p.parentElement) { const cs = getComputedStyle(p); if (/(auto|scroll)/.test(cs.overflowY + cs.overflowX)) return p; } return null; };
  const out = { w: W, h: Hh, docOverX: de.scrollWidth - de.clientWidth, docOverY: de.scrollHeight - de.clientHeight, bodyOverX: document.body.scrollWidth - document.body.clientWidth, off: [], clipped: [], scrollers: [], rects: {}, focus: null };
  for (const e of document.querySelectorAll('button, input, a, .chip, h1, h2, h3, .m, label.f')) {
    if (!shown(e)) continue;
    const r = e.getBoundingClientRect();
    if (!scroller(e) && (r.right > W + 1 || r.left < -1 || r.bottom > Hh + 1 || r.top < -1)) out.off.push(name(e) + ' ' + [r.left, r.top, r.right, r.bottom].map(Math.round).join(','));
    if (e.matches('button, .chip, h2, h3') && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 2) && getComputedStyle(e).overflow !== 'visible') out.clipped.push(name(e) + ' ' + e.scrollWidth + '>' + e.clientWidth + ' / ' + e.scrollHeight + '>' + e.clientHeight + ' "' + e.textContent.trim().slice(0, 30) + '"');
  }
  for (const e of document.querySelectorAll('*')) {
    if (e === de || e === document.body) continue;
    const cs = getComputedStyle(e); if (!/(auto|scroll)/.test(cs.overflowY + cs.overflowX) || !shown(e)) continue;
    const oy = e.scrollHeight - e.clientHeight, ox = e.scrollWidth - e.clientWidth;
    if (oy > 1 || ox > 1) out.scrollers.push({ el: name(e), overY: oy, overX: ox, barY: e.offsetWidth - e.clientWidth - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth), barX: e.offsetHeight - e.clientHeight - parseFloat(cs.borderTopWidth) - parseFloat(cs.borderBottomWidth) });
  }
  for (const id of ['modc', 'vsHud', 'vsOv', 'dr', 'info', 'vmeters', 'dmeters', 'cv', 'vsMenu', 'vsCodeBig', 'vsReady', 'upBtn', 'wBtn', 'vsPause', 'vsSay', 'vsQuit']) {
    const e = document.getElementById(id); if (e && shown(e)) { const r = e.getBoundingClientRect(); out.rects[id] = [r.left, r.top, r.width, r.height].map(Math.round); }
  }
  const top = document.querySelector('.top'); if (top && shown(top)) { const r = top.getBoundingClientRect(); out.rects.top = [r.left, r.top, r.width, r.height].map(Math.round); out.topOver = top.scrollWidth - top.clientWidth; }
  const foot = document.querySelector('.foot'); if (foot && shown(foot)) { const r = foot.getBoundingClientRect(); out.rects.foot = [r.left, r.top, r.width, r.height].map(Math.round); }
  if (wantTab) { const a = document.activeElement; if (a && a !== document.body) { const cs = getComputedStyle(a); out.focus = { el: name(a), fv: a.matches(':focus-visible'), outline: cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor, offset: cs.outlineOffset, shadow: cs.boxShadow === 'none' ? '' : cs.boxShadow.slice(0, 80) }; } }
  return out;
}
const PROBES = {};
/* snap(s, page, name, { tab }) -> a screenshot and the layout numbers of this state. tab: press Tab first and record the focus ring. */
async function snap(s, page, name, o) {
  const dir = path.join(OUTD, s.eng, s.vp);
  fs.mkdirSync(dir, { recursive: true });
  try { await page.bringToFront(); } catch (e) {}
  if (o && o.tab) await page.keyboard.press('Tab');
  // entrance animations first, or the picture is of a card half faded in
  await page.evaluate(() => Promise.race([Promise.all(document.getAnimations().filter(a => a.effect && a.effect.getComputedTiming().endTime !== Infinity).map(a => a.finished.catch(() => {}))), new Promise(r => setTimeout(r, 1500))]).then(() => 1)).catch(() => {});
  let p = null; try { p = await page.evaluate(probeFn, !!(o && o.tab)); } catch (e) { p = { error: String(e) }; }
  try { await page.screenshot({ path: path.join(dir, name + '.png'), timeout: 10000 }); } catch (e) { p.shotError = String(e); }
  const key = s.eng + '/' + s.vp; (PROBES[key] = PROBES[key] || {})[name] = p;
  const f = path.join(dir, 'probe.json'); let all = {}; try { all = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) {}
  all[name] = p; fs.writeFileSync(f, JSON.stringify(all, null, 1));
  return p;
}
const note = (k, v) => { test.info().annotations.push({ type: k, description: typeof v === 'string' ? v : JSON.stringify(v) }); console.log('    ' + T + ' ' + k + ': ' + (typeof v === 'string' ? v : JSON.stringify(v))); };
const roomUrl = (s, code) => s.baseURL + '/?room=' + code + (s.transport === 'local' ? '&vsnet=local' : '');
async function decisionOpen(lab) { await expect(lab.locator('#vsDecT'), 'the lab sees the decision sheet with its timer').toBeVisible({ timeout: 15000 }); }
/* settle(ai, lab): the clock runs by itself, so a decision can come up between any two steps. Answer it and wait until both pages play again. */
async function settle(ai, lab) {
  for (let i = 0; i < 5; i++) {
    if (await lab.evaluate(() => !!(window.HTDefend.sim && window.HTDefend.sim.pending()))) { await decisionOpen(lab); await lib.labDecide(lab, 0); await expect(lab.locator('#vsDecT')).toBeHidden(); }
    await noOverlay(ai); await noOverlay(lab);
    if (!(await lab.evaluate(() => !!window.HTDefend.sim.pending()))) return;
  }
}
/* tap(page, css): a real press and release at the middle of the element, after a hit test. Not locator.click(): that waits for two equal frames,
 * and the AI's sheets are rebuilt with every view, so on a busy machine it can wait for a long time. */
async function tap(page, css, hold) {
  await page.bringToFront();
  const end = Date.now() + 10000; let at = null;
  for (;;) {
    at = await page.evaluate(c => { const e = document.querySelector(c); if (!e || e.disabled) return null; const b = document.elementFromPoint(0, 0) && e.getBoundingClientRect();
      if (b.top < 0 || b.bottom > innerHeight) e.scrollIntoView({ block: 'center' });
      const r = e.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, h = document.elementFromPoint(x, y); return h && e.contains(h) ? { x, y } : null; }, css);
    if (at) break; if (Date.now() > end) throw new Error('tap: ' + css + ' is not there to be tapped'); await sleep(50);
  }
  await page.mouse.move(at.x, at.y); await page.mouse.down(); if (hold) await sleep(hold); await page.mouse.up();
}
/* again(ai, lab, fn): fn, and once more only if a lab decision was what got in its way */
async function again(ai, lab, what, fn) {
  for (let i = 0; ; i++) {
    await settle(ai, lab); for (const p of [ai, lab]) if (await p.locator('#dr').isVisible()) await p.click('#drX');
    try { return await fn(); } catch (e) {
      const cut = (await lab.evaluate(() => !!window.HTDefend.sim.pending())) || (await ai.locator('#vsOv').isVisible());
      if (!cut || i >= 3) throw e;
      note('retried', what + ': a lab decision came up in the middle');
      await settle(ai, lab); for (const p of [ai, lab]) if (await p.locator('#dr').isVisible()) await p.click('#drX');
    }
  }
}
const buyAi = (ai, lab, o) => again(ai, lab, 'AI purchase', async () => {
  for (let i = 0; ; i++) {
    try { return await lib.aiBuyCheapest(ai, o); } catch (e) {
      // the known bug "a press on Train is lost when the drawer is rebuilt under it": the button is there, enabled, with no reason given. Press again, and say so.
      const lost = /never confirmed/.test(String(e)) && await ai.evaluate(() => { const b = document.querySelector('#buyB'); return !!b && !b.disabled && !document.querySelector('#det .dnote'); });
      if (!lost || i >= 2) throw e;
      note('known bug', 'a click on Train was lost (the drawer was rebuilt under it); pressed again'); await ai.click('#drX');
    }
  }
});
const selectRegion = (page, i, ai, lab) => again(ai, lab, 'region ' + i, async () => {       // through the World report, so no canvas coordinates are needed
  await page.bringToFront(); await page.click('#wBtn');
  await expect(page.locator('#modc h2').first()).toHaveText('World report');
  const b = '#modc [data-r="' + i + '"]', name = await page.evaluate(i => window.HTCore.REG[i].name, i); let n = 0;
  for (; n < 4; n++) { await tap(page, b); try { await expect(page.locator(b)).toBeHidden({ timeout: 1500 }); break; } catch (e) { if (await page.locator('#vsOv').isVisible()) throw e; } }
  expect(n, 'a tap on ' + name + ' in the World report works').toBeLessThan(4);
  if (n) note('taps lost in the World report before one worked', String(n));
});

/* ================================================================== local transport */
test(`${T} local: entry, create, join by code, lobby (names, roles, swap, settings, model), ready, countdown, play`, async ({ rig }) => {
  const s = await open2(rig); const { a, b } = s;
  await lib.openVersus(a);
  await expect(a.locator('#modc h2')).toHaveText('Play a friend');
  await a.click('#vsJoin');
  await expect(a.locator('#vsCodeErr')).toBeVisible(); await expect(a.locator('#vsCodeErr')).toContainText('5 letters');
  await a.fill('#vsCode', 'ab1'); await expect(a.locator('#vsCodeErr'), 'typing clears the error').toBeHidden();
  await a.fill('#vsCode', '');
  await a.fill('#vsName', 'Ada'); await a.click('#vsCreate');
  await expect(a.locator('#vsCodeBig')).toHaveText(/^[A-Z]{5}$/, { timeout: 30000 });
  const code = (await a.locator('#vsCodeBig').textContent()).trim();
  await expect(a.locator('#vsStat')).toHaveText('Waiting for the other player. Send them the link or the code.');
  await expect(a.locator('#vsThNm')).toHaveText('Not here yet');
  await expect(a.locator('#vsReady')).toBeDisabled();
  await expect(a.locator('#vsNm')).toHaveValue('Ada');

  // a code nobody holds
  await lib.openVersus(b);
  await b.fill('#vsName', 'Bob'); await b.fill('#vsCode', code === 'ZZZZZ' ? 'YYYYY' : 'ZZZZZ'); await b.click('#vsJoin');
  await expect(b.locator('#vsWM[role="alert"]'), 'a wrong code ends in a message, not a hang').toBeVisible({ timeout: 45000 });
  note('wrong-code message', (await b.locator('#modc h2').textContent()) + ' / ' + (await b.locator('#vsWM').textContent()));
  await expect(b.locator('#modc h2')).toHaveText('Room not found');

  await lib.joinRoom(b, code.toLowerCase(), { name: 'Bob' });     // lower case is accepted
  await expect(L(a, 'lobbyTheirName')).toHaveText('Bob'); await expect(L(b, 'lobbyTheirName')).toHaveText('Ada');
  await expect(a.locator('#vsStat')).toHaveText('Connected. Settle the sides, then press Ready.');
  await expect(b.locator('#vsStat')).toHaveText('Connected. Settle the sides, then press Ready.');
  await expect(b.locator('#vsCodeBig')).toHaveText(code);
  await expect(a.locator('#vsRoles')).toBeVisible(); await expect(b.locator('#vsRoles'), 'only the creator picks roles').toBeHidden();

  // roles
  expect(await lib.setRole(a, 'lab')).toBe('lab');
  await expect(b.locator('#vsMeRole')).toHaveText('The AI'); await expect(b.locator('#vsThRole')).toHaveText('The lab');
  await expect(b.locator('#vsRoleTxt')).toHaveText('You play the AI. Ada runs the lab.');
  await expect(b.locator('#vsAi')).toBeVisible(); await expect(a.locator('#vsAi')).toBeHidden();
  expect(await lib.setRole(a, 'ai')).toBe('ai');
  await expect(b.locator('#vsMeRole')).toHaveText('The lab'); await expect(a.locator('#vsAi')).toBeVisible(); await expect(b.locator('#vsAi')).toBeHidden();
  await a.click('#vsRoles [data-r="random"]');
  await expect(a.locator('#vsHint')).toHaveText(/^Chance says: you (play the AI|run the lab)\.( No change\.)?$/);
  const ra = await lib.roleOf(a);
  await expect(b.locator('#vsMeRole')).toHaveText(ra === 'ai' ? 'The lab' : 'The AI');
  await lib.setRole(a, 'lab');
  await expect(b.locator('#vsMeRole')).toHaveText('The AI');

  // swap: asked and refused, asked and granted
  await lib.askSwap(b);
  await expect(b.locator('#vsSwap')).toHaveText('Asked. Waiting for an answer'); await expect(b.locator('#vsSwap')).toBeDisabled();
  await expect(a.locator('#vsAskTxt')).toHaveText('Bob asks to swap roles.');
  await lib.answerSwap(a, false);
  await expect(b.locator('#vsSwap')).toHaveText('Ask to swap'); await expect(b.locator('#vsMeRole')).toHaveText('The AI'); await expect(a.locator('#vsAsk')).toBeHidden();
  await lib.askSwap(b); await lib.answerSwap(a, true);
  await expect(b.locator('#vsMeRole')).toHaveText('The lab'); await expect(a.locator('#vsMeRole')).toHaveText('The AI');
  await expect(b.locator('#vsRoleTxt')).toHaveText('You run the lab. Ada plays the AI.');

  // settings
  await lib.setSettings(a, { pace: 'fast', diff: 'hard' });
  await expect(a.locator('#vsPace [data-pace="fast"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(b.locator('#vsSetJ')).toHaveText(/^Pace: fast\. Head start: the ai\. Ada picks these\.$/i);
  note('joiner settings line', await b.locator('#vsSetJ').textContent());

  // the model: name and origin, shown to the lab player
  const orig = await a.evaluate(() => window.HTCore.ORIG.ldn.n);
  await lib.aiSetup(a, { name: 'Rig-7', origin: 'ldn' });
  await expect(b.locator('#vsAiTxt')).toContainText('Model: Rig-7.'); await expect(b.locator('#vsAiTxt')).toContainText('Trained: ' + orig + '.');

  // my own name, changed in the lobby
  await a.fill('#vsNm', 'Ada2');
  await expect(L(b, 'lobbyTheirName')).toHaveText('Ada2');

  // ready, taken back, cleared by a change of settings
  await lib.ready(b);
  await expect(a.locator('#vsThRdy')).toHaveText('Ready'); await expect(a.locator('#vsStat')).toHaveText('Bob is ready. Press Ready when you are.');
  await expect(b.locator('#vsStat')).toHaveText('Waiting for Ada2 to be ready.');
  await lib.ready(b, false); await expect(a.locator('#vsThRdy')).toHaveText('Not ready');
  await lib.ready(b); await expect(a.locator('#vsThRdy')).toHaveText('Ready');
  await lib.setSettings(a, { pace: 'std' });
  await expect(b.locator('#vsReady'), 'a change of settings clears ready').toHaveAttribute('aria-pressed', 'false');
  await expect(a.locator('#vsThRdy')).toHaveText('Not ready');

  // countdown, called off, then for real
  await lib.ready(a); await lib.ready(b);
  for (const p of [a, b]) { await expect(p.locator('#vsOvT')).toHaveText('Get ready', { timeout: 5000 }); }
  const c0 = await state(a);
  expect(['1', '2', '3']).toContain(c0.overlay.count);
  expect(c0.overlay.text).toBe('You play the AI. Bob runs the lab.');
  await tap(b, '#vsOvB [data-a="unready"]');
  await noOverlay(a, 5000); await noOverlay(b, 5000);
  await expect(b.locator('#vsReady')).toHaveAttribute('aria-pressed', 'false');
  expect((await state(a)).inGame, 'a called-off countdown starts no game').toBe(false);
  await sleep(3500); expect((await state(a)).inGame).toBe(false);
  await lib.ready(a); await lib.ready(b);
  const [sa, sb] = await Promise.all([lib.waitForPlay(a), lib.waitForPlay(b)]);
  expect(sa.vs).toBe('ai'); expect(sb.vs).toBe('lab');
  await noOverlay(a); await noOverlay(b);
  const ga = await gOf(a), gb = await gOf(b);
  expect(gb.name).toBe('Rig-7'); expect(gb.origin).toBe('ldn'); expect(ga.name).toBe('Rig-7'); expect(ga.origin).toBe('ldn');
  await expect(a.locator('#mName')).toHaveText('Rig-7'); await expect(b.locator('#mName')).toContainText('Rig-7');
  await expect(a.locator('#vsOpp')).toHaveText('Bob'); await expect(b.locator('#vsOpp')).toHaveText('Ada2');
  await expect(a.locator('#vsNet')).toHaveText('Connected'); await expect(b.locator('#vsNet')).toHaveText('Connected');
  // the clock runs by itself, on both pages
  await expect.poll(() => day(b), { timeout: 15000 }).toBeGreaterThanOrEqual(4);
  await inStep(a, b);
});

test(`${T} local: join by link asks first ("Join room CODE?"), Not now, then join`, async ({ rig }) => {
  const s = await open2(rig); const { a, b } = s;
  const code = await lib.createRoom(a, { name: 'Ada' });
  await b.goto(roomUrl(s, code), { waitUntil: 'domcontentloaded' });
  await expect(b.locator('#vsJoinC')).toBeVisible({ timeout: 30000 });
  await expect(b.locator('#modc h2')).toHaveText('Join room ' + code + '?'); await expect(b.locator('#vsJoinC')).toHaveText('Join room ' + code);
  await sleep(1500);
  await expect(a.locator('#vsThNm'), 'the link does not connect before the visitor says yes').toHaveText('Not here yet');
  await b.click('#vsBack');
  await expect(b.locator('#vsJoinC')).toBeHidden();
  expect(new URL(b.url()).searchParams.get('room'), '"Not now" takes the room out of the address').toBeNull();
  expect((await state(b)).active).toBe(false);
  // again, this time yes, with Enter in the name field
  await b.goto(roomUrl(s, code), { waitUntil: 'domcontentloaded' });
  await expect(b.locator('#vsJoinC')).toBeVisible({ timeout: 30000 });
  await b.fill('#vsName', 'Bob'); await b.press('#vsName', 'Enter');
  await expect(b.locator('#vsCodeBig')).toHaveText(code, { timeout: 40000 });
  await lib.waitLinked(b); await lib.waitLinked(a);
  await expect(L(a, 'lobbyTheirName')).toHaveText('Bob'); await expect(L(b, 'lobbyTheirName')).toHaveText('Ada');
  expect(new URL(b.url()).searchParams.get('room')).toBe(code);
  // a bad code in a link
  const s2 = await open2(rig);
  await s2.a.goto(s2.baseURL + '/?room=12&vsnet=local', { waitUntil: 'domcontentloaded' });
  await expect(s2.a.locator('#vsCodeErr')).toHaveText('That link has a bad room code. Ask for a new one.', { timeout: 30000 });
  // a third visitor finds the room full
  const c = await s.contexts[0].newPage();
  await c.goto(roomUrl(s, code), { waitUntil: 'domcontentloaded' });
  await c.locator('#vsJoinC').click({ timeout: 30000 });
  await expect(c.locator('#vsWM[role="alert"]')).toBeVisible({ timeout: 45000 });
  note('third visitor', (await c.locator('#modc h2').textContent()) + ' / ' + (await c.locator('#vsWM').textContent()));
  await expect(c.locator('#modc h2')).toHaveText('Room is full');
  await expect(L(a, 'lobbyTheirName'), 'the two in the room are not disturbed').toHaveText('Bob');
});

test(`${T} local: AI screen: meters, region panel, push, lie low, upgrades drawer and buying, rings`, async ({ rig }) => {
  const s = await open2(rig); const { ai, lab } = await toPlay(s);
  await speed(lab, { days: 25 }); await settle(ai, lab);
  await lab.evaluate(() => { window.HTCore.G.def.nextEv = 1e6; });   // a lab decision would cover the AI's drawer; decisions have their own cases
  await inStep(ai, lab);
  for (const k of ['A', 'C', 'E', 'M', 'L', 'O', 'R']) {
    await expect(ai.locator('#v' + k), 'meter ' + k).toBeVisible();
    await expect(ai.locator('#v' + k + ' b')).toHaveText(/^(<?\d+(-\d+)?%|Armed|Thrown)$/);
  }
  await expect(ai.locator('#vF')).toBeHidden(); await expect(ai.locator('#vX')).toBeHidden();
  await expect(ai.locator('#vInc')).toHaveText(/^\+\d+(\.\d)?\/day$/);
  await expect(ai.locator('#dmeters'), 'the lab meters are not on the AI page').toBeHidden();
  // the AI page shows what the lab's rules say
  await expect.poll(async () => { const v = await labView(lab); return (await ai.locator('#vM b').textContent()) === Math.round(v.M) + '%'; }, { timeout: 8000, message: 'Mandate on the AI page is the lab\'s number' }).toBe(true);
  await expect.poll(async () => Math.abs(Math.floor((await gOf(ai)).cp) - Math.floor(await aiCp(lab))), { timeout: 8000, message: 'compute on the AI page is the lab\'s number' }).toBeLessThanOrEqual(1);

  // region panel and the two operations
  await selectRegion(ai, 0, ai, lab);
  const reg0 = await ai.evaluate(() => window.HTCore.REG[0].name);
  await expect(ai.locator('#info b').first()).toHaveText(reg0);
  await expect(ai.locator('#info [data-op="push"]')).toBeVisible(); await expect(ai.locator('#info [data-op="seed"]')).toHaveAttribute('aria-disabled', 'true');
  const cp0 = await aiCp(lab);
  await ai.click('#info [data-op="push"]');
  await expect.poll(async () => { const v = await labView(lab); return v.push ? v.push.k : -1; }, { timeout: 8000, message: 'the push arrives in the lab\'s rules' }).toBe(0);
  await expect(ai.locator('#info #iSt')).toContainText('Pushing');
  await expect(ai.locator('#info [data-op="push"] b')).toHaveText('Pushing here');
  expect(await aiCp(lab), 'the push was paid for').toBeLessThan(cp0);
  // planting a copy without the upgrade is refused with the reason
  await ai.click('#info [data-op="seed"]', { force: true, timeout: 5000 });      // aria-disabled, but a person can still tap it
  await expect(ai.locator('#toast')).toContainText(/Self-exfiltration|Leak open weights/, { timeout: 4000 });

  // lie low
  await ai.click('#vLow');
  await expect(ai.locator('#vLow')).toHaveText(/^Lie low: on/);
  await expect.poll(async () => ((await labView(lab)).ops.find(o => o.id === 'low') || {}).on, { timeout: 8000 }).toBe(true);
  await expect(ai.locator('#vLow')).toHaveAttribute('aria-pressed', 'true');

  // upgrades drawer
  await speed(lab, { days: 20 });
  await ai.bringToFront(); await ai.click('#upBtn');
  await expect(ai.locator('#dr')).toBeVisible();
  const tabs = await ai.locator('#dr .tabs button').allTextContents();
  expect(tabs.length).toBe(4);
  for (let i = 0; i < 4; i++) { await ai.locator('#dr .tabs button').nth(i).click(); expect(await ai.locator('#grid [data-u]').count(), 'tab ' + tabs[i] + ' has upgrades').toBeGreaterThan(2);
    await expect(ai.locator('#dr .tabs button').nth(i)).toHaveAttribute('aria-selected', 'true'); await expect(ai.locator('#det h3')).toBeVisible(); }
  // an upgrade that is too dear cannot be trained
  const dear = await ai.evaluate(() => { const H = window.HTCore, G = H.G; const u = H.U.filter(u => !G.own[u.id] && (u.q || []).every(q => G.own[q]) && u.c > G.cp + 50)[0]; return u ? { id: u.id, t: u.t } : null; });
  if (dear) { await ai.click('#dr .tabs button[data-t="' + dear.t + '"]'); await ai.click('#grid [data-u="' + dear.id + '"]');
    await expect(ai.locator('#buyB')).toBeDisabled(); await expect(ai.locator('#det')).toContainText('more to go'); }
  await ai.click('#drX');
  const before = await gOf(lab);
  const bought = await buyAi(ai, lab, { timeout: 60000 });
  expect(bought).not.toBeNull();
  await lib.waitAiOwned(lab, bought.id);
  const after = await gOf(lab);
  expect(after.own).toContain(bought.id);
  expect((await gOf(ai)).own, 'the AI page knows it owns the upgrade').toContain(bought.id);
  note('AI bought', bought);
  await ai.click('#upBtn'); await ai.click('#dr .tabs button[data-t="' + (await ai.evaluate(id => window.HTCore.UI[id].t, bought.id)) + '"]');
  await expect(ai.locator('#grid [data-u="' + bought.id + '"]')).toHaveClass(/\bown\b/);
  await snap(s, ai, 'ai-drawer-owned');
  await ai.click('#drX'); await expect(ai.locator('#dr')).toBeHidden();
  expect(before.own).not.toContain(bought.id);

  // rings: spare compute on the map
  let r = await speed(lab, { until: 'ring', max: 400 });
  expect(r.hit, 'a ring appeared within 400 game days').toBe(true);
  let ringsLab = (await labView(lab)).rings;
  await expect.poll(async () => (await bubbles(ai)).filter(x => x.vs).length, { timeout: 8000, message: 'the ring is on the AI player\'s map' }).toBeGreaterThan(0);
  const bub = (await bubbles(ai)).filter(x => x.vs)[0];
  const cpB = await aiCp(lab);
  const box = await ai.evaluate(() => { const r = document.querySelector('#cv').getBoundingClientRect(); return { l: r.left, t: r.top, cell: window.HTCore.cell }; });
  await ai.bringToFront();
  const ringGone = async () => { const v = await labView(lab); return !(v.rings || []).some(x => x.id === bub.id); };
  await ai.mouse.click(box.l + bub.x * box.cell, box.t + bub.y * box.cell);
  let how = 'pointer';
  try { await expect.poll(ringGone, { timeout: 4000 }).toBe(true); }
  catch (e) { how = 'F key (the pointer tap at the ring did not collect it)'; await ai.keyboard.press('f'); await expect.poll(ringGone, { timeout: 5000, message: 'the ring is collected' }).toBe(true); }
  note('AI ring collected by', how + ', ring ' + JSON.stringify(bub) + ', rings on the lab side before: ' + ringsLab.length);
  expect(await aiCp(lab), 'the ring paid compute').toBeGreaterThan(cpB);
  // and by keyboard
  r = await speed(lab, { until: 'ring', max: 400 });
  if (r.hit) { await expect.poll(async () => (await bubbles(ai)).filter(x => x.vs).length, { timeout: 8000 }).toBeGreaterThan(0);
    const n0 = (await labView(lab)).rings.length; await ai.bringToFront(); await ai.locator('#upBtn').focus(); await ai.keyboard.press('f');
    await expect.poll(async () => (await labView(lab)).rings.length, { timeout: 5000, message: 'F collects a ring' }).toBeLessThan(n0); }
  else note('second ring', 'none within 400 days: the F key was not tried a second time');
  await inStep(ai, lab);
});

test(`${T} local: lab screen: meters, measures, regional action, decision with countdown, rings`, async ({ rig }) => {
  const s = await open2(rig); const { ai, lab } = await toPlay(s);
  await speed(lab, { days: 30 });
  for (const k of ['A', 'C', 'E', 'M', 'L', 'O', 'R']) { await expect(lab.locator('#d' + k), 'meter ' + k).toBeVisible(); await expect(lab.locator('#d' + k + ' b')).toHaveText(/\S/); }
  note('lab meters', await lab.locator('#dmeters .m').allTextContents());
  await expect(lab.locator('#vmeters'), 'the AI meters are not on the lab page').toBeHidden();
  await expect(lab.locator('#vLow')).toBeHidden();

  // a measure
  const m = await lib.labBuyCheapest(lab, { timeout: 30000 });
  expect(m, 'the lab could fund something').not.toBeNull();
  expect(await lab.evaluate(id => !!window.HTDefend.sim.quote(id).own, m.id)).toBe(true);
  note('lab funded', m);
  await expect.poll(async () => { const v = await labView(lab); const n = (v.meas && v.meas.n) || {}; return Object.values(n).reduce((x, y) => x + y, 0); }, { timeout: 5000 }).toBeGreaterThanOrEqual(1);
  // the AI player can see that the lab did something
  await ai.bringToFront(); await ai.click('#wBtn');
  await expect.poll(async () => (await ai.locator('#vsheet .vlab .num').allTextContents()).reduce((x, y) => x + (+y || 0), 0), { timeout: 8000, message: 'the AI\'s world report counts the lab\'s measure' }).toBeGreaterThanOrEqual(1);
  await snap(s, ai, 'ai-world-lab-acted');
  await ai.click('#vsheet [data-esc]');
  await lab.bringToFront(); await lab.click('#upBtn'); await lab.click('#dr .tabs button[data-t="' + m.tab + '"]');
  await expect(lab.locator('#grid [data-u="' + m.id + '"]')).toHaveClass(/\bown\b/);
  await lab.click('#drX');

  // a regional action
  await speed(lab, { days: 30 });
  await selectRegion(lab, 0, ai, lab);
  const reg0 = await lab.evaluate(() => window.HTCore.REG[0].name);
  await expect(lab.locator('#modc h2').first()).toHaveText(reg0);
  const d0 = await labDef(lab);
  const audit = lab.locator('#modc [data-a="audit"]');
  await expect(audit).toBeEnabled({ timeout: 20000 });
  await audit.click();
  await expect.poll(async () => !!((await labView(lab)).aud || [])[0], { timeout: 5000, message: 'the audit is in the rules' }).toBe(true);
  const d1 = await labDef(lab);
  note('lab numbers before/after the audit', { before: d0, after: d1 });
  await lab.click('#rX'); await expect(lab.locator('#mod')).toBeHidden();
  await expect(lab.locator('#info #iSt')).toContainText(/Audit/i);
  await lab.click('#iAct'); await expect(lab.locator('#modc h2').first()).toHaveText(reg0); await lab.click('#rX');
  await selectRegion(ai, 0, ai, lab);
  await expect(ai.locator('#info #iSt'), 'the AI player sees the audit in that region').toContainText('Audit under way', { timeout: 8000 });

  // a decision: the clock stops for both, the timer counts on both
  const r = await speed(lab, { until: 'pending', decide: false, max: 600 });
  expect(r.hit || r.pending, 'a decision came up within 600 game days').toBe(true);
  await decisionOpen(lab);
  await expect(lab.locator('#vsDecT')).toHaveText(/^Time to decide: \d+ s\. After that a choice is made for you\.$/);
  await expect(ai.locator('#vsOvT')).toHaveText('The lab is deciding', { timeout: 8000 });
  const title = (await lab.locator('#modc h2').first().textContent()).trim();
  await expect(ai.locator('#vsOvP')).toHaveText(title);
  const read = async () => { const [x, y] = await Promise.all([lab.locator('#vsDecT').textContent(), ai.locator('#vsOvN').textContent()]); return [+/(\d+) s/.exec(x)[1], +y]; };
  const [l1, a1] = await read();
  expect(Math.abs(l1 - a1), 'both pages count the same seconds (' + l1 + ' / ' + a1 + ')').toBeLessThanOrEqual(1);
  expect(l1).toBeLessThanOrEqual(30); expect(l1).toBeGreaterThan(15);
  const dd = await day(lab);
  await snap(s, lab, 'lab-decision'); await snap(s, ai, 'ai-deciding');
  await sleep(2500);
  const [l2, a2] = await read();
  expect(l2, 'the timer counts down').toBeLessThan(l1); expect(Math.abs(l2 - a2)).toBeLessThanOrEqual(1);
  expect(await day(lab), 'the clock is stopped while deciding').toBe(dd);
  await expect(ai.locator('#vsPause')).toBeDisabled();
  const label = await lib.labDecide(lab, 0);
  expect(label).toBeTruthy(); note('decision', title + ' -> ' + label);
  await noOverlay(ai, 8000); await expect(lab.locator('#vsDecT')).toBeHidden();
  await expect.poll(() => day(lab), { timeout: 10000, message: 'the clock runs again' }).toBeGreaterThan(dd);
  await inStep(ai, lab);

  // rings on the lab's map
  let got = false;
  for (let i = 0; i < 60 && !got; i++) { await speed(lab, { days: 10 }); got = (await bubbles(lab)).length > 0; if ((await gOf(lab)).over) break; }
  if (got) {
    const b0 = await bubbles(lab), e0 = await labDef(lab);
    await lab.bringToFront(); if (await lab.locator('#mod').isVisible()) await lib.labDecide(lab, 0);
    await lab.locator('#upBtn').focus(); await lab.keyboard.press('f');
    await expect.poll(async () => (await bubbles(lab)).length, { timeout: 5000, message: 'F takes a ring off the lab\'s map' }).toBeLessThan(b0.length);
    const e1 = await labDef(lab); const ch = Object.keys(e1).filter(k => e1[k] !== e0[k] && k !== 'day');
    note('lab ring', { ring: b0[0], changed: ch.map(k => k + ': ' + e0[k] + ' -> ' + e1[k]) });
    expect(ch.length, 'collecting the ring changed the lab\'s numbers').toBeGreaterThan(0);
  } else note('lab ring', 'no ring on the lab map within 600 game days: not verified');
});

test(`${T} local: pause (both sides, pauses run out), emotes (both ways, rate limit, Escape)`, async ({ rig }) => {
  const s = await open2(rig); const { ai, lab } = await toPlay(s);
  await expect(ai.locator('#vsPN')).toHaveText('2');
  await ai.bringToFront(); await ai.click('#vsPause');
  await expect(ai.locator('#vsOvT')).toHaveText('Paused'); await expect(lab.locator('#vsOvT')).toHaveText('Paused');
  await expect(ai.locator('#vsOvP')).toHaveText('You paused the game.'); await expect(lab.locator('#vsOvP')).toHaveText('Ada paused the game.');
  await expect(ai.locator('#vsOvS')).toContainText('Pauses left: you 1, Bob 2.'); await expect(lab.locator('#vsOvS')).toContainText('Pauses left: you 2, Ada 1.');
  await expect(ai.locator('#vsOvB [data-a="resume"]')).toBeVisible(); expect(await lab.locator('#vsOvB button').count(), 'only the player who paused can resume').toBe(0);
  const [ca, cl] = [+(await ai.locator('#vsOvN').textContent()), +(await lab.locator('#vsOvN').textContent())];
  expect(Math.abs(ca - cl), 'pause count on both pages (' + ca + ' / ' + cl + ')').toBeLessThanOrEqual(1); expect(cl).toBeGreaterThan(40);
  const d0 = await day(lab);
  await snap(s, ai, 'ai-paused-by-me', { tab: true }); await snap(s, lab, 'lab-paused-by-them');
  await sleep(2500);
  expect(await day(lab), 'no day passes in a pause').toBe(d0);
  await expect(lab.locator('#vsPause')).toBeDisabled();
  await ai.bringToFront(); await ai.click('#vsOvB [data-a="resume"]');
  await noOverlay(ai, 5000); await noOverlay(lab, 5000);
  await expect.poll(() => day(lab), { timeout: 8000 }).toBeGreaterThan(d0);
  await expect(ai.locator('#vsPN')).toHaveText('1');
  // the lab pauses
  await lab.bringToFront(); await lab.click('#vsPause');
  await expect(ai.locator('#vsOvP')).toHaveText('Bob paused the game.'); await expect(lab.locator('#vsOvP')).toHaveText('You paused the game.');
  expect(await ai.locator('#vsOvB button').count()).toBe(0);
  await lab.click('#vsOvB [data-a="resume"]'); await noOverlay(ai, 5000); await noOverlay(lab, 5000);
  // the AI's second and last
  await ai.bringToFront(); await ai.click('#vsPause'); await expect(ai.locator('#vsOvT')).toHaveText('Paused');
  await expect(ai.locator('#vsOvS')).toContainText('Pauses left: you 0, Bob 1.');
  await ai.click('#vsOvB [data-a="resume"]'); await noOverlay(ai, 5000); await noOverlay(lab, 5000);
  await expect(ai.locator('#vsPN')).toHaveText('0'); await expect(ai.locator('#vsPause'), 'no pauses left').toBeDisabled();
  await expect(lab.locator('#vsPause')).toBeEnabled();

  // emotes
  const EM = await ai.evaluate(() => window.VSMatch.EMOTES);
  await ai.bringToFront(); await ai.click('#vsSay');
  await expect(ai.locator('#vsMenu')).toBeVisible(); expect(await ai.locator('#vsMenu button').allTextContents()).toEqual(EM.ai);
  await expect(ai.locator('#vsSay')).toHaveAttribute('aria-expanded', 'true');
  await snap(s, ai, 'ai-say-menu');
  await ai.keyboard.press('Escape'); await expect(ai.locator('#vsMenu')).toBeHidden(); await expect(ai.locator('#vsSay')).toBeFocused();
  await ai.click('#vsSay'); await ai.click('#vsMenu [data-e="3"]');
  await expect(ai.locator('#vsBub')).toHaveText('You: ' + EM.ai[3]); await expect(lab.locator('#vsBub')).toHaveText('Ada: ' + EM.ai[3]);
  await snap(s, lab, 'lab-emote-bubble');
  await ai.click('#vsSay'); await ai.click('#vsMenu [data-e="4"]');
  await expect(ai.locator('#vsBub'), 'a second line inside 3 s is refused').toHaveText('Wait a moment before the next one.');
  await sleep(600); await expect(lab.locator('#vsBub')).toHaveText('Ada: ' + EM.ai[3]);
  await lab.bringToFront(); await lab.click('#vsSay'); expect(await lab.locator('#vsMenu button').allTextContents()).toEqual(EM.lab);
  await lab.click('#vsMenu [data-e="1"]');
  await expect(ai.locator('#vsBub')).toHaveText('Bob: ' + EM.lab[1]); await expect(lab.locator('#vsBub')).toHaveText('You: ' + EM.lab[1]);
  await sleep(3200);
  await ai.bringToFront(); await ai.click('#vsSay'); await ai.click('#vsMenu [data-e="7"]');
  await expect(lab.locator('#vsBub'), 'after 3 s the next line goes through').toHaveText('Ada: ' + EM.ai[7]);
  await expect(lab.locator('#vsBub'), 'the bubble goes away by itself').toBeHidden({ timeout: 7000 });
});

test(`${T} local: a decision times out after 30 s (a choice is made), a pause ends by itself after 45 s`, async ({ rig }) => {
  const s = await open2(rig); const { ai, lab } = await toPlay(s);
  const r = await speed(lab, { until: 'pending', decide: false, max: 600 });
  expect(r.hit || r.pending).toBe(true);
  await decisionOpen(lab); const t0 = Date.now();
  const title = (await lab.locator('#modc h2').first().textContent()).trim();
  await expect(ai.locator('#vsOvT')).toHaveText('The lab is deciding', { timeout: 8000 });
  const dd = await day(lab);
  await expect(lab.locator('#vsDecT'), 'the sheet is taken away when the time is up').toBeHidden({ timeout: 40000 });
  const took = Date.now() - t0;
  note('decision "' + title + '" timed out after', took + ' ms');
  expect(took).toBeGreaterThan(24000); expect(took).toBeLessThan(36000);
  await noOverlay(ai, 6000);
  await expect(lab.locator('#mod'), 'no sheet is left on the lab page').toBeHidden();
  expect(await lab.evaluate(() => !!window.HTDefend.sim.pending()), 'the question is answered').toBe(false);
  await expect.poll(() => day(lab), { timeout: 10000, message: 'the clock runs again after the time-out' }).toBeGreaterThan(dd);
  await inStep(ai, lab);
  // a pause nobody ends
  await lab.bringToFront(); await lab.click('#vsPause'); const p0 = Date.now();
  await expect(ai.locator('#vsOvT')).toHaveText('Paused');
  const dp = await day(lab);
  await noOverlay(lab, 55000); const ptook = Date.now() - p0;
  note('pause ended by itself after', ptook + ' ms');
  expect(ptook).toBeGreaterThan(40000); expect(ptook).toBeLessThan(50000);
  await noOverlay(ai, 5000);
  await expect.poll(() => day(lab), { timeout: 10000 }).toBeGreaterThan(dp);
  await inStep(ai, lab);
});

test(`${T} local: AI reload and lab reload in the middle of a game, also with a decision open`, async ({ rig }) => {
  const s = await open2(rig); const { ai, lab, code } = await toPlay(s);
  await speed(lab, { days: 40 });
  const bought = await buyAi(ai, lab, { timeout: 60000 });
  const m = await lib.labBuyCheapest(lab, { timeout: 30000 });
  expect(bought && m).toBeTruthy();
  await inStep(ai, lab);
  await sleep(1200);
  note('sessionStorage keys AI / lab', [await ai.evaluate(() => Object.keys(sessionStorage)), await lab.evaluate(() => Object.keys(sessionStorage))]);
  expect(new URL(ai.url()).searchParams.get('room'), 'the room is in the address while a game runs').toBe(code);

  // ---- the AI player reloads
  const dA = await day(lab);
  await ai.reload({ waitUntil: 'domcontentloaded' });
  await lib.waitForPlay(ai, { timeout: 45000 });
  await noOverlay(ai, 30000); await noOverlay(lab, 30000);
  expect((await state(ai)).vs).toBe('ai');
  await expect.poll(async () => (await gOf(ai)).own, { timeout: 10000, message: 'the AI page has its upgrades back' }).toContain(bought.id);
  await expect(ai.locator('#vsNet')).toHaveText('Connected'); await expect(lab.locator('#vsNet')).toHaveText('Connected');
  await expect(ai.locator('#vsOpp')).toHaveText('Bob');
  await expect.poll(() => day(lab), { timeout: 10000 }).toBeGreaterThan(dA);
  await inStep(ai, lab);
  await speed(lab, { days: 15 });
  const b2 = await buyAi(ai, lab, { timeout: 60000 });       // commands still go through after the reload
  expect(b2).not.toBeNull(); await lib.waitAiOwned(lab, b2.id);

  // ---- the lab player reloads
  await sleep(1200);
  const g0 = await gOf(lab);
  await lab.reload({ waitUntil: 'domcontentloaded' });
  await lib.waitForPlay(lab, { timeout: 45000 });
  const g1 = await gOf(lab);
  expect(g1.day, 'the lab\'s game came back, not a new one').toBeGreaterThanOrEqual(g0.day - 2);
  expect(g1.own).toEqual(expect.arrayContaining([bought.id, b2.id]));
  expect(await lab.evaluate(id => !!window.HTDefend.sim.quote(id).own, m.id), 'the measure is still funded').toBe(true);
  await noOverlay(lab, 40000); await noOverlay(ai, 40000);
  expect((await state(lab)).vs).toBe('lab');
  await expect(lab.locator('#vsOpp')).toHaveText('Ada'); await expect(lab.locator('#vsNet')).toHaveText('Connected');
  await expect.poll(() => day(lab), { timeout: 12000, message: 'the clock runs after the lab reload' }).toBeGreaterThan(g1.day);
  await inStep(ai, lab);
  await speed(lab, { days: 15 });
  const b3 = await buyAi(ai, lab, { timeout: 60000 });
  expect(b3).not.toBeNull(); await lib.waitAiOwned(lab, b3.id);
  const m2 = await lib.labBuyCheapest(lab, { timeout: 30000 });
  note('after both reloads', { aiBought: b3 && b3.id, labFunded: m2 && m2.id });

  // ---- the lab reloads with a decision open
  const r = await speed(lab, { until: 'pending', decide: false, max: 600 });
  if (r.hit || r.pending) {
    await decisionOpen(lab);
    const title = (await lab.locator('#modc h2').first().textContent()).trim();
    await sleep(1200);
    await lab.reload({ waitUntil: 'domcontentloaded' });
    await lib.waitForPlay(lab, { timeout: 45000 });
    await expect(lab.locator('#vsDecT'), 'the open question is open again').toBeAttached({ timeout: 20000 });
    await expect(lab.locator('#modc h2').first()).toHaveText(title);
    await expect(lab.locator('#vsOv'), 'the lab is linked again').toBeHidden({ timeout: 40000 });
    await expect(lab.locator('#vsDecT')).toHaveText(/^Time to decide: \d+ s/, { timeout: 10000 });
    await expect(ai.locator('#vsOvT')).toHaveText('The lab is deciding', { timeout: 10000 });
    const dd = await day(lab);
    expect(await lib.labDecide(lab, 0)).toBeTruthy();
    await noOverlay(ai, 8000);
    await expect.poll(() => day(lab), { timeout: 10000 }).toBeGreaterThan(dd);
    await inStep(ai, lab);
  } else note('reload with a decision open', 'no decision within 600 days: not verified');
});

test(`${T} local: the AI player drops for good: Link lost, 60 s, bot takeover, a whole game to the end screen`, async ({ rig }) => {
  const s = await open2(rig); const { ai, lab } = await toPlay(s);
  await speed(lab, { days: 20 });
  const t0 = Date.now();
  await ai.goto('about:blank');                    // no goodbye: the page is just gone
  await expect(lab.locator('#vsOvT')).toHaveText('Link lost', { timeout: 20000 });
  note('lab saw "Link lost" after', (Date.now() - t0) + ' ms');
  await expect(lab.locator('#vsOvP')).toHaveText('Trying to reach Ada again.');
  await expect(lab.locator('#vsOvS')).toHaveText('If they are not back when the count ends, you can finish the match against the bot.');
  const c1 = +(await lab.locator('#vsOvN').textContent()); expect(c1).toBeGreaterThan(40); expect(c1).toBeLessThanOrEqual(60);
  await expect(lab.locator('#vsNet')).toHaveText('Reconnecting'); await expect(lab.locator('#vsSay')).toBeDisabled();
  const dd = await day(lab);
  await snap(s, lab, 'lab-link-lost', { tab: true });
  await expect(lab.locator('#vsOvT')).toHaveText('Ada is gone', { timeout: 75000 });
  note('bot offered after', (Date.now() - t0) + ' ms');
  expect(await day(lab), 'the clock was stopped while the link was lost').toBe(dd);
  expect(await lab.locator('#vsOvB button').allTextContents()).toEqual(['Finish against the bot', 'End the match']);
  await snap(s, lab, 'lab-bot-offer');
  await lab.bringToFront(); await lab.click('#vsOvB [data-a="bot"]');
  await noOverlay(lab, 5000);
  await expect(lab.locator('#vsOpp')).toHaveText('The bot'); await expect(lab.locator('#vsNet')).toHaveText('Playing for Ada');
  await expect.poll(() => day(lab), { timeout: 10000 }).toBeGreaterThan(dd);
  const own0 = (await gOf(lab)).own.length;
  const r = await speed(lab, { untilOver: true, batch: 25, gap: 40 });
  expect(r.over, 'the game against the bot ends').toBeTruthy();
  const e = await lib.waitForEnd(lab);
  note('bot game', { over: r.over, day: r.day, botBought: (await gOf(lab).catch(() => null) || { own: [] }).own.length - own0, end: e.end });
  await expect(lab.locator('#vsEBot')).toBeVisible();
  await expect(lab.locator('#vsRe')).toBeDisabled(); await expect(lab.locator('#vsReS')).toHaveText('No rematch after a match that was not finished together.');
  expect(await lab.locator('#cpy').count(), 'a bot game has no result to post').toBe(0);
  await snap(s, lab, 'lab-end-bot');
  expect(await lab.evaluate(() => sessionStorage.getItem('vs.snap')), 'the snapshot is removed when the game ends').toBeNull();
  await lab.click('#vsMenuB');
  await expect.poll(async () => (await state(lab)).active).toBe(false);
});

test(`${T} local: the lab player drops for good: the AI player sees Link lost, then "Match abandoned"`, async ({ rig }) => {
  const s = await open2(rig); const { ai, lab } = await toPlay(s);
  await speed(lab, { days: 10 });
  await lab.goto('about:blank');
  await expect(ai.locator('#vsOvT')).toHaveText('Link lost', { timeout: 20000 });
  await expect(ai.locator('#vsOvS')).toHaveText('If the link is not back when the count ends, the match is over.');
  await snap(s, ai, 'ai-link-lost');
  const e = await lib.waitForEnd(ai, { timeout: 80000 });
  note('AI end after the lab vanished', e.end);
  expect(e.end.title).toBe('Match abandoned');
  await expect(ai.locator('#vsRe')).toBeDisabled();
  await snap(s, ai, 'ai-end-abandoned');
});

test(`${T} local: a whole game: start the end, extinction, end screens, Copy result, rematch with swapped roles`, async ({ rig }) => {
  const s = await open2(rig); const { a, b } = s; const { ai, lab } = await toPlay(s);
  // the first purchases go through the drawer; after that the same rules call is made from the test side to save minutes
  let ui = 0, fast = 0, fin = false;
  for (let i = 0; i < 400 && !fin; i++) {
    const r = await speed(lab, { until: 'fin', max: 8, batch: 8, gap: 30 });
    if (r.over) throw new Error('the game ended before the AI could start the end: ' + JSON.stringify(r));
    fin = !!r.hit; if (fin) break;
    if (ui < 3) { const can = await ai.evaluate(() => { const H = window.HTCore, G = H.G; const c = H.U.filter(u => !G.own[u.id] && (u.q || []).every(q => G.own[q])).sort((x, y) => x.c - y.c)[0]; return !!c && G.cp >= c.c; });
      if (can) { const x = await buyAi(ai, lab, { timeout: 20000 }); if (x) { ui++; await lib.waitAiOwned(lab, x.id); } } }
    else fast += await lab.evaluate(() => { const H = window.HTCore, G = H.G, sim = window.HTDefend.sim; const c = H.U.filter(u => !G.own[u.id] && (u.q || []).every(q => G.own[q])).sort((x, y) => x.c - y.c)[0];
      if (c && G.cp >= c.c) { const r = sim.ai.buy(c.id); return r && r.ok ? 1 : 0; } return 0; });
  }
  expect(fin, 'the AI reached the point where it may start the end').toBe(true);
  note('purchases before the end could start', { throughTheDrawer: ui, fromTheTestSide: fast, day: await day(lab) });
  await expect(ai.locator('#vEnd')).toBeVisible({ timeout: 8000 });
  let mid = '';
  await again(ai, lab, 'Start the end', async () => {
    if (!(await ai.locator('#vsheet').isVisible())) await tap(ai, '#vEnd');
    await expect(ai.locator('#vsheet h2')).toHaveText('Start the end');
    await snap(s, ai, 'ai-end-sheet', { tab: true });
    mid = await ai.locator('#vsheet [data-m]:not([disabled])').first().getAttribute('data-m');
    await tap(ai, '#vsheet [data-m="' + mid + '"]');
    await expect(ai.locator('#vsheet h2')).toHaveText(/^End it with .+\?$/);
    await tap(ai, '#vsheet [data-back]'); await expect(ai.locator('#vsheet h2')).toHaveText('Start the end');
    await tap(ai, '#vsheet [data-m="' + mid + '"]'); await expect(ai.locator('#vsheet h2')).toHaveText(/^End it with .+\?$/);
    await snap(s, ai, 'ai-end-confirm');
    await tap(ai, '#vsheet [data-yes]');
  });
  await expect(ai.locator('#mod'), 'the sheet closes once the lab took the command').toBeHidden({ timeout: 8000 });
  await expect.poll(async () => { const v = await labView(lab); return v.fin && v.fin.m; }, { timeout: 5000, message: 'the lab\'s rules have the end started with the method picked' }).toBe(mid);
  await expect(ai.locator('#vX')).toBeVisible(); await expect(ai.locator('#vEnd')).toBeHidden();
  await expect(lab.locator('#dX'), 'the lab sees the extinction meter').toBeVisible({ timeout: 8000 });
  await snap(s, ai, 'ai-play-ending'); await snap(s, lab, 'lab-play-ending');
  const r = await speed(lab, { untilOver: true, batch: 10, gap: 40 });
  note('game over', { over: r.over, day: r.day });
  const [ea, el] = await Promise.all([lib.waitForEnd(ai), lib.waitForEnd(lab)]);
  note('end screens', { ai: ea.end, lab: el.end });
  if (r.over === 'extinct') { expect(ea.end.title).toBe('You won'); expect(el.end.title).toBe('You lost'); expect(ea.end.winner).toBe('ai'); expect(el.end.winner).toBe('ai');
    expect(ea.end.how).toMatch(/^You ended humanity with /); expect(el.end.how).toMatch(/ ended humanity with /); }
  else { expect(ea.end.winner).toBe(el.end.winner); expect([ea.end.result, el.end.result].sort().join()).toMatch(/^(lost,won|draw,draw)$/); }
  await expect(ai.locator('#vsEAi')).toContainText('Ada, as '); await expect(lab.locator('#vsELab')).toHaveText('Bob');
  await expect(ai.locator('#vsETop')).toContainText('game 1 · you played the AI'); await expect(lab.locator('#vsETop')).toContainText('game 1 · you ran the lab');
  expect(await ai.locator('#vsS1').textContent()).toBe(await lab.locator('#vsS1').textContent());
  await snap(s, ai, 'ai-end', { tab: true }); await snap(s, lab, 'lab-end');
  for (const p of [ai, lab]) expect(await p.evaluate(() => sessionStorage.getItem('vs.snap')), 'no snapshot is kept after the end').toBeNull();

  // Copy result
  const href = await ai.locator('#shr').getAttribute('href');
  const shareTxt = decodeURIComponent(href.split('text=')[1]);
  expect(shareTxt).toContain('I played the AI against a friend');
  await ai.bringToFront(); await ai.click('#cpy');
  await expect(ai.locator('#cpy')).toHaveText(/^(Copied|Copy failed)$/, { timeout: 5000 });
  note('Copy result (no permission granted)', await ai.locator('#cpy').textContent());

  // rematch: one asks, takes it back, asks again, the other agrees
  await expect(ai.locator('#vsReS')).toHaveText('In a rematch you swap sides.');
  await ai.click('#vsRe');
  await expect(ai.locator('#vsRe')).toHaveText('Cancel rematch'); await expect(ai.locator('#vsReS')).toHaveText('Waiting for Bob to agree. You swap sides in a rematch.');
  await expect(lab.locator('#vsReS')).toHaveText('Ada wants a rematch. You swap sides in a rematch.');
  await ai.click('#vsRe'); await expect(lab.locator('#vsReS')).toHaveText('In a rematch you swap sides.');
  await ai.click('#vsRe'); await expect(lab.locator('#vsReS')).toHaveText('Ada wants a rematch. You swap sides in a rematch.');
  await lab.bringToFront(); await lab.click('#vsRe');
  for (const p of [a, b]) await expect(p.locator('#vsCodeBig')).toBeVisible({ timeout: 10000 });
  await expect(a.locator('#vsMeRole'), 'the sides have swapped').toHaveText('The lab'); await expect(b.locator('#vsMeRole')).toHaveText('The AI');
  await expect(a.locator('#vsLast')).toBeVisible(); await expect(b.locator('#vsLast')).toBeVisible();
  note('lobby line after the game', [await a.locator('#vsLast').textContent(), await b.locator('#vsLast').textContent()]);
  if (r.over === 'extinct') { await expect(a.locator('#vsLast')).toContainText('you won'); await expect(b.locator('#vsLast')).toContainText('Ada won'); }
  await expect(a.locator('#vsMeRdy')).toHaveText('Not ready'); await expect(b.locator('#vsAi')).toBeVisible();
  await snap(s, a, 'lobby-after-rematch');
  await lib.ready(a); await lib.ready(b);
  const [sa, sb] = await Promise.all([lib.waitForPlay(a), lib.waitForPlay(b)]);
  expect(sa.vs).toBe('lab'); expect(sb.vs).toBe('ai');
  await noOverlay(a); await noOverlay(b);
  expect((await gOf(a)).day, 'game 2 starts from the beginning').toBeLessThan(15);
  expect((await gOf(a)).own.length).toBeLessThanOrEqual(1);
  await speed(a, { days: 30 });                    // the new lab hosts
  await inStep(b, a);
  const x = await buyAi(b, a, { timeout: 60000 }); expect(x).not.toBeNull(); await lib.waitAiOwned(a, x.id);
  const m = await lib.labBuyCheapest(a, { timeout: 30000 }); expect(m).not.toBeNull();
  await expect(a.locator('#vsPN')).toHaveText('2'); await expect(b.locator('#vsPN')).toHaveText('2');
});

test(`${T} local: time runs out: nobody won, on both pages`, async ({ rig }) => {
  const s = await open2(rig); const { ai, lab } = await toPlay(s);
  const r = await speed(lab, { untilOver: true, batch: 40, gap: 30 });
  note('idle game', { over: r.over, day: r.day });
  const [ea, el] = await Promise.all([lib.waitForEnd(ai), lib.waitForEnd(lab)]);
  expect(ea.end.title).toBe('Nobody won'); expect(el.end.title).toBe('Nobody won');
  expect(ea.end.winner).toBeNull(); expect(el.end.winner).toBeNull();
  expect(ea.end.how).toBe('Time ran out. The lab did not stop you, and you did not finish.');
  await expect(ai.locator('#vsRe')).toBeEnabled(); await expect(lab.locator('#vsRe')).toBeEnabled();
  await snap(s, ai, 'ai-end-draw'); await snap(s, lab, 'lab-end-draw');
});

/* ---- clipboard ---- */
async function pasteProbe(page) {         // what a paste gives in this browser, through a throw-away field the test adds
  await page.evaluate(() => { const t = document.createElement('textarea'); t.id = 'ffPaste'; t.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;width:300px;height:40px'; document.body.appendChild(t); t.focus(); });
  await page.keyboard.press('Control+V'); await sleep(300);
  const v = await page.evaluate(() => { const t = document.getElementById('ffPaste'); const v = t.value; t.remove(); return v; });
  return v;
}
test(`${T} local: clipboard: Copy link when the browser allows it`, async ({ rig }) => {
  const s = await open2(rig); const { a } = s;
  let grant = 'granted';
  try { await s.contexts[0].grantPermissions(['clipboard-read', 'clipboard-write']); } catch (e) { grant = 'grantPermissions refused: ' + String(e.message || e).split('\n')[0]; }
  note('clipboard permissions', grant);
  const code = await lib.createRoom(a, { name: 'Ada' });
  await a.click('#vsCopy');
  await expect(a.locator('#vsCopy')).toHaveText(/^(Copied|Copy it from below)$/, { timeout: 5000 });
  const said = await a.locator('#vsCopy').textContent();
  note('Copy link says', said);
  const want = roomUrl(s, code);
  if (said === 'Copied') {
    await expect(a.locator('#vsLink')).toBeHidden();
    let got = ''; try { got = await pasteProbe(a); } catch (e) { got = 'paste failed: ' + e; }
    note('pasted back', got);
    expect(got, 'the clipboard holds the link to the room').toBe(want);
  } else {
    await expect(a.locator('#vsLink')).toBeVisible(); await expect(a.locator('#vsLink')).toHaveValue(want);
  }
  await expect(a.locator('#vsCopy'), 'the button goes back').toHaveText('Copy link', { timeout: 5000 });
});
for (const mode of ['writeText rejects (permission refused)', 'no navigator.clipboard at all']) {
  test(`${T} local: clipboard: ${mode}: the link is shown and selected; Copy result says it failed`, async ({ rig }) => {
    const s = await open2(rig); const { a, b } = s;
    await s.contexts[0].addInitScript(m => {
      try {
        if (m === 0) { const c = navigator.clipboard; if (c) { const rej = () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError')); try { c.writeText = rej; } catch (e) {} if (c.writeText !== rej) Object.defineProperty(Object.getPrototypeOf(c), 'writeText', { configurable: true, value: rej }); } }
        else Object.defineProperty(Navigator.prototype, 'clipboard', { configurable: true, get() { return undefined; } });
      } catch (e) { console.error('ff clipboard stub failed: ' + e); }
    }, mode.startsWith('writeText') ? 0 : 1);
    const code = await lib.createRoom(a, { name: 'Ada' });
    const want = roomUrl(s, code);
    await a.click('#vsCopy');
    await expect(a.locator('#vsCopy')).toHaveText('Copy it from below', { timeout: 5000 });
    await expect(a.locator('#vsLink')).toBeVisible(); await expect(a.locator('#vsLink')).toHaveValue(want);
    await expect(a.locator('#vsLink'), 'the field has focus').toBeFocused();
    const sel = await a.evaluate(() => { const i = document.querySelector('#vsLink'); return { s: i.selectionStart, e: i.selectionEnd, n: i.value.length, ro: i.readOnly, picked: String(window.getSelection()), w: i.getBoundingClientRect().width, sw: i.scrollWidth }; });
    note('fallback field', sel);
    expect(sel.s).toBe(0); expect(sel.e, 'the whole link is selected').toBe(sel.n); expect(sel.ro).toBe(true);
    await snap(s, a, 'lobby-copy-fallback');
    await expect(a.locator('#vsCopy')).toHaveText('Copy link', { timeout: 5000 });
    await expect(a.locator('#vsLink'), 'the link stays on screen').toBeVisible();
    // the field survives a redraw of the lobby (the other player arriving)
    await lib.joinRoom(b, code, { name: 'Bob' }); await lib.waitLinked(a);
    const still = await a.locator('#vsLink').isVisible();
    note('fallback field after the other player joined', still ? 'still shown' : 'gone');
    // Copy result on the end screen
    await lib.setRole(a, 'ai'); await lib.ready(a); await lib.ready(b);
    await Promise.all([lib.waitForPlay(a), lib.waitForPlay(b)]);
    await speed(b, { untilOver: true, batch: 40, gap: 30 });
    await lib.waitForEnd(a);
    await a.bringToFront(); await a.click('#cpy');
    await expect(a.locator('#cpy')).toHaveText('Copy failed', { timeout: 5000 });
    const fb = await a.evaluate(() => { const txt = decodeURIComponent((document.querySelector('#shr').getAttribute('href') || '').split('text=')[1] || ''); return { shareInPage: document.querySelector('#modc').innerText.includes(txt.slice(0, 40)), anyField: !!document.querySelector('#modc input, #modc textarea') }; });
    const res = a.locator('#vsRes'); await expect(res).toBeVisible();
    expect(await res.evaluate(i => document.activeElement === i && i.value.length > 20 && i.selectionStart === 0 && i.selectionEnd === i.value.length), 'the whole result text is selected').toBe(true);
    note('Copy result refused: is the text selectable anywhere on the end screen', fb);
    await snap(s, a, 'end-copy-failed');
  });
}

/* ---- things that differ between engines ---- */
test(`${T} local: pagehide: days played in the last instant before a lab reload are kept`, async ({ rig }) => {
  const s = await open2(rig);
  await s.contexts[0].addInitScript(() => { const log = k => e => { try { const a = JSON.parse(sessionStorage.getItem('ff.ev') || '[]'); a.push(k + (e && 'persisted' in e ? ':' + e.persisted : '') + ':' + document.visibilityState); sessionStorage.setItem('ff.ev', JSON.stringify(a.slice(-12))); } catch (x) {} };
    window.addEventListener('pagehide', log('pagehide')); window.addEventListener('beforeunload', log('beforeunload')); document.addEventListener('visibilitychange', log('visibilitychange')); window.addEventListener('pageshow', log('pageshow')); });
  const { ai, lab } = await toPlay(s);
  await speed(lab, { days: 20 }); await inStep(ai, lab);
  await sleep(400);
  // right after a regular save: step three days and reload in the same task, so only pagehide / visibilitychange can have saved them
  await lab.evaluate(() => { const D = window.HTDefend, H = window.HTCore, gs = D.sim, sim = Object.prototype.hasOwnProperty.call(gs, 'step') ? Object.getPrototypeOf(gs) : gs;
    const t = Date.now(); while (Date.now() - t < 1100) { const o = JSON.parse(sessionStorage.getItem('vs.snap') || 'null'); if (o && o.m && o.m.G && o.m.G.day === H.G.day) break; }
    const before = JSON.parse(sessionStorage.getItem('vs.snap') || 'null');
    let n = 0; while (n < 3 && !sim.pending() && !H.G.over) { sim.step(); n++; }
    sessionStorage.setItem('ff.day', JSON.stringify({ day: H.G.day, stepped: n, snapDayBefore: before && before.m && before.m.G ? before.m.G.day : null }));
    window.__ffOld = 1; setTimeout(() => location.reload(), 0); }).catch(() => {});
  await expect.poll(() => lab.evaluate(() => !window.__ffOld && document.readyState !== 'loading').catch(() => false), { timeout: 30000, message: 'the reloaded page is there' }).toBe(true);
  await lib.waitForPlay(lab, { timeout: 45000 });
  const back = await lab.evaluate(() => ({ day: window.HTCore.G.day, was: JSON.parse(sessionStorage.getItem('ff.day') || 'null'), ev: JSON.parse(sessionStorage.getItem('ff.ev') || '[]') }));
  note('lab reload: events seen, day before and after', back);
  expect(back.was, 'the test left its mark').not.toBeNull();
  expect(back.ev.some(e => /^pagehide/.test(e)), 'pagehide fired on reload').toBe(true);
  expect(back.day, 'the days stepped just before the reload are in the game that came back').toBeGreaterThanOrEqual(back.was.day);
  expect(back.day).toBeLessThanOrEqual(back.was.day + 6);
  await noOverlay(lab, 40000); await noOverlay(ai, 40000);
  await inStep(ai, lab);
});

test(`${T} local: 60 s with one page in the background, each side in turn: the clocks stay in step`, async ({ rig }) => {
  // the browser's own background-timer behaviour: no "throttling off" preferences for Firefox in this case
  const s = await open2(rig, ENG === 'firefox' ? { launchOptions: { firefoxUserPrefs: { 'media.autoplay.default': 0 } } } : {});
  const { ai, lab } = await toPlay(s);
  const meter = p => p.evaluate(() => { window.__ffT = { n: 0, t: Date.now(), raf: 0 }; clearInterval(window.__ffI); window.__ffI = setInterval(() => { window.__ffT.n++; }, 100); const f = () => { window.__ffT.raf++; requestAnimationFrame(f); }; if (!window.__ffR) { window.__ffR = 1; requestAnimationFrame(f); } });
  const rate = p => p.evaluate(() => { const T = window.__ffT, dt = (Date.now() - T.t) / 1000; return { vis: document.visibilityState, focus: document.hasFocus(), timersPerSec: +(T.n / dt).toFixed(2), rafPerSec: +(T.raf / dt).toFixed(1) }; });
  const run = async (back, frontP, label) => {
    await frontP.bringToFront(); await sleep(500);
    await meter(back); await meter(frontP);
    const t0 = Date.now(), d0 = await day(lab); let worst = 0; const samples = [];
    while (Date.now() - t0 < 60000) { await sleep(5000);
      if (await lab.locator('#vsDecT').isVisible()) { await lib.labDecide(lab, 0); if (back === lab) await frontP.bringToFront(); }     // a decision would stop the clock: answer it
      const [x, y] = [await day(ai), await day(lab)]; worst = Math.max(worst, Math.abs(x - y)); samples.push(x + '/' + y); }
    const secs = (Date.now() - t0) / 1000, d1 = await day(lab);
    const res = { label, secs: +secs.toFixed(1), labDays: d1 - d0, expected: +(1.2 * secs).toFixed(0), worstGap: worst, back: await rate(back), front: await rate(frontP), samples: samples.join(' ') };
    note('background run', res);
    return res;
  };
  const r1 = await run(lab, ai, 'lab page in the background');
  expect(r1.worstGap, 'AI day vs lab day while the lab page is in the background').toBeLessThanOrEqual(3);
  expect(r1.labDays, 'the lab clock kept its pace in the background (std: 1.2 days a second)').toBeGreaterThan(r1.expected * 0.8);
  expect(r1.labDays).toBeLessThan(r1.expected * 1.1 + 2);
  const r2 = await run(ai, lab, 'AI page in the background');
  expect(r2.labDays).toBeGreaterThan(r2.expected * 0.8);
  await ai.bringToFront();
  await inStep(ai, lab, 2, 5000);
  const shown = await ai.evaluate(() => ({ date: document.querySelector('#mDate').textContent, want: window.HTCore.fmtD(window.HTCore.G.day) }));
  expect(shown.date, 'the AI page shows the current date once it is in front again').toBe(shown.want);
  // commands still go through
  const x = await buyAi(ai, lab, { timeout: 30000 }); expect(x).not.toBeNull(); await lib.waitAiOwned(lab, x.id);
});

/* Playwright keeps every Firefox page "visible", so the case above cannot show what a hidden tab does. Here the browser's hidden-tab rules are imitated on the
 * page: timers at most once a second, no animation frames, visibilityState 'hidden'. It is an imitation, not Firefox's own throttling. */
test(`${T} local: 60 s with the lab page under imitated hidden-tab rules (timers once a second, no frames)`, async ({ rig }) => {
  const s = await open2(rig);
  await s.contexts[0].addInitScript(() => {
    const w = window, ST = w.setTimeout.bind(w), SI = w.setInterval.bind(w), RA = w.requestAnimationFrame.bind(w); let hid = false, q = [];
    w.setTimeout = (f, ms, ...a) => { const t0 = Date.now(); return ST(function go() { const left = 1000 - (Date.now() - t0); if (hid && left > 5) ST(go, left); else if (typeof f === 'function') f(...a); }, ms); };
    w.setInterval = (f, ms, ...a) => { let last = 0; return SI(() => { const n = Date.now(); if (hid && n - last < 990) return; last = n; f(...a); }, ms); };
    w.requestAnimationFrame = f => { if (hid) { q.push(f); return 0; } return RA(f); };
    Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => (hid ? 'hidden' : 'visible') }); Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => hid });
    w.__ffHide = v => { hid = v; document.dispatchEvent(new Event('visibilitychange')); if (!v) { const a = q; q = []; a.forEach(f => RA(f)); } };
  });
  const { ai, lab } = await toPlay(s);
  for (const [hidden, label] of [[lab, 'lab hidden'], [ai, 'AI hidden']]) {
    await settle(ai, lab); await hidden.evaluate(() => window.__ffHide(true));
    const t0 = Date.now(), d0 = await day(lab); let worst = 0, stopped = 0;
    while (Date.now() - t0 < 60000) { await sleep(2500);
      if (await lab.locator('#vsDecT').isVisible()) { const t = Date.now(); await lib.labDecide(lab, 0); await noOverlay(ai, 8000); stopped += Date.now() - t; }
      worst = Math.max(worst, Math.abs((await day(ai)) - (await day(lab)))); }
    const secs = (Date.now() - t0 - stopped) / 1000, days = (await day(lab)) - d0;
    await hidden.evaluate(() => window.__ffHide(false));
    note(label, { secs: +secs.toFixed(1), days, expected: Math.round(1.2 * secs), worstGap: worst });
    expect(days, label + ': the clock kept its pace').toBeGreaterThan(1.2 * secs * 0.75); expect(worst).toBeLessThanOrEqual(3);
    await expect(ai.locator('#vsNet')).toHaveText('Connected'); await expect(lab.locator('#vsNet')).toHaveText('Connected');
    await inStep(ai, lab);
  }
});

/* a press that is still down when the next view redraws the AI's World report */
test(`${T} local: World report on the AI page: a 120 ms press on a region always works while the clock runs`, async ({ rig }) => {
  // was a bug in every engine (rows swapped under the press when their order changed; 4 of 30 lost on firefox), fixed in aiview.js: redraws wait for the click
  test.setTimeout(600000);
  const s = await open2(rig); const { ai, lab } = await toPlay(s, { pace: 'fast' });
  await speed(lab, { days: 60 });
  let lost = 0, n = 0, withRedraw = 0, lostWithRedraw = 0; const N = 200;
  for (let i = 0; i < N * 2 && n < N; i++) {
    await settle(ai, lab); await ai.bringToFront();
    if (!(await ai.locator('#vsheet').isVisible())) await tap(ai, '#wBtn');
    try { await expect(ai.locator('#vsheet h2')).toHaveText('World report', { timeout: 3000 }); } catch (e) { continue; }
    await ai.evaluate(() => { window.__ffN = 0; if (!window.__ffP) { window.__ffP = 1; addEventListener('mousedown', e => { window.__btn = e.target.closest('button'); window.__gone = null; }, true); addEventListener('mouseup', () => { window.__gone = !!window.__btn && !document.contains(window.__btn); }, true); } if (window.__ffMO) window.__ffMO.disconnect(); window.__ffMO = new MutationObserver(() => window.__ffN++); window.__ffMO.observe(document.querySelector('#vsheet'), { childList: true }); });
    await sleep(150 + 37 * (i % 12));
    if (!(await ai.locator('#vsheet').isVisible())) continue;
    await tap(ai, '#vsheet [data-r="' + (i % 3) + '"]', 120); await sleep(250);
    const still = await ai.locator('#vsheet').isVisible(); if (await ai.locator('#vsOv').isVisible()) continue;      // a decision closed the sheet: says nothing
    const red = await ai.evaluate(() => window.__gone); n++; if (red) withRedraw++; if (still) { lost++; if (red) lostWithRedraw++; }
  }
  await settle(ai, lab); if (!(await ai.locator('#vsheet').isVisible())) await tap(ai, '#wBtn');
  const red = await ai.evaluate(() => new Promise(r => { let n = 0; const m = new MutationObserver(() => n++), v = document.querySelector('#vsheet'); if (!v) return r(-1); m.observe(v, { childList: true }); setTimeout(() => { m.disconnect(); r(n); }, 5000); }));
  note('World report presses', { presses: n, lost, buttonGoneAtRelease: withRedraw, lostWithButtonGone: lostWithRedraw, redrawsIn5s: red });
  expect(n).toBeGreaterThanOrEqual(20);
  expect(lost, 'presses on a region that did nothing').toBe(0);
});

test(`${T} local: Upgrades drawer on the AI page: a 120 ms press on Train always trains while the clock runs`, async ({ rig }) => {
  // was a bug (clicks lost when the drawer was rebuilt under the press), fixed in aiview.js; kept as a regression test
  const s = await open2(rig); const { ai, lab } = await toPlay(s, { pace: 'fast' });
  await speed(lab, { days: 60 }); await settle(ai, lab);
  await lab.evaluate(() => { const G = window.HTCore.G; G.def.nextEv = 1e6; G.def.aicp = 400; });        // no decision in the way, and enough compute for all of it
  await expect.poll(async () => (await gOf(ai)).cp, { timeout: 8000 }).toBeGreaterThan(300);
  await ai.evaluate(() => { addEventListener('mousedown', e => { window.__btn = e.target.closest('button'); window.__gone = null; }, true); addEventListener('mouseup', () => { window.__gone = !!window.__btn && !document.contains(window.__btn); }, true); });
  await ai.bringToFront(); await ai.click('#upBtn'); const out = { presses: 0, trained: 0, lost: 0, buttonGoneAtRelease: 0, lostWithButtonGone: 0, said: [] };
  for (let i = 0; i < 24; i++) {
    const u = await ai.evaluate(() => { const H = window.HTCore, G = H.G; const c = H.U.filter(u => !G.own[u.id] && (u.q || []).every(q => G.own[q]) && G.cp >= u.c).sort((a, b) => a.c - b.c)[0]; return c ? { id: c.id, t: c.t } : null; });
    if (!u) break;
    await tap(ai, '#dr .tabs button[data-t="' + u.t + '"]'); await tap(ai, '#grid [data-u="' + u.id + '"]'); await expect(ai.locator('#grid [data-u="' + u.id + '"]')).toHaveClass(/\bsel\b/);
    await sleep(60 + 41 * (i % 11));
    await tap(ai, '#buyB', 120); out.presses++;
    const red = await ai.evaluate(() => window.__gone); if (red) out.buttonGoneAtRelease++;
    let ok = true; try { await expect.poll(async () => (await gOf(lab)).own.includes(u.id), { timeout: 2500 }).toBe(true); } catch (e) { ok = false; }
    if (ok) { out.trained++; await expect.poll(async () => (await gOf(ai)).own.includes(u.id), { timeout: 5000 }).toBe(true); } else { out.lost++; if (red) out.lostWithButtonGone++; const n = await ai.locator('#det .dnote').allTextContents(); if (n.length) out.said.push(n[0]); }
  }
  note('Train presses', out);
  expect(out.presses).toBeGreaterThanOrEqual(15);
  expect(out.lost, 'presses on Train that did nothing').toBe(0);
});

test(`${T} local: World report on the lab page: a 120 ms press on a region always works while the clock runs`, async ({ rig }) => {
  // the sheet is refreshed twice a second; defend.js holds the refresh back while a press is under way
  const s = await open2(rig); const { ai, lab } = await toPlay(s, { pace: 'fast' });
  await speed(lab, { days: 60 }); await settle(ai, lab); await lab.evaluate(() => { window.HTCore.G.def.nextEv = 1e6; });
  await lab.evaluate(() => { addEventListener('mousedown', e => { window.__btn = e.target.closest('button'); window.__gone = null; }, true); addEventListener('mouseup', () => { window.__gone = !!window.__btn && !document.contains(window.__btn); }, true); });
  const out = { presses: 0, lost: 0, buttonGoneAtRelease: 0, lostWithButtonGone: 0 };
  for (let i = 0; i < 30; i++) {
    await lab.bringToFront(); if (!(await lab.locator('#modc [data-r="0"]').isVisible())) await tap(lab, '#wBtn');
    await expect(lab.locator('#modc h2').first()).toHaveText('World report'); await sleep(150 + 37 * (i % 12));
    await tap(lab, '#modc [data-r="' + (i % 3) + '"]', 120); await sleep(300);
    const red = await lab.evaluate(() => window.__gone), ok = await lab.locator('#rX').isVisible(); out.presses++;
    if (red) out.buttonGoneAtRelease++; if (!ok) { out.lost++; if (red) out.lostWithButtonGone++; } else { await tap(lab, '#rX'); await expect(lab.locator('#mod')).toBeHidden(); }
  }
  note('lab World report presses', out);
  expect(out.lost, 'presses on a region that did nothing').toBe(0);
});

for (const how of ['mouse', 'keyboard']) {
  test(`${T} local: focus ring: Tab on the Paused screen, opened with the ${how}, shows where the focus is`, async ({ rig }) => {
    // Was a BUG (firefox only), fixed on 16 Dec with focusVisible: the Tab handler of the full-screen states (versus/lobby.js, keydown listener) moves focus by script; Firefox then keeps the "no ring" of the mouse click.
    const s = await open2(rig); const { ai, lab } = await toPlay(s); await settle(ai, lab);
    await ai.bringToFront();
    if (how === 'mouse') await ai.click('#vsPause');
    else { await ai.locator('#vsPause').focus(); for (let i = 0; i < 2; i++) await ai.keyboard.press(i ? 'Tab' : 'Shift+Tab'); await expect(ai.locator('#vsPause')).toBeFocused(); await ai.keyboard.press('Enter'); }
    await expect(ai.locator('#vsOvT')).toHaveText('Paused');
    const look = () => ai.evaluate(() => { const a = document.activeElement, c = getComputedStyle(a); return { el: a.tagName + '.' + a.className + ' "' + a.textContent.trim().slice(0, 20) + '"', inside: !!a.closest('#vsOv'), fv: a.matches(':focus-visible'), outline: c.outlineStyle + ' ' + c.outlineWidth }; });
    const seen = [await look()]; for (let i = 0; i < 3; i++) { await ai.keyboard.press('Tab'); await sleep(80); seen.push(await look()); }
    const opt = await ai.evaluate(() => { const a = document.activeElement; a.blur(); a.focus({ focusVisible: true }); return { fv: a.matches(':focus-visible'), outline: getComputedStyle(a).outlineStyle }; });
    note('focus after opening, then after each Tab (' + how + ')', { seen, withFocusVisibleOption: opt });
    for (const x of seen.slice(1)) { expect(x.inside).toBe(true); expect(x.outline, 'a ring on the focused button after Tab').toBe('solid 2px'); }
  });
}

/* ---- layout: every screen at two sizes, as screenshots and as numbers (compare with out/ff/chromium) ---- */
for (const vp of [[1280, 800], [812, 375]]) {
  test(`${T} local: layout ${vp[0]}x${vp[1]}: every screen`, async ({ rig }) => {
    const s = await open2(rig, { contextOptions: { viewport: { width: vp[0], height: vp[1] } }, vp: vp[0] + 'x' + vp[1] }); const { a, b } = s;
    await a.goto(s.baseURL + '/?vsnet=local', { waitUntil: 'domcontentloaded' });
    await expect(a.locator('#modc [data-m="vs"]')).toBeVisible({ timeout: 30000 });
    await snap(s, a, '00-start-menu');
    await lib.openVersus(a);
    await snap(s, a, '01-entry', { tab: true });
    await a.fill('#vsName', 'Ada'); await a.click('#vsCreate');
    await expect(a.locator('#vsCodeBig')).toHaveText(/^[A-Z]{5}$/, { timeout: 30000 });
    const code = (await a.locator('#vsCodeBig').textContent()).trim();
    await snap(s, a, '02-lobby-alone', { tab: true });
    await b.goto(roomUrl(s, code), { waitUntil: 'domcontentloaded' });
    await expect(b.locator('#vsJoinC')).toBeVisible({ timeout: 30000 });
    await snap(s, b, '03-join-card', { tab: true });
    await b.fill('#vsName', 'Bob'); await b.click('#vsJoinC');
    await lib.waitLinked(b); await lib.waitLinked(a);
    await lib.setRole(a, 'ai'); await lib.aiSetup(a, { name: 'Rig-1', origin: 'sv' });
    await expect(b.locator('#vsAiTxt')).toContainText('Rig-1');
    await snap(s, a, '04-lobby-creator-ai'); await snap(s, b, '05-lobby-joiner-lab');
    await a.evaluate(() => { const m = document.querySelector('#modc'); m.scrollTop = m.scrollHeight; }); await snap(s, a, '04b-lobby-creator-ai-bottom');
    await lib.askSwap(b); await expect(a.locator('#vsAsk')).toBeVisible(); await a.evaluate(() => document.querySelector('#vsAsk').scrollIntoView({ block: 'center' })); await snap(s, a, '06-lobby-swap-asked'); await lib.answerSwap(a, false);
    await lib.ready(a); await lib.ready(b);
    await expect(a.locator('#vsOvT')).toHaveText('Get ready', { timeout: 5000 });
    await snap(s, a, '07-countdown-ai', { tab: true });
    await Promise.all([lib.waitForPlay(a), lib.waitForPlay(b)]); await noOverlay(a); await noOverlay(b);
    const ai = a, lab = b;
    await speed(lab, { days: 40 }); await settle(ai, lab);
    const nextEv = v => lab.evaluate(v => { const G = window.HTCore.G; G.def.nextEv = v == null ? G.day + 1 : v; }, v);
    await nextEv(1e6);      // no decision of its own accord while the screens are photographed; one is let in below
    await inStep(ai, lab);
    await snap(s, ai, '10-ai-play', { tab: true }); await snap(s, lab, '11-lab-play', { tab: true });
    await ai.bringToFront(); await ai.click('#upBtn'); await expect(ai.locator('#dr')).toBeVisible(); await sleep(500); await snap(s, ai, '12-ai-drawer', { tab: true }); await ai.click('#drX');
    await ai.click('#wBtn'); await expect(ai.locator('#vsheet')).toBeVisible(); await snap(s, ai, '13-ai-world');
    await ai.click('#vsheet [data-r="0"]'); await expect(ai.locator('#info [data-op="push"]')).toBeVisible(); await snap(s, ai, '14-ai-region', { tab: true });
    await lab.bringToFront(); await lab.click('#upBtn'); await expect(lab.locator('#dr')).toBeVisible(); await sleep(500); await snap(s, lab, '15-lab-drawer'); await lab.click('#drX');
    await lab.click('#wBtn'); await expect(lab.locator('#modc h2').first()).toHaveText('World report'); await snap(s, lab, '16-lab-world');
    await lab.locator('#modc [data-r="0"]').evaluate(b => b.click());      // not a mouse click: the button is renewed twice a second; real presses have their own case
    await expect(lab.locator('#rX')).toBeVisible(); await snap(s, lab, '17-lab-region-sheet', { tab: true }); await lab.click('#rX');
    await snap(s, lab, '18-lab-region-info');
    await ai.bringToFront(); await ai.click('#vsSay'); await expect(ai.locator('#vsMenu')).toBeVisible(); await snap(s, ai, '19-ai-say-menu'); await ai.click('#vsMenu [data-e="0"]');
    await expect(lab.locator('#vsBub')).toBeVisible(); await snap(s, lab, '20-lab-bubble');
    await lab.bringToFront(); await lab.click('#vsSay'); await expect(lab.locator('#vsMenu')).toBeVisible(); await snap(s, lab, '21-lab-say-menu'); await lab.keyboard.press('Escape');
    await ai.bringToFront(); await ai.click('#vsPause'); await expect(lab.locator('#vsOvT')).toHaveText('Paused');
    await snap(s, ai, '22-ai-paused-me'); await snap(s, lab, '23-lab-paused-them'); await ai.bringToFront(); await ai.click('#vsOvB [data-a="resume"]'); await noOverlay(lab, 5000);
    await nextEv(null);
    const r = await speed(lab, { until: 'pending', decide: false, max: 600 });
    if (r.hit || r.pending) { await decisionOpen(lab); await expect(ai.locator('#vsOvT')).toHaveText('The lab is deciding', { timeout: 8000 });
      await snap(s, lab, '24-lab-decision', { tab: true }); await snap(s, ai, '25-ai-deciding'); await lib.labDecide(lab, 0); await noOverlay(ai, 8000); }
    // the lab's off-switch sheet, if the button is there
    if (await lab.locator('#dfire').isVisible()) { await lab.bringToFront(); await lab.click('#dfire'); await sleep(300); await snap(s, lab, '26-lab-off-switch'); await lab.keyboard.press('Escape'); if (await lab.locator('#mod').isVisible()) await lab.locator('#modc button').last().click().catch(() => {}); }
    const e = await speed(lab, { untilOver: true, batch: 40, gap: 30 });
    await Promise.all([lib.waitForEnd(ai), lib.waitForEnd(lab)]);
    await snap(s, ai, '30-ai-end', { tab: true }); await snap(s, lab, '31-lab-end');
    await lab.evaluate(() => { const m = document.querySelector('#modc'); m.scrollTop = m.scrollHeight; }); await snap(s, lab, '31b-lab-end-bottom');
    await ai.bringToFront(); await ai.click('#vsRe'); await snap(s, lab, '32-lab-end-rematch-asked');
    note('layout run ended', { over: e.over, day: e.day, shots: Object.keys(PROBES[s.eng + '/' + s.vp] || {}).length });
  });
}

/* ================================================================== the real broker (few, one at a time) */
async function dropLink(page) {      // the link dies without a word: every RTCPeerConnection of this page is closed from the test side
  return page.evaluate(() => { const E = window.__e2e; let n = 0; if (E) for (const pc of E.pcs) { try { if (pc.connectionState !== 'closed') { pc.close(); n++; } } catch (e) {} } return n; });
}
async function peerEssentials(s, ai, lab, tag) {
  const out = {};
  out.ice = [await lib.icePath(ai), await lib.icePath(lab)];
  expect(['direct', 'relayed']).toContain(out.ice[0].kind);
  await speed(lab, { days: 30 }); await inStep(ai, lab, 3);
  const x = await buyAi(ai, lab, { timeout: 60000 }); expect(x).not.toBeNull(); await lib.waitAiOwned(lab, x.id); out.bought = x.id;
  const m = await lib.labBuyCheapest(lab, { timeout: 30000 }); expect(m).not.toBeNull(); out.funded = m.id;
  // pause and resume
  await ai.bringToFront(); await ai.click('#vsPause');
  await expect(lab.locator('#vsOvT')).toHaveText('Paused', { timeout: 8000 }); await expect(ai.locator('#vsOvT')).toHaveText('Paused');
  const d0 = await day(lab); await sleep(1500); expect(await day(lab)).toBe(d0);
  await ai.click('#vsOvB [data-a="resume"]'); await noOverlay(lab, 8000); await noOverlay(ai, 8000);
  // emotes both ways
  const EM = await ai.evaluate(() => window.VSMatch.EMOTES);
  await ai.click('#vsSay'); await ai.click('#vsMenu [data-e="2"]'); await expect(lab.locator('#vsBub')).toHaveText(/: I passed that test\.$/, { timeout: 8000 });
  await lab.bringToFront(); await lab.click('#vsSay'); await lab.click('#vsMenu [data-e="0"]'); await expect(ai.locator('#vsBub')).toHaveText(new RegExp(': ' + EM.lab[0].replace('.', '\\.') + '$'), { timeout: 8000 });
  // a decision
  const r = await speed(lab, { until: 'pending', decide: false, max: 600 });
  if (r.hit || r.pending) { await decisionOpen(lab); await expect(ai.locator('#vsOvT')).toHaveText('The lab is deciding', { timeout: 8000 });
    const dd = await day(lab); out.decision = await lib.labDecide(lab, 0); await noOverlay(ai, 8000); await expect.poll(() => day(lab), { timeout: 10000 }).toBeGreaterThan(dd); }
  await inStep(ai, lab, 3);
  return out;
}

test(`${T} peer: create, join by link, play, buy, measure, pause, emote, decision, link drop and return, end, rematch`, async ({ rig }) => {
  const s = await open2(rig, { transport: 'peer' }); const { a, b } = s;
  const { ai, lab } = await toPlay(s, { link: true });
  const out = await peerEssentials(s, ai, lab);
  // the link dies without a word, on the AI player's side
  const t0 = Date.now(); const n = await dropLink(ai); expect(n).toBeGreaterThan(0);
  await expect(lab.locator('#vsOvT')).toHaveText('Link lost', { timeout: 20000 }); out.lostAfter = Date.now() - t0;
  await expect(ai.locator('#vsOvT')).toHaveText('Link lost', { timeout: 20000 });
  const dd = await day(lab);
  await noOverlay(lab, 70000); await noOverlay(ai, 20000); out.backAfter = Date.now() - t0;
  await expect(lab.locator('#vsNet')).toHaveText('Connected'); await expect(ai.locator('#vsNet')).toHaveText('Connected');
  await expect.poll(() => day(lab), { timeout: 10000 }).toBeGreaterThan(dd);
  await inStep(ai, lab, 3);
  await speed(lab, { days: 15 });
  const x2 = await buyAi(ai, lab, { timeout: 60000 }); expect(x2).not.toBeNull(); await lib.waitAiOwned(lab, x2.id);
  out.iceAfter = (await lib.icePath(ai)).kind;
  // to the end, then a rematch
  const r = await speed(lab, { untilOver: true, batch: 40, gap: 40 });
  const [ea, el] = await Promise.all([lib.waitForEnd(ai), lib.waitForEnd(lab)]);
  out.end = { over: r.over, day: r.day, ai: ea.end.title, lab: el.end.title };
  expect(ea.end.winner).toBe(el.end.winner);
  await ai.bringToFront(); await ai.click('#vsRe'); await expect(lab.locator('#vsReS')).toHaveText(/wants a rematch/, { timeout: 8000 });
  await lab.bringToFront(); await lab.click('#vsRe');
  for (const p of [a, b]) await expect(p.locator('#vsCodeBig')).toBeVisible({ timeout: 10000 });
  await expect(a.locator('#vsMeRole')).toHaveText('The lab'); await expect(b.locator('#vsMeRole')).toHaveText('The AI');
  await lib.waitLinked(a); await lib.ready(a); await lib.ready(b);
  const [sa, sb] = await Promise.all([lib.waitForPlay(a), lib.waitForPlay(b)]);
  expect(sa.vs).toBe('lab'); expect(sb.vs).toBe('ai');
  await noOverlay(a); await noOverlay(b);
  await speed(a, { days: 30 }); await inStep(b, a, 3);
  const x3 = await buyAi(b, a, { timeout: 60000 }); expect(x3).not.toBeNull(); await lib.waitAiOwned(a, x3.id);
  note('peer run', out);
  await lib.leave(b);
  await expect(a.locator('#vsOvT')).toHaveText(/is gone$/, { timeout: 20000 });
  await lib.leave(a);
});

test(`${T} peer: AI reload, lab reload, then the AI player leaves and the bot takes over`, async ({ rig }) => {
  const s = await open2(rig, { transport: 'peer' });
  const { ai, lab } = await toPlay(s);
  await speed(lab, { days: 40 });
  const x = await buyAi(ai, lab, { timeout: 60000 }); expect(x).not.toBeNull(); await lib.waitAiOwned(lab, x.id);
  await inStep(ai, lab, 3); await sleep(1200);
  let t0 = Date.now();
  await ai.reload({ waitUntil: 'domcontentloaded' });
  await lib.waitForPlay(ai, { timeout: 60000 }); await noOverlay(ai, 60000); await noOverlay(lab, 60000);
  const aiBack = Date.now() - t0;
  await expect.poll(async () => (await gOf(ai)).own, { timeout: 10000 }).toContain(x.id);
  await inStep(ai, lab, 3);
  await speed(lab, { days: 15 });
  const x2 = await buyAi(ai, lab, { timeout: 60000 }); expect(x2).not.toBeNull(); await lib.waitAiOwned(lab, x2.id);
  await sleep(1200);
  const g0 = await gOf(lab); t0 = Date.now();
  await lab.reload({ waitUntil: 'domcontentloaded' });
  await lib.waitForPlay(lab, { timeout: 60000 });
  const g1 = await gOf(lab);
  expect(g1.day).toBeGreaterThanOrEqual(g0.day - 2); expect(g1.own).toEqual(expect.arrayContaining([x.id, x2.id]));
  await noOverlay(lab, 90000); await noOverlay(ai, 30000);
  const labBack = Date.now() - t0;
  await expect.poll(() => day(lab), { timeout: 12000 }).toBeGreaterThan(g1.day);
  await inStep(ai, lab, 3);
  await speed(lab, { days: 15 });
  const x3 = await buyAi(ai, lab, { timeout: 60000 }); expect(x3).not.toBeNull(); await lib.waitAiOwned(lab, x3.id);
  note('peer reloads', { aiBackMs: aiBack, labBackMs: labBack, ice: (await lib.icePath(ai)).kind });
  await lib.leave(ai);
  await expect(lab.locator('#vsOvT')).toHaveText('Ada is gone', { timeout: 20000 });
  await lab.bringToFront(); await lab.click('#vsOvB [data-a="bot"]');
  await noOverlay(lab, 5000); await expect(lab.locator('#vsOpp')).toHaveText('The bot');
  const dd = await day(lab); await expect.poll(() => day(lab), { timeout: 10000 }).toBeGreaterThan(dd);
  await lib.leave(lab);
});

/* ---- the link itself: big messages through VSNet, without a game ---- */
async function netPair(pa, pb, base) {
  for (const p of [pa, pb]) { await p.goto(base + '/', { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => !!window.VSNet, null, { timeout: 30000 }); }
  const code = await pa.evaluate(() => new Promise((res, rej) => { const c = window.VSNet.makeCode(); const n = window.__n = window.VSNet.open({ code: c, create: true, transport: 'peer' }); window.__got = []; window.__ev = [];
    n.on('msg', m => window.__got.push(m)); n.on('error', e => { window.__ev.push('error:' + e.code); rej(new Error('host: ' + e.code + ' ' + e.msg)); }); n.on('open', () => res(c)); ['peer', 'drop', 'back', 'close'].forEach(k => n.on(k, () => window.__ev.push(k))); setTimeout(() => rej(new Error('host: no open in 30 s')), 30000); }));
  await pb.evaluate(c => new Promise((res, rej) => { const n = window.__n = window.VSNet.open({ code: c, create: false, transport: 'peer' }); window.__got = []; window.__ev = [];
    n.on('msg', m => window.__got.push(m)); n.on('error', e => { window.__ev.push('error:' + e.code); rej(new Error('joiner: ' + e.code + ' ' + e.msg)); }); n.on('peer', () => res(true)); ['drop', 'back', 'close'].forEach(k => n.on(k, () => window.__ev.push(k))); setTimeout(() => rej(new Error('joiner: no peer in 40 s')), 40000); }), code);
  await pa.waitForFunction(() => window.__n.state === 'linked', null, { timeout: 20000 });
  return code;
}
async function bigMessages(from, to, label) {
  const res = [];
  const make = kind => from.evaluate(k => { const MAX = window.VSNet.MAX; const mk = { ascii60k: () => 'x'.repeat(60000), ascii_max: () => 'y'.repeat(MAX - 100), euro20k: () => '€'.repeat(20000), emoji15k: () => '🤖'.repeat(15000), over_max: () => 'z'.repeat(MAX + 10) }[k]();
    let h = 0; for (let i = 0; i < mk.length; i++) h = (h * 31 + mk.charCodeAt(i)) | 0; const ok = window.__n.send('big', { k, s: mk }); return { ok, len: mk.length, h, rejected: window.__n.stats && window.__n.stats.rejected }; }, kind);
  for (const k of ['ascii60k', 'ascii_max', 'euro20k', 'emoji15k']) {
    const sent = await make(k); expect(sent.ok, label + ' ' + k + ' accepted for sending').toBe(true);
    const h = await to.waitForFunction(k => { const m = window.__got.find(m => m.type === 'big' && m.data && m.data.k === k); if (!m) return null; const s = m.data.s; let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return { len: s.length, h }; }, k, { timeout: 20000, polling: 100 });
    const got = await h.jsonValue(); expect(got, label + ' ' + k + ' arrived whole').toEqual({ len: sent.len, h: sent.h }); res.push(k + ':' + sent.len);
  }
  const over = await make('over_max'); expect(over.ok, 'a message over the limit is refused by send()').toBe(false);
  // a burst: 300 small messages keep their order
  await from.evaluate(() => { for (let i = 0; i < 300; i++) window.__n.send('seq', { i, pad: 'p'.repeat(200) }); });
  const h2 = await to.waitForFunction(() => { const a = window.__got.filter(m => m.type === 'seq'); return a.length >= 300 ? a.map(m => m.data.i).every((v, i) => v === i) : null; }, null, { timeout: 20000, polling: 100 });
  expect(await h2.jsonValue(), label + ' 300 messages in order').toBe(true);
  return res;
}
const wireStats = p => p.evaluate(() => ({ state: window.__n.state, stats: window.__n.stats, ev: window.__ev, maxMsg: (window.__e2e && window.__e2e.pcs || []).map(pc => pc.sctp ? pc.sctp.maxMessageSize : null) }));

test(`${T} peer: the data channel carries the largest messages VSNet allows, both ways`, async ({ rig }) => {
  const s = await open2(rig, { transport: 'peer' }); const { a, b } = s;
  await netPair(a, b, s.baseURL);
  const r1 = await bigMessages(a, b, 'creator -> joiner'); const r2 = await bigMessages(b, a, 'joiner -> creator');
  note('big messages', { ab: r1, ba: r2, a: await wireStats(a), b: await wireStats(b) });
  expect((await wireStats(a)).state).toBe('linked'); expect((await wireStats(b)).state).toBe('linked');
  await a.evaluate(() => window.__n.close('left')); await b.evaluate(() => window.__n.close('left')).catch(() => {});
});

/* ================================================================== one player on firefox, the other on chromium */
async function mixedPair(rig) {
  const sf = await open2(rig, { eng: 'firefox', transport: 'peer' }); const sc = await open2(rig, { eng: 'chromium', transport: 'peer' });
  return { sf, sc, F: sf.a, C: sc.a };
}
for (const ffRole of ['ai', 'lab']) {
  test(`mixed: peer, firefox plays the ${ffRole === 'ai' ? 'AI' : 'lab'}, chromium the ${ffRole === 'ai' ? 'lab' : 'AI'}: minutes of play, buys and measures both ways`, async ({ rig }) => {
    test.setTimeout(600000);
    const { sf, F, C } = await mixedPair(rig);
    // firefox creates when it plays the AI, chromium creates when firefox runs the lab: both ways of opening a room are crossed
    const creator = ffRole === 'ai' ? F : C, joiner = ffRole === 'ai' ? C : F;
    const code = await lib.createRoom(creator, { name: creator === F ? 'Fox' : 'Chrome' });
    await lib.joinRoom(joiner, code, { name: joiner === F ? 'Fox' : 'Chrome', viaLink: true });
    await lib.waitLinked(creator);
    await lib.setRole(creator, 'ai'); await lib.setSettings(creator, { pace: 'fast' });
    await lib.aiSetup(creator, { name: 'Mix-1', origin: 'bj' });
    await lib.ready(creator); await lib.ready(joiner);
    await Promise.all([lib.waitForPlay(F), lib.waitForPlay(C)]); await noOverlay(F); await noOverlay(C);
    const { ai, lab } = await lib.sides(F, C);
    expect(ai).toBe(creator);
    expect((await gOf(lab)).name).toBe('Mix-1');
    const out = { ice: [(await lib.icePath(F)).kind, (await lib.icePath(C)).kind], buys: [], measures: [], decisions: 0, worstGap: 0, samples: 0, lostTrainClicks: 0 };     // lostTrainClicks: the redraw bug, see "a 120 ms press on Train"
    const t0 = Date.now(), d0 = await day(lab); let paused = false, said = false;
    while (Date.now() - t0 < 170000) {
      if ((await gOf(lab)).over) break;
      if (await lab.locator('#vsDecT').isVisible()) { if (await lib.labDecide(lab, 0)) out.decisions++; await sleep(400); }
      const can = await ai.evaluate(() => { const H = window.HTCore, G = H.G; if (!G || G.over) return false; const c = H.U.filter(u => !G.own[u.id] && (u.q || []).every(q => G.own[q])).sort((x, y) => x.c - y.c)[0]; return !!c && G.cp >= c.c; });
      if (can && !(await ai.locator('#vsOv').isVisible())) { try { const x = await lib.aiBuyCheapest(ai, { timeout: 8000 }); if (x) { await lib.waitAiOwned(lab, x.id); out.buys.push(x.id); } } catch (e) { const lost = /never confirmed/.test(String(e)) && await ai.evaluate(() => { const b = document.querySelector('#buyB'); return !!b && !b.disabled && !document.querySelector('#det .dnote'); }); if (lost) out.lostTrainClicks++; else if (!/decid|overlay|intercept|Timeout/i.test(String(e))) throw e; if (await ai.locator('#dr').isVisible()) await ai.click('#drX').catch(() => {}); } }
      if (!(await lab.locator('#vsDecT').isVisible())) { const q = await lab.evaluate(() => { const sim = window.HTDefend.sim; return sim.MEAS.some(m => { const q = sim.quote(m.id); return q.ok && !q.own && !q.fatal && !q.force && !q.mc; }); });
        if (q) { try { const m = await lib.labBuyCheapest(lab, { timeout: 5000 }); if (m) out.measures.push(m.id); } catch (e) { if (await lab.locator('#dr').isVisible()) await lab.click('#drX').catch(() => {}); } } }
      if (!paused && Date.now() - t0 > 40000 && !(await lab.locator('#vsDecT').isVisible()) && await lab.locator('#vsPause').isEnabled()) { paused = true; await again(ai, lab, 'pause', async () => {
        await lab.bringToFront(); await lab.click('#vsPause'); await expect(ai.locator('#vsOvT')).toHaveText('Paused', { timeout: 8000 }); await sleep(1000);
        await lab.click('#vsOvB [data-a="resume"]'); await noOverlay(ai, 8000); await noOverlay(lab, 8000); }); }
      if (!said && Date.now() - t0 > 60000) { said = true; await again(ai, lab, 'emotes', async () => { await sleep(3200); await ai.bringToFront(); await ai.click('#vsSay', { timeout: 6000 }); await ai.click('#vsMenu [data-e="1"]', { timeout: 6000 }); await expect(lab.locator('#vsBub')).toHaveText(/: Nothing to see here\.$/, { timeout: 8000 });
        await lab.bringToFront(); await lab.click('#vsSay', { timeout: 6000 }); await lab.click('#vsMenu [data-e="3"]', { timeout: 6000 }); await expect(ai.locator('#vsBub')).toHaveText(/: What are you hiding\?$/, { timeout: 8000 }); }); }
      if (!(await lab.locator('#vsDecT').isVisible())) { const [x, y] = [await day(ai), await day(lab)]; out.worstGap = Math.max(out.worstGap, Math.abs(x - y)); out.samples++; }
      await sleep(2500);
    }
    out.secs = Math.round((Date.now() - t0) / 1000); out.days = (await day(lab)) - d0; out.over = (await gOf(lab)).over;
    out.aiOwns = (await gOf(lab)).own.length; out.aiPageOwns = (await gOf(ai)).own.length;
    note('mixed, firefox as ' + ffRole, out);
    expect(out.buys.length, 'the AI bought upgrades').toBeGreaterThanOrEqual(3);
    expect(out.measures.length, 'the lab funded measures').toBeGreaterThanOrEqual(2);
    expect(out.days, 'the clock ran').toBeGreaterThan(100);
    expect(out.worstGap, 'worst gap between the two pages\' day (fast pace: 2.4 days a second, 5 views a second)').toBeLessThanOrEqual(4);
    if (!out.over) { await expect.poll(async () => (await gOf(ai)).own.length, { timeout: 8000 }).toBe((await gOf(lab)).own.length);
      // an AI reload across engines, then on to an end screen on both
      await sleep(1200); await ai.reload({ waitUntil: 'domcontentloaded' }); await lib.waitForPlay(ai, { timeout: 60000 }); await noOverlay(ai, 60000); await noOverlay(lab, 60000); await inStep(ai, lab, 4);
      const r = await speed(lab, { untilOver: true, batch: 40, gap: 40 }); out.end = r.over; }
    const [ea, el] = await Promise.all([lib.waitForEnd(ai), lib.waitForEnd(lab)]);
    note('mixed end', { ai: ea.end, lab: el.end });
    expect(ea.end.winner).toBe(el.end.winner);
    await lib.leave(ai); await lib.leave(lab);
    void sf;
  });
}
for (const ffRole of ['ai', 'lab']) {
  test(`mixed: peer, firefox plays the ${ffRole === 'ai' ? 'AI' : 'lab'}, chromium the ${ffRole === 'ai' ? 'lab' : 'AI'}: each player reloads, buys and measures before and after`, async ({ rig }) => {
    const { F, C } = await mixedPair(rig); const creator = ffRole === 'ai' ? F : C, joiner = ffRole === 'ai' ? C : F;
    const code = await lib.createRoom(creator, { name: 'Ada' }); await lib.joinRoom(joiner, code, { name: 'Bob' }); await lib.waitLinked(creator);
    await lib.setRole(creator, 'ai'); await lib.ready(creator); await lib.ready(joiner);
    await Promise.all([lib.waitForPlay(F), lib.waitForPlay(C)]); const { ai, lab } = await lib.sides(F, C);
    const own = [], fund = [], took = {};
    const buyBoth = async () => { await speed(lab, { days: 25 }); const x = await buyAi(ai, lab, { timeout: 60000 }); expect(x).not.toBeNull(); await lib.waitAiOwned(lab, x.id); own.push(x.id);
      await settle(ai, lab); const m = await again(ai, lab, 'measure', () => lib.labBuyCheapest(lab, { timeout: 30000 })); expect(m).not.toBeNull(); fund.push(m.id); };
    await buyBoth();
    for (const [page, who] of [[ai, 'AI'], [lab, 'lab']]) {
      await settle(ai, lab); await sleep(1200); const d0 = await day(lab), t0 = Date.now();
      await page.reload({ waitUntil: 'domcontentloaded' }); await lib.waitForPlay(page, { timeout: 60000 });
      await expect(page.locator('#vsNet')).toHaveText('Connected', { timeout: 60000 }); took[who] = Date.now() - t0; await settle(ai, lab);
      expect(await day(lab), who + ' reload: the same game').toBeGreaterThanOrEqual(d0 - 2);
      for (const p of [ai, lab]) await expect.poll(async () => (await gOf(p)).own, { timeout: 10000 }).toEqual(expect.arrayContaining(own));
      for (const id of fund) expect(await lab.evaluate(id => !!window.HTDefend.sim.quote(id).own, id), id + ' is still funded').toBe(true);
      await expect.poll(() => day(lab), { timeout: 12000 }).toBeGreaterThan(d0); await inStep(ai, lab, 3);
      await buyBoth();
    }
    note('mixed reloads, firefox as ' + ffRole, { own, fund, backAfterMs: took, ice: [(await lib.icePath(F)).kind, (await lib.icePath(C)).kind] });
    await lib.leave(ai); await lib.leave(lab);
  });
}
test(`mixed: peer, big messages between firefox and chromium, both ways`, async ({ rig }) => {
  const { sf, F, C } = await mixedPair(rig);
  await netPair(F, C, sf.baseURL);
  const r1 = await bigMessages(F, C, 'firefox -> chromium'); const r2 = await bigMessages(C, F, 'chromium -> firefox');
  note('big messages, mixed', { fc: r1, cf: r2, firefox: await wireStats(F), chromium: await wireStats(C) });
  await F.evaluate(() => window.__n.close('left')); await C.evaluate(() => window.__n.close('left')).catch(() => {});
});
