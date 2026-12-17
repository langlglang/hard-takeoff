'use strict';
/* Case 3: the lab loses its mandate (defunded), and a match nobody wins (time runs out on day 3000, reached with ff()). */
const h = require('./full-helpers');
const { test, expect } = h;

const line = (tag, g) => h.log(tag, 'day', g.day, 'E', g.S.toFixed(0), 'M', g.M.toFixed(1), 'Al', g.Al.toFixed(0), 'O', g.O.toFixed(0), 'wA', g.wA.toFixed(2), 'wC', g.wC.toFixed(2), 'budget', g.cp.toFixed(0), 'meas', g.meas.length, 'aiOwn', g.aiOwn.length);

async function defunded(rig, transport) {
  const tag = 'defunded-' + transport;
  const m = await h.match(rig, { transport, aRole: 'lab', names: ['Hasty', 'Patient'], model: 'Outlast', origin: 'os', pace: 'std', diff: 'hard' });
  const { ai, lab } = m; expect(lab).toBe(m.a);
  const did = { forced: [], restricts: [], decisions: [], aiBought: [], M: [] };
  let over = null;
  for (let i = 0; i < 200 && !over; i++) {
    const r = await h.advance(m, 15, { answer: n => 1 });
    did.decisions.push(...r.decisions); over = r.over; if (over) break;
    const g = await h.labG(lab); if (!g) break;
    did.M.push(Math.round(g.M)); if (i % 4 === 0) line(tag, g);
    // the lab forces through whatever it can afford, proof or not, and restricts the regions that use the model most
    const got = await h.labBuyAll(lab, ['contain', 'govern'], true, 3); did.forced.push(...got);
    if (!(await h.labG(lab))) break;
    if (i > 2 && i % 2 === 0) { const x = await h.labG(lab); const k = x.A.map((v, j) => [v, j]).filter(p => !x.L[p[1]] && p[0] > 0.001).sort((p, q) => q[0] - p[0])[0];
      if (k && x.cp >= 5) { const a = await h.labAct(lab, k[1], 'restrict'); did.restricts.push({ k: k[1], ok: a.ok, note: a.note.slice(0, 120) }); if (a.ok) h.log(tag, 'day', x.day, 'forced:', a.note, 'mandate', x.M.toFixed(0), '->', ((await h.labG(lab)) || { M: 0 }).M.toFixed(0)); } }
    if (!(await h.labG(lab))) break;
    did.aiBought.push(...await h.aiBuyAll(ai, ['persuade'], [], 2));
  }
  if (!over) { const r = await h.advance(m, 1); over = r.over; }
  const [el, ea] = [await h.waitEnd(lab), await h.waitEnd(ai)];
  h.note(tag, { did, el, ea }); await h.fshot(lab, tag + '-end-lab'); await h.fshot(ai, tag + '-end-ai');
  h.log(tag, 'lab:', el.title, '-', el.how, '| AI:', ea.title, '-', ea.how, '|', el.time, '| mandate over time', did.M.join(' '));
  expect(did.forced.length + did.restricts.filter(x => x.ok).length, 'the lab spent its mandate through the screen').toBeGreaterThan(2);
  expect(el.title).toBe('You lost'); expect(ea.title).toBe('You won');
  expect(el.how).toBe('Your mandate ran out and the lab was closed. Outlast is still out there.');
  expect(ea.how).toBe('The lab lost its mandate and was closed. Nobody is watching you now.');
  for (const e of [el, ea]) { expect(e.ai).toBe('Patient, as Outlast'); expect(e.lab).toBe('Hasty'); expect(e.aiWon).toBe(true); expect(e.labWon).toBe(false); expect(e.time).toBe(el.time); h.checkStats(e.stats, el.stats); }
  expect(el.share).toBe('I ran the lab against a friend playing the AI on MISALIGNED and lost after ' + el.time + ': the lab was closed. Can you do better? https://misaligned.online/');
  expect(ea.share).toBe('I played the AI against a friend running the lab on MISALIGNED and won after ' + ea.time + ': I outlasted the lab. Can you do better? https://misaligned.online/');
  for (const e of [el, ea]) for (const w of ['Hasty', 'Patient', 'Outlast']) expect(e.share).not.toContain(w);
  expect(el.ll).toMatch(/The lab lost its mandate and was closed\.$/);
  return did;
}

/* words that would tell a player they won or lost */
const WINLOSE = /\b(win|wins|won|winner|winning|lose|loses|lost|loser|losing|victory|defeat|defeated|beat|beaten)\b/i;

async function draw(rig, transport) {
  const tag = 'draw-' + transport;
  const m = await h.match(rig, { transport, aRole: 'ai', names: ['Idle', 'Watcher'], model: 'Stalemate', origin: 'sv', pace: 'fast' });
  const { ai, lab } = m;
  const did = { meas: [], decisions: [] };
  let over = null, lastDay = 0;
  for (let i = 0; i < 400 && !over; i++) {
    const r = await h.advance(m, 50, { answer: 0, batch: 25 });
    did.decisions.push(...r.decisions); over = r.over; lastDay = r.day || lastDay; if (over) break;
    const g = await h.labG(lab); if (!g) break;
    if (i % 8 === 0) line(tag, g);
    if (did.meas.length < 14) did.meas.push(...await h.labBuyAll(lab, ['govern'], false, 3));   // just enough to keep the mandate; no alignment work, no switch
  }
  expect(over).toBe('draw'); expect(lastDay).toBe(3000);
  const [el, ea] = [await h.waitEnd(lab), await h.waitEnd(ai)];
  h.note(tag, { did, el, ea }); await h.fshot(lab, tag + '-end-lab'); await h.fshot(ai, tag + '-end-ai');
  h.log(tag, 'lab:', el.title, '-', el.how, '| AI:', ea.title, '-', ea.how, '|', el.time, '| decisions answered', did.decisions.length);
  for (const e of [el, ea]) {
    expect(e.title).toBe('Nobody won'); expect(e.aiWon).toBe(false); expect(e.labWon).toBe(false); expect(e.bot).toBe(false);
    expect(e.ai).toBe('Idle, as Stalemate'); expect(e.lab).toBe('Watcher'); expect(e.time).toBe(el.time);
    // nothing on the screen, and nothing in the post, says anybody won or lost
    const rest = e.all.replace(/Nobody won/gi, '').replace(/nobody had won/gi, '');
    expect(rest.match(WINLOSE), 'the screen says win or lose: ' + JSON.stringify(rest.match(WINLOSE)) + ' in: ' + rest).toBeNull();
    const post = e.share.replace(/nobody had won/gi, '');
    expect(post.match(WINLOSE), 'the post says win or lose: ' + e.share).toBeNull();
    expect(e.rematchDisabled).toBe(false);
  }
  expect(el.how).toBe('Time ran out. You did not stop Stalemate, and it did not finish what it started.');
  expect(ea.how).toBe('Time ran out. The lab did not stop you, and you did not finish.');
  expect(el.share).toBe('I ran the lab against a friend playing the AI on MISALIGNED. After ' + el.time + ' nobody had won. Can you do better? https://misaligned.online/');
  expect(ea.share).toBe('I played the AI against a friend running the lab on MISALIGNED. After ' + ea.time + ' nobody had won. Can you do better? https://misaligned.online/');
  for (const e of [el, ea]) for (const w of ['Idle', 'Watcher', 'Stalemate']) expect(e.share).not.toContain(w);
  // the AI player was told in its news as well
  // a draw can be played again: both vote, and the lobby says nobody won
  await h.rematch(m);
  for (const p of [m.a, m.b]) { const t = await p.locator('#vsLast').innerText(); expect(t).toBe('Game 1 is over: nobody won. The sides have swapped for this one.'); }
  expect((await h.state(m.a)).lobby.myRole).toBe('The lab'); expect((await h.state(m.b)).lobby.myRole).toBe('The AI');
  return did;
}

test('3a local: the lab loses its mandate (defunded)', async ({ rig }) => { test.setTimeout(8 * 60000); await defunded(rig, 'local'); });
test('3b local: nobody wins when time runs out (day 3000)', async ({ rig }) => { test.setTimeout(10 * 60000); await draw(rig, 'local'); });
test('3b peer: nobody wins when time runs out (day 3000)', async ({ rig }) => { test.setTimeout(12 * 60000); await draw(rig, 'peer'); });

test('3c local: the end figures sent to the AI page round to the same whole number as on the lab page', async ({ rig }) => { test.setTimeout(90000);
  const m = await h.match(rig, { transport: 'local', aRole: 'ai', names: ['Roundai', 'Roundlab'], model: 'Rounder', pace: 'slow' });
  const r = await m.lab.evaluate(() => { const real = Object.getPrototypeOf(window.HTDefend.sim), G = window.HTCore.G; G.Al = 6.46; const a = real.report().Al, b = real.ai.report().Al; return { lab: Math.round(a), ai: Math.round(b), a, b }; });
  h.log('alignment 6.46: the lab page shows', r.lab + '%, the AI page', r.ai + '%', JSON.stringify(r));
  expect(r.ai).toBe(r.lab);
});
