## Oversight headless fuzz: report

**Process incident first.** While stopping my own hung run I executed `taskkill /F /IM node.exe`, which killed three node processes, not just mine. The shared static server on port 8737 went down (preview log: "exited with code 1", 19:11:47Z) and up to two other agents' node runs may have been killed. I restarted the server with the existing `hard-takeoff` preview config and confirmed HTTP 200; it was down for several minutes (exact length not measured). Other testers' results from that window (browser failures, aborted node scripts) should be treated as suspect.

No critical or major defect was found in `defend/sim.js` with the real `defend/data.js`. Across 756 full games there were 0 exceptions, 0 non-terminating games and 0 NaN/Infinity/undefined values. Five minor defects are confirmed.

### Confirmed defects (all minor)

**1. A positive "Alignment +N" decision can lower alignment.**
- Repro: `node tests/fuzz-oversight/repro.js` (R1). Set `g.Al = 99.9`, then `sim.choose(deepfake_vote, 1)` (align +3) leaves Al at 99.5.
- Evidence: it also happened unprompted in the fuzz, in game `tree_align/norm/seed 4` on day 404: `align_faking#2` (align +9) took Al from 99.954 to 99.5. That is 1 of 756 games. With no alignment measures owned, Al sits in the 99.5–100 window for about 20 days.
- Root cause: `defend/sim.js:355` clamps to a hard 99.5 ceiling: `g.Al = clamp(g.Al + +f.align, 0, 99.5)`.
- Fix: `if (f.align && D.roll == null) g.Al = clamp(g.Al + +f.align, 0, Math.max(g.Al, 99.5));`

**2. `choose()` and `tap()` still change state after game over.**
- Repro: `repro.js` R3; the fuzz hit it in 756 of 756 games.
- Evidence: after `over = extinct`, `tap({kind:'fund',v:2})` took budget from 230.62 to 232.62. `tap({kind:'inc'})` raised evidence from 71.58 to 71.84 and incremented `def.inc.t`. `choose(pause_letter, 0)` returned true and dropped world adoption from 1.000 to 0.960.
- `step`, `buy`, `act`, `fire` and `expire` are correctly ignored after game over, and `end` fires exactly once.
- Root cause: no `g.over` guard at `sim.js:352` (`choose`) or `sim.js:361` (`tap`).
- Reach: I found no path through the current UI (the end screen clears rings and the F key checks `over`), so this is a rules-layer gap.
- Fix: add `if (g.over) return false;` at the top of `choose`, and `if (g.over) return null;` at the top of `tap` (`defend.js:207` already handles a null result).

**3. `choose()` accepts any decision, any number of times, whether or not it was shown.**
- Repro: `repro.js` R2. `sim.choose(institute_renamed, 0)` was accepted 10 times in a row on day 0; budget went from 6 to 106 and `evSeen` stayed `{}`.
- Root cause: `sim.js:352` does not check that the event is the pending one.
- Reach: the modal closes after one click, so not reachable through the UI today.
- Fix: at `sim.js:346` set `D.pend = e.id` before `emit('event', e)`; in `choose` add `if (D.pend !== e.id) return false; D.pend = null;`.

**4. `buy()` and `quote()` throw on ids that match `Object.prototype` names.**
- Repro: `repro.js` R4. `sim.buy('__proto__')`, `'constructor'` and `'toString'` each throw `TypeError: Cannot read properties of undefined (reading 'filter')`; `buy('nope')` correctly returns false.
- Root cause: `sim.js:127` uses `MI = {}`, so `MI[id]` at `sim.js:193` returns an inherited member. The same lookup at `sim.js:129` would silently drop a data measure with such an id.
- Fix: `const MEAS = [], MI = Object.create(null);`

**5. Decision buttons promise effects the engine does not apply.**
- Evidence (`repro.js` R5): `align_faking#0` is labelled "Evidence +9". The engine adds 9.00 at 0% evidence, 6.84 at 30%, 4.68 at 60% and 2.52 at 90%.
- Separately, in 115 fuzzed decisions an "Alignment +N" choice did nothing because the fix rollout had started.
- Root cause: `sim.js:175` scales gains by `1 - S/125`, and `sim.js:355` skips align once `D.roll != null`. The label at `defend/defend.js:220-221` prints the raw number.
- I measured the engine side; the label side is from reading the code, not from rendering it.
- Fix: in `efx()` scale the evidence label, e.g. `const v = k === 'evidence' && f[k] > 0 ? Math.round(f[k] * (1 - H.G.S / 125)) : Math.abs(f[k]);`, and omit the Alignment tag when `H.G.def.roll != null`.

### Unconfirmed suspicions

- **Possible soft-lock from future data.** The engine does not check that a decision has at least one always-available choice. All 27 real events have a free choice and none showed zero enabled choices in the fuzz. When I injected an event with only cost/`needsTree` choices, it was emitted with nothing enabled, and `showEvent` has no close button. A guard in the filter at `sim.js:146` would prevent this.
- **Five endings may be unreachable in this mode.** Across 454 end-sequence starts, only nuke (124), grid (124), robots (114), war (88) and crash (4) occurred. Plague, swarm, mind, nano and slow never did, probably because `PERS.methods` takes the first available entry.
- **One forced action can end a hard game.** A forced "Shut down data centres" at 0% evidence can cost more than 50 mandate, against a hard start of 48: under a cheat policy that floored mandate at 50 before every action, all 12 hard games were defunded on day 1. The cost is shown to the player, so this is likely intended.
- **The built-in fallback data is trivially easy.** A random player won 30 of 30 games on it. It only matters if `data.js` fails to load.

### Coverage

- **Games:** 756 full games, 498,809 steps: 21 policies × 3 difficulties × 12 seeds, personalities rotated evenly. Outcomes: extinct 328, defunded 286, aligned 125, shutdown 35, timeout 0. A further 120 games ran on missing, partial and hostile data with 0 errors and 0 stuck.
- **Policies:** do nothing (4 variants), random, balanced, each single tree, spam every action in every region daily, restrict/lift toggling, audit spam, off-switch attempted every day (2 variants), force without evidence, buy cheapest, align rush, a "hostile" policy issuing illegal calls daily, and two cheat policies with unlimited budget.
- **Invariants after every step and action, all clean:** deep finite/defined state; every meter in range; budget never negative; control never above adoption; fog `0 ≤ lo ≤ truth ≤ hi ≤ adoption` per region and for the world; at most 6 copies; "copies taken" counter consistent and never negative; end fires once with a valid kind consistent with state.
- **Bypass checks, all clean:** 2,773,455 refused illegal operations left state byte-identical. Audit 60-day and data-centre 150-day cooldowns, the one-time robot limit, takedown-needs-known-copy, prerequisites, budget and `needsTree ≥ 3` were never bypassed. The off-switch never fired without its requirements (128,855 refused attempts; 34 full, 29 partial and 20 sabotaged firings).
- **Content:** all 56 measures were bought by legal players (one legal game owned all 56). All 27 events were shown and 85 of 86 choices taken (`weights_copy#0` never). All 12 measure fx keys change the simulation in a differential run, and all 8 event fx keys are handled.
- **Reports:** checked on every finished game. "What you missed" was non-empty on all 614 losses and listed every unseen hidden upgrade. 316,609 news, toast and message strings contained no `undefined` or `NaN`.
- **Determinism:** same seed gave an identical game in 6 of 6 pairs. A JSON save/`attach()` restore every 97 days gave the identical outcome and day in 6 of 6.
- **Not covered:** `defend/defend.js` rendering, real ring timing and expiry, the `fx/` modules, and anything in a browser. `HTCore.grow`/`income` were exercised only through this mode.

Files are in `C:\Users\xl687\dev\hard-takeoff\tests\fuzz-oversight\`:
- fuzz.js
- repro.js
- fallback.js
- results.txt
- results.json