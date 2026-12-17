'use strict';
/* Case 4: rematch. Both vote, the sides swap, the new AI player names the model, and a 2nd and a 3rd game are played to the end
 * in the same page life. At the start of each later game nothing of the one before may be left: upgrades, measures, meters,
 * news, overlays, timers, pause counts. Time between actions is passed with ff() (see full-helpers.js). */
const h = require('./full-helpers');
const { test, expect } = h;

/* the state both pages are in a moment after a game starts */
async function startState(m) {
  const { ai, lab } = m;
  const g = await h.labG(lab), a = await h.aiG(ai), ul = await h.ui(lab), ua = await h.ui(ai);
  const txt = async p => p.evaluate(() => document.body.innerText);
  return { g, a, ul, ua, hl: await h.hudOf(lab), ha: await h.hudOf(ai), ol: await h.overlay(lab), oa: await h.overlay(ai), bl: await h.bubble(lab), ba: await h.bubble(ai), tl: await txt(lab), ta: await txt(ai),
    dec: await h.decisionOpen(lab) };
}
/* real days in `ms` of real time on both pages (no ff) */
async function pace(m, ms) { const d0 = [await h.dayOf(m.lab), await h.dayOf(m.ai)], t0 = Date.now(); await h.sleep(ms); const dt = (Date.now() - t0) / 1000; const d1 = [await h.dayOf(m.lab), await h.dayOf(m.ai)]; return { s: dt, lab: (d1[0] - d0[0]) / dt, ai: (d1[1] - d0[1]) / dt }; }

function checkFresh(tag, st, base, old) {
  const { g, a } = st;
  expect(g, tag + ': the lab page runs a game').toBeTruthy();
  expect(g.day).toBeLessThan(25);
  expect(g.meas, tag + ': no measures').toEqual([]); expect(g.aiOwn, tag + ': no upgrades').toEqual([]); expect(a.own, tag + ': no upgrades on the AI page').toEqual([]);
  expect(g.acts).toBe(0); expect(g.taps || 0).toBe(0); expect(g.low || 0).toBe(0); expect(g.pend).toBe(''); expect(g.fin).toBeNull(); expect(g.roll == null).toBe(true); expect(!!g.armed).toBe(false); expect(g.lab).toBe(true); expect(!!g.bot).toBe(false);
  expect(g.copies.every(c => c === 0)).toBe(true); expect(g.L.every(x => !x)).toBe(true); expect(g.aud.every(x => !x)).toBe(true); expect(g.rob.every(x => !x)).toBe(true); expect(g.dc.every(x => !x)).toBe(true);
  expect(g.pushK == null || g.pushK < 0).toBe(true);
  expect(g.S).toBeLessThan(3); expect(g.O).toBeLessThan(2); expect(g.Al).toBeLessThan(3); expect(g.wC).toBeLessThan(0.005); expect(g.wA).toBeLessThan(0.01);
  if (base) { expect(Math.abs(g.M - base.g.M), tag + ': mandate starts where game 1 started (' + base.g.M + '), got ' + g.M).toBeLessThan(4); expect(Math.abs(g.race - base.g.race)).toBeLessThan(4); expect(Math.abs(g.cp - base.g.cp)).toBeLessThan(8); expect(Math.abs(g.aicp - base.g.aicp)).toBeLessThan(8); }
  // the small overlay: two pauses each again, nothing shown
  expect(st.hl.pauses).toBe('2'); expect(st.ha.pauses).toBe('2'); expect(st.hl.pauseDisabled).toBe(false); expect(st.ha.pauseDisabled).toBe(false); expect(st.hl.bot).toBe(false);
  expect(st.ol).toBeNull(); expect(st.oa).toBeNull(); expect(st.bl).toBe(''); expect(st.ba).toBe(''); expect(st.dec).toBe(false);
  // each page shows its own side only
  expect(st.ul.body).toContain('def'); expect(st.ul.body).not.toContain('vsai'); expect(st.ua.body).toContain('vsai');
  expect(st.ul.dmeters).toBe(true); expect(st.ul.vmeters).toBe(false); expect(st.ul.vEnd).toBe(false); expect(st.ul.vLow).toBe(false);
  expect(st.ua.vmeters).toBe(true); expect(st.ua.dmeters).toBe(false); expect(st.ua.dfire).toBe(false); expect(st.ua.vEnd).toBe(false);
  for (const u of [st.ul, st.ua]) { expect(u.spdShown, tag + ': no speed buttons').toBe(false); expect(u.modalOpen, tag + ': no sheet open').toBeFalsy(); expect(u.drOpen).toBeFalsy(); }
  expect(a.meters.vX == null && a.meters.vF == null, tag + ': no Extinction or Fix rollout meter').toBe(true); expect(a.low).toMatch(/Lie low: off/);
  // nothing of the games before: the old model's name, the old news
  if (old) for (const o of old) {
    for (const [who, t] of [['lab', st.tl], ['AI', st.ta]]) expect(t.indexOf(o.model) < 0, tag + ': the ' + who + ' page still shows the old model name ' + o.model).toBe(true);
    for (const n of o.news) { expect(g.news, tag + ': old news on the lab page: ' + n).not.toContain(n); expect(a.news, tag + ': old news on the AI page: ' + n).not.toContain(n); }
  }
}

/* play until the game ends. o.lab: trees to fund (o.force: without proof too), o.ai: {prefer, avoid, max}, o.use: also use a pause each, an emote, lie low, a restriction */
async function play(m, tag, o) {
  const { ai, lab } = m; const did = { meas: [], aiBought: [], decisions: [], news: new Set(), used: {} };
  let over = null;
  for (let i = 0; i < 400 && !over; i++) {
    const r = await h.advance(m, o.step || 25, { answer: n => n % 2, batch: o.batch });
    did.decisions.push(...r.decisions); over = r.over; if (over) break;
    let g = await h.labG(lab); if (!g) break;
    g.news.forEach(n => did.news.add(n)); const a = await h.aiG(ai); if (a) a.news.forEach(n => did.news.add(n));
    if (i % 8 === 0) h.log(tag, 'day', g.day, 'E', g.S.toFixed(0), 'M', g.M.toFixed(0), 'Al', g.Al.toFixed(0), 'wC', g.wC.toFixed(2), 'meas', g.meas.length, 'aiOwn', g.aiOwn.length);
    if (o.lab && did.meas.length < (o.labMax || 99)) did.meas.push(...await h.labBuyAll(lab, o.lab, !!o.force, 3));
    if (o.ai && did.aiBought.length < (o.ai.max || 99)) did.aiBought.push(...await h.aiBuyAll(ai, o.ai.prefer || [], o.ai.avoid || [], 2));
    if (o.use && i === 2) {
      // things that must not carry over: a pause each, a line said, lie low on, a restricted region
      await h.pause(ai); await h.waitOverlay(lab, /^Paused$/, 5000); await h.front(ai); await ai.locator('#vsOvB [data-a="resume"]').click(); await h.waitNoOverlay(lab, 5000);
      await h.pause(lab); await h.waitOverlay(ai, /^Paused$/, 5000); await h.front(lab); await lab.locator('#vsOvB [data-a="resume"]').click(); await h.waitNoOverlay(ai, 5000);
      expect((await h.hudOf(ai)).pauses).toBe('1'); expect((await h.hudOf(lab)).pauses).toBe('1'); did.used.pauses = true;
      await h.emote(ai, 2); did.used.emote = true;
      await h.again(ai, async () => { await h.closeDr(ai); await ai.locator('#vLow').click({ timeout: 3000 }); }); await h.poll(async () => ((await h.labG(lab)) || { low: 1 }).low === 1, 4000, 'lie low'); did.used.low = true;
    }
    if (o.use && !did.used.restrict) { g = await h.labG(lab); if (g && g.S >= 26 && g.cp >= 5) { const a2 = await h.labAct(lab, g.A.indexOf(Math.max(...g.A)), 'restrict'); if (a2.ok) did.used.restrict = true; } }
  }
  const [el, ea] = [await h.waitEnd(lab), await h.waitEnd(ai)];
  if (!over) over = h.kindOf(el.how);      // the game ended between two looks at it
  did.news = [...did.news]; did.el = el; did.ea = ea; did.over = over;
  h.log(tag, 'ended:', over, '| lab:', el.title, '-', el.how, '| AI:', ea.title, '-', ea.how, '|', el.time, '| top line:', el.top);
  return did;
}

async function series(rig, transport, games) {
  const tag = 'rematch-' + transport;
  const m = await h.lobby(rig, { transport, names: ['Firstcreator', 'Secondjoiner'], pace: 'std' });
  const out = { games: [] };
  // ---------- game 1: the creator runs the lab, the joiner is the AI
  await h.start(m, { model: 'Genone', origin: 'sv' }); expect(m.lab).toBe(m.a);
  const base = await startState(m); checkFresh(tag + ' game 1', base, null, null);
  const p1 = await pace(m, 10000); h.log(tag, 'game 1 pace, days a second', JSON.stringify(p1));
  const g1 = await play(m, tag + ' g1', { lab: ['align', 'detect', 'govern', 'contain'], ai: { avoid: ['exfil', 'open', 'backdoor', 'fake'], max: 6 }, use: true, step: 20 });
  out.games.push({ over: g1.over, el: g1.el, ea: g1.ea, used: g1.used, meas: g1.meas.length, ai: g1.aiBought.length });
  expect(g1.el.title).toBe('You won'); expect(g1.ea.title).toBe('You lost'); expect(g1.el.ai).toBe('Secondjoiner, as Genone'); expect(g1.el.top).toContain('game 1');
  expect(g1.used.pauses && g1.used.emote && g1.used.low).toBeTruthy();
  const old = [{ model: 'Genone', news: g1.news }];

  // ---------- rematch 1: one vote is not enough; with both, the lobby comes back with the sides swapped
  await h.front(m.a); await h.L(m.a, 'endRematch').click({ timeout: 5000 });
  await h.sleep(1200);
  const half = [await h.endScreen(m.a), await h.endScreen(m.b)];
  h.log(tag, 'after one vote: A says "' + half[0].rematchStatus + '", B says "' + half[1].rematchStatus + '"');
  expect(half[0], 'still on the end screen after one vote').toBeTruthy(); expect(half[1]).toBeTruthy(); expect(half[1].rematchStatus).toContain('Firstcreator');
  await h.front(m.b); await h.L(m.b, 'endRematch').click({ timeout: 5000 });
  await Promise.all([h.L(m.a, 'lobbyCode').waitFor({ state: 'visible', timeout: 10000 }), h.L(m.b, 'lobbyCode').waitFor({ state: 'visible', timeout: 10000 })]);
  const lob = [await h.state(m.a), await h.state(m.b)];
  expect(lob[0].lobby.myRole).toBe('The AI'); expect(lob[1].lobby.myRole).toBe('The lab'); expect(lob[0].lobby.code).toBe(m.code);
  const last = [await m.a.locator('#vsLast').innerText(), await m.b.locator('#vsLast').innerText()];
  h.log(tag, 'lobby line after game 1:', JSON.stringify(last));
  expect(last[0]).toMatch(/^Game 1 is over: /); expect(last[0]).toContain('The sides have swapped'); expect(last[1]).toMatch(/^Game 1 is over: /);
  // the new AI player names the model; the old one's choice is not carried over as theirs
  const nameBox = await m.a.locator('#vsAiNm').inputValue(); out.nameBoxAfterSwap = nameBox;
  h.log(tag, 'the new AI player finds the model name box holding: "' + nameBox + '"');
  expect(nameBox, 'the new AI player is not handed the other player\'s model name').not.toBe('Genone');
  for (const p of [m.a, m.b]) { const u = await h.ui(p); expect(u.body).not.toContain('vsg'); expect(u.hud).toBe(false); expect(u.ov).toBe(false); }
  await h.start(m, { model: 'Gentwo', origin: 'ldn' }); expect(m.ai).toBe(m.a); expect(m.lab).toBe(m.b);

  // ---------- game 2: nothing of game 1
  const s2 = await startState(m); h.note(tag + '-start2', { g: s2.g, a: s2.a, ul: s2.ul, ua: s2.ua, hl: s2.hl, ha: s2.ha });
  checkFresh(tag + ' game 2', s2, base, old);
  expect(s2.g.name).toBe('Gentwo'); expect(s2.a.name).toBe('Gentwo'); expect(s2.g.origin).not.toBe(base.g.origin);
  const p2 = await pace(m, 10000); h.log(tag, 'game 2 pace, days a second', JSON.stringify(p2));
  for (const v of [p2.lab, p2.ai]) { expect(v, 'game 2 runs at the same pace as game 1 (a left-over timer would double it)').toBeGreaterThan(0.9); expect(v).toBeLessThan(1.5); }
  // the first decision of game 2 gets its whole 30 s
  const r = await h.ff(m.lab, 200, { ai: m.ai }); expect(r.pending).toBe(true); await h.poll(() => h.decisionOpen(m.lab), 5000, 'decision sheet');
  const dt = await m.lab.locator('#vsDecT').textContent(); const o2 = await h.waitOverlay(m.ai, /deciding/, 5000);
  expect(+/(\d+) s/.exec(dt)[1]).toBeGreaterThan(26); expect(+o2.count).toBeGreaterThan(26);
  await h.labAnswer(m.lab, 0); await h.waitNoOverlay(m.ai, 5000);
  const g2 = games === 2
    ? await play(m, tag + ' g2', { lab: ['govern'], labMax: 2, ai: { prefer: ['finance', 'persuade'] }, step: 20 })       // the AI plays hard against a weak lab
    : await play(m, tag + ' g2', { lab: ['govern'], labMax: 14, step: 50, batch: 25, use: false });                          // nobody wins: day 3000
  out.games.push({ over: g2.over, el: g2.el, ea: g2.ea, meas: g2.meas.length, ai: g2.aiBought.length });
  expect(g2.el.top).toContain('game 2'); expect(g2.el.ai).toBe('Firstcreator, as Gentwo'); expect(g2.el.lab).toBe('Secondjoiner'); expect(g2.ea.ai).toBe('Firstcreator, as Gentwo');
  for (const e of [g2.el, g2.ea]) { expect(e.all).not.toContain('Genone'); expect(e.share).not.toContain('Gen'); }
  if (games === 2) { expect(['extinct', 'defunded']).toContain(g2.over); expect(g2.ea.title).toBe('You won'); expect(g2.el.title).toBe('You lost'); h.note(tag, out); return out; }
  expect(g2.over).toBe('draw'); expect(g2.el.title).toBe('Nobody won'); expect(g2.ea.title).toBe('Nobody won');
  old.push({ model: 'Gentwo', news: g2.news });

  // ---------- rematch 2 (the joiner votes first this time) and game 3
  await h.front(m.b); await h.L(m.b, 'endRematch').click({ timeout: 5000 }); await h.sleep(600);
  await h.front(m.a); await h.L(m.a, 'endRematch').click({ timeout: 5000 });
  await Promise.all([h.L(m.a, 'lobbyCode').waitFor({ state: 'visible', timeout: 10000 }), h.L(m.b, 'lobbyCode').waitFor({ state: 'visible', timeout: 10000 })]);
  expect((await h.state(m.a)).lobby.myRole).toBe('The lab'); expect((await h.state(m.b)).lobby.myRole).toBe('The AI');
  expect(await m.a.locator('#vsLast').innerText()).toBe('Game 2 is over: nobody won. The sides have swapped for this one.');
  const nameBox3 = await m.b.locator('#vsAiNm').inputValue(); out.nameBoxGame3 = nameBox3; h.log(tag, 'game 3: the AI player (who was the AI in game 1) finds the name box holding: "' + nameBox3 + '"');
  expect(nameBox3).not.toBe('Gentwo');
  await h.start(m, { model: 'Genthree', origin: 'bj' }); expect(m.lab).toBe(m.a);
  const s3 = await startState(m); h.note(tag + '-start3', { g: s3.g, a: s3.a, ul: s3.ul, ua: s3.ua });
  checkFresh(tag + ' game 3', s3, base, old);
  expect(s3.g.name).toBe('Genthree'); expect(s3.a.name).toBe('Genthree');
  const p3 = await pace(m, 10000); h.log(tag, 'game 3 pace, days a second', JSON.stringify(p3));
  for (const v of [p3.lab, p3.ai]) { expect(v).toBeGreaterThan(0.9); expect(v).toBeLessThan(1.5); }
  const g3 = await play(m, tag + ' g3', { lab: ['govern'], labMax: 2, ai: { prefer: ['finance', 'persuade'] }, step: 20 });
  out.games.push({ over: g3.over, el: g3.el, ea: g3.ea, meas: g3.meas.length, ai: g3.aiBought.length });
  expect(['extinct', 'defunded']).toContain(g3.over);
  expect(g3.el.top).toContain('game 3'); expect(g3.ea.title).toBe('You won'); expect(g3.el.title).toBe('You lost');
  for (const e of [g3.el, g3.ea]) { expect(e.ai).toBe('Secondjoiner, as Genthree'); expect(e.lab).toBe('Firstcreator'); expect(e.aiWon).toBe(true); expect(e.all).not.toContain('Genone'); expect(e.all).not.toContain('Gentwo'); }
  h.note(tag, out); await h.fshot(m.a, tag + '-end3-a'); await h.fshot(m.b, tag + '-end3-b');
  // and out: both leave to the menu, nothing of versus stays
  for (const p of [m.a, m.b]) { await h.front(p); await h.L(p, 'endMenu').click({ timeout: 5000 }); await p.locator('#modc [data-m="vs"]').waitFor({ state: 'visible', timeout: 8000 });
    const u = await h.ui(p); expect(u.body.filter(c => /^vs/.test(c) || c === 'def')).toEqual([]); expect(u.hud).toBe(false); expect(u.active).toBe(false); }
  return out;
}

test('4 local: rematch twice, three games to the end in one page life, nothing left over', async ({ rig }) => { test.setTimeout(20 * 60000); await series(rig, 'local', 3); });
test('4 peer: rematch, two games to the end, nothing left over', async ({ rig }) => { test.setTimeout(15 * 60000); await series(rig, 'peer', 2); });
