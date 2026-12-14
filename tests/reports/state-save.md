## CONFIRMED DEFECTS (all reproduced headless against the real inline script; no browser confirmation, see coverage)

### 1. MAJOR — AI mode: opening the World report while paused un-pauses the game
- **Repro:** start an AI game, press Space (speed 0), click the World report button (`#wBtn`), click "Back to the map".
- **Evidence:** `t_pause.js`: speed after close = 1 (expected 0); 6 days passed in the next 2 simulated seconds. Oversight does the same sequence correctly (stays 0).
- **Root cause:** `index.html:864` `resume=speed||resume;setSpeed(0)` and `index.html:866` `setSpeed(resume)`. When speed is 0 it falls back to the last non-zero value.
- **Fix:**
  ```js
  // 864
  $('#wBtn').onclick=()=>{if(!G||G.over||modalOpen)return;if(DEF)return DEF.world();const was=speed;setSpeed(0);
  // 866
  $('#modc').onclick=e=>{if(e.target.id==='wX'){closeModal();setSpeed(was)}}};
  ```

### 2. MAJOR — Mute is ignored by the music when localStorage is unavailable or throws
- **Repro:** make localStorage throw on get/set, or absent (blocked storage, sandboxed iframe, quota). Click mute, then start a game in either mode.
- **Evidence:** `t_pause.js`, for `ls=throw`, `quota` and `absent`: `SFX.isMuted()===true` and the button shows muted, but the last music call is `HTMusic.setMuted(false)`. With working storage it is correct and persists over reload (`ht-mute='1'`, `aria-pressed=true`, applied in both modes).
- **Root cause:** `index.html:902` and `defend/defend.js:107` re-read `localStorage.getItem('ht-mute')` and default to `false` on failure, instead of using the in-memory state.
- **Fix:**
  - `index.html:902`: replace `let mu=false;try{…}catch(e){}FXM('HTMusic','setMuted',mu)` with `FXM('HTMusic','setMuted',SFX.isMuted())`.
  - `defend/defend.js:107`: `fx('HTMusic', 'setMuted', H.SFX.isMuted()); fx('HTMusic', 'start');`

### 3. MAJOR (hot-reload restore path only) — restoring while a decision is open silently discards it; the AI game becomes unwinnable
- **Context:** the only save/resume in the code is `window.claude.hot.snapshot(()=>({G}))` plus `start(data)` (`index.html:942-954`).
- **Repro:** snapshot G while the "Finish it" (`endgame`) event modal is open, then restore.
- **Evidence:** `t_resume.js` section D: after restore the modal is closed, `G.seen.endgame=1`, `G.fin` is undefined, speed is 1. Across 20 seeds restored in that state, 0 wins were possible (all ended replaced/aligned/lose). Oversight: restored with `evSeen` already set and no modal, so the decision is skipped with no choice applied.
- **Root cause:** `index.html:644` sets `G.seen[e.id]=1` before `showEvent`; `defend/sim.js:346` does the same with `D.evSeen`. The pending event is not part of G.
- **Fix:** record the pending event and re-open it on restore.
  ```js
  // index.html:644, before showEvent(e)
  G.pend=e.id;
  // index.html:889, in the choice handler before closeModal()
  G.pend=null;
  // index.html:942, in start() after hud()
  if(!G.over&&G.pend){const e=EV.find(x=>x.id===G.pend);e&&showEvent(e)}
  ```
  Same pattern in Oversight: `D.pend=e.id` at `sim.js:346`, clear it in `choose()`, re-emit in `defend.js` `resume()`.

### 4. MAJOR (same restore path) — a malformed or partial save kills the whole page
- **Repro:** restore with `hot.data = {G:{}}`, `{G:"x"}`, `{G:5}`, `{G:[]}`, an unknown `origin`, or an AI save missing `origin`/`own`/`A`/`C`/`news`.
- **Evidence:** `t_resume.js` sections B and C. `start()` throws (e.g. "Cannot read properties of undefined (reading 'fx')" in `calc()`), the script aborts before `requestAnimationFrame(frame)`, and there is no intro and no loop.
  - AI save with one field removed (28 fields): 5 kill the page at load; 4 crash on the first step (`diff`, `L`, `seen`, `ms`), which kills the rAF loop for good; 6 give NaN/undefined in state or on the end screen (`name`, `day`, `cp`, `S`, `O`, `peakS`); 13 are fine, including `R`, `Al`, `hist`, `acMsg`, `fin`, `rq`.
  - Oversight save (59 fields): 0 kill the page (9 fall back to intro); 9 crash while playing (`L`, `def.pers`, `def.diff`, `def.log`, `def.dc`, `def.rob`, `def.evSeen`, `def.ml`, `def.ms`); 14 give NaN/undefined.
  - Unknown `diff`, unknown `fin.m` and unknown `def.pers` crash on the first step; an unknown id in `def.log` crashes in `report()` at game end (`sim.js:380`).
- **Root cause:** `index.html:942` trusts `data.G` completely; `g.v` is written (`index.html:584`) but never checked; `frame()` has no try/catch, so any throw in `step()` stops the loop permanently.
- **Fix:**
  ```js
  // top of start()
  const okG=g=>g&&typeof g==='object'&&g.v===1&&ORIG[g.origin]&&DIFF[g.diff]&&Array.isArray(g.news)
    &&[g.A,g.C,g.L].every(a=>Array.isArray(a)&&a.length===REG.length)
    &&g.own&&g.seen&&g.ms&&[g.day,g.cp,g.S,g.O].every(Number.isFinite)&&(!g.fin||FIN[g.fin.m]);
  if(data&&data.G&&!okG(data.G))data=null;
  // and wrap the restore so a bad save can never stop the page
  try{ /* existing restore body */ }catch(e){G=null;DEF=null;intro()}
  ```
  In `HTDefend.resume()` also require `PERS[g.def.pers]`, `DIFF[g.def.diff]`, and arrays `def.log/dc/rob/aud/cp`.

### 5. MINOR — stale ticker state carries into a new AI game
- **Repro:** end an AI game whose last headline was a real-event one (or a blue one), click Play again, start a new AI game.
- **Evidence:** `t_misc.js`: at day 0 of the new game the ticker reads "Q finishes training…" but `#tks` ("Real event · source") is still visible with the previous game's href, or the text is still `var(--blue)`.
- **Root cause:** `index.html:942` sets `#tk` text only; colour and source link are reset only inside `news()` (`:685`).
- **Fix:** in `start()` after setting `#tk`: `$('#tk').style.color='';tkSrc('');`

### 6. MINOR — Space resumes at the wrong speed after pausing with the pause button
- **Repro:** set speed 3 by button, click the pause button, press Space.
- **Evidence:** `t_misc.js`: resumes at 1 (expected 3). Space → Space correctly gives 3.
- **Root cause:** `lastSpeed` (`index.html:873`) is only updated in the Space handler.
- **Fix:** in `setSpeed` (`:871`) add `if(s)lastSpeed=s;` and declare `lastSpeed` above it. This also lets defect 1 be fixed with `lastSpeed` if preferred.

### 7. MINOR — speed controls stay live while a modal or the end screen is up
- **Repro:** with the end screen open, activate a `.spd` button (handler called directly in the harness).
- **Evidence:** `t_pause.js`: speed becomes 3 and `HTMusic.setPaused(false)` is sent, so music un-ducks on the game-over screen. State stays frozen and no days pass.
- **Root cause:** `index.html:872` handler has no guard. Nothing in `index.html` uses `inert` or a focus trap, so the buttons are presumably reachable by Tab behind the scrim; I did not confirm that reachability in a browser.
- **Fix:** `b.onclick=()=>{if(!G||G.over||modalOpen)return;setSpeed(+b.dataset.s,1)}`

### 8. MINOR (API hardening, not reachable from the UI as far as I could find) — some entry points accept input after game over
- **Evidence:** `t_pause.js`: after `G.over`, `__HT.step()` advances the day by 1 and `__HT.buy('cot')` returns true; `HTDefend.sim.tap()` adds budget and `sim.choose()` mutates state. `sim.buy`, `sim.act`, `sim.fire` and `sim.step` correctly refuse.
- **Root cause:** no `G.over` guard in `step()` (`index.html:617`), `canBuy` (`:834`), `tap` (`sim.js:361`) or `choose` (`sim.js:352`).
- **Fix:** add `if(G.over)return` at the top of `step()`, `&&!G.over` in `canBuy`, and `if (g.over) return null/false` in `tap` and `choose`.

## UNCONFIRMED SUSPICIONS
- **No real persistence.** No localStorage save exists; `ht-mute` is the only key (the harness logged only `get ht-mute` across a whole session). On the public site a reload or a mobile tab discard loses the game. If `window.claude.hot` is absent in production, defects 3 and 4 only affect the dev/preview runtime.
- **Music is never stopped.** `HTMusic.stop()` is never called (0 stop calls, 100 start calls over 100 games); the bed is only ducked on pause and game over. The drawer halts the game but sends no `setPaused(true)`. Looks intentional; not checked by ear.
- **Restored games have no music.** A restore makes no `HTMusic.start` call (AI: zero music calls at load).
- **Game runs under the boot cinematic.** `setSpeed(1)` is called before `HTCinema.boot` (2.6 s) and `DEFCinema.boot` (3.6 s), so roughly 8–11 days should pass behind the overlay. From code reading only.
- **One-task window after an Oversight ending.** `end` is deferred with `setTimeout(…,0)` (`defend.js:45`), so a ring tap could land before `showEnd` clears the rings.

## COVERAGE

**Covered (headless, real inline script + real `defend/*.js` in a vm with a recording DOM stub, real `frame()` loop, real click/key handlers; all in `C:\Users\xl687\dev\hard-takeoff\tests\state-save\`):**
- **Lifecycle (`t_lifecycle.js`):** 50 cycles of AI game → end → Play again → Oversight game → end → Play again → back to AI, 100 full games. Listeners stayed at 16, 1 pending rAF, 1–3 pending timers (toasts), `body.def` always cleared, `DEF` always null, brand/Upgrades/drawer labels restored every cycle, 0 exceptions, 0 softlocks. Not checked in the stub: canvas/`.cpb` labels, and `#hold`/`#dfire` visibility (`#hold` is reset by the AI `hud()` by code reading).
- **Game volume:** 240 more full games with mixed bots (120 AI, 120 Oversight), 0 exceptions, 0 softlocks. Natural length: AI 364–1257 days (median 714), Oversight 63–1689 (median 775). About 340 full games in total, plus about 120 partial runs for the restore tests.
- **Memory (`t_growth.js`, output in `growth.out`), 5000-day forced runs:** the only growing structure is `G.hist`, one row per 5 days (1000 rows at day 5000; natural max about 340). JSON size of G at day 5000: 32.8 kB AI, 46.7 kB Oversight. `news` is capped at 40. Peaks: bubbles 6, arcs 13, rings 8, timers 5. No leak found.
- **Pause/speed/game over (`t_pause.js`, 53 assertions):** modal, drawer, event, world report and region sheet in both modes; game-over then keys/buttons/hooks; end effects not replayed after timeline → back; mute under 4 storage modes plus a garbage value.
- **Restore (`t_resume.js`):** JSON round-trip continues identically 20/20 seeds in each mode (G is fully serialisable); 87 single-field-missing saves; 23 corrupt payloads; cross-mode saves (def save without Oversight scripts → intro; AI save tagged `mode:'def'` → intro; def save without `mode` → runs as an AI game); restore of finished games shows the end screen with no effects.

**Not covered:**
- **Real browser.** The shared Browser pane was at its tab cap on both attempts, so I opened no tab. Nothing here is verified against real DOM node counts, real audio, real CSS, or Tab reachability behind the scrim.
- Real tab-visibility behaviour (by code reading only: `dt` is capped at .25 s so there is no catch-up burst).
- The `fx/` modules' own timers and listeners; they were replaced by recorders.
- Real quota errors (simulated by a throwing `setItem`).

Existing files were not edited. `git status` also shows untracked `fx/eerie.js` and `fx/eerie-test.html`, which are not mine.