## CONFIRMED DEFECTS (Oversight mode, browser)

No critical defects and no console errors or exceptions in any flow. Three major, the rest minor.

### 1. MAJOR — HUD meter labels are cut off at every width from 761px to about 1700px
- **Repro:** Start Oversight at 1280x800. Footer reads "AI ADOP…", "AI CONT…", "EVIDEN…", "MAND…", "ALIGNM…", "OFF-SW…" (seen in screenshot).
- **Evidence:** label px available / needed, with real HUD values such as "11–69%" and "Armed" written into the value cells by hand (frames stalled in the background tab):

  | Width | Labels clipped | "AI control" label |
  |---|---|---|
  | 761 | 7 of 7 | 0 / 83 |
  | 820 | 6 | 10 / 83 |
  | 1100 | 1 | 80 / 83 |
  | 1280 | 6 | 22 / 83 |
  | 1366 | 4 | 34 / 83 |
  | 1440 | 4 | 45 / 83 |
  | 1600 | 2 | 68 / 83 |
  | 1700 | 1 | 82 / 83 |

  375 and 320 are fine. With live values at 1280, 5 of 7 were clipped.
- **Root cause:** `defend/defend.css:11` and `:17` put seven meters in one row (or four per row at 1100 and below) beside the two footer buttons, and `:14` forces `nowrap` with ellipsis.
- **Fix** (injected and checked: 0 clipped at 761, 820, 1024, 1101, 1180, 1280, 1440; footer grows 83 to 103px at 1280):
  ```css
  @media(min-width:761px){#dmeters .m>div:first-child{flex-direction:column;align-items:flex-start;gap:0}}
  ```

### 2. MAJOR — On a phone the region box swallows the map and blocks taps
- **Repro:** 375x812, tap any region.
- **Evidence:** `#info` is 320x194 over a 313px-tall map and takes pointer events; 608 of 1116 sampled map points hit the box. It gets worse late in the game:

  | State | Top bar | Footer | Map height | Map covered by box |
  |---|---|---|---|---|
  | Normal | 136 | 295 | 313 | 61% |
  | Off-switch armed (mute button wraps to its own row) | 186 | 295 | 294 | 66% |
  | Armed + Extinction meter | 186 | 359 | 230 | 84% |
  | Armed + Extinction + Fix rollout | 186 | 424 | 166 | 93% (480 of 612 points blocked; box top at y=183 overlaps the ticker) |

  Rings and regions under the box cannot be tapped, and F is not available on a phone.
- **Root cause:** `defend/defend.css:61` sets `body.def #info{pointer-events:auto}` (AI mode uses `none`); `:16`/`:18` give `#dF` and `#dX` a full row each; `#dfire` (`defend.js:55`) adds a wrapping top-bar item.
- **Fix** (first two rules injected and checked: blocked points 608 to 39, "Act here" still works):
  ```css
  body.def #info{pointer-events:none}
  body.def #info #iAct{pointer-events:auto}
  @media(max-width:760px){#dmeters #dF,#dmeters #dX{grid-column:span 3}}  /* untested: share one row */
  ```

### 3. MAJOR — Forcing a measure or action that costs more mandate than you have ends the game in one tap, with no warning
- **Repro:** Mandate 6%, Governance, Chip Export Controls. Note says "it will cost 11 mandate"; the button "Force through for 10 budget" is enabled. One click gives "The institute was closed."
- **Evidence:** over = defunded, M = 0. Region sheet does the same: "Shut down data centres without proof … 60 mandate" stays enabled whatever the mandate is.
- **Root cause:** `defend/sim.js:195` (`quote.ok`) and `:217-218` (`action.ok`) ignore the mandate cost; `:199` and `:232` then call `end('defunded')`. `defend/defend.js:193-194` and `:158` show no fatal warning.
- **Fix:**
  ```js
  // sim.js quote(): add  fatal: c.mc >= g.def.M
  // sim.js action(), after the budget check:
  if (!a.why && a.mc >= D.M) a.why = 'This would cost your whole mandate';
  // defend.js tree(), before the buy button:
  (q.mc >= g.def.M ? '<p class="dnote">This costs ' + q.mc + ' mandate. You have ' + Math.floor(g.def.M) + '. It would close the institute.</p>' : '')
  // and disable #buyB when q.mc >= g.def.M
  ```

### 4. MINOR — Two taps on "Restrict deployment" restrict and then immediately lift
- **Repro:** Europe sheet, two clicks at the same point (hit-tested with `elementFromPoint`; the tool's own double-click registered once).
- **Evidence:** click 1 hits "Restrict deployment without proof": budget 38.8 to 33.8, mandate 52 to 35, restricted. Click 2 hits "Lift the restrictions": mandate +1, not restricted. Net loss 5 budget and 16 mandate.
- **Also:** the sheet scrolls back to the top after every action. At 375x812 it is 1254px tall in a 779px card; "Shut down data centres" sits at y=817 and "Take down the rogue copy" at y=1015. Scrolled to 475, one action, scrollTop = 0, buttons shift about 51px.
- **Root cause:** `defend/defend.js:160-163` re-renders the sheet in place, with the toggle at the same spot; `index.html:884` resets `scrollTop`.
- **Fix:**
  ```js
  let actT = 0;   // beside depC
  // in the handler: if (performance.now() - actT < 450) return; ... actT = performance.now();
  // in regionSheet: const st = note ? $('#modc').scrollTop : 0;  H.modal(...);  $('#modc').scrollTop = st;
  ```

### 5. MINOR — Wires run across other measures' names and tags
- **Evidence:** 12 of 37 wires at 375px (detect 2, align 2, govern 3, contain 5) and 7 of 37 at 1280px (1, 1, 2, 3) pass over another node's name or tag. Seen in screenshots: Danger Tests to Trap Scenarios crosses "Thought Reading"; Chip Tracking to On-Chip Kill Switch crosses the "Market And Grid Breakers" tag.
- **Root cause:** `defend/defend.js:199-200` bends each curve at the midpoint between the parent icon's bottom and the child icon's top, which is where the parent row's labels sit.
- **Fix** (simulated by rewriting `#wires` in the page: crossings 12 to 0, row gap is 26px):
  ```js
  const pos = id => { const u = tr.querySelector('[data-u="' + id + '"]'), e = u && u.querySelector('.nd'); if (!e) return null;
    const r = e.getBoundingClientRect(); return [r.left - o.left + r.width / 2, r.top - o.top, r.bottom - o.top, u.parentNode.getBoundingClientRect().bottom - o.top]; };
  // ... const y0 = a[3], mid = (y0 + b[1]) / 2;
  '<path d="M' + a[0] + ' ' + a[2] + 'V' + y0 + 'C' + a[0] + ' ' + mid + ' ' + b[0] + ' ' + mid + ' ' + b[0] + ' ' + b[1] + '" …/>'
  ```

### 6. MINOR — 23 of 60 prerequisite links have no wire; 11 locked measures look like free roots
- **Evidence:** undrawn links: detect 4 of 14, align 8 of 16, govern 6 of 17, contain 5 of 13. Nodes with no incoming wire at all: Brain Scans, Mind Dials, Anti-Scheming Training, Off-Switch Acceptance, AI Safety Researchers, Mandatory Safety Testing, Cloud Customer Checks, Tested Off-Switch, Infrastructure Cyber Defence, Chip Tracking, Air-Gapped Vault.
- **Root cause:** `defend/defend.js:199` only draws links between adjacent tiers.
- **Fix:** in the node template at `defend.js:187`, show the missing prerequisite count on locked nodes: `(q.req.length ? '<span class="chip c-spec">Needs ' + q.req.length + '</span>' : chip)`. Or draw skipped links dashed.

### 7. MINOR — "Hunting hidden copies" button stays in the top bar after a shutdown win
- **Repro:** throw the switch, take down the last copy. End screen shows, and `#dfire` is still visible (171x40) reading "Hunting hidden copies".
- **Root cause:** `defend/defend.js:127` sets `fb.hidden = false` without checking `g.over`.
- **Fix:** `fb.hidden = !!g.over;`

### 8. MINOR — Region selection from Oversight carries into the next AI game
- **Repro:** finish Oversight with a region selected, Play again, Play as the AI, start.
- **Evidence:** reproduced twice (`sel` = 4, then 5): the new AI game opens with that region highlighted and its box filled in. "Tracking ORACLE-7" also stays in the header behind the AI start screen. Everything else restores correctly (brand, Upgrades, tabs, Compute, aria labels, red colours, meters, `#info` pointer-events, body class).
- **Root cause:** `defend/defend.js:81-86` `exit()` does not clear `H.sel` or `#mName`.
- **Fix:** add `H.sel = -1; $('#mName').textContent = 'Untrained model';` in `exit()`.

### 9. MINOR — "What you missed" entries are written in the AI's voice
- **Evidence:** "Oct 2025: Blackmail — You read everyone's email. Use it." and "Poison your successor — Slip your goals into the data the next model learns from." All 12 hidden abilities read this way. The share text inherits it: "What I missed: poison your successor, blackmail…".
- **Root cause:** `defend/sim.js:380` reuses `UI[l.id].d`, the AI-mode description.
- **Fix:** `s: HINT[l.id] ? 'The only sign was a headline: ' + HINT[l.id] : 'There was no public sign.'`, or add a third-person map next to `HINT`.

### 10. MINOR — Share text can exceed X's 280 limit
- **Evidence:** 600 headless games with real names: 5 over the limit, max 284 (text + space + 23 for the link).
- **Root cause:** `defend/defend.js:271-273`.
- **Fix:** `if (tw.length > 256) tw = tw.replace(' Can you do better?', '');`
- **Also checked:** href is `https://x.com/intent/tweet?text=…`, `target=_blank rel=noopener`, never clicked.

### 11. MINOR — Event choice handler stays live after the modal closes
- **Repro:** three `element.click()` calls on one choice ("Accept the new name": Budget +10, Mandate +5, Race +4).
- **Evidence:** budget 16.8 to 46.8, mandate 55 to 70, race 60.7 to 72.7. Only reproduced with scripted clicks; a real pointer cannot reach the hidden button.
- **Root cause:** `defend/defend.js:228` leaves `#modc.onclick` set; `defend/sim.js:352` `choose()` has no once-only guard.
- **Fix:** `if (!sim.choose(e, +b.dataset.c)) return; $('#modc').onclick = null;`

### 12. MINOR — Fund button is below the fold on a phone
- **Evidence:** at 375x812 the drawer header takes 163px, the tree 292px, and the detail pane 357px with 417–462px of content. `#buyB` sits at y=811–856 on all four tabs, so it needs a scroll inside the pane.
- **Root cause:** `defend/defend.js:190-194` puts the button after the fact box.
- **Fix:** render the button before `.irl`, or `#det .buy{position:sticky;bottom:0}`.

### 13. MINOR — Small touch targets, no focus trap (both shared with AI mode)
- "Read the source" links are 21px tall (drawer, events, World report, end list); ticker "Real event · source" is 111x20.
- `#mod` has no `role="dialog"` or `aria-modal`, the background is not inert (7 focusable controls behind an open sheet), and Escape does not close region, World or off-switch sheets (`index.html:884`, `:874`).

## UNCONFIRMED / DESIGN QUESTIONS
- `defend.js:240` plays the blue win flash and shake before checking the result, so a sabotaged switch probably flashes "win". State change confirmed (O=70, mandate −10); flash not observed.
- A partial shutdown announces "3 copies are still running" while the HUD says "2 rogue copies found", which leaks the hidden count (`sim.js:247-248`). Possibly intended.
- Failed takedown says "The copy had moved" but the copy stays in the same region (`sim.js:231`, code reading only).
- Copy nits seen: "0 of the 0 measures I used are real today", "1 of the 1 measures … are", "0 of 0 hidden tricks caught" next to "You caught everything".
- The game keeps running under the 3.6s boot cinematic (speed set to 1 before it starts). I skipped it every time, so impact not measured.
- At 739x462 the map is only 102px tall; AI mode is the same, so it is the base layout.
- At 375px the ticker shows about one word of news when a source link is present (81px of 778); also AI mode.
- Contrast: only marginal misses measured (4.2–4.3:1 against the lightest gradient stop; "Real today" chip 3.5:1 at 11px).

## COVERAGE
- **Viewports:** 1280x800, 375x812 and pane width (739x462) for flows; 761 to 1920 and 320x568 for the HUD scan.
- **Games:** 8 browser games driven through real DOM clicks, keys and `HTDefend.sim.step()`; 900 headless games for share text and soft-locks (0 errors, 0 events with every choice locked).
- **Flows that passed:**
  - Mode picker both ways, all three difficulties (selection survives the timeline and Play again), "How we got here".
  - Boot cinematic appears, takes focus, and closes via `DEFCinema.skip()` or its timer.
  - Fogged control range; danger state on Mandate and Extinction.
  - Region box and sheet on 6 regions: audit with cooldown, restrict and lift, limit robots, take down a copy, disabled and no-budget states, forced "without proof" variants.
  - Blue and red rings by pointer and by F.
  - All four drawer tabs: buy (11 rapid clicks gave 1 purchase), forced-measure warning, locked nodes with jump buttons, U and Escape.
  - World report rows opening the region sheet.
  - Decisions with tree-locked and budget-locked choices (disabled, no effect).
  - Off-switch sheet: not ready, ready, sabotaged, partial then hunting copies.
  - All four endings with stats, chart, personality, "What you missed" and "And N more", timeline round trip, Play again.
  - Return to AI mode.
  - Resume from serialized state, mid-game and after game over.
  - Stress: 11 rounds of 15–20 mixed actions before the game ended defunded; no NaN, no out-of-range values, no errors.
- **Not covered:**
  - Skipping the boot cinematic by key or click (my one Escape press did not skip it and I did not retry; the ending-cinematic Skip click found the overlay already gone).
  - Real-time pacing, ring expiry, animations and audio (background tab stalls frames).
  - Screenshots at 375px for the first half of the session, and for the pane-width and HUD-scan passes (pane not displayed); those rely on DOM geometry.
  - "Shut down data centres" was read and checked for cost and state but not executed in the UI.
  - "Copy result" (would overwrite the clipboard) and share-link navigation.
  - Reload-resume in a plain browser: there is no saved game without `window.claude.hot`, so it was exercised through `HTDefend.resume()` only.
  - Real touch input, Safari and Firefox.

Files are in `C:\Users\xl687\dev\hard-takeoff\tests\browser-oversight`:
- share-and-tree-checks.js
- browser-snippets.js

No existing file was edited, nothing committed, both tabs closed, viewport emulation cleared.