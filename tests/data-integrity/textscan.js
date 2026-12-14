// Mechanical prose checks over every data string + every UI string literal.
const fs = require('fs'), path = require('path'); const d = require('./dump.json'); const R = path.join(__dirname, '../..');
const items = []; const add = (where, s) => { if (typeof s === 'string' && s.trim()) items.push([where, s]); };
d.U.forEach(u => ['n', 'd', 'f', 's', 'nw'].forEach(k => add('U.' + u.id + '.' + k, u[k])));
d.REAL.forEach((r, i) => { add('REAL#' + i + '.text', r.text); add('REAL#' + i + '.s', r.s); });
d.EV.forEach(e => { ['h', 'b', 'r'].forEach(k => add('EV.' + e.id + '.' + k, e[k])); e.ch.forEach((c, i) => { add(`EV.${e.id}.ch${i}.t`, c.t); add(`EV.${e.id}.ch${i}.d`, c.d); }); });
d.FUT.forEach((f, i) => add('FUT#' + i, f[1])); d.FILL.forEach((f, i) => add('FILL#' + i, f)); d.MS.forEach((m, i) => add('MS#' + i, m[1]));
for (const k in d.FIN) { add('FIN.' + k + '.n', d.FIN[k].n); d.FIN[k].h.forEach((h, i) => add(`FIN.${k}.h${i}`, h)); }
for (const k in d.ORIG) { add('ORIG.' + k + '.n', d.ORIG[k].n); add('ORIG.' + k + '.d', d.ORIG[k].d); }
d.DEF.measures.forEach(m => ['name', 'desc', 'fact', 'source'].forEach(k => add('DEFm.' + m.id + '.' + k, m[k])));
d.DEF.events.forEach(e => { ['title', 'body', 'fact', 'source'].forEach(k => add('DEFe.' + e.id + '.' + k, e[k])); e.choices.forEach((c, i) => { add(`DEFe.${e.id}.c${i}.label`, c.label); add(`DEFe.${e.id}.c${i}.desc`, c.desc); }); });
// UI literals
const lit = (file, src) => { const re = /'((?:[^'\\\n]|\\.){12,})'|"((?:[^"\\\n]|\\.){12,})"|`((?:[^`\\]|\\.){12,})`/g; let m, n = 0; while ((m = re.exec(src))) { const s = (m[1] || m[2] || m[3]); if (!/ /.test(s) || /^[MC]?[\d .,\-a-zA-Z]*$/.test(s) && /\d \d/.test(s)) continue; if (/[a-z]{3,} [a-z]{2,}/i.test(s) && !/^(M|m)\d/.test(s)) add('UI:' + file + '#' + (n++), s.replace(/<[^>]+>/g, ' ')); } };
const html = fs.readFileSync(path.join(R, 'index.html'), 'utf8'); const script = html.slice(html.lastIndexOf('<script>'));
lit('index.html', script.split('\n').filter(l => !/^const (SRC|REAL|ICON|CAB|P)=/.test(l) && !/^\{id:'/.test(l)).join('\n'));
add('UI:index.html#body', html.slice(html.indexOf('<body'), html.indexOf('<script src')).replace(/<[^>]+>/g, ' | '));
for (const f of ['defend/defend.js', 'defend/sim.js', 'fx/cinema.js', 'fx/defcinema.js', 'fx/treefx.js', 'fx/atmos.js', 'fx/music.js']) lit(f, fs.readFileSync(path.join(R, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, ''));
const out = []; const P = (t, w, s) => out.push(`${t} | ${w} | ${s}`);
const words = {};
for (const [w, s] of items) {
  if (/\b(\w+) \1\b/i.test(s) && !/\b(that that|had had)\b/i.test(s)) P('DOUBLED-WORD', w, s.match(/.{0,25}\b(\w+) \1\b.{0,25}/i)[0]);
  if (/  /.test(s) && !w.startsWith('UI:')) P('DOUBLE-SPACE', w, s);
  if (/ [,.;:!?](\s|$)/.test(s) && !w.startsWith('UI:')) P('SPACE-BEFORE-PUNCT', w, s.slice(0, 90));
  if (/[,;:][A-Za-z]/.test(s) && !w.startsWith('UI:')) P('NO-SPACE-AFTER-PUNCT', w, s.match(/.{0,20}[,;:][A-Za-z].{0,20}/)[0]);
  if (/\.[A-Z][a-z]/.test(s) && !w.startsWith('UI:')) P('NO-SPACE-AFTER-STOP', w, s.match(/.{0,20}\.[A-Z][a-z].{0,20}/)[0]);
  if (/\ba [aeiou]\w/i.test(s) && !/\ba (un[ia]|us|eu|one|uk|uni|use|ut|ur)/i.test(s)) P('A/AN', w, s.match(/.{0,20}\ba [aeiou]\w.{0,20}/i)[0]);
  if (/\ban [bcdfgjklmnpqrstvwxyz]\w/i.test(s) && !/\ban (h(our|on)|[A-Z]{2,}|s&p|mri|llm|nb|fb|sl|x)/i.test(s)) P('A/AN', w, s.match(/.{0,20}\ban [bcdfgjklmnpqrstvwxyz]\w.{0,20}/i)[0]);
  if (/\.(f|text|b|d|desc|body|fact|h\d|r)$/.test(w) && !/[.?!”"')]$/.test(s.trim())) P('NO-FINAL-PUNCT', w, s.slice(-60));
  const q = (s.match(/“/g) || []).length - (s.match(/”/g) || []).length; if (q) P('UNBALANCED-CURLY', w, s.slice(0, 80));
  if ((s.match(/"/g) || []).length % 2 && !w.startsWith('UI:')) P('UNBALANCED-STRAIGHT', w, s.slice(0, 80));
  if (/\(/.test(s) && (s.match(/\(/g) || []).length !== (s.match(/\)/g) || []).length && !w.startsWith('UI:')) P('UNBALANCED-PAREN', w, s.slice(0, 80));
  if (/�|Ã|â€/.test(s)) P('MOJIBAKE', w, s.slice(0, 80));
  if (/[<>]/.test(s) && !w.startsWith('UI:')) P('ANGLE-BRACKET', w, s.slice(0, 80));
  if (/&/.test(s) && !w.startsWith('UI:')) P('AMPERSAND', w, s.slice(0, 80));
  for (const t of s.toLowerCase().match(/[a-zà-ÿ]+(?:['’][a-z]+)?/g) || []) (words[t] = words[t] || []).push(w);
}
const tally = (re, flt) => items.filter(([w, s]) => (!flt || flt(w)) && re.test(s)).length; const data = w => !w.startsWith('UI:');
console.log('straight apostrophe strings:', tally(/[a-z]'[a-z]/i, data), 'curly:', tally(/[a-z]’[a-z]/i, data));
console.log('straight double-quote strings:', tally(/"/, data), 'curly double:', tally(/“/, data), "single-quote-as-quote:", tally(/(^|\s)'[A-Za-z]/, data));
console.log('Sept:', tally(/\bSept\b/), 'Sep(t)ember:', tally(/\bSeptember\b/), 'Jun/Jul/Mar/Apr/Oct/Nov/Dec/Jan/Feb abbreviations:', tally(/\b(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Oct|Nov|Dec) \d{4}/), 'full months:', tally(/\b(January|February|March|April|June|July|August|October|November|December) \d{4}/));
console.log('D Month YYYY:', tally(/\b\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{4}/), 'Month D, YYYY:', tally(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2}, \d{4}/));
items.filter(([w, s]) => /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* \d{1,2}, \d{4}/.test(s)).forEach(([w]) => console.log('   US-date:', w));
const pairs = [['centre', 'center'], ['centres', 'centers'], ['behaviour', 'behavior'], ['defence', 'defense'], ['licence', 'license'], ['programme', 'program'], ['organisation', 'organization'], ['organisations', 'organizations'], ['modelled', 'modeled'], ['labelled', 'labeled'], ['colour', 'color'], ['practise', 'practice'], ['specialised', 'specialized'], ['summarising', 'summarizing'], ['apologised', 'apologized'], ['sexualised', 'sexualized'], ['annualised', 'annualized'], ['unauthorised', 'unauthorized'], ['organisers', 'organizers'], ['criticising', 'criticizing'], ['maths', 'math'], ['adviser', 'advisor'], ['neighbours', 'neighbors'], ['favour', 'favor'], ['authorisation', 'authorization'], ['leukaemia', 'leukemia'], ['behaviours', 'behaviors']];
for (const [a, b] of pairs) if (words[a] || words[b]) console.log(`spelling ${a}: ${(words[a] || []).length} [${(words[a] || []).slice(0, 6).join(', ')}]  vs ${b}: ${(words[b] || []).length} [${(words[b] || []).slice(0, 6).join(', ')}]`);
console.log(out.sort().join('\n'));
fs.writeFileSync(__dirname + '/words_once.txt', Object.keys(words).filter(k => words[k].length === 1 && k.length > 3).sort().join(' '));
fs.writeFileSync(__dirname + '/ui_strings.txt', items.filter(([w]) => w.startsWith('UI:')).map(([w, s]) => w + ' | ' + s).join('\n'));
console.log('items', items.length, 'unique words', Object.keys(words).length);
