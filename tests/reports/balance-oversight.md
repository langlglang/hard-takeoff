# Oversight balance report (headless, real `index.html` script + real `defend/sim.js`)

The shipped balance misses the targets, and a tuned set of constants (Config B below) hits them for the repo's own `balanced` bot on fresh seeds. About 240,000 full games were simulated, with zero timeouts or crashes. No game file was edited; everything is in `C:\Users\xl687\dev\hard-takeoff\tests\balance-oversight\`.

The main caveat: build order moves win rate more than the difficulty setting does, so any tuning only holds for the player it was tuned against.

## Confirmed defects (all reproduced; win % = aligned + shutdown)

Repro for any row: `node run.js --cfg cfg/base.json --pol <policies> --n 60`. "sensible" is the same logic as `POL.balanced` in `defend/balance.js`. "tdonly" is that player using only takedowns as regional actions.

### 1. MAJOR: difficulty and personality balance are off target
Shipped game, 200 games per cell, seeds 1001-1200:

| sensible | loud | sleeper | builder | swarm | all | spread |
|---|---|---|---|---|---|---|
| easy | 99 | 100 | 100 | 100 | 100 | 1 |
| norm | 73 | 98 | 94 | 76 | 85 | 25 |
| hard | 2 | 29 | 67 | 1 | 25 | 66 |

- Easy is unlosable, normal is at the easy target, and the hard spread is 66 points.
- Root cause for loud: its endgame starts earliest (day ~492 on hard) and it always picks `nuke`, the second-fastest ending (r=1.8).
- Root cause for swarm: its rollout starts latest (day ~783 on hard), and the game ends extinct around day 841.
- Tables: `defend/sim.js:30-34` (DIFF) and `:37-42` (PERS).

**Fix, Config B (`cfg/finalB.json`), tables only:**
```js
// sim.js:22-29  T
inc: .25, ringP: 1/22, sw: .45, swE: 50
// sim.js:30-34  DIFF
easy: { ai: 1.05, m: 60, race: 55, inc: 1.05 }, norm: { ai: 1.035, m: 55, race: 60, inc: 1 }, hard: { ai: 1.03, m: 50, race: 65, inc: .95 }
// sim.js:37-42  PERS
loud: inc .835, fin .5 | sleeper: inc 1.107 | builder: inc 1.629 | swarm: inc .724
// sim.js:75
const OVERRIDES = { c_offswitch: { need: 0 }, c_dcshutdown: { need: 25 }, c_chipkill: { need: 50 } };
```
`ai` is nearly flat here; the difficulty step comes from `m`, `race` and `inc`.

Result with Config B injected, 200 games per cell, fresh seeds 1001-1200:

| sensible | loud | sleeper | builder | swarm | all | spread |
|---|---|---|---|---|---|---|
| easy | 83 | 94 | 86 | 87 | **87** | 11 |
| norm | 59 | 69 | 58 | 59 | **61** | 12 |
| hard | 30 | 34 | 25 | 29 | **29** | 9 |

- **Other players under Config B:** tdonly wins 98/91/74 and casual 96/88/66.
- **Alternative, Config A (`cfg/final.json`):** tuned to the mean of three players (sensible, tdonly, casual). It uses `ai` 1.15/1.165/1.19 and PERS inc .72/1.175/1.73/.75. The panel mean is 86/64/28 with a per-personality panel spread of 10 or less. Individually, sensible gets 66/33/7, tdonly 96/82/48 and casual 95/76/29.

### 2. MAJOR: build order matters more than difficulty; Detection and audits are traps
- **Skipping Detection wins more.** `td_noDetect` scores 98% normal and 75% hard, against 93/54 for the same player with Detection (shipped, n=240 per row). Under Config B's sibling (Config A) it scores 99/85.
- **Leave-one-out:** banning any Detection root raises the hard win rate (`d_evals` +16, `d_dangereval` +14, `d_cot` +14, `d_redteam` +12). About 40 of 56 measures move the win rate by 3 points or less, which is within noise. Only `g_institutes`, `a_orgs`, `a_spec` and `a_rlhf` cost 15 points or more when removed (a banned root also bans its subtree).
- **Root cause:** `sim.js:303`, `gain = T.ev*(.12+F.evidence)*(.2+4.5*wC+...)`. While the AI controls nothing, the bracket is about 0.2, so even full Detection yields about 3 evidence per 100 days. Evidence reaches 100 on its own once control grows; a player who buys nothing reaches 67 by day 600 against loud.
- **Audits:** the repo bot audits 40-49 times a game (120-147 budget, about a quarter of its income) and scores 86/28, against 93/54 for the takedown-only player.
- **Fix tried, only partial:** changing the bracket to `(.9 + 3 * wC + .012 * heat)` narrows the hard gap between tdonly and `td_noDetect` from 21 points (54 vs 75) to 17 (68 vs 85). It needs a design change, not constants: for example, let Detection raise alignment speed or reveal copies.

### 3. MAJOR: the AI's clock barely responds to the player
- Normal, loud: the endgame starts on day 522 if the player does nothing, 554 for sensible, 563 for tdonly. That is 6-8% later.
- Slowing measures and harsh regional actions buy 30-60 days in a game of about 800. Outcomes are a race between alignment rollout and a nearly fixed clock.
- This makes win rate very steep in any input: p10-p90 game length within a cell is about ±5%, and cells flip between ~0% and ~100% on small changes.
- Where: `sim.js:291-292` (`T.sa`, `T.sc`) and `:297`.
- No constant fix was validated. Suggested: raise `T.sa`/`T.sc`, or add a per-game random factor of ±10% to the AI income at `:297` to soften the cliff.

### 4. MAJOR: funding rings decide games
Shipped normal, sensible player by tap rate:

| tap rate | 0% | 25% | 50% | 75% | 100% |
|---|---|---|---|---|---|
| win % | 27 | 52 | 75 | 86 | 94 |

- On hard the range is 2% to 42%.
- Rings are only 15-22% of total budget, but about 26% of early income (`T.ringP` 1/11 against `T.inc` .23 at `sim.js:23`).
- Funding rings carry it: fund-only tapping scores 81, incident-only 30, no taps 27.
- **Fix:** `ringP: 1/22, inc: .25` (in Config B). Ring share drops to about 9%, and the normal 0%-vs-100% swing drops from 67 points to 58 (20 vs 78). The rest of the swing is defect 3.

### 5. MAJOR: the off-switch path is dead for the balanced player
- Shipped: 0 shutdown wins in 2,400 sensible games; the switch armed in 1 of 720. `nofire` gives identical results to sensible.
- Cause: `T.sw` .42 with the race penalty takes 350+ days even at full investment. `c_chipkill` needs 70 evidence and `c_offswitch` is gated for the first ~110-145 days.
- **Fix** (in Config B): `sw .45, swE 50` plus the three `need` overrides. Shutdown becomes 9/6/2% of sensible games (easy/normal/hard) and 39/40/30% for tdonly.
- A stronger setting (`sw .6-.7`) makes shutdown 23-64% of outcomes, but then needs much faster AI to compensate.

### 6. MINOR: harsh regional actions lower the win rate
Added one at a time to the takedown-only player (shipped, normal/hard, n=240 each):

| regional actions used | normal | hard |
|---|---|---|
| takedown only | 93 | 54 |
| + data-centre shutdown | 85 | 43 |
| + robot limits | 88 | 40 |
| + restrict | 77 | 35 |

- These were used only when not forced.
- Takedown is the only action that matters: removing it from the full player drops normal from 86 to 67 and hard from 28 to 4.
- Where: `sim.js:207-212`. No fix was tested; the effects need to be stronger or the costs lower.

### 7. MINOR: evidence gating does not constrain play after the opening
- Evidence peaks at 97-100 in every normal and hard game. The highest `need` is 70.
- The only gate that ever binds for the sensible player is `c_offswitch` (need 15), for about 126 days.
- Forcing never helps: the forcer scores 82 against 86 on normal and 20 against 28 on hard.
- Evidence acts mainly as an income multiplier, `(1 + S/50)` at `sim.js:391`.

### 8. MINOR: one tree dominates, two are near dead weight
- Alignment alone scores 89% on normal and 41% on hard, which beats the full sensible player on hard (28).
- Without Alignment: 46 and 2. Without Governance: 63 and 13.
- Without Containment: 84 and 30, which is no different from having it.
- Detection alone and Governance alone score 0%.

### Game length (shipped, sensible)
- Average 718 / 828 / 805 game days on easy / normal / hard.
- Per-personality p10-p90 runs from 603-679 (loud, easy) to 893-979 (sleeper, hard).
- A player who uses no regional actions drags games out to 1,130 days on average, up to 1,742.
- "Harsh" play is defunded by day ~120; random play is defunded 84-94% of the time, around day 520.

## Unconfirmed suspicions
- New hidden copies keep seeding after a partial shutdown (`sim.js:324` has no `D.lab` check), so a shutdown win may turn into endless takedowns. I did not isolate it.
- Always picking the most popular event choice (`evpopular`) matches or beats the weighted choice on normal (90 vs 86), so event mandate rewards may be too generous. This is within about 1.5 standard errors.
- Scarcer evidence plus 30% cheaper Detection (`cfg/v2b.json`) did not rescue Detection. It was tested only together with other changes.

## Coverage
- **Covered:** 30+ scripted strategies × 3 difficulties × 4 personalities at 60 games per cell, and 200 per cell for validation. This includes tap-rate, regional-action, tree and event ablations, a 56-measure leave-one-out, and an automatic tuner (`tuner.js`).
- **Not covered:**
  - Browser UI and real-time ring expiry (rings are resolved instantly by probability).
  - Human play.
  - `defend/defend.js`.
  - Leave-one-out and ablations under the tuned configs.
  - Config A/B validation beyond 200 games per cell (about ±3.5 points per cell).

Re-run the Config B validation with `node run.js --cfg cfg/finalB.json --pol sensible,tdonly,casual --n 200 --seed0 1001`.

Files are in `C:\Users\xl687\dev\hard-takeoff\tests\balance-oversight\`:
- lib.js
- run.js
- tuner.js
- detail.js
- cmp.js
- tune.sh
- cfg\finalB.json
- cfg\final.json
- out\