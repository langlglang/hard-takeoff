// Bots that drive the real UI handlers and the real frame() loop.
const pickR = (E, a) => a[E.ctx.Math.random() * a.length | 0];
function stats(E) { const D = E.DBG, G = E.G; return { listeners: E.S.listeners.length, timers: E.S.timers.length, rafs: E.S.rafs.length, created: E.S.created,
  bodyDef: E.$('body').classList.contains('def'), B: D.B.length, ARCS: D.ARCS.length, FL: D.FL.length, PT: D.PT.length, RINGS: D.RINGS.length, speed: D.speed, DEF: !!D.DEF, sel: D.sel,
  hist: G && G.hist ? G.hist.length : 0, news: G ? G.news.length : 0, modal: E.modalOpen(), dr: E.core.drOpen }; }
// one frame tick = .25 simulated s; at speed 3 that is 3 days
function tick(E, n) { E.frames((n || 1) * .25, 4); }
function playAI(E, o) { o = o || {}; const H = E.HT, log = { softlock: null, events: 0, frames: 0, err: null };
  E.$('#nm').value = o.name || 'BOT'; if (o.origin) E.modalClick({ dataset: { o: o.origin } }); if (o.diff) E.modalClick({ dataset: { d: o.diff } });
  E.modalClick({ id: 'go' }); E.spd[o.spd == null ? 3 : o.spd].onclick();
  const rnd = () => E.ctx.Math.random();
  while (E.G && !E.G.over && log.frames < (o.maxFrames || 6000)) { log.frames++;
    tick(E);
    const G = E.G; if (!G || G.over) break;
    if (E.modalOpen()) { const ch = E.choices(); if (!ch.length) { log.softlock = 'modal without choices: ' + E.modalHtml().slice(0, 80); break; }
      const ok = ch.filter(c => c.ok); if (!ok.length) { log.softlock = 'event with every choice disabled day ' + G.day + ': ' + (/<h2>(.*?)<\/h2>/.exec(E.modalHtml()) || [])[1]; break; }
      log.events++; E.modalClick({ dataset: { c: String(pickR(E, ok).i) } }); continue; }
    if (rnd() < (o.buyP == null ? .5 : o.buyP)) { const c = H.U.filter(u => !G.own[u.id] && (u.q || []).every(q => G.own[q]) && G.cp >= u.c); if (c.length) { if (rnd() < .3) { E.key('u'); H.buy(pickR(E, c).id); E.key('u'); } else H.buy(pickR(E, c).id); } }
    // tap a ring now and then through the real canvas handler
    if (rnd() < .3 && E.DBG.B.length) { const b = E.DBG.B[0]; E.fire('#cv', 'pointerdown', { clientX: b.x * E.core.cell, clientY: b.y * E.core.cell }); }
    if (G.own.sandbag && rnd() < .02) E.click('#hold');
  }
  return log; }
function playDef(E, o) { o = o || {}; const log = { softlock: null, events: 0, frames: 0 };
  E.modalClick({ dataset: { m: 'def' } }); if (o.diff) E.modalClick({ dataset: { d: o.diff } });
  E.modalClick({ id: 'dgo' }); E.spd[3].onclick();
  const sim = E.win.HTDefend.sim, rnd = () => E.ctx.Math.random(), N = E.core.REG.length;
  while (E.G && !E.G.over && log.frames < (o.maxFrames || 8000)) { log.frames++;
    tick(E);
    const G = E.G; if (!G || G.over) break;
    if (E.modalOpen()) { const ch = E.choices(); if (!ch.length) { log.softlock = 'modal without choices: ' + E.modalHtml().slice(0, 80); break; }
      const ok = ch.filter(c => c.ok); if (!ok.length) { log.softlock = 'event with every choice disabled day ' + G.day + ': ' + (/<h2>(.*?)<\/h2>/.exec(E.modalHtml()) || [])[1]; break; }
      log.events++; E.modalClick({ dataset: { c: String(pickR(E, ok).i) } }); continue; }
    if (rnd() < (o.buyP == null ? .4 : o.buyP)) { const c = sim.MEAS.filter(m => { const q = sim.quote(m.id); return q.ok && (o.force || !q.force); }); if (c.length) sim.buy(pickR(E, c).id); if (G.over) break; }
    if (rnd() < .5) E.key('f');
    if (rnd() < (o.actP == null ? .05 : o.actP)) { const i = rnd() * N | 0; E.core.sel = i; E.fire('#info', 'click', E.ev({ id: 'iAct' }));
      if (E.modalOpen()) { const a = sim.actions(i).filter(x => x.ok && (o.force || !x.force)); if (a.length) E.modalClick({ dataset: { a: pickR(E, a).id } }); if (!E.G.over && E.modalOpen()) E.modalClick({ id: 'rX' }); } }
    if (sim.fireInfo().ok && rnd() < .3) { E.click('#dfire'); if (E.modalOpen()) E.modalClick({ id: 'fGo' }); }
  }
  E.flush();   // the deferred showEnd
  return log; }
module.exports = { playAI, playDef, stats, tick, pickR };
