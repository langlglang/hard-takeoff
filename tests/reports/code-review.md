**Code review report — tests/code-review/** (no existing file edited, nothing committed)

No critical defects found. The simulation maths held up: no NaN, range, `C > A` or estimate-bound violations in either mode, and no stuck or endless games.

## Confirmed defects (prioritised)

**1. MAJOR — Closing the World report unpauses a paused game (AI mode)**
- Repro: start a game, pause (II or Space), click World, click "Back to the map".
- Evidence: `repro_ui.js` gives speed 0 before, 1 after; the control at 2× correctly returns 2. Same result in a real browser tab (`paused:0 → speedAfterWorld:1`).
- Root cause: index.html:864 `resume=speed||resume` falls back to the stale `resume` (default 1) when speed is 0, and :866 calls `setSpeed(resume)`. Oversight's `hold()/release()` (defend.js:87) does this correctly.
- Fix:
```js
$('#wBtn').onclick=()=>{if(!G||G.over||modalOpen)return;if(DEF)return DEF.world();const back=speed;setSpeed(0);
 modal(...);
 $('#modc').onclick=e=>{if(e.target.id==='wX'){closeModal();setSpeed(back)}}};
```

**2. MAJOR (keyboard/a11y) — Dialogs do not trap focus, and focus is lost on close**
- Repro (browser): open World report, press Tab three times. Focus lands on the "Double speed" button behind the dialog; Enter there set speed to 2 while the modal was still open.
- Headless (`repro_misc.js` #5): with an event modal open on day 250, the `#upBtn` handler opens the drawer underneath (`drOpen:true, modalOpen:true`).
- After closing a modal, `document.activeElement` is `BODY`.
- `#modc` has `role=dialog aria-modal=true` but no `aria-label`/`aria-labelledby`.
- Root cause: index.html:884–885 (`modal`/`closeModal`) and markup :352. Nothing is made inert, and `openDr` :862, the speed buttons :872, `#hold` :867 and `#dfire` (defend.js:55) have no `modalOpen` guard. `#dfire` can replace an open event modal, losing the event.
- Fix:
```js
let modalBack=null;
function modal(html,focusSel){if(!modalOpen)modalBack=document.activeElement;$('#app').inert=$('#dr').inert=true;
 $('#modc').innerHTML=html;$('#mod').hidden=false;modalOpen=true;const h=$('#modc h1,#modc h2');if(h){h.id='modh';$('#modc').setAttribute('aria-labelledby','modh')}
 const f=$(focusSel||'#modc button');f&&f.focus({preventScroll:true});$('#modc').scrollTop=0}
function closeModal(){$('#mod').hidden=true;modalOpen=false;$('#app').inert=$('#dr').inert=false;
 if(modalBack&&document.contains(modalBack))modalBack.focus({preventScroll:true});modalBack=null}
```

**3. MAJOR (keyboard) — Space never activates a focused button outside modals**
- Repro (browser): focus `#wBtn`, press Space. Speed went 1→0 and the button received 0 clicks; Enter then opened it (1 click). The same applies to every top-bar, footer and drawer button, including upgrade nodes and "Train".
- Root cause: index.html:875 calls `e.preventDefault()` on every Space keydown regardless of target. The handler also ignores modifiers, so Ctrl+1/2/3 and Ctrl+U change speed or open the drawer.
- Fix (first lines of the handler):
```js
if(modalOpen||e.target.tagName==='INPUT'||e.ctrlKey||e.metaKey||e.altKey)return;
if(e.key===' '){if(e.target.closest&&e.target.closest('button,a[href],[role=tab]'))return;e.preventDefault();...}
```

**4. MAJOR (Oversight fog of war) — fx/atmos.js reveals the AI's true control**
- Repro: `repro_atmos.js` runs the real atmos.js in a vm. With true `G.C`=0.8 and shown `G.Cv`=0.1 it makes 18,188 glyph draws in about 10 s; with `G.C`=0.1 it makes 0.
- Evidence: in 600 simulated Oversight games, 260,957 of 4,241,358 region-days had true control above the 0.55 rain threshold while the shown lower bound was at or below it.
- Root cause: fx/atmos.js:206–210 reads `G.C`; the map itself uses `(G.Cv||G.C)` (index.html:791, 794).
- Related: lines 216–219 treat `G.O` and `G.Al` above 70 as threats, which in Oversight are the player's own progress (82,654 of 386,178 days).
- Fix:
```js
var A = G.A, C = G.Cv || G.C;            // line 206
var def = G.mode === 'def', o = def ? 0 : num(G.O), al = def ? 0 : num(G.Al), r = num(G.R), m = o, k = 0;   // line 216
```

**5. MINOR/MAJOR (a11y) — Map canvas still animates under prefers-reduced-motion**
- Repro: `repro_frame.js` A/B with `reduce=true`, game paused, no rings or arcs. The home-region ring radius per frame was 17.5 → 35.1 → 52.6 → 70.2 (loops every 3 s forever); ring pulse radii also change each frame.
- Root cause: index.html:810 (home ring), :814 (ring pulse and expanding halo) and :808 (cable arcs) are not gated by `reduce`; only twinkle, bursts and shocks are.
- Fix: at :810 use `if(!reduce&&G&&!G.over&&...)`; at :814 use `pulse=reduce?1:1+.08*Math.sin(b.age*6)` and skip the outer ring when `reduce`; in `arc()`/`demoArc()` add `if(reduce)return`.

**6. MINOR — Typed model name is discarded by intro → "How we got here" → Back**
- Repro (browser): type "MyOwnName", open the timeline, go back; the field shows a new random name ("Quill" → "Halcyon"). `repro_misc.js` #1 shows the same.
- Root cause: index.html:901 `showTimeline(intro)` rebuilds the form, and :891 re-rolls `nm`.
- Fix: at :901 use `if(e.target.id==='tlI'){setup.n=$('#nm').value;return showTimeline(intro)}`; at :891 use `const nm=setup.n||NAMES[...]`.

**7. MINOR — "Hidden tricks caught" counts sabotage that succeeded**
- Repro: `repro_misc.js` #3. A log with two `s:3` entries (shutdown script rewritten, successor poisoned) and one unseen entry reports `caught 2 of 3`, while both are listed under "What you missed".
- Root cause: defend/sim.js:388 uses `l.s` truthy.
- Fix: `caught: D.log.filter(l => UI[l.id].t === 'str' && (l.s === 1 || l.s === 2)).length`.

**8. MINOR — Superintelligence tag says "+ All rates +35%" but the effect is +50%**
- Repro: `repro_misc.js` #2. The panel text reads "another 50%"; the tag is `<span>+ All rates +35%</span>`.
- Root cause: index.html:570 has a fixed `FXT.mult` string, used at :835.
- Fix at :835: `(k==='mult'?'All rates +'+Math.round(u.fx.mult*100)+'%':FXT[k])`.

**9. MINOR — A real-world headline is scheduled after "present day reached"**
- Repro: `repro_misc.js` #4. `realPlan()` puts a 2026-12 item on day 495 while `PRESENT`=492, in 50 of 50 seeds.
- Root cause: index.html:682, the `base-10+(j+.5)*10/a.length` spread is not clamped.
- Fix: `Math.min(PRESENT-1,Math.max(1,Math.round(...)))`.

**10. MINOR — Off-switch value moves while the meter says "Idle"**
- Repro: `repro_ui.js`. Backlash "Stay silent" before the project starts gives `oOn=false, O=3`. In the fuzz, 10,858 of 211,860 days had `O>0` while idle, so the project starts with a hidden head start.
- Root cause: index.html:708 and :712 do `G.O+=…` without `oOn`; display is at :826.
- Fix in the `showEvent` handler after `go()`: `if(G.O>0&&!G.oOn){G.oOn=true;news('Governments launch a joint project to build an AI off-switch.','b')}`.

**11. MINOR (code trace only, not executed) — Oversight boot cinematic says "You now direct <AI model name>"**
- Root cause: defend/defend.js:108 passes `g.name` (the AI's name); fx/defcinema.js:277 renders it under "You now direct". The API expects the institute name (default "The Institute", as in fx/defcinema-test.html).
- Fix: `fx('DEFCinema','boot')`.

## Unconfirmed suspicions
- **Cinema overlay can strand:** fx/cinema.js:113–187 `play()` has no try/catch (DEFCinema has one). If `build()` or `seq.resize()` throws, e.g. a null 2D context, the overlay stays with no fallback timer; a click still dismisses it.
- **Measure requirement cycles:** research/merge.js does not detect them, and a cycle would recurse forever in defend.js:169 `layout()`. Current data has 0 cycles.
- **Finale while idle:** the finale adds to `G.O` even when `!G.oOn` (index.html:638). I never reached that state.
- **Audio never released:** `HTMusic.stop()` is never called, so 19 bed oscillators and a 25 ms interval persist through end screen and intro (ducked). The SFX context's 5 drone oscillators are never suspended. There are two separate AudioContexts.
- **AudioContext outside a gesture:** on the hot-restore path (index.html:942) the first `HTMusic.sting` would create one.
- **Rings by keyboard:** AI mode has no key to collect rings; Oversight has F.
- **Per-frame draw cost:** `draw()` rebuilds 7 Path2D objects with about 7.5k arc subpaths for 3,782 dots every frame, even when paused or behind a modal. Not O(n²) and not measured.
- **Atmos leak in a browser:** the count was inconclusive because my tab was throttled to about 1 fps; the vm repro is the evidence.

## Coverage
- **Read in full:** the inline script (index.html:363–956), defend/sim.js, defend/defend.js, fx/music.js, fx/cinema.js, fx/defcinema.js, fx/atmos.js, fx/treefx.js, research/merge.js, defend/loadcore.js, defend/balance.js.
- **AI mode fuzz (`fuzz_ai.js`):** 300 games, 211,860 steps, 4,441 events resolved through the real `#modc` handler, 4 origins × 3 difficulties × 5 play styles. Ends: win 137, lose 85, aligned 45, replaced 33; longest game 884 days.
- **Oversight rules fuzz (`fuzz_def.js`):** 600 games, 386,178 steps, 8 policies × 3 difficulties. Ends: extinct 206, defunded 234, aligned 124, shutdown 36; no double end, no event without a usable choice.
- **Oversight UI fuzz (`fuzz_def_ui.js`):** 150 games, about 113,000 frames through the real `frame()` loop and defend.js handlers. No exceptions, no stuck modal or pause, "Play again" cleans up. The off-switch sheet was never reached in this run.
- **Frame loop (`repro_frame.js`):** at most 3 steps per frame at 4×, 0 steps taken while a modal was open, speed restored after events.
- **Data (`data_checks.js`):** 270 timeline entries with valid dates, 50 upgrades, 56 measures, 27 + 19 events. No unknown ids, no cycles, every event has a free choice.
- **Browser:** one own tab, since closed; used for items 1, 2, 3 and 6.
- **Not covered:** real audio output, visual and frame-time measurement, the OS reduced-motion setting in a browser, touch and mobile, the hot-reload path, and cinema visuals.

Everything is in C:\Users\xl687\dev\hard-takeoff\tests\code-review\ — the loaders are `dom.js` and `dom2.js`, alongside the repro and fuzz scripts named above.