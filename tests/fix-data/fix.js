// One-off data fixer for research/*.json (defects from tests/reports/data-integrity.md).
// Edits the raw text so each file keeps its own formatting. Usage: node tests/fix-data/fix.js [--write]
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, '..', '..', 'research'), write = process.argv.includes('--write');
const count = {}; const bump = (k, n) => { count[k] = (count[k] || 0) + (n == null ? 1 : n); };

// Headlines to drop: the duplicate half of each pair (by URL), plus two same-URL copies merge.js already drops.
const DROP = {
  'events_safety.json': ['https://www.pbs.org/newshour/nation/sam-altman-reinstated-as-openai-ceo-with-new-board-replacing-the-one-which-fired-him',
    'https://techcrunch.com/2024/09/29/gov-newsom-vetoes-californias-controversial-ai-bill-sb-1047'],
  'events_government.json': ['https://www.pbs.org/newshour/economy/the-new-york-times-sues-openai-and-microsoft-over-the-use-of-its-stories-to-train-chatbots',
    'https://www.pbs.org/newshour/politics/fcc-bans-ai-generated-voices-in-robocalls-that-can-deceive-voters'],
  'events_security.json': ['https://techcrunch.com/2025/01/27/nvidia-drops-600bn-off-its-market-cap-amid-the-rise-of-deepseek',
    'https://www.nbcnews.com/tech/tech-news/anthropic-google-openai-xai-granted-200-million-ai-work-defense-depart-rcna218733',
    'https://www.cnbc.com/2026/08/28/judge-blocks-pentagon-blacklist--anthropic-.html'],
  'events_culture.json': ['https://www.orrick.com/insights/2025/05/TAKE-IT-DOWN-Act-Becomes-Law'],
  'events_models.json': ['https://www.anthropic.com/news/ipo-close'],
  'events_economy.json': ['https://www.engadget.com/sag-aftra-ends-strike-after-securing-a-deal-that-protects-members-from-the-threat-of-ai-035253314.html']
};
// Exact text changes: [file, kind, old, new]
const SWAP = [
  ['events_models.json', 'inconsistent fact', 'he returned as CEO 12 days later.', 'he was back within five days.'],
  ['defend_measures_b.json', 'duplicate name', '"name": "Chip Tracking"', '"name": "Chip Usage Reports"'],
  ['defend_measures_b.json', 'overlong', '"name": "Infrastructure Cyber Defence"', '"name": "Utility Cyber Defence"'],
  ['defend_measures_b.json', 'overlong', 'White House OSTP, Framework for Nucleic Acid Synthesis Screening (archived)', 'White House OSTP, Nucleic Acid Synthesis Screening Framework'],
  ['defend_measures_b.json', 'inconsistent fact', 'It gathered over 31,000 signatures.', 'It gathered more than 30,000 signatures.'],
  ['defend_measures_a.json', 'spelling', '"name": "Math Safety Proofs"', '"name": "Maths Safety Proofs"'],
  ['defend_measures_a.json', 'date format', 'On June 4, 2024, 13 current', 'On 4 June 2024 thirteen current'],
  ['defend_measures_a.json', 'date format', 'On August 29, 2024, the U.S. AI Safety Institute', 'On 29 August 2024 the US AI Safety Institute'],
  ['defend_measures_a.json', 'spelling', 'find its bad behavior before', 'find its bad behaviour before'],
  ['defend_measures_a.json', 'spelling', 'learns the behavior people', 'learns the behaviour people'],
  ['defend_measures_a.json', 'spelling', 'did not remove the behavior.', 'did not remove the behaviour.'],
  ['defend_measures_a.json', 'spelling', 'modeled loosely', 'modelled loosely'],
  ['defend_measures_a.json', 'spelling', 'specialized AI chips', 'specialised AI chips'],
  ['dep.json', 'spelling', 'their organization was', 'their organisation was'],
  ['dep.json', 'spelling', 'AI data centers.', 'AI data centres.'],
  ['timeline_b.json', 'spelling', 'US AI data centers over', 'US AI data centres over'],
  ['timeline_b.json', 'spelling', 'took unauthorized actions', 'took unauthorised actions'],
  ['events_culture.json', 'spelling', 'sexualized deepfakes', 'sexualised deepfakes'],
  ['events_economy.json', 'spelling', 'annualized revenue', 'annualised revenue'],
  ['defend_events.json', 'grammar', 'about 50 minutes, half the time.', 'about 50 minutes, with 50% reliability.'],
  ['defend_events.json', 'grammar', 'alleging its chatbot contributed', "alleging Character.AI's chatbot contributed"]
];
const MON = 'January|February|March|April|May|June|July|August|September|October|November|December';
// Typographic quotes, matching the hand-written game text. Works on a decoded string.
function curl(s) {
  let t = s.replace(/"([^"]*)"/g, '“$1”');
  t = t.replace(/([A-Za-z0-9.])'([A-Za-z])/g, '$1’$2');
  t = t.replace(/(^|[\s(“])'([^']+)'/g, '$1‘$2’');
  return t.replace(/'/g, '’');
}
function prose(s, file) {
  let t = s.replace(new RegExp('\\b(' + MON + ') (\\d{1,2}), (\\d{4})', 'g'), (m, a, b, c) => { bump('date format'); return b + ' ' + a + ' ' + c; });
  if (/^(cap|dep|str|phy)\.json$/.test(file)) t = t.replace(/\bJun (\d{4})/g, (m, y) => { bump('month name'); return 'June ' + y; }).replace(/\bJul (\d{4})/g, (m, y) => { bump('month name'); return 'July ' + y; });
  const c = curl(t); if (c !== t) bump('apostrophes/quotes (strings)');
  return c;
}
for (const n of fs.readdirSync(dir).filter(n => n.endsWith('.json')).sort()) {
  const p = path.join(dir, n), before = fs.readFileSync(p, 'utf8'); let raw = before;
  for (const url of DROP[n] || []) {
    const lines = raw.split('\n'), i = lines.findIndex(l => l.includes('"' + url + '"'));
    if (i >= 0 && !/^\s*\{.*\},?\s*$/.test(lines[i])) { // pretty-printed file: only safe if it round-trips
      const d = JSON.parse(raw); if (JSON.stringify(d, null, 2) + '\n' !== raw) throw new Error('cannot drop ' + url + ' in ' + n);
      raw = JSON.stringify(d.filter(r => r.url !== url), null, 2) + '\n'; bump('duplicate headline removed'); continue;
    }
    if (i < 0) throw new Error('cannot find ' + url + ' in ' + n);
    lines.splice(i, 1);
    let k = lines.length - 1; while (!lines[k].trim() || lines[k].trim() === ']') k--;
    lines[k] = lines[k].replace(/,\s*$/, '');
    raw = lines.join('\n'); bump('duplicate headline removed');
  }
  for (const [f, kind, a, b] of SWAP) if (f === n) {
    if (raw.split(a).length !== 2) throw new Error('expected exactly one match in ' + n + ': ' + a);
    raw = raw.replace(a, () => b); bump(kind);
  }
  // Per-string prose pass: re-encode each JSON string literal except URLs and keys.
  raw = raw.replace(/"((?:[^"\\]|\\.)*)"(\s*:)?/g, (m, body, colon) => {
    if (colon) return m; const s = JSON.parse('"' + body + '"'); if (/^https?:/.test(s)) return m;
    const t = prose(s, n); return t === s ? m : JSON.stringify(t);
  });
  JSON.parse(raw);
  if (raw !== before) { console.log('changed', n); if (write) fs.writeFileSync(p, raw); }
}
console.log(count, write ? 'written' : '(dry run)');
