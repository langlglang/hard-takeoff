const makeEnv = require('./env');
const E = makeEnv({ seed: 3 });
console.log('loadError', E.loadError && E.loadError.stack.split('\n').slice(0,4).join('\n'));
console.log('modalOpen', E.modalOpen(), 'G', E.G, 'rafs', E.S.rafs.length, 'listeners', E.S.listeners.length, 'timers', E.S.timers.length);
console.log(E.modalHtml().slice(0, 120));
E.$('#nm').value = 'TESTER';
E.modalClick({ id: 'go' });
console.log('G', E.G && E.G.name, E.G.day, 'speed', E.core.speed, 'modal', E.modalOpen());
try { E.frames(10); } catch (e) { console.log('frame err', e.stack.split('\n').slice(0,5).join('\n')); }
console.log('day after 10s@1x', E.G.day, 'rafs', E.S.rafs.length, 'modal', E.modalOpen(), E.S.music.slice(0,6));
