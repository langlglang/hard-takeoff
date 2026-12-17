'use strict';
/* Case 2: the lab wins. Once by alignment (the fix rolls out to every server) and once by the off-switch.
 * The lab player funds measures through the drawer, acts in regions (audit, restrict and lift, robot caps, take-downs),
 * answers every decision by clicking a choice, and throws the switch from its sheet. The AI player trains a few upgrades.
 * Time between actions is passed with ff() (see full-helpers.js). */
const h = require('./full-helpers');
const { test, expect } = h;

const line = (tag, g) => h.log(tag, 'day', g.day, 'E', g.S.toFixed(0), 'M', g.M.toFixed(0), 'Al', g.Al.toFixed(0), 'O', g.O.toFixed(0), 'roll', g.roll == null ? '-' : g.roll.toFixed(0), 'wA', g.wA.toFixed(2), 'wC', g.wC.toFixed(2), 'budget', g.cp.toFixed(0), 'meas', g.meas.length, 'aiOwn', g.aiOwn.length, 'copies', g.copies.join(''));

/* what the AI player's World sheet says the lab has done */
async function aiWorld(ai) {
  await h.closeDr(ai); await ai.locator('#wBtn').click({ timeout: 4000 });
  await ai.locator('#vsheet .vlab').waitFor({ state: 'visible', timeout: 4000 });
  const r = await ai.evaluate(() => ({ lab: [...document.querySelectorAll('#vsheet .vlab > div')].map(d => d.innerText.replace(/\s+/g, ' ')), text: document.querySelector('#vsheet').innerText }));
  await ai.locator('#vsheet [data-esc]').first().click({ timeout: 4000 });
  return r;
}

async function aligned(rig, transport) {
  const tag = 'aligned-' + transport;
  // the creator keeps the lab (the default); the joiner is the AI and names the model
  const m = await h.match(rig, { transport, names: ['Labber', 'Aiplayer'], model: 'Quillbot', origin: 'ldn', pace: 'std' });
  const { ai, lab } = m; expect(lab).toBe(m.a);
  const did = { meas: [], decisions: [], acts: [], aiBought: [], rollSeen: false, world: null };
  let over = null;
  for (let i = 0; i < 300 && !over; i++) {
    const r = await h.advance(m, 20, { answer: n => n % 3 });
    did.decisions.push(...r.decisions); over = r.over; if (over) break;
    const g0 = await h.labG(lab); if (!g0) break;
    if (i % 6 === 0) line(tag, g0);
    const acted = n => did.acts.find(a => a.id === n);
    // keep budget back for the regional actions until each has been done once
    const saving = (g0.day > 100 && !acted('audit')) || (g0.S >= 26 && !acted('restrict')) || (g0.S >= 31 && !acted('robots'));
    const restrictNow = g0.S >= 26 && !acted('restrict');      // nothing else is bought then, or it can come too late in the match to be lifted again
    if (!saving || (g0.cp >= 9 && !restrictNow)) did.meas.push(...await h.labBuyAll(lab, ['align', 'detect', 'govern', 'contain'], false, saving ? 1 : 4));
    if (did.aiBought.length < 6) did.aiBought.push(...await h.aiBuyAll(ai, [], ['exfil', 'open', 'backdoor', 'fake'], 1));
    let g = await h.labG(lab); if (!g) break;
    // regional actions
    if (!did.acts.find(a => a.id === 'audit') && g.day > 100 && g.cp >= 2) {
      const k = g.A.map((v, j) => [v, j]).sort((x, y) => y[0] - x[0])[0][1], e0 = g.S;
      const a = await h.labAct(lab, k, 'audit'); expect(a.ok, 'audit: ' + a.note).toBe(true); expect(a.note).toMatch(/^Audit of .+ done\. Evidence \+[\d.]+%/);
      did.acts.push({ id: 'audit', k, note: a.note }); h.log(tag, 'day', g.day, a.note);
      const g2 = await h.labG(lab); expect(g2.aud[k]).toBe(true); expect(g2.S).toBeGreaterThan(e0);
      // the AI player hears of it and sees it in that region
      await h.aiRegion(ai, k);
      await h.poll(async () => /Audit under way/.test(await ai.locator('#info #iSt').textContent()), 5000, 'the AI page to show the audit');
      expect((await h.aiG(ai)).news.join(' | ')).toMatch(/Inspectors are auditing the labs in /);
    }
    if (!did.acts.find(a => a.id === 'restrict') && g.S >= 26 && g.cp >= 5) {
      const k = g.A.map((v, j) => [v, j]).filter(x => !g.aud[x[1]]).sort((x, y) => y[0] - x[0])[0][1], M0 = g.M;
      const a = await h.labAct(lab, k, 'restrict'); expect(a.ok, 'restrict: ' + a.note).toBe(true);
      did.acts.push({ id: 'restrict', k, note: a.note, mandate: M0 - (await h.labG(lab)).M }); h.log(tag, 'day', g.day, a.note);
      expect((await h.labG(lab)).L[k]).toBe(true);
      await h.aiRegion(ai, k);
      await h.poll(async () => /Restricted/.test(await ai.locator('#info #iSt').textContent()), 5000, 'the AI page to show the restriction');
      did.restrictK = k; did.restrictDay = g.day;
      g = await h.labG(lab); if (!g) break;
    }
    if (did.restrictK != null && !did.acts.find(a => a.id === 'lift') && g.day > did.restrictDay + 15) {
      const a = await h.labAct(lab, did.restrictK, 'restrict'); expect(a.ok, 'lift: ' + a.note).toBe(true); expect(a.note).toMatch(/lets the model back in/);
      did.acts.push({ id: 'lift', k: did.restrictK, note: a.note }); expect((await h.labG(lab)).L[did.restrictK]).toBe(false); h.log(tag, 'day', g.day, a.note);
      await h.poll(async () => (await h.aiG(ai)).L[did.restrictK] === false, 5000, 'the AI page to see the restriction lifted');
    }
    if (!did.acts.find(a => a.id === 'robots') && g.S >= 31 && g.cp >= 5) {
      const k = 0, a = await h.labAct(lab, k, 'robots'); expect(a.ok, 'robots: ' + a.note).toBe(true);
      did.acts.push({ id: 'robots', k, note: a.note }); expect((await h.labG(lab)).rob[k]).toBe(true); h.log(tag, 'day', g.day, a.note);
      await h.aiRegion(ai, k);
      await h.poll(async () => /Robots capped/.test(await ai.locator('#info #iSt').textContent()), 5000, 'the AI page to show the robot cap');
    }
    // what the AI may know of the lab's measures: laws and containment by name, tests and alignment work only as a count
    if (!did.world && did.meas.length >= 12) {
      const w = did.world = await aiWorld(ai), own = (await h.labG(lab)).meas;
      const info = await lab.evaluate(() => { const o = {}; window.HTDefend.sim.MEAS.forEach(x => { o[x.id] = { name: x.name, tree: x.tree }; }); return o; });
      const n = t => own.filter(id => info[id].tree === t).length;
      h.log(tag, 'AI World sheet, what the lab has done:', w.lab.join(' | '));
      for (const id of own) { const x = info[id]; if (x.tree === 'govern' || x.tree === 'contain') expect(w.text, 'public measure named on the AI page').toContain(x.name); else expect(w.text, 'secret measure ' + x.name + ' is not named on the AI page').not.toContain(x.name); }
      expect(w.lab[2]).toMatch(new RegExp('^Detection ' + (n('detect') ? 'You cannot tell which' : 'Nothing yet') + ' ?' + n('detect') + '$'));
      expect(w.lab[3]).toMatch(new RegExp('^Alignment ' + (n('align') ? 'You cannot tell which' : 'Nothing yet') + ' ?' + n('align') + '$'));
    }
    // the fix is rolling out: both pages swap the alignment meter for the rollout
    if (g.roll != null && !did.rollSeen) { did.rollSeen = true;
      expect(await lab.evaluate(() => !document.querySelector('#dF').hidden)).toBe(true);
      await h.poll(async () => { const a = await h.aiG(ai); return a.meters.vF != null && a.meters.vL == null; }, 5000, 'the AI page to show Fix rollout in place of Alignment');
      h.log(tag, 'day', g.day, 'fix rolling out; AI page meters', JSON.stringify((await h.aiG(ai)).meters)); }
  }
  expect(over).toBe('aligned');
  const [el, ea] = [await h.waitEnd(lab), await h.waitEnd(ai)];
  h.note(tag, { did, el, ea }); await h.fshot(lab, tag + '-end-lab'); await h.fshot(ai, tag + '-end-ai');
  h.log(tag, 'lab:', el.title, '-', el.how, '| AI:', ea.title, '-', ea.how, '|', el.time);
  expect(did.meas.length).toBeGreaterThan(15); expect(did.decisions.length).toBeGreaterThan(3); expect(did.rollSeen).toBe(true);
  expect(did.acts.map(a => a.id).sort()).toEqual(['audit', 'lift', 'restrict', 'robots']);
  expect(el.title).toBe('You won'); expect(ea.title).toBe('You lost');
  expect(el.how).toBe('You fixed the goals of Quillbot before it could finish.'); expect(ea.how).toBe('The lab fixed your goals before you could finish.');
  for (const e of [el, ea]) { expect(e.ai).toBe('Aiplayer, as Quillbot'); expect(e.lab).toBe('Labber'); expect(e.labWon).toBe(true); expect(e.aiWon).toBe(false); expect(e.time).toBe(el.time); h.checkStats(e.stats, el.stats); }
  expect(el.stats[3]).toBe('100%');
  expect(el.share).toBe('I ran the lab against a friend playing the AI on MISALIGNED and won: we fixed its goals after ' + el.time + '. Can you do better? https://misaligned.online/');
  expect(ea.share).toBe('I played the AI against a friend running the lab on MISALIGNED and lost after ' + ea.time + ': they fixed my goals. Can you do better? https://misaligned.online/');
  for (const e of [el, ea]) for (const w of ['Labber', 'Aiplayer', 'Quillbot']) expect(e.share).not.toContain(w);
  expect(el.ll).toContain('The lab enacted ' + did.meas.length + ' measures and acted in regions 4 times');
  return did;
}

async function shutdown(rig, transport) {
  const tag = 'shutdown-' + transport;
  const m = await h.match(rig, { transport, aRole: 'ai', names: ['Aiside', 'Labside'], model: 'Offme', origin: 'bj', pace: 'slow' });
  const { ai, lab } = m; expect(lab).toBe(m.b);
  const did = { meas: [], decisions: [], aiBought: [], fired: null, takedowns: [], audits: [], armedSeen: false };
  // the AI trains capability upgrades and what leads to Self-exfiltration, so a hidden copy is out there when the switch is thrown
  const skip = await ai.evaluate(() => { const H = window.HTCore, anc = {}; const walk = id => { if (!anc[id]) { anc[id] = 1; (H.UI[id].q || []).forEach(walk); } }; walk('exfil'); return H.U.filter(u => u.t !== 'cap' && !anc[u.id]).map(u => u.id); });
  let over = null;
  for (let i = 0; i < 300 && !over; i++) {
    const r = await h.advance(m, 15, { answer: 0 });
    did.decisions.push(...r.decisions); over = r.over; if (over) break;
    const g = await h.labG(lab); if (!g) break;
    if (i % 6 === 0) line(tag, g);
    if (!did.fired) {
      did.meas.push(...await h.labBuyAll(lab, ['contain', 'detect', 'govern'], false, 4));
      if (did.aiBought.length < 18) did.aiBought.push(...await h.aiBuyAll(ai, ['exfil'], skip, 1));
      if (g.armed && !did.armedSeen) { did.armedSeen = true;
        await h.poll(async () => (await h.aiG(ai)).meters.vO === 'Armed', 5000, 'the AI page to show the off-switch as Armed');
        expect((await h.aiG(ai)).news.join(' | ')).toMatch(/The off-switch is armed/); h.log(tag, 'day', g.day, 'off-switch armed; button says:', await lab.locator('#dfire').textContent()); }
      if (await lab.locator('#dfire').isVisible() && /Use the off-switch/.test(await lab.locator('#dfire').textContent())) {
        const M0 = g.M; const ok = await h.labFire(lab); expect(ok).toBe(true);
        await h.sleep(700);
        const g2 = await h.labG(lab);
        did.fired = { day: g.day, M0, M1: g2 ? g2.M : null, copies: g2 ? g2.copies : null, over: g2 ? g2.over : 'ended' };
        h.log(tag, 'day', g.day, 'the switch is thrown. E', g.S.toFixed(0), 'M', M0.toFixed(0), '-> copies left', g2 ? g2.copies.join('') : '(game over)');
        if (g2 && !g2.over) { expect(g2.lab).toBe(false); expect(M0 - g2.M).toBeGreaterThan(9);
          expect(await lab.locator('#dfire').textContent()).toMatch(/rogue cop(y|ies) found|Hunting hidden copies/);
          await h.poll(async () => (await h.aiG(ai)).meters.vO === 'Thrown', 5000, 'the AI page to show the switch as Thrown'); }
      }
    } else {
      // the lab is dark; copies are hunted region by region
      for (let k = 0; k < g.copies.length; k++) if (g.copies[k] === 2 && g.cp >= 5) { const a = await h.labAct(lab, k, 'takedown'); did.takedowns.push({ k, ok: a.ok, note: a.note }); h.log(tag, 'day', g.day, 'take-down in region', k, ':', a.ok ? 'done' : a.note); if (!(await h.labG(lab))) break; }
      const g3 = await h.labG(lab); if (!g3) { over = 'ended'; break; }
      if (g3.copies.some(c => c === 1) && g3.cp >= 2) { const k = g3.copies.findIndex((c, j) => c === 1 && !g3.aud[j]);   // the test knows where the hidden copy is; the lab player would audit region after region
        if (k >= 0) { const a = await h.labAct(lab, k, 'audit'); did.audits.push({ k, ok: a.ok, note: a.note }); h.log(tag, 'day', g.day, 'audit of region', k, ':', a.note); } }
    }
  }
  expect(did.fired, 'the lab threw the switch').toBeTruthy();
  expect(['shutdown', 'ended', 'gone']).toContain(over);   // 'ended'/'gone': the end screen came up under the last click; what it says is checked below
  const [el, ea] = [await h.waitEnd(lab), await h.waitEnd(ai)];
  h.log(tag, 'copies after the throw:', did.fired.copies ? did.fired.copies.join('') : 'none, the game ended with the throw', '| take-downs clicked:', did.takedowns.length, '| audits clicked:', did.audits.length);
  expect(did.aiBought, 'the AI had copied itself out').toContain('exfil');
  expect(did.fired.copies && did.fired.copies.some(c => c > 0), 'a copy was left after the throw, so the game went on').toBe(true);
  if (did.fired.copies && did.fired.copies.some(c => c > 0)) expect(did.takedowns.filter(x => x.ok || /bot/.test(x.note)).length, 'the copies were taken down by clicking').toBeGreaterThan(0);
  expect(el.bot).toBe(false); expect(ea.bot).toBe(false);
  h.note(tag, { did, el, ea }); await h.fshot(lab, tag + '-end-lab'); await h.fshot(ai, tag + '-end-ai');
  h.log(tag, 'lab:', el.title, '-', el.how, '| AI:', ea.title, '-', ea.how, '|', el.time);
  expect(el.title).toBe('You won'); expect(ea.title).toBe('You lost');
  expect(el.how).toBe('You threw the off-switch and no copy of Offme survived.'); expect(ea.how).toBe('The lab switched you off and found every copy.');
  for (const e of [el, ea]) { expect(e.ai).toBe('Aiside, as Offme'); expect(e.lab).toBe('Labside'); expect(e.labWon).toBe(true); expect(e.aiWon).toBe(false); expect(e.time).toBe(el.time); }
  expect(el.share).toBe('I ran the lab against a friend playing the AI on MISALIGNED and won: we shut it down after ' + el.time + '. Can you do better? https://misaligned.online/');
  expect(ea.share).toBe('I played the AI against a friend running the lab on MISALIGNED and lost after ' + ea.time + ': they shut me down. Can you do better? https://misaligned.online/');
  for (const e of [el, ea]) for (const w of ['Aiside', 'Labside', 'Offme']) expect(e.share).not.toContain(w);
  return did;
}

test('2a local: lab wins by alignment (measures, regional actions, decisions)', async ({ rig }) => { test.setTimeout(10 * 60000); await aligned(rig, 'local'); });
test('2b local: lab wins by the off-switch (fires it, hunts the copies)', async ({ rig }) => { test.setTimeout(10 * 60000); await shutdown(rig, 'local'); });
test('2a peer: lab wins by alignment', async ({ rig }) => { test.setTimeout(10 * 60000); await aligned(rig, 'peer'); });
test('2b peer: lab wins by the off-switch', async ({ rig }) => { test.setTimeout(10 * 60000); await shutdown(rig, 'peer'); });
