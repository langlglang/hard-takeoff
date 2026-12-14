module.exports = [
[`ms: {}, taken: 0, pend: null, luck:`, `ms: {}, taken: 0, pend: '', luck:`],
[`      D.fin = D.fin && typeof D.fin === 'object' && has(H.FIN, D.fin.m) ? { m: D.fin.m, p: clamp(num(D.fin.p, 0), 0, 100), d: num(D.fin.d, g.day) } : null;
      D.pend = EVENTS.some(e => e.id === D.pend) ? D.pend : null;`,
 `      if (D.fin && typeof D.fin === 'object' && has(H.FIN, D.fin.m)) D.fin = { m: D.fin.m, p: clamp(num(D.fin.p, 0), 0, 100), d: num(D.fin.d, g.day) }; else delete D.fin;
      D.pend = EVENTS.some(e => e.id === D.pend) ? D.pend : '';`],
[`if (!c || !ok.tree || !ok.cost || D.pend == null || D.pend !== e.id) return false; const f = c.fx || {};
      D.pend = null;`, `if (!c || !ok.tree || !ok.cost || !D.pend || D.pend !== e.id) return false; const f = c.fx || {};
      D.pend = '';`],
[`return D && D.pend != null && !H.G.over ? EVENTS.find(e => e.id === D.pend) || null : null; },`, `return D && D.pend && !H.G.over ? EVENTS.find(e => e.id === D.pend) || null : null; },`],
];
