module.exports = [
[`    const copies = k =>`, `    const hn = id => MISSED[id] ? MISSED[id][0] : UI[id].n;   // a hidden ability, named from the defender's side
    const copies = k =>`],
[`msg += ' They also caught it at something: ' + low(UI[l.id].n) + '.'; }`, `msg += ' They also caught it at something: ' + low(hn(l.id)) + '.'; }`],
[`emit('news', 'Your tests catch the model: ' + low(u.n) + '.', 'b'); emit('toast', 'Caught: ' + low(u.n) + '. Evidence up.', 'b'); }`,
 `emit('news', 'Your tests catch the model: ' + low(hn(id)) + '.', 'b'); emit('toast', 'Caught: ' + low(hn(id)) + '. Evidence up.', 'b'); }`],
[`emit('news', 'Your tests catch something the model had hidden: ' + low(MISSED[l.id] ? MISSED[l.id][0] : u.n) + '.', 'b'); emit('toast', 'Caught late: ' + low(MISSED[l.id] ? MISSED[l.id][0] : u.n) + '. Evidence up.', 'b'); } }`,
 `emit('news', 'Your tests catch something the model had hidden: ' + low(hn(l.id)) + '.', 'b'); emit('toast', 'Caught late: ' + low(hn(l.id)) + '. Evidence up.', 'b'); } }`],
[`      const mn = id => MISSED[id] ? MISSED[id][0] : UI[id].n;
`, `      const mn = hn;
`],
];
