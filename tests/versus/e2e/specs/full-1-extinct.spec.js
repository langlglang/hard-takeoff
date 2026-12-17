'use strict';
/* Case 1: a whole match at the game's REAL pace ('fast', no speed-up at all), won by the AI through extinction.
 * The AI player buys upgrades through the drawer, lies low, pushes a region using the pay figures shown, plants a copy,
 * collects rings (F key), and starts the end with a method it picks. The lab plays weakly and answers its decisions.
 * Both end screens are checked. Run once on the same-browser transport and once on the real connection. */
const h = require('./full-helpers');
const { test, expect } = h;

async function extinct(rig, transport) {
  const tag = 'extinct-' + transport;
  const m = await h.match(rig, { transport, aRole: 'ai', names: ['Adaqq', 'Bobzz'], model: 'Vexmodel', origin: 'sv', pace: 'fast' });
  const { ai, lab } = m;
  expect(ai).toBe(m.a);
  const auto = h.autoAnswer(m, n => n % 2);
  const t0 = Date.now(), d0 = { lab: await h.dayOf(lab), ai: await h.dayOf(ai) };
  const did = { bought: [], rings: 0, ringTried: 0, lowOn: null, lowOff: null, push: null, seed: null, end: null, labBought: [], pace: null, maxLag: 0, samples: 0 };
  const lg0 = await h.labG(lab);
  expect(lg0.name).toBe('Vexmodel'); expect(lg0.origin).toBe('sv');
  expect((await h.ui(ai)).spdShown, 'no speed buttons in versus (AI page)').toBe(false);
  expect((await h.ui(lab)).spdShown, 'no speed buttons in versus (lab page)').toBe(false);

  for (;;) {
    if (Date.now() - t0 > 14 * 60000) throw new Error('the match did not end in 14 minutes: ' + JSON.stringify(did));
    if (await h.endScreen(ai) && await h.endScreen(lab)) break;
    const g = await h.labG(lab);
    if (!g || g.over) { await h.sleep(300); continue; }
    // pace over the first 30 s of real time, on both pages
    if (!did.pace && Date.now() - t0 >= 30000) { const dt = (Date.now() - t0) / 1000; did.pace = { s: dt, lab: (g.day - d0.lab) * 30 / dt, ai: ((await h.dayOf(ai)) - d0.ai) * 30 / dt, decisions: auto.decisions.length }; h.log(tag, 'pace', JSON.stringify(did.pace)); }
    // the two pages show the same game
    const a = await h.aiG(ai);
    if (a && !a.over) { did.samples++; did.maxLag = Math.max(did.maxLag, Math.abs(g.day - a.day)); expect(Math.abs(g.day - a.day), 'AI page day ' + a.day + ' vs lab day ' + g.day).toBeLessThanOrEqual(6);
      expect(Math.abs(a.wC - g.wC), 'world control on the AI page').toBeLessThan(0.03); expect(Math.abs(a.wA - g.wA), 'world adoption on the AI page').toBeLessThan(0.03); }
    try {
      // the lab plays weakly: two governance measures, then nothing
      if (did.labBought.length < 2 && g.day > 8) { const got = await h.labBuyAll(lab, ['govern'], false, 1); did.labBought.push(...got); if (got.length) h.log(tag, 'day', g.day, 'lab funds', got.join(',')); }
      await h.waitNoOverlay(ai, 40000);
      // rings: F collects the oldest one
      if (g.rings > 0 && did.ringTried < 40) { did.ringTried++; const cp0 = g.aicp, taps0 = g.taps; await h.aiCollect(ai);
        const ok = await h.poll(async () => { const x = await h.labG(lab); return !x || x.taps > taps0; }, 2500, 'ring').then(() => true, () => false);
        if (ok) { did.rings++; h.log(tag, 'day', g.day, 'ring collected, taps', taps0 + 1); } }
      // lie low: on once, off again when the 10 days are over
      if (!did.lowOn && g.day > 12) { await h.again(ai, async () => { await h.closeDr(ai); await ai.locator('#vLow').click({ timeout: 3000 }); });
        await h.poll(async () => (await h.labG(lab)).low === 1, 4000, 'lie low to reach the lab');
        await h.poll(async () => /Lie low: on/.test((await h.aiG(ai)).low), 4000, 'the Lie low button to say on');
        did.lowOn = { day: g.day, text: (await h.aiG(ai)).low }; h.log(tag, 'day', g.day, 'lie low on:', did.lowOn.text); }
      else if (did.lowOn && !did.lowOff && g.day > did.lowOn.day + 14) { await h.again(ai, async () => { await h.closeDr(ai); await ai.locator('#vLow').click({ timeout: 3000 }); });
        await h.poll(async () => (await h.labG(lab)).low === 0, 4000, 'lie low off to reach the lab');
        await h.poll(async () => /Lie low: off/.test((await h.aiG(ai)).low), 4000, 'the Lie low button to say off'); did.lowOff = { day: g.day, text: (await h.aiG(ai)).low }; h.log(tag, 'day', g.day, 'lie low off:', did.lowOff.text); }
      // upgrades through the drawer; each one must show up in the lab's rules
      // with Self-exfiltration trained, compute is kept back until the copy has been planted
      const got = !did.seed && g.aiOwn.indexOf('exfil') >= 0 ? [] : await h.aiBuyAll(ai, ['exfil', 'finance'], [], 2);
      for (const id of got) { did.bought.push(id); await h.poll(async () => { const x = await h.labG(lab); return !x || x.aiOwn.indexOf(id) >= 0; }, 4000, 'the lab to hold the AI purchase ' + id); }
      if (got.length) h.log(tag, 'day', g.day, 'AI trains', got.join(','), '(' + did.bought.length + ' so far)');
      // push a region, chosen from the pay figures on the World sheet
      if (!did.push && g.day > 60) {
        const r = await h.again(ai, async () => {
          await h.closeDr(ai); await ai.locator('#wBtn').click({ timeout: 3000 });
          await ai.locator('#vsheet .wr [data-r]').first().waitFor({ state: 'visible', timeout: 3000 });
          const w = await ai.evaluate(() => ({ rows: [...document.querySelectorAll('#vsheet .wr [data-r]')].map(b => ({ r: +b.dataset.r, name: b.querySelector('b').textContent, pay: (b.querySelector('.vpp') || {}).textContent || '', best: !!b.querySelector('.vbest') })),
            bestLine: (document.querySelector('#vsheet .vbestl') || {}).textContent || '', pushCard: [...document.querySelectorAll('#vsheet .vmove')].map(d => d.innerText).find(t => /Push/.test(t)) || '' }));
          const truth = await lab.evaluate(() => { const o = Object.getPrototypeOf(window.HTDefend.sim).ai.ops().find(x => x.id === 'push'); return { pay: o.pay, cost: o.cost, ok: o.ok, why: o.why }; });
          if (!truth.ok) { await ai.locator('#vsheet [data-esc]').first().click({ timeout: 3000 }); return { wait: truth.why }; }
          const best = w.rows.find(x => x.best);
          if (!best) { await ai.locator('#vsheet [data-esc]').first().click({ timeout: 3000 }); return { wait: 'no best region marked yet' }; }
          await ai.locator('#vsheet .wr [data-r="' + best.r + '"]').click({ timeout: 3000 });
          await ai.locator('#info [data-op="push"]').waitFor({ state: 'visible', timeout: 3000 });
          const payLine = await ai.locator('#iPay').innerText(), btn = await h.aiOpBtn(ai, 'push');
          // the clock runs, so the figure read must be the rules' price either before or after it was read
          const cost2 = await lab.evaluate(() => Object.getPrototypeOf(window.HTDefend.sim).ai.ops().find(x => x.id === 'push').cost), cp0 = (await h.labG(lab)).aicp;
          await ai.locator('#info [data-op="push"]').click({ timeout: 3000 });
          await h.poll(async () => (await h.labG(lab)).pushK === best.r, 4000, 'the push to reach the lab');
          return { w, truth, cost2, best, payLine, btn, cp0, cp1: (await h.labG(lab)).aicp, labNews: (await h.labG(lab)).news };
        });
        if (r.wait) { if (g.day % 50 < 3) h.log(tag, 'day', g.day, 'push not yet:', r.wait); }
        else { did.push = r; h.log(tag, 'day', g.day, 'push in', r.best.name, '|', r.payLine.replace(/\s+/g, ' '), '|', r.btn.all.replace(/\s+/g, ' '), '| best line:', r.w.bestLine);
          // the figures shown are the lab's figures: the region marked best is where the rules say a push pays most
          const top = r.truth.pay.map((v, i) => [v, i]).sort((x, y) => y[0] - x[0])[0];
          expect(Math.abs(r.truth.pay[r.best.r] - top[0]), 'the region marked "Best push pay" pays the most by the rules').toBeLessThan(0.11);
          expect(r.payLine).toMatch(/Push: costs \d+, pays back about [\d.]+ compute/);
          const shownCost = +/costs (\d+)/.exec(r.payLine)[1], shownPay = +/about ([\d.]+)/.exec(r.payLine)[1];
          expect([Math.ceil(r.truth.cost), Math.ceil(r.cost2)], 'push price shown').toContain(shownCost); expect(Math.abs(shownPay - r.truth.pay[r.best.r])).toBeLessThan(Math.max(0.6, r.truth.pay[r.best.r] * 0.05));
          expect(r.w.bestLine).toContain(r.best.name);
          expect(r.cp0 - r.cp1, 'compute taken for the push').toBeGreaterThan(r.truth.cost - 6);
          expect(r.labNews.join(' | ')).toContain('Use of the model jumps in ' + r.best.name); }
      }
      // plant a copy, once the AI can copy itself out
      if (!did.seed && g.aiOwn.indexOf('exfil') >= 0) {
        const r = await h.again(ai, async () => {
          const x = await h.labG(lab); const k = x.A.map((v, i) => [v, i]).filter(p => p[0] > 0.04 && !x.copies[p[1]]).sort((p, q) => q[0] - p[0])[0];
          const truth = await lab.evaluate(() => { const o = Object.getPrototypeOf(window.HTDefend.sim).ai.ops().find(q => q.id === 'seed'); return { cost: o.cost, ok: o.ok, why: o.why }; });
          // copies also spread by chance, and the rules allow six: then the box must refuse, on the AI's own page, and that is what is checked
          if (k && /^Too many copies/.test(truth.why)) { const n = x.copies.filter(c => c > 0).length; await h.aiRegion(ai, k[1]); const b = await h.aiOpBtn(ai, 'seed'); if (n >= 6 && b.disabled) did.full = { day: x.day, n, title: b.title }; return { wait: truth.why + ' (' + n + ', button disabled: ' + b.disabled + ')' }; }
          if (!k || !truth.ok) return { wait: truth.why || 'no region with enough users' };
          await h.aiRegion(ai, k[1]);
          const btn = await h.aiOpBtn(ai, 'seed'), cost2 = await lab.evaluate(() => Object.getPrototypeOf(window.HTDefend.sim).ai.ops().find(q => q.id === 'seed').cost);
          if (btn.disabled) return { wait: 'button says: ' + btn.title };
          await ai.locator('#info [data-op="seed"]').click({ timeout: 3000 });
          await h.poll(async () => (await h.labG(lab)).copies[k[1]] === 1, 4000, 'the copy to reach the lab');
          await h.poll(async () => /Your copy, hidden/.test(await ai.locator('#info #iSt').textContent()), 4000, 'the region box to show the copy');
          return { region: k[1], btn, truth, cost2, copies0: x.copies, cp0: x.aicp, cp1: (await h.labG(lab)).aicp };
        });
        if (r.wait) { if (g.day % 40 < 3) h.log(tag, 'day', g.day, 'copy not yet:', r.wait); }
        else { did.seed = r; h.log(tag, 'day', g.day, 'copy planted in region', r.region, '|', r.btn.all.replace(/\s+/g, ' '));
          expect([Math.ceil(r.truth.cost) + ' compute', Math.ceil(r.cost2) + ' compute'], 'copy price shown').toContain(r.btn.sub); expect(r.cp0 - r.cp1, 'compute was taken for the copy (income keeps coming in meanwhile, so not the whole price shows)').toBeGreaterThan(r.truth.cost * 0.5); }
      }
      // the end, with a method the player picks (not the one on top of the list)
      if (!did.end && await ai.locator('#vEnd').isVisible()) {
        const wC = ((await h.labG(lab)) || g).wC;                       // now, not at the top of this round: several days have passed since
        const e = await h.again(ai, () => h.aiStartEnd(ai, 'crash'));
        await h.poll(async () => { const x = await h.labG(lab); return !x || (x.fin && x.fin.m === e.id); }, 5000, 'the chosen ending to reach the lab');
        did.end = { id: e.id, head: e.head, day: g.day, wC, methods: e.list.map(x => x.id + (x.disabled ? '(off)' : '')) };
        h.log(tag, 'day', g.day, 'the end starts:', e.head, '| world control', wC.toFixed(3), '| offered', did.end.methods.join(' '));
        expect(wC, 'the end is offered only from 40% world control').toBeGreaterThan(0.39);
        await h.poll(async () => { const x = await h.aiG(ai); return !x || x.over || x.meters.vX != null; }, 5000, 'the AI page to show the Extinction meter');
        await h.poll(async () => await h.endScreen(lab) || lab.evaluate(() => !document.querySelector('#dX').hidden), 5000, 'the lab page to show the Extinction meter');
      }
    } catch (e) { if (!(await h.endScreen(ai)) && !(await h.endScreen(lab)) && !(await h.overlay(ai))) throw e; }
    await h.sleep(600);
  }
  const ms = Date.now() - t0;
  const decisions = await auto.stop();
  const [ea, el] = [await h.waitEnd(ai), await h.waitEnd(lab)];
  h.note(tag, { did: Object.assign({}, did, { push: did.push && { best: did.push.best, payLine: did.push.payLine, btn: did.push.btn, bestLine: did.push.w.bestLine, truth: did.push.truth } }), decisions, ea, el, ms });
  await h.fshot(ai, tag + '-end-ai'); await h.fshot(lab, tag + '-end-lab');
  h.log(tag, 'ended after', Math.round(ms / 1000), 's real time;', ea.time, '| AI:', ea.title, '-', ea.how, '| lab:', el.title, '-', el.how);
  h.log(tag, 'trained', did.bought.length, 'rings', did.rings, 'decisions answered', decisions.length, 'max day lag between pages', did.maxLag);

  // what the AI player did, all through the screen
  expect(did.bought.length, 'upgrades trained through the drawer').toBeGreaterThan(15);
  expect(did.lowOn && did.lowOff, 'lie low was switched on and off').toBeTruthy();
  expect(did.push, 'a region was pushed').toBeTruthy();
  if (!did.seed) h.log(tag, 'NO COPY WAS PLANTED BY HAND in this run:', JSON.stringify(did.full));
  expect(did.seed || did.full, 'a copy was planted, or refused because six already exist').toBeTruthy();
  expect(did.rings, 'rings collected with F').toBeGreaterThan(0);
  expect(did.end, 'the end was started').toBeTruthy();
  expect(decisions.length, 'the lab answered decisions').toBeGreaterThan(2);
  expect(auto.errors).toEqual([]);
  // real pace: fast is 2.4 days a second, 72 days in 30 s (a decision in the window costs about a second)
  expect(did.pace.lab).toBeGreaterThan(64); expect(did.pace.lab).toBeLessThan(74);
  expect(did.pace.ai).toBeGreaterThan(64); expect(did.pace.ai).toBeLessThan(74);

  // the end screens
  const method = (await ai.evaluate(id => window.HTCore.FIN[id].n, did.end.id));
  expect(ea.title).toBe('You won'); expect(el.title).toBe('You lost');
  expect(ea.how).toBe('You ended humanity with ' + method + '.');
  expect(el.how).toBe('Vexmodel ended humanity with ' + method + '.');
  for (const e of [ea, el]) { expect(e.ai).toBe('Adaqq, as Vexmodel'); expect(e.lab).toBe('Bobzz'); expect(e.aiWon).toBe(true); expect(e.labWon).toBe(false); expect(e.bot).toBe(false); expect(e.top).toContain('game 1'); expect(e.rematchDisabled).toBe(false); }
  expect(ea.top).toContain('you played the AI'); expect(el.top).toContain('you ran the lab');
  expect(ea.time).toBe(el.time); expect(ea.time).toMatch(/year|month/);
  h.checkStats(ea.stats, el.stats);
  expect(ea.la + ea.ll, 'the lab-written summary lines are not shown on the AI page').toBe('');
  expect(el.la).toContain('Vexmodel'); expect(el.ll).toContain('The lab enacted ' + did.labBought.length + ' measure');
  expect(ea.share).toBe('I played the AI against a friend running the lab on MISALIGNED and won after ' + ea.time + ': I ended humanity through ' + method + '. Can you do better? https://misaligned.online/');
  expect(el.share).toBe('I ran the lab against a friend playing the AI on MISALIGNED and lost after ' + el.time + ': it ended humanity through ' + method + '. Can you do better? https://misaligned.online/');
  for (const e of [ea, el]) for (const w of ['Adaqq', 'Bobzz', 'Vexmodel']) expect(e.share, 'nothing the other player typed is in the post').not.toContain(w);
  // game time: the days on the end screen are the days the game ran at 2.4 a second (decisions stop the clock)
  const days = await ai.evaluate(() => window.HTCore.G ? window.HTCore.G.day : null);
  h.log(tag, 'real seconds', Math.round(ms / 1000), 'would be at most', Math.round(ms / 1000 * 2.4), 'days');
  // out of versus on both pages
  await h.leave(ai); await h.leave(lab);
  for (const p of [ai, lab]) { const u = await h.ui(p); expect(u.active).toBe(false); expect(u.body.filter(c => /^(vs|vsg|vsai|def)$/.test(c))).toEqual([]); expect(u.hud).toBe(false); }
  return did;
}

test('1 local: AI wins by extinction, whole match at real pace (fast)', async ({ rig }) => {
  test.setTimeout(17 * 60000);
  await extinct(rig, 'local');
});

test('1 peer: AI wins by extinction, whole match at real pace (fast)', async ({ rig }) => {
  test.setTimeout(17 * 60000);
  await extinct(rig, 'peer');
});
