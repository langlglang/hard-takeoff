## CONFIRMED DEFECTS (AI mode)

All were reproduced headless by running the real inline script from `index.html` in a node vm and driving its own handlers. None was verified in a live browser, because my tab was navigated away by another agent mid-check.

### 1. MAJOR — Closing the World report un-pauses a paused game
- **Repro:** start a game, press Space to pause, click "World report", click "Back to the map".
- **Evidence:** `edge.js` E9 shows speed 0 → report → close → speed 1, and 6 days pass while the player believes the game is paused. If the player was at 3x before pausing, it resumes at 1x or whatever the last event stored. The UI monkey hit it 510 times in 160 games.
- **Root cause:** `index.html:864` does `resume=speed||resume;setSpeed(0)` and `index.html:866` does `setSpeed(resume)`. When speed is already 0, `resume` keeps a stale non-zero value.
- **Fix:**
```js
// :864
$('#wBtn').onclick=()=>{if(!G||G.over||modalOpen)return;if(DEF)return DEF.world();const was=speed;setSpeed(0);
// :866
 $('#modc').onclick=e=>{if(e.target.id==='wX'){closeModal();setSpeed(was)}}};
```

### 2. MINOR — Space resumes at a stale speed after pausing with the pause button
- **Repro:** `node tests/fuzz-ai/repro-speed.js`.
- **Evidence:** `key 3 -> 3 | Space -> 0 | Space -> 3 | button 1x -> 1 | pause button -> 0 | Space -> 3 (expected 1)`. `lastSpeed` also survives "Play again"; the monkey saw a new game jump to 3x on day 2–3 six times.
- **Root cause:** `index.html:873-875` — `lastSpeed` is only written when Space pauses, not by the speed buttons or number keys (`:871-872`).
- **Fix (`:871`):** `function setSpeed(s,user){if(s)lastSpeed=s;speed=s;...` and at `:875` `if(speed)setSpeed(0,1);else setSpeed(lastSpeed,1)`.

### 3. MINOR — A later "growth halves" choice shortens an earlier, longer penalty
- **Repro:** `edge.js` E5. Endorse the pause on day 250, then pick "Wait for the repair ships" on day 301 or "Accept the cap" on day 260.
- **Evidence:** pause sets `slowUntil` to 370; the cable choice sets it to 361 and the treaty choice to 350. A choice described as a penalty reduces the one already running.
- **Root cause:** plain assignment at `index.html:724` (`G.day+60`), `:749` (`G.day+120`), `:766` (`G.day+90`).
- **Fix:** `G.slowUntil=Math.max(G.slowUntil,G.day+60)` and the same pattern with 120 and 90.

### 4. MINOR — Superintelligence effect tag says "+35%" but the effect is +50%
- **Repro:** open Upgrades → Capabilities → Superintelligence, or call `fxTags(UI.super)`.
- **Evidence:** output is `<span>+ All rates +35%</span>…`; the description says "another 50%" and `fx.mult` is `.5` (`index.html:527`).
- **Root cause:** `FXT.mult` is the fixed string `'All rates +35%'` (`index.html:570`), shared by `rsi` and `super` in `fxTags` (`:835`).
- **Fix (`:835`):** `'<span>'+(u.fx[k]<0?'− ':'+ ')+(k==='mult'?'All rates +'+Math.round(u.fx[k]*100)+'%':FXT[k])+'</span>'`.

### 5. MINOR — "How we got here" → Back on the intro discards the typed model name
- **Repro:** `edge.js` E10. Type a name, click "How we got here", click Back.
- **Evidence:** typed `MyModelName`; the re-rendered field holds `value="Prism-3"`. Origin and difficulty survive because they live in `setup`.
- **Root cause:** `index.html:901` calls `showTimeline(intro)`, and `intro()` (`:891`) picks a new random name and rebuilds the form.
- **Fix (`:901`):** `if(e.target.id==='tlI'){const v=$('#nm').value;return showTimeline(()=>{intro();$('#nm').value=v})}`.

### 6. MINOR (debug hook only, no UI path) — `__HT.step()` and `__HT.buy()` have no guards
- **Repro:** `edge.js` E2 and E3.
- **Evidence:** across 24 finished games × 400 extra `__HT.step()` calls, `end()` ran again 9,238 times and the outcome changed in 15 games. `__HT.buy('cot')` succeeded after game over in 24/24. `__HT.buy('nope')` and `__HT.buy()` throw `Cannot read properties of undefined (reading 'id')`.
- **Root cause:** `step()` (`index.html:617`) never checks `G.over`; `canBuy` (`:834`) checks neither `G.over` nor `u`. Only `frame()` (`:931`) and `openDr()` (`:862`) guard, so real play is safe (the monkey confirmed finished-game state never changes from UI input).
- **Fix:** `:834` → `const canBuy=u=>!!u&&G&&!G.over&&!G.own[u.id]&&reqOk(u)&&G.cp>=u.c;` and `:945` → `step:()=>{if(G&&!G.over)step()}`.

## UNCONFIRMED SUSPICIONS
- **End screen can fail to appear for a malformed name.** `end()` (`index.html:914-920`) calls `encodeURIComponent(share)` before `modal()`. A name ending in a lone surrogate throws `URIError: URI malformed` after `G.over` is set, so the game freezes with no end screen (E6 reproduces this at function level). `.slice(0,18)` at `:902` can produce such a name from 17 characters plus an emoji. In Chromium, `maxlength=18` refused to split the emoji when I tested with `execCommand('insertText')`, so a user cannot reach it there; Firefox and Safari were not tested. Hardening: `Array.from(name).slice(0,18).join('')` at `:902`.
- **Undisclosed effect:** the "Sandbag it" choice in the eval event (`:734`) also applies Suspicion −2, which its text does not mention.
- **Overlapping rings:** `spawn()` (`:646-652`) can place two rings on the same dot, so they look like one and a tap takes the first.
- **Balance, not a bug:** "buy cheapest, always pick the first choice" wins 58/60 (20/20 on Wary, 18/20 on Paranoid); a simple look-ahead player wins 60/60, including 20/20 on Paranoid. "Always pick the last choice" wins 1/20 on Wary. Choice order is strongly correlated with quality.
- **Global leakage:** the inline script is a sloppy-mode `{}` block, so `step`, `end`, `buy`, `newGame`, `start`, `frame` and others are global functions.

## COVERAGE

| Suite | Games | What it did |
|---|---|---|
| `fuzz.js` | 1,320 (904,680 steps) | 4 origins × 3 difficulties × 28 policies, invariants checked after every step, event choice and action |
| `methods.js` | 240 | Every extinction method × all 12 origin/difficulty cells |
| `monkey.js` | 160 full runs (plus a 10-game recheck) | Real intro → `frame()` loop → key, pointer, drawer, tab, speed, hold and World-report handlers → end modal → Play again, back to back on one page |
| `edge.js` | about 85 | Static data checks and targeted cases |

- **Policies in `fuzz.js`:** random, random-fast, cheapest, priciest, four single-tree-only, never buys (with and without ring taps), hoard-then-buy-everything, random and always-on Benchmarks hold, first / last / random event choice, look-ahead, illegal-buy abuser, and ten method-targeted.
- **Invariants, 0 violations in `fuzz.js` and `methods.js`:**
  - No NaN, Infinity or undefined anywhere in `G` or `ST`; no bad text in any modal HTML.
  - S, O, Al, R within 0–100; A and C within 0–1 with C ≤ A; compute never negative.
  - Day always +1; extinction progress monotonic and its method stable.
  - No exception thrown; every event had at least one enabled choice, and its rendered disabled state matched the rule.
  - The end modal appeared exactly once with a valid kind consistent with the meters.
- **Termination:** no softlock; the longest game was 1,029 steps and the shortest 350.
- **Reachability:** all 50 upgrades are reachable and were bought; all 19 events fired. `methods.js` started and won with every method (16–24 wins of 24 each).
- **Edge checks that passed:** locked, unaffordable and owned buys are refused with no state change; 2,000 × `newGame` is clean; the same seed on a fresh page and a used page gives identical final states in 12/12; the hidden backup survives exactly one shutdown; HTML in the name is escaped on the end screen; the share link is well-formed (inspected, not clicked).
- **Monkey violations:** only defects 1 and 2.

**Not covered:**
- Real-browser rendering, layout, z-order, canvas, audio and the `fx/` modules.
- Real-time timer behaviour; `frame()` was driven with fake time.
- The Oversight (defend) mode.
- The `window.claude.hot` snapshot and restore path.
- Firefox and Safari `maxlength` behaviour.

In the harness, ring tap and expiry effects in `fuzz.js` are replicated from `index.html:879` and `:932` rather than executed; `monkey.js` uses the real pointer handler.

Files are in `C:\Users\xl687\dev\hard-takeoff\tests\fuzz-ai\`:
- harness.js
- fuzz.js
- methods.js
- monkey.js
- edge.js
- repro-speed.js
- fuzz-report.txt
- fuzz-results.json
- methods-report.txt
- edge-report.txt
- monkey-out-a.txt
- monkey-out-b.txt

No existing file was edited and nothing was committed.