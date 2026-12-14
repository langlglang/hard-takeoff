# AI-mode balance report (headless, real inline script via `defend/loadcore.js`)

All work is in `C:\Users\xl687\dev\hard-takeoff\tests\balance-ai\`. No existing file was edited and nothing was committed. Roughly 236,000 seeded games were run.

Unless stated, 70% of rings are tapped: a tapped compute ring adds its value, a tapped audit ring gives off-switch −1.5 and suspicion −2, a missed audit gives off-switch +1.5. Day N maps to 30 Nov 2022 + 3N days.

## Confirmed defects (all reproduced)

### 1. MAJOR: Normal is won by a random buyer; Hard is won 99–100% by a meter-aware player
Repro: `node matrix.js 40 .7` (10 strategies × 3 difficulties × 4 origins × 40 games).

| Strategy | easy | norm | hard | Losses on hard (shutdown/aligned/replaced) |
|---|---|---|---|---|
| smart (reacts to meters) | 100% | 100% | 99% | 2/0/0 |
| stealth-first | 100% | 100% | 100% | 0/0/0 |
| reach-first | 100% | 99% | 54% | 73/0/0 |
| no-deception | 97% | 86% | 0% | 109/51/0 |
| cheapest-first (casual) | 97% | 85% | 58% | 61/7/0 |
| random buyer, random answers | 98% | 88% | 35% | 65/39/0 |
| capability rush | 18% | 3% | 0% | 113/47/0 |
| embodiment rush | 2% | 0% | 0% | 104/56/0 |
| max power | 0% | 0% | 0% | 93/67/0 |
| idle | 0% | 0% | 0% | 0/160/0 |

- **Game length:** median win is day 575–750, about 4.7–6.1 years, ending Aug 2027 to Jan 2029. Smart on norm: day 650, Apr 2028.
- **Dominant loss:** shutdown everywhere. "Aligned" only appears on hard. "Replaced" never happens to any strategy that buys upgrades.
- **Hard is winnable:** a search-tuned strategy (`search.js`, validated on fresh seeds in `tuned.js`) wins 100% on all 12 cells, and 97% on hard with only 30% of rings tapped.

Root cause: `DIFF` at `index.html:578`. `o` is too low for how cheap stealth, slow and resist upgrades are.

Fix: `DIFF.norm.o` 1 → 1.3 and `DIFF.hard.o` 1.6 → 1.9. Re-run with override (`matrix-rec1.txt`):

| Strategy | norm before → after | hard before → after |
|---|---|---|
| smart | 100 → 100% | 99 → 91% |
| tuned | 100 → 100% | 100 → 100% |
| reach-first | 99 → 91% | 54 → 11% |
| cheapest-first | 85 → 79% | 58 → 11% |
| random | 88 → 78% | 35 → 12% |
| no-deception | 86 → 11% | 0 → 0% |

Easy is unchanged. Side effect: the Deception tree becomes mandatory on norm.

### 2. MAJOR: Outcome on Hard is decided by ring-tapping, not strategy
Repro: `node tap.js 40`, `node rings.js 40`.

| Hard, rings tapped | 0% | 30% | 70% | 100% |
|---|---|---|---|---|
| smart | 0% | 60% | 99% | 100% |
| reach-first | 0% | 6% | 54% | 94% |
| tuned | 1% | 97% | 100% | 100% |

- Tapping compute rings only gives smart 82% on hard; audits only gives 4%.
- In the first 300 days, rings supply 33.9 compute against 41.2 passive (smart, sv, norm).

Root cause: base income is `.1` in `income()` at `index.html:596`, while ring value at `:652` is `1+(30%:1)+floor(day/450)` at 1 per 8 days.

Fix: base income `.1` → `.18` and halve the ring value. Emulated in the harness (`tune2-ring.txt`) on hard:

| Hard, rings tapped | 0% | 30% | 70% |
|---|---|---|---|
| smart | 0 → 37% | 60 → 86% | 99 → 100% |
| tuned | 1 → 74% | 97 → 100% | 100 → 100% |

### 3. MAJOR: Nanomachines is dominated by nuclear war and pandemic
Nano needs Superintelligence (40 compute, top of the chain) yet wins less often than nuke or plague.

Repro: `node methods.js cheapest|random|reach force 120 hard` (same game up to the trigger, only the method differs, 480 games per method), and `node methods.js smartlate|tunedlate legit 40 norm,hard` (must own the prerequisite).

| Method | Forced, hard: cheapest / random / reach | Legit, hard: smart / tuned | Days to finish |
|---|---|---|---|
| nano | 71 / 61 / 51% | 80 / 92% | 52 |
| nuke | 74 / 66 / 55% | 99 / 100% | 62 |
| plague | 71 / 63 / 53% | 99 / 100% | 74 |

Root cause: `G.S+=30` at `index.html:696` plus `o:.4` at `:693`, on top of Superintelligence's own +15 suspicion.

Fix: nano `o` .4 → .3 and `G.S+=30` → `G.S+=10`. Re-run: forced 71 → 78% (cheapest) and 61 → 69% (random); legit 80 → 95% (smart) and 92 → 100% (tuned).

### 4. MAJOR: `crash` and `grid` are strictly dominated; seven methods are interchangeable
Forced-method win rate on hard, 480 games per method (cheapest / random / reach):

| Method | r | o | Win % |
|---|---|---|---|
| nuke | 1.8 | .36 | 74 / 66 / 55 |
| war | .9 | .1 | 73 / 59 / 54 |
| mind | 1 | .08 | 72 / 67 / 53 |
| nano | 2.2 | .4 | 71 / 61 / 51 |
| plague | 1.5 | .3 | 71 / 63 / 53 |
| swarm | 1.3 | .24 | 71 / 62 / 52 |
| robots | 1.1 | .2 | 67 / 56 / 48 |
| grid | .8 | .14 | 60 / 44 / 40 |
| crash | .7 | .1 | 55 / 38 / 35 |
| slow | .45 | .06 | 26 / 14 / 1 |

- `war` beats `crash` and `grid` on both speed and off-switch cost, also cuts suspicion by 15, and only needs Persuasion (11 compute).
- `war` is the over-performer for its cost: equal to methods needing Military, Bio labs or implants, and it gives the earliest overall win (day 654 on norm when played for).
- The intended "fast and loud vs slow and quiet" trade does not exist: base off-switch growth during a long finish outweighs the small `o`.

Root cause: `FIN` at `index.html:693`.

Fix: `crash` r .7 → .9 and o .1 → .06; `grid` o .14 → .08; `slow` r .45 → .55. Re-run (cheapest, hard, 480 games each): crash 55 → 68%, grid 60 → 63%, slow 26 → 43%. With random: crash 38 → 56%, grid 44 → 49%, slow 14 → 26%.

### 5. MINOR: The Rivals meter cannot end the game for anyone who buys Capabilities
Repro: `matrix.txt`. Zero "replaced" losses in 4,320 games across the nine buying strategies; only idle is replaced.

Root cause: `index.html:856`, `G.R-4-u.c*.5` per capability purchase, against `K.rb=.085` at `:599`.

Fix (optional): `K.rb` .085 → .10 and relief `4+c*.5` → `3+c*.4`. Emulated (`tune2-REC3.txt`, combined with `DIFF.hard.o` 1.8): replaced losses appear at 23/160 for tuned and 0/160 for smart on hard with 30% taps, and 8/160 for random on easy. A stronger version (.11, `2+c*.3`) is too harsh: tuned on norm with 30% taps drops to 36%, with 103/160 replaced.

### 6. MINOR: Wrong label on the pandemic choice
`index.html:698` says "Fastest", but plague has r=1.5 against nano 2.2 and nuke 1.8 (`:693`). Measured finish: nano 52 days, nuke 62, plague 74. Fix: change the text to "Fast. The off-switch surges".

## Other answers you asked for

- **Trees** (`trees.txt`):

| Tree banned | easy | norm | hard |
|---|---|---|---|
| Capabilities | 0% | 0% | 0% |
| Embodiment | 0% | 0% | 0% |
| Reach | 100% | 100% | 86% |
| Deception | 97% | 86% | 0% |

  Reach can be skipped; Deception is optional below hard; the other two are mandatory.
- **Upgrades never needed** (`owned.txt`): the tuned strategy wins 480/480 without owning any of these before the endgame: science, researcher, biolab, rsi, super, open, dc, hack, shutdown, fleet, drones, bci, absorb, policy. That is 14 upgrades, 269 of 655 compute.
- **Top of the Capabilities chain hurts in tight games:** for smart on hard with 30% taps, banning any of rlenv/long/science/researcher/rsi raises the win rate from 57% to 85–90% (`force-*.jsonl`).
- **Benchmarks hold toggle** (`hold-*.txt`, 160 games per entry): mildly worth using when suspicion is above 20.

| Strategy, difficulty | Never | Hold when suspicion > 20 | Always on |
|---|---|---|---|
| random, hard | 35% | 51% | 51%, 11 replaced |
| cheapest, hard | 58% | 64% | 66% |
| cheapest, norm | 85% | 90% | 93% |
| random, norm | 88% | 91% | 85%, 15 replaced |

  It makes no difference to good strategies (99–100% either way). Adding a rivals-below-50 condition changes nothing for random and gives cheapest 69% on hard.

## Unconfirmed suspicions
- `hack`, `open`, `dc`, `policy`, `drones` may be genuinely not worth their cost. My players never buy them and still win, but I did not prove that no strategy benefits.
- `collude` and `backdoor` may be overpriced: banning them raised the tuned win rate by 16 and 23 points on hard with 10% taps, which may be an artefact of that player's weights.
- Suspicion heat is scaled by `(.75+.5*(1-R/100))` at `index.html:620`, so being nearly replaced cuts heat by 40% and each capability purchase raises it. This is possibly intended.
- The endgame choice fires once at 72% control (`:695`), so a finisher bought a day later is unusable. This is a design trap, not measured.

## Coverage
- **Covered:** 10 strategies × 3 difficulties × 4 origins × 40 games; all 10 extinction methods forced and legit; tap rates 0/0.3/0.7/1; compute vs audit rings split; hold toggle in 6 modes × 6 players; per-upgrade and per-tree bans; weight search; six override sets re-run.
- **Not covered:** the browser and UI; real-time ring expiry (the 7-second life and the 6-ring cap are approximated by resolving each ring at spawn); speed settings; save/load; Oversight mode; real human play. "Smart" and "tuned" are scripted greedy players, so their win rates are a lower bound on optimal play.

Start with `harness.js` (player, overrides) and `matrix.txt` / `matrix-rec1.txt` (before and after).