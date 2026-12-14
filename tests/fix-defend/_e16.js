module.exports = [
[`    for (const m of MEAS) m.requires = (m.requires || []).filter(q => MI[q] && q !== m.id);`,
 `    for (const m of MEAS) m.requires = (Array.isArray(m.requires) ? m.requires : []).filter(q => MI[q] && q !== m.id);
    // a loop of prerequisites could never be bought and would hang the tree layout: cut the link that closes it
    { const state = {}; const walk = m => { state[m.id] = 1; m.requires = m.requires.filter(q => { if (state[q] === 1) return false; if (!state[q]) walk(MI[q]); return true; }); state[m.id] = 2; }; for (const m of MEAS) if (!state[m.id]) walk(m); }`],
];
