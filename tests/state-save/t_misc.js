const makeEnv = require('./env'), { tick } = require('./play');
{ const E = makeEnv({ seed: 1 }); E.$('#nm').value = 'P'; E.modalClick({ id: 'go' }); tick(E, 4);
  E.spd[3].onclick(); E.spd[0].onclick(); E.key(' '); console.log('speed 3 -> pause button -> Space resumes at', E.DBG.speed, '(3 expected)');
  E.spd[3].onclick(); E.key(' '); E.key(' '); console.log('speed 3 -> Space -> Space resumes at', E.DBG.speed);
  // stale ticker after Play again
  E.core.news('Blue headline', 'b'); E.core.news('Real headline', 'r', 'https://example.org/x'); console.log('before end: tk color', JSON.stringify(E.$('#tk').style.color), 'tks hidden', E.$('#tks').hidden, 'href', E.$('#tks').href);
  E.DBG.end('lose'); E.modalClick({ id: 'again' }); E.$('#nm').value = 'Q'; E.modalClick({ id: 'go' });
  console.log('new game day', E.G.day, 'ticker:', JSON.stringify(E.$('#tk').textContent.slice(0, 40)), '| source link hidden:', E.$('#tks').hidden, 'href', E.$('#tks').href, '| sel', E.DBG.sel, '| tab/pick', E.DBG.tab, E.DBG.pick); }
{ const E = makeEnv({ seed: 1 }); E.$('#nm').value = 'P'; E.modalClick({ id: 'go' }); tick(E, 4); E.core.news('Blue', 'b'); E.DBG.end('lose'); E.modalClick({ id: 'again' }); E.$('#nm').value = 'Q'; E.modalClick({ id: 'go' }); console.log('new game after a blue last headline: ticker colour', JSON.stringify(E.$('#tk').style.color)); }
