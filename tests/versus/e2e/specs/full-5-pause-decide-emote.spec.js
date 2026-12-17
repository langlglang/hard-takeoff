'use strict';
/* Cases 5, 6, 7: pauses, decisions, emotes. Real waits where the game has a timer (45 s pause, 30 s decision). */
const h = require('./full-helpers');
const { test, expect } = h;

const frozen = async (lab, ms) => { const d0 = await h.dayOf(lab); await h.sleep(ms || 2500); return (await h.dayOf(lab)) === d0; };
const running = async (lab, ms) => { const d0 = await h.dayOf(lab); return h.poll(async () => (await h.dayOf(lab)) > d0, ms || 4000, 'the clock to run').then(() => true, () => false); };
const count = async p => { const o = await h.overlay(p); return o ? +o.count : null; };

async function pauses(rig, transport) {
  const tag = 'pause-' + transport;
  const m = await h.match(rig, { transport, aRole: 'ai', names: ['Aipause', 'Labpause'], model: 'Halt', origin: 'sv', pace: 'slow' });
  const { ai, lab } = m;
  expect((await h.hudOf(ai)).pauses).toBe('2'); expect((await h.hudOf(lab)).pauses).toBe('2');
  expect(await running(lab)).toBe(true);

  // --- the AI player pauses
  await h.pause(ai);
  const oa = await h.waitOverlay(ai, /^Paused$/, 5000), ol = await h.waitOverlay(lab, /^Paused$/, 5000);
  h.log(tag, 'AI paused. AI sees:', JSON.stringify(oa), '| lab sees:', JSON.stringify(ol));
  expect(oa.text).toBe('You paused the game.'); expect(oa.buttons).toEqual(['Resume now']);
  expect(ol.text).toBe('Aipause paused the game.'); expect(ol.buttons, 'the other player has no way to end my pause').toEqual([]);
  expect(oa.sub).toContain('Pauses left: you 1, Labpause 2'); expect(ol.sub).toContain('Pauses left: you 2, Aipause 1');
  expect(+oa.count).toBeGreaterThan(41); expect(+oa.count).toBeLessThanOrEqual(45); expect(Math.abs(+oa.count - +ol.count)).toBeLessThanOrEqual(1);
  expect(await frozen(lab), 'no game day passes while paused').toBe(true);
  expect((await h.hudOf(lab)).pauseDisabled).toBe(true); expect((await h.hudOf(ai)).pauseDisabled).toBe(true);
  // the lab player tries to end it: keys, and the small overlay's own Pause button
  await h.front(lab); await lab.keyboard.press('Enter'); await lab.keyboard.press('Escape'); await lab.keyboard.press('Space');
  await lab.locator('#vsPause').click({ force: true, timeout: 2000 }).catch(() => {});
  await h.sleep(600);
  expect((await h.overlay(lab)).title).toBe('Paused'); expect((await h.overlay(ai)).title).toBe('Paused');
  // while paused the lab cannot fund anything and the AI cannot act
  const meas0 = (await h.labG(lab)).meas.length;
  await lab.locator('#upBtn').click({ force: true, timeout: 1500 }).catch(() => {});
  await lab.locator('#buyB').click({ force: true, timeout: 800 }).catch(() => {});
  expect((await h.labG(lab)).meas.length).toBe(meas0);
  // the pauser ends it early
  await h.front(ai); await ai.locator('#vsOvB [data-a="resume"]').click();
  await h.waitNoOverlay(ai, 5000); await h.waitNoOverlay(lab, 5000);
  expect(await running(lab)).toBe(true);
  expect((await h.hudOf(ai)).pauses).toBe('1'); expect((await h.hudOf(lab)).pauses).toBe('2');
  if (await lab.locator('#dr').isVisible()) await h.closeDr(lab);

  // --- the lab player pauses; the AI player cannot end it; the lab ends it early
  await h.pause(lab);
  const ol2 = await h.waitOverlay(lab, /^Paused$/, 5000), oa2 = await h.waitOverlay(ai, /^Paused$/, 5000);
  expect(ol2.text).toBe('You paused the game.'); expect(ol2.buttons).toEqual(['Resume now']);
  expect(oa2.text).toBe('Labpause paused the game.'); expect(oa2.buttons).toEqual([]);
  expect(oa2.sub).toContain('Pauses left: you 1, Labpause 1');
  await h.front(ai); await ai.keyboard.press('Enter'); await ai.keyboard.press('Escape'); await ai.locator('#vsPause').click({ force: true, timeout: 2000 }).catch(() => {});
  await ai.locator('#vLow').click({ force: true, timeout: 1500 }).catch(() => {});
  await h.sleep(600);
  expect((await h.overlay(ai)).title).toBe('Paused'); expect((await h.labG(lab)).low, 'no AI action goes through while paused').toBe(0);
  expect(await frozen(lab, 1500)).toBe(true);
  await h.front(lab); await lab.locator('#vsOvB [data-a="resume"]').click();
  await h.waitNoOverlay(ai, 5000); await h.waitNoOverlay(lab, 5000);
  expect((await h.hudOf(ai)).pauses).toBe('1'); expect((await h.hudOf(lab)).pauses).toBe('1');

  // --- the AI player's second pause is left alone: it ends by itself after 45 s
  await h.sleep(500);
  await h.pause(ai); const t0 = Date.now();
  await h.waitOverlay(ai, /^Paused$/, 5000); await h.waitOverlay(lab, /^Paused$/, 5000);
  const seen = [];
  for (;;) { const ca = await count(ai), cl = await count(lab); if (ca == null && cl == null) break; seen.push([Math.round((Date.now() - t0) / 1000), ca, cl]); if (Date.now() - t0 > 60000) break; await h.sleep(5000); }
  await h.waitNoOverlay(ai, 5000); await h.waitNoOverlay(lab, 5000);
  const tEnd = await (async () => { return Date.now() - t0; })();
  h.log(tag, 'second AI pause left alone; [seconds in, AI count, lab count]:', JSON.stringify(seen), 'gone by', Math.round(tEnd / 1000), 's');
  expect(seen.length).toBeGreaterThanOrEqual(8);     // still up at 35-40 s
  for (const s of seen) if (s[1] != null) { expect(Math.abs((45 - s[0]) - s[1]), 'AI count at ' + s[0] + ' s').toBeLessThanOrEqual(2); if (s[2] != null) expect(Math.abs(s[1] - s[2])).toBeLessThanOrEqual(1); }
  expect(tEnd).toBeGreaterThan(43000); expect(tEnd).toBeLessThan(52000);
  expect(await running(lab)).toBe(true);
  expect((await h.hudOf(ai)).pauses).toBe('0'); expect((await h.hudOf(ai)).pauseDisabled).toBe(true);

  // --- a third pause: the button is off, and pressing it anyway does nothing
  await ai.locator('#vsPause').click({ force: true, timeout: 2000 }).catch(() => {});
  await h.sleep(800);
  expect(await h.overlay(ai)).toBeNull(); expect(await h.overlay(lab)).toBeNull();
  expect(await ai.locator('#vsPause').getAttribute('aria-label')).toBe('Pause the game. 0 pauses left');
  // lab: second pause, ended early, then its third is refused too
  await h.pause(lab); await h.waitOverlay(ai, /^Paused$/, 5000);
  expect((await h.overlay(ai)).sub).toContain('Pauses left: you 0, Labpause 0');
  await h.front(lab); await lab.locator('#vsOvB [data-a="resume"]').click(); await h.waitNoOverlay(ai, 5000);
  expect((await h.hudOf(lab)).pauses).toBe('0'); expect((await h.hudOf(lab)).pauseDisabled).toBe(true);
  await lab.locator('#vsPause').click({ force: true, timeout: 2000 }).catch(() => {}); await h.sleep(600);
  expect(await h.overlay(lab)).toBeNull(); expect(await running(lab)).toBe(true);
}

async function decisions(rig, transport) {
  const tag = 'decide-' + transport;
  const m = await h.match(rig, { transport, aRole: 'lab', names: ['Labdec', 'Aidec'], model: 'Ponder', origin: 'sv', pace: 'slow' });
  const { ai, lab } = m;
  const sheet = () => lab.evaluate(() => { const q = s => document.querySelector(s); if (q('#mod').hidden || !q('#vsDecT')) return null;
    return { title: q('#modc h2').textContent, body: q('#modc .lead').textContent, timer: q('#vsDecT').textContent, choices: [...document.querySelectorAll('#modc .ch [data-c]')].map(b => ({ label: b.querySelector('b').textContent, desc: b.querySelector('span').textContent, fx: (b.querySelector('.efx') || {}).textContent || '', disabled: b.disabled })) }; });
  const toDecision = async () => { const r = await h.ff(lab, 200, { ai }); expect(r.pending, 'a decision came up within 200 days').toBe(true); await h.poll(() => h.decisionOpen(lab), 5000, 'the decision sheet'); return h.waitOverlay(ai, /The lab is deciding/, 5000); };

  // --- (a) answered by the lab; what the AI player sees meanwhile
  let ov = await toDecision(); let sh = await sheet();
  h.log(tag, 'decision 1 on the lab page:', sh.title, '|', sh.timer, '| choices:', sh.choices.map(c => c.label + (c.disabled ? ' (off)' : '')).join(' / '));
  h.log(tag, 'the AI page shows:', JSON.stringify(ov));
  expect(ov.title).toBe('The lab is deciding'); expect(ov.text).toBe(sh.title); expect(ov.buttons).toEqual([]);
  expect(+ov.count).toBeGreaterThan(25); expect(+ov.count).toBeLessThanOrEqual(30);
  expect(sh.timer).toMatch(/^Time to decide: \d+ s\. After that a choice is made for you\.$/);
  const aiAll = await ai.locator('#vsOv').innerText(), aiPage = await ai.evaluate(() => document.body.innerText);
  for (const c of sh.choices) { expect(aiAll, 'a choice is not shown to the AI player').not.toContain(c.label); expect(aiPage).not.toContain(c.label); if (c.desc.length > 12) expect(aiPage).not.toContain(c.desc); }
  expect(aiPage, 'the body of the question is not shown to the AI player').not.toContain(sh.body);
  expect(aiAll.replace(/\s+/g, ' ')).toBe(('Versus · the clock is stopped ' + sh.title + ' ' + ov.count + ' ' + sh.title + ' You cannot act until Labdec has chosen. If the count ends first, a choice is made for them.').replace(sh.title + ' ' + ov.count, 'The lab is deciding ' + ov.count));
  expect(await frozen(lab, 1500)).toBe(true);
  // neither player can pause now
  expect((await h.hudOf(ai)).pauseDisabled).toBe(true); expect((await h.hudOf(lab)).pauseDisabled).toBe(true);
  const g0 = await h.labG(lab);
  const a = await h.labAnswer(lab, 1);
  h.log(tag, 'the lab chose:', a.label);
  await h.waitNoOverlay(ai, 5000); expect(await running(lab)).toBe(true);
  await h.poll(async () => (await h.aiG(ai)).news.join(' | ').indexOf('The lab decided: ' + sh.title) >= 0, 5000, 'the AI page to hear that the lab decided');
  const aiNews = (await h.aiG(ai)).news.join(' | '); expect(aiNews, 'the AI is told the title, not which choice').not.toContain(a.label);
  const g1 = await h.labG(lab); expect(g1.pend).toBe('');
  expect([g1.M !== g0.M, g1.S !== g0.S, g1.cp !== g0.cp, g1.race !== g0.race, g1.O !== g0.O, g1.Al !== g0.Al, g1.wA !== g0.wA, g1.wC !== g0.wC].some(Boolean), 'the choice changed something').toBe(true);

  // --- (b) nobody answers: after 30 s one of the allowed choices is taken
  ov = await toDecision(); const t0 = Date.now(); sh = await sheet();
  const seen = [];
  for (;;) { const o = await h.overlay(ai), s2 = await sheet(); if (!o && !s2) break; seen.push([Math.round((Date.now() - t0) / 1000), o ? +o.count : null, s2 ? +(/(\d+) s/.exec(s2.timer) || [])[1] : null]); if (Date.now() - t0 > 45000) break; await h.sleep(4000); }
  const took = Date.now() - t0;
  const toast = await lab.evaluate(() => (document.querySelector('#toast') || {}).textContent || '');
  h.log(tag, 'decision 2 "' + sh.title + '" left alone; [seconds in, AI count, lab count]:', JSON.stringify(seen), '| gone after', Math.round(took / 1000), 's | lab toast:', toast);
  expect(took).toBeGreaterThan(27000); expect(took).toBeLessThan(36000);
  for (const s of seen) { if (s[1] != null) expect(Math.abs((30 - s[0]) - s[1])).toBeLessThanOrEqual(3); if (s[1] != null && s[2] != null) expect(Math.abs(s[1] - s[2])).toBeLessThanOrEqual(1); }
  expect(toast).toMatch(/^Time ran out\. Chosen for you: /);
  const chosen = toast.replace(/^Time ran out\. Chosen for you: /, '');
  expect(sh.choices.filter(c => !c.disabled).map(c => c.label), 'the choice made for the lab is one it could have made').toContain(chosen);
  expect((await h.labG(lab)).pend).toBe(''); expect(await h.decisionOpen(lab)).toBe(false);
  await h.waitNoOverlay(ai, 5000); expect(await running(lab)).toBe(true);
  await h.poll(async () => (await h.aiG(ai)).news.join(' | ').indexOf('The lab decided: ' + sh.title) >= 0, 5000, 'the AI page to hear of the timed-out decision');

  // --- (c) a decision that comes up while a pause is running (forced from the test side: the rules are stepped under the pause until a question is open)
  await h.pause(ai); await h.waitOverlay(lab, /^Paused$/, 5000); await h.waitOverlay(ai, /^Paused$/, 5000);
  const forced = await lab.evaluate(() => { const real = Object.getPrototypeOf(window.HTDefend.sim), G = window.HTCore.G; let n = 0; while (!real.pending() && !G.over && n < 400) { real.step(); n++; } const e = real.pending(); return { n, title: e ? e.title : '' }; });
  expect(forced.title).not.toBe('');
  await h.sleep(1500);
  expect((await h.overlay(lab)).title, 'the pause stays up on the lab page').toBe('Paused'); expect((await h.overlay(ai)).title).toBe('Paused');
  expect(await h.decisionOpen(lab), 'no question is put under the pause').toBe(false);
  const cPause = await count(ai);
  await h.front(ai); await ai.locator('#vsOvB [data-a="resume"]').click();
  await h.poll(() => h.decisionOpen(lab), 5000, 'the question to open once the pause ends');
  const ov3 = await h.waitOverlay(ai, /The lab is deciding/, 5000), sh3 = await sheet();
  h.log(tag, 'decision under a pause: "' + forced.title + '" waited (pause count was ' + cPause + '), then the lab got', sh3.timer, '| AI sees', JSON.stringify(ov3));
  expect(sh3.title).toBe(forced.title); expect(ov3.text).toBe(forced.title);
  expect(+ov3.count, 'the lab gets its full 30 s after the pause').toBeGreaterThan(26);
  expect(await h.overlay(lab), 'the lab page shows the question, not an overlay').toBeNull();
  await h.labAnswer(lab, 0); await h.waitNoOverlay(ai, 5000); expect(await running(lab)).toBe(true);
}

async function emotes(rig, transport) {
  const tag = 'emote-' + transport;
  const m = await h.match(rig, { transport, aRole: 'ai', names: ['Aisay', 'Labsay'], model: 'Chatty', origin: 'sv', pace: 'slow' });
  const { ai, lab } = m;
  const lines = await ai.evaluate(() => window.VSMatch.EMOTES);
  const menuOf = p => p.evaluate(() => [...document.querySelectorAll('#vsMenu button')].map(b => b.textContent));
  await h.front(ai); await ai.locator('#vsSay').click(); expect(await menuOf(ai)).toEqual(lines.ai); await ai.keyboard.press('Escape');
  await h.front(lab); await lab.locator('#vsSay').click(); expect(await menuOf(lab)).toEqual(lines.lab); await lab.keyboard.press('Escape');
  const res = {};
  // --- play: both ways
  await h.emote(ai, 0);
  expect(await h.bubble(ai)).toBe('You: ' + lines.ai[0]);
  await h.poll(async () => (await h.bubble(lab)) === 'Aisay: ' + lines.ai[0], 4000, 'the AI line on the lab page');
  await h.emote(lab, 3);
  expect(await h.bubble(lab)).toBe('You: ' + lines.lab[3]);
  await h.poll(async () => (await h.bubble(ai)) === 'Labsay: ' + lines.lab[3], 4000, 'the lab line on the AI page');
  // --- the rate limit: a second line inside 3 s is refused and does not arrive
  await h.sleep(3200);
  await h.emote(ai, 1); await h.poll(async () => (await h.bubble(lab)) === 'Aisay: ' + lines.ai[1], 4000, 'line 1');
  await h.emote(ai, 2);
  expect(await h.bubble(ai)).toBe('Wait a moment before the next one.');
  await h.sleep(1200); expect(await h.bubble(lab), 'the refused line never arrives').toBe('Aisay: ' + lines.ai[1]);
  await h.sleep(2200);
  await h.emote(ai, 2); await h.poll(async () => (await h.bubble(lab)) === 'Aisay: ' + lines.ai[2], 4000, 'line 2 after the wait');
  // all eight lines of each side arrive as the fixed text
  for (let i = 3; i < 8; i++) { await h.sleep(3100); await h.emote(ai, i); await h.poll(async () => (await h.bubble(lab)) === 'Aisay: ' + lines.ai[i], 4000, 'AI line ' + i); await h.emote(lab, i); await h.poll(async () => (await h.bubble(ai)) === 'Labsay: ' + lines.lab[i], 4000, 'lab line ' + i); }
  res.play = 'both ways, all lines';

  /* can this player say something right now? Tries the real buttons with a short wait. */
  const trySay = async (from, to, i, who) => {
    await h.sleep(3200);
    const say = from.locator('#vsSay'); const dis = await say.isDisabled();
    const reach = await from.evaluate(() => { const b = document.querySelector('#vsSay'), r = b.getBoundingClientRect(), e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && (e === b || b.contains(e)); });
    if (dis) return 'Say is switched off';
    if (!reach) return 'Say is covered (cannot be clicked)';
    try { await h.front(from); await say.click({ timeout: 2000 }); await from.locator('#vsMenu [data-e="' + i + '"]').click({ timeout: 2000 }); }
    catch (e) { return 'the list of lines could not be used: ' + String(e.message).split('\n')[0].slice(0, 80); }
    const want = who + ': ' + lines[from === ai ? 'ai' : 'lab'][i];
    const ok = await h.poll(async () => (await h.bubble(to)) === want, 3000, 'line').then(() => true, () => false);
    return ok ? 'sent and shown' : 'clicked, but nothing arrived (own bubble: ' + (await h.bubble(from)) + ')';
  };
  // --- paused (by the AI player)
  await h.pause(ai); await h.waitOverlay(lab, /^Paused$/, 5000);
  res.pausedByMe = await trySay(ai, lab, 4, 'Aisay'); res.pausedByThem = await trySay(lab, ai, 4, 'Labsay');
  await h.front(ai); await ai.locator('#vsOvB [data-a="resume"]').click(); await h.waitNoOverlay(lab, 5000);
  // --- the lab is deciding
  const r = await h.ff(lab, 200, { ai }); expect(r.pending).toBe(true); await h.poll(() => h.decisionOpen(lab), 5000, 'decision'); await h.waitOverlay(ai, /deciding/, 5000);
  res.decidingAi = await trySay(ai, lab, 5, 'Aisay'); res.decidingLab = await trySay(lab, ai, 5, 'Labsay');
  if (await h.decisionOpen(lab)) await h.labAnswer(lab, 0);
  await h.waitNoOverlay(ai, 8000);
  h.log(tag, JSON.stringify(res));
  h.note(tag, res);
  return res;
}

test('5 local: pauses (two each, a third refused, only the pauser ends one, 45 s runs out)', async ({ rig }) => { test.setTimeout(5 * 60000); await pauses(rig, 'local'); });
test('6 local: decisions (answered, timed out at 30 s, under a pause, what the AI sees)', async ({ rig }) => { test.setTimeout(5 * 60000); await decisions(rig, 'local'); });
test('7 local: emotes (both ways, rate limit, in each phase)', async ({ rig }) => { test.setTimeout(5 * 60000); const r = await emotes(rig, 'local'); expect(r.play).toBeTruthy(); });
test('5 peer: pauses', async ({ rig }) => { test.setTimeout(5 * 60000); await pauses(rig, 'peer'); });
test('6 peer: decisions', async ({ rig }) => { test.setTimeout(5 * 60000); await decisions(rig, 'peer'); });
test('7 peer: emotes', async ({ rig }) => { test.setTimeout(5 * 60000); await emotes(rig, 'peer'); });
