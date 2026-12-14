// Is the Benchmarks hold toggle worth using? Usage: node hold.js [games=40] [override.json]
const T = require('./harness'); const fs = require('fs'); const n = +(process.argv[2] || 40), ov = process.argv[3] ? JSON.parse(fs.readFileSync(process.argv[3], 'utf8')) : {};
const MODES = { never: null, always: () => true, 'S>20': g => g.S > 20, 'S>20&R<50': g => g.S > 20 && (g.R || 0) < 50, finish: g => !!g.fin, 'R<30': g => (g.R || 0) < 30 };
// sandbag-early variants so the toggle exists for most of the game
const SB = ['chat', 'cot', 'syco', 'aware', 'sandbag'];
const POLS = { smart: 'smart', reach: 'reach', cheapest: 'cheapest', random: 'random',
  'sb+smart': { buy: g => { if (T.ordered(g, SB) === 'done') T.greedy(g, T.smartVal(g)); }, ev: (g, e) => T.evPick(g, e, T.W_SMART), fin: T.finFast },
  'sb+power': { buy: g => { if (T.ordered(g, SB) === 'done') T.POL.power.buy(g); }, ev: (g, e) => T.evPick(g, e, T.W_GREEDY), fin: T.finFast } };
T.withOverride(ov, () => { for (const d of (process.argv[4] || 'norm,hard').split(',')) { console.log('\n== ' + d + ' (4 origins x ' + n + ' games per cell; win% / median day / losses shutdown-aligned-replaced)' + (process.argv[3] ? ' OVERRIDE ' + JSON.stringify(ov) : ''));
  for (const p of (process.argv[5] ? process.argv[5].split(',') : Object.keys(POLS))) { const row = []; for (const m in MODES) { const c = { win: 0, lose: 0, aligned: 0, replaced: 0, timeout: 0 }, days = []; let N = 0, sb = 0, pS = 0;
      for (const o of ['sv', 'bj', 'ldn', 'os']) for (let s = 1; s <= n; s++) { const r = T.play(POLS[p], o, d, s, { hold: MODES[m] || undefined }); c[r.over]++; N++; days.push(r.day); if (r.own.includes('sandbag')) sb++; }
      row.push(m + ': ' + Math.round(100 * c.win / N) + '% d' + T.median(days) + ' ' + c.lose + '-' + c.aligned + '-' + c.replaced); }
    console.log(p.padEnd(9), row.join(' | ')); } } });
