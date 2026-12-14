module.exports = [
[`if (x) { e.preventDefault(); x.click(); } }`, `if (x) { e.preventDefault(); e.stopPropagation(); x.click(); } }`],
[`    if (p && typeof p.then === 'function') { H.setSpeed(0); let done = false;`, `    if (H.holdFor) H.holdFor(p, 6000);
    else if (p && typeof p.then === 'function') { H.setSpeed(0); let done = false;`],
[`raw = String(g.name).replace(/[\\uD800-\\uDBFF](?![\\uDC00-\\uDFFF])/g, '').replace(/(^|[^\\uD800-\\uDBFF])[\\uDC00-\\uDFFF]/g, '$1'), nm = H.esc(raw)`,
 `raw = (H.cleanName ? H.cleanName(g.name) : String(g.name)).replace(/[\\uD800-\\uDBFF](?![\\uDC00-\\uDFFF])/g, '').replace(/(^|[^\\uD800-\\uDBFF])[\\uDC00-\\uDFFF]/g, '$1') || 'The model', nm = H.esc(raw)`],
];
