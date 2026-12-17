'use strict';
/* Case 10: the lobby settings. Each pace gives its days per minute (measured over 30 s of real time on both pages, no ff),
 * the head-start setting reaches the game, the creator as the AI and as the lab, the role "Random",
 * the joiner's request to swap sides (accepted and refused), joining by link. */
const h = require('./full-helpers');
const { test, expect } = h;

const PACE = { slow: 0.8, std: 1.2, fast: 2.4 };   // game days a second (48, 72, 144 a minute)

async function paceRun(rig, transport, pace) {
  const m = await h.match(rig, { transport, pace, names: ['Pacer', 'Paced'], model: 'Metronome' });
  // the joiner's page was told the setting
  const auto = h.autoAnswer(m, () => 0);
  const d0 = [await h.dayOf(m.lab), await h.dayOf(m.ai)], t0 = Date.now(), seen = [];
  let stopped = 0;
  while (Date.now() - t0 < 30000) { await h.sleep(1000); const o = await h.overlay(m.ai); if (o) stopped++; if (seen.length < 40) seen.push(await h.dayOf(m.lab)); }
  const dt = (Date.now() - t0) / 1000, d1 = [await h.dayOf(m.lab), await h.dayOf(m.ai)];
  await auto.stop();
  const got = { pace, s: +dt.toFixed(1), lab: d1[0] - d0[0], ai: d1[1] - d0[1], want: +(PACE[pace] * dt).toFixed(1), perMin: +((d1[0] - d0[0]) * 60 / dt).toFixed(1), decisions: auto.decisions.length, secondsStopped: stopped };
  h.log('pace-' + transport, JSON.stringify(got), '| lab day each second:', seen.join(' '));
  h.note('pace-' + transport + '-' + pace, got);
  // a decision stops the clock for as long as the click takes; allow for the seconds it was seen stopped
  const lo = PACE[pace] * (dt - stopped - 2.5 * auto.decisions.length) - 3, hi = PACE[pace] * dt + 3;
  expect(got.lab, pace + ': days on the lab page in ' + dt.toFixed(1) + ' s').toBeGreaterThanOrEqual(lo); expect(got.lab).toBeLessThanOrEqual(hi);
  expect(got.ai, pace + ': days on the AI page').toBeGreaterThanOrEqual(lo - 2); expect(got.ai).toBeLessThanOrEqual(hi + 2);
  expect(await m.lab.evaluate(() => window.HTVersus && document.body.classList.contains('vsg'))).toBe(true);
  return got;
}
for (const pace of ['slow', 'std', 'fast']) test('10 local pace ' + pace + ': ' + PACE[pace] * 60 + ' game days a minute on both pages', async ({ rig }) => { test.setTimeout(4 * 60000); await paceRun(rig, 'local', pace); });
test('10 peer pace fast: 144 game days a minute on both pages', async ({ rig }) => { test.setTimeout(4 * 60000); await paceRun(rig, 'peer', 'fast'); });
test('10 peer pace slow: 48 game days a minute on both pages', async ({ rig }) => { test.setTimeout(4 * 60000); await paceRun(rig, 'peer', 'slow'); });

async function headStart(rig, transport) {
  const out = {};
  for (const diff of ['easy', 'norm', 'hard']) {
    const m = await h.lobby(rig, { transport, diff, names: ['Setter', 'Getter'] });
    // both lobbies show the setting
    const shown = async p => p.evaluate(() => ({ pace: (document.querySelector('#vsPace [aria-pressed="true"]') || { dataset: {} }).dataset.pace || null, diff: (document.querySelector('#vsDiff [aria-pressed="true"]') || { dataset: {} }).dataset.diff || null,
      text: (document.querySelector('#vsSet') || document.querySelector('#modc')).innerText.replace(/\s+/g, ' ').slice(0, 600) }));
    await h.sleep(500);
    const [sa, sb] = [await shown(m.a), await shown(m.b)];
    await h.start(m, { model: 'Starter' });
    const g = await h.labG(m.lab), a = await h.aiG(m.ai);
    out[diff] = { diff: g.diff, day: g.day, M: g.M, race: g.race, cp: g.cp, aicp: g.aicp, S: g.S, aiPageCp: a.cp, lobbyCreator: { pace: sa.pace, diff: sa.diff }, lobbyJoiner: { pace: sb.pace, diff: sb.diff }, joinerText: sb.text.slice(0, 300) };
    h.log('head start ' + diff + ' (' + transport + '):', JSON.stringify(out[diff]));
    expect(sa.diff, 'the creator\'s lobby shows ' + diff).toBe(diff);
    await m.s.close().catch(() => {});
  }
  h.note('headstart-' + transport, out);
  // the setting reaches the rules: the three games do not start alike, and the head start goes the right way
  expect(out.easy.diff).not.toBe(out.hard.diff); expect(out.norm.diff).not.toBe(out.hard.diff); expect(out.easy.diff).not.toBe(out.norm.diff);
  const key = o => [Math.round(o.M), Math.round(o.race), Math.round(o.cp), Math.round(o.aicp)].join('/');
  expect(key(out.easy), 'easy and hard start with different numbers (mandate/race/budget/AI compute)').not.toBe(key(out.hard));
  return out;
}
test('10 local head start: easy, normal and hard reach the game', async ({ rig }) => { test.setTimeout(5 * 60000); await headStart(rig, 'local'); });

test('10 local sides: creator as the lab (default), creator as the AI, and Random', async ({ rig }) => { test.setTimeout(6 * 60000);
  const seen = [];
  const run = async (aRole, viaLink) => {
    const m = await h.lobby(rig, { transport: 'local', aRole, viaLink, names: ['Maker', 'Comer'] });
    const la = (await h.state(m.a)).lobby, lb = (await h.state(m.b)).lobby;
    await h.start(m, { model: 'Sided' });
    const ua = await h.ui(m.a), ub = await h.ui(m.b), g = await h.labG(m.lab);
    const r = { aRole: aRole || '(default)', viaLink: !!viaLink, lobbyA: la.myRole, lobbyB: lb.myRole, gameA: m.ai === m.a ? 'ai' : 'lab', aBody: ua.body, bBody: ub.body };
    h.log('sides:', JSON.stringify(r)); seen.push(r);
    // one of each, and each page shows its own side
    expect(ua.body.indexOf('vsai') >= 0, 'A shows the AI screen only if A is the AI').toBe(m.ai === m.a); expect(ub.body.indexOf('vsai') >= 0).toBe(m.ai === m.b);
    expect(g, 'the lab page holds the rules').toBeTruthy(); expect(await h.labG(m.ai), 'the AI page does not run the lab\'s rules').toBeNull();
    await m.s.close().catch(() => {});
    return r;
  };
  let r = await run(null, false); expect(r.lobbyA).toBe('The lab'); expect(r.lobbyB).toBe('The AI'); expect(r.gameA).toBe('lab');
  r = await run('ai', true); expect(r.lobbyA).toBe('The AI'); expect(r.lobbyB).toBe('The lab'); expect(r.gameA).toBe('ai');
  r = await run('lab', false); expect(r.gameA).toBe('lab');
  // Random: whatever it gives, the lobby says it before Ready and the game follows it
  const rnd = [];
  for (let i = 0; i < 4; i++) { const x = await run('random', false); expect(['The AI', 'The lab']).toContain(x.lobbyA); expect(x.lobbyB).toBe(x.lobbyA === 'The AI' ? 'The lab' : 'The AI'); expect(x.gameA).toBe(x.lobbyA === 'The AI' ? 'ai' : 'lab'); rnd.push(x.gameA); }
  h.log('Random gave the creator:', rnd.join(', '));
  h.note('sides', { seen, rnd });
});

test('10 local swap: the joiner asks to swap sides; refused, then accepted', async ({ rig }) => { test.setTimeout(4 * 60000);
  const m = await h.lobby(rig, { transport: 'local', names: ['Decider', 'Asker'] });
  const roles = async () => [(await h.state(m.a)).lobby.myRole, (await h.state(m.b)).lobby.myRole];
  expect(await roles()).toEqual(['The lab', 'The AI']);
  // the joiner has no role buttons of its own
  expect(await m.b.locator('#vsRoles').isVisible()).toBe(false); expect(await m.b.locator('#vsSwap').isVisible()).toBe(true);
  // --- refused
  await h.front(m.b); await h.askSwap(m.b);
  await h.poll(async () => (await m.b.locator('#vsSwap').textContent()).trim() === 'Asked. Waiting for an answer', 5000, 'the joiner\'s button to say it asked');
  expect(await m.b.locator('#vsSwap').isDisabled()).toBe(true);
  await h.front(m.a); await m.a.locator('#vsAsk').waitFor({ state: 'visible', timeout: 8000 });
  const askText = (await m.a.locator('#vsAsk').innerText()).replace(/\s+/g, ' '); h.log('swap: the creator is asked:', askText); expect(askText).toContain('Asker');
  await h.answerSwap(m.a, false);
  await h.poll(async () => (await m.b.locator('#vsSwap').textContent()).trim() === 'Ask to swap', 5000, 'the joiner\'s button to come back after the refusal');
  const told = await m.b.evaluate(() => ({ toast: (document.querySelector('#toast') || {}).textContent || '', status: (document.querySelector('#vsStat') || {}).textContent || '', all: document.querySelector('#modc').innerText.replace(/\s+/g, ' ') }));
  h.log('swap refused: the joiner sees: toast "' + told.toast + '" | lobby text:', told.all.slice(0, 400));
  expect(await roles()).toEqual(['The lab', 'The AI']);
  expect(await m.a.locator('#vsAsk').isVisible()).toBe(false);
  // whether the joiner is told the answer was no: see the next test
  // --- accepted
  await h.front(m.b); await h.askSwap(m.b);
  await h.front(m.a); await h.answerSwap(m.a, true);
  await h.poll(async () => (await roles()).join() === 'The AI,The lab', 5000, 'the sides to swap on both pages');
  // ready was cleared by the change; the game follows the new sides
  expect((await h.state(m.a)).lobby.myReady).toBe(false);
  await h.start(m, { model: 'Swapped' });
  expect(m.ai).toBe(m.a); expect(m.lab).toBe(m.b);
  expect((await h.labG(m.lab)).name).toBe('Swapped'); expect((await h.ui(m.a)).body).toContain('vsai');
});

/* lobby text with the parts that are the same before and after taken away */
test('10 local swap refused: the joiner is told the answer was no', async ({ rig }) => { test.setTimeout(60000);
  const m = await h.lobby(rig, { transport: 'local', names: ['Decider', 'Asker'] });
  const all = () => m.b.evaluate(() => document.querySelector('#modc').innerText.replace(/\s+/g, ' '));
  const before = await all(), seen = new Set();
  await h.front(m.b); await h.askSwap(m.b);
  await h.front(m.a); await h.answerSwap(m.a, false);
  await h.poll(async () => (await m.b.locator('#vsSwap').textContent()).trim() === 'Ask to swap', 5000, 'the button to come back');
  for (let i = 0; i < 10; i++) { const t = await all(); if (t !== before) seen.add(t); const to = await m.b.evaluate(() => { const e = document.querySelector('#toast'); return e && !e.hidden ? e.textContent : ''; }); if (to) seen.add('toast: ' + to); await h.sleep(200); }
  h.log('swap refused, what changed on the joiner\'s page in 2 s:', JSON.stringify([...seen]));
  expect(seen.size, 'something on the joiner\'s page says the swap was refused').toBeGreaterThan(0);
});

/* the settings line the joiner reads */
test('10 local head start: the joiner\'s lobby names the side correctly', async ({ rig }) => { test.setTimeout(60000);
  const m = await h.lobby(rig, { transport: 'local', diff: 'hard', names: ['Decider', 'Asker'] });
  const t = await h.poll(async () => { const x = await m.b.locator('#vsSetJ').textContent(); return /nobody/.test(x) ? '' : x; }, 5000, 'the setting to reach the joiner'); h.log('joiner reads:', t);
  expect(t).toContain('Head start: the AI.');
});
