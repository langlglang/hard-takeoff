const load = require('./dom2');
// Frame-loop checks. A/B: under prefers-reduced-motion the map canvas must not animate. C: the loop never runs away. Exit code 1 on any FAIL.
let FAILS = 0; const V = c => { if (!c) FAILS++; return c ? 'ok  ' : 'FAIL'; };
// --- A. reduced motion: the home-region radar ring on the map canvas still animates
{ const L = load(1, { reduce: true }), H = L.core; L.HT.newGame('T', 'sv', 'norm'); H.setSpeed(0);
  console.log('reduce flag seen by game:', H.reduce);
  const radii = []; for (const t of [500, 500, 500, 500]) { L.rec.arcs.length = 0; L.frame(t); radii.push(L.rec.arcs.map(a => a[2])); }
  console.log(V(H.reduce === true && radii.every(r => JSON.stringify(r) === JSON.stringify(radii[0]))), 'A. reduced motion, paused, no rings/arcs: ctx.arc radii per frame (home ring):', JSON.stringify(radii)); }
// --- B. a ring keeps ageing/animating?  bubbles under reduce
{ const L = load(1, { reduce: true }), H = L.core; L.HT.newGame('T', 'sv', 'norm'); H.setSpeed(1); H.bubble({ x: 30, y: 20, kind: 'cp', v: 1, age: 0 });
  const r = []; for (let i = 0; i < 3; i++) { L.rec.arcs.length = 0; L.frame(100); r.push(L.rec.arcs.filter(a => a[0] !== 0).map(a => a[2])); }
  console.log(V(r[0].length > 0 && r.every(x => JSON.stringify(x) === JSON.stringify(r[0]))), 'B. reduced motion: ring pulse radii per frame:', JSON.stringify(r)); }
// --- C. frame loop: bubbles and audits while paused / drawer open; event stops the step loop
{ const L = load(5), H = L.core; L.HT.newGame('T', 'sv', 'norm'); H.setSpeed(3);
  let maxStepsPerFrame = 0, twoModal = 0, frames = 0, events = 0;
  while (!H.G.over && frames < 200000) { const d0 = H.G.day; L.frame(250); frames++; maxStepsPerFrame = Math.max(maxStepsPerFrame, H.G.day - d0);
    if (H.modalOpen && !H.G.over) { events++; const d1 = H.G.day; L.frame(250); if (H.G.day !== d1) twoModal++;
      const html = String(L.el('#modc').innerHTML), btn = [...html.matchAll(/<button data-c="(\d+)"( disabled)?>/g)].filter(m => !m[2]).map(m => +m[1]);
      L.el('#modc').onclick({ target: { closest: s => s === '[data-c]' ? { dataset: { c: String(btn[0]) }, disabled: false } : null } });
      if (H.speed !== 3) { console.log(V(false), 'speed after event', H.speed); } } }
  console.log(V(!!H.G.over && maxStepsPerFrame <= 3 && twoModal === 0 && H.speed === 0 && H.modalOpen), 'C. frame loop: frames', frames, 'end', H.G.over, 'day', H.G.day, 'max steps/frame', maxStepsPerFrame, 'events', events, 'steps taken while a modal was open', twoModal, 'speed at end', H.speed, 'modalOpen', H.modalOpen); }
if (FAILS) process.exitCode = 1;
