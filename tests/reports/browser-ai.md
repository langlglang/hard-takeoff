# Browser QA, AI mode (tests/browser-ai)

Tested in my own tab at 1280x800, 375x812, 375x667, 320x568, 812x375, 800x450, 768/1024 and intermediate widths. No console errors or uncaught exceptions in any flow. No horizontal page overflow at any size. No existing file was edited; the only file written is `C:\Users\xl687\dev\hard-takeoff\tests\browser-ai\audit.js` (in-page audit and sweep helper).

## CONFIRMED defects (all reproduced)

### 1. MAJOR: on phones the "Train" (buy) button is below the fold of the detail panel
- **Repro:** 375x812, open Upgrades, select any trainable node. The detail panel is capped at `max-height:44dvh` (357px) while its content is 410–486px, and the button is the last child.
- **Evidence:** forcing each of the 50 upgrades to be buyable in turn and measuring `#buyB` against the panel's visible bottom:

  | Viewport | Fully hidden | Partly hidden | Worst overshoot |
  |---|---|---|---|
  | 375x812 | 42 / 50 | 8 / 50 | 209px |
  | 375x667 | 50 / 50 | 0 | 273px |
  | 800x450 | 49 / 50 | 1 | 300px |
  | 812x375 | 50 / 50 | 0 | 375px |
  | 1280x800, 1366x650 | 0 | 0 | 0 |

  Screenshot at 375x812 of "Expert coding" shows title, tags and fact text with no button visible.
- **Root cause:** `index.html:163` (`#det{max-height:44dvh…}`) plus the button being appended last at `index.html:849`.
- **Fix:**
  ```css
  /* inside @media(max-width:760px), and also for short viewports */
  #det .buy{position:sticky;bottom:0;justify-self:stretch;z-index:1;box-shadow:0 -10px 16px #0a0f14}
  @media(max-height:520px){#det .buy{position:sticky;bottom:0}}
  ```
  Alternative: `#det .irl{order:9}` so the fact block comes after the button.

### 2. MAJOR: meter labels and values overlap between 761px and about 1100px wide
- **Repro:** any game at 768x1024, 900x700, 1024x768 or 1100x800; look at the six footer meters.
- **Evidence:** label text box intersects value box:
  - 761–768px: all six meters overlap by 7–11px (meter 56–57px wide).
  - 1024px: Adoption 11px, Control 3px, Suspicion 23px, Alignment 23px (meter 99px wide).
  - 1100px: Suspicion 14px, Alignment 17px.
  - 1280px: none.

  Screenshot at 1024x768 shows "SUSPICION" under "67%" and "ALIGNMENT" under "73%".
- **Root cause:** `index.html:48-50` and `:299-300`: six equal columns with label and value on one flex row. The stacked layout exists only at ≤640px (`:281`), and the two-row grid only at ≤760px (`:156`).
- **Fix:**
  ```css
  @media(min-width:761px) and (max-width:1180px){
    .m>div:first-child{flex-direction:column;align-items:flex-start;gap:0;white-space:nowrap}
    .m b{font-size:18px}
  }
  ```

### 3. MAJOR: the map collapses on small or short screens
- **Repro:** 375x667, train Sandbagging (adds the Benchmarks row to the header) and reach the "Finish it" phase (adds the Extinction meter).
- **Evidence:** `#mapw.clientHeight` at 375x667:
  - plain game: 207px
  - with Benchmarks button: 159px
  - with Extinction meter: 143px
  - with both: 95px (header 184px, footer 351px)

  At 812x375 (phone landscape) the map is 54px; at 320x568 it is 0px and the ticker is half covered. Rings cannot be tapped at those sizes.
- **Related:** the region info panel is 188px tall and 300px wide, so once a region is tapped it covers 87% of the map at 375x667 and is clipped at the top. At 375x812 it is 188px over a 304px map (240px in the endgame).
- **Root cause:** `#app` gives the map only the leftover row with no minimum; `.top` wraps to 3–4 rows (`index.html:20`, `:166`); the meters take 200–264px (`:157-161`); `#info` has a fixed size (`:39`).
- **Fix:**
  ```css
  @media(max-width:760px){
    #mapw{min-height:200px}
    .who{order:0;width:auto}            /* keep name on the brand row */
    #hold{height:36px;font-size:12px}   /* fits beside the speed buttons */
    .m{padding:4px 8px 6px}.m b{font-size:16px}
    #info{font-size:12px;padding:6px 8px;max-height:45%;overflow:hidden}
  }
  @media(max-height:480px){.meters{gap:4px 8px}.m .bar{display:none}}
  ```

### 4. MAJOR (accessibility): Space cannot activate any button outside a modal
- **Repro:** start a game at 2×, Tab to "Upgrades", press Space (real trusted key event).
- **Evidence:** speed went 2 → 0 and the drawer stayed closed; Enter on the same button opened it. In the drawer, Space on a focused control changed speed 0 → 2 instead of activating it. Control case: Space on "Back to the map" inside the World modal worked.
- **Root cause:** `index.html:874-875`: the global keydown handler calls `e.preventDefault()` and toggles pause for every Space unless the target is an INPUT.
- **Fix:**
  ```js
  document.addEventListener('keydown',e=>{
    if(modalOpen||e.target.closest('input,textarea,button,a,[role=tab]'))return;
    if(e.ctrlKey||e.metaKey||e.altKey)return;
    …
  ```
  The second line also fixes Ctrl+U opening the drawer (reproduced; no `preventDefault`, so it also clashes with view-source).

### 5. MAJOR (accessibility): no focus trap in any modal or the drawer; focus lost on close; Escape does nothing in modals
- **Repro:** open the World report and press Tab three times.
- **Evidence:**
  - Focus moves from `#wX` to the speed buttons behind the scrim. Tabbable elements outside the open modal: 7 on intro, 8 on World, 9 on the end screen.
  - Escape leaves the World report open.
  - After closing, `document.activeElement` is still the hidden `#wX`.
  - With an event modal open, activating "Upgrades" opens the drawer behind the scrim (z-index 20 vs 30), moves focus to `#drX`, and a purchase went through behind the event (`own=cot`).
- **Root cause:** `modal()` and `closeModal()` at `index.html:884-885` manage no focus; `openDr()` at `:862` has no `modalOpen` guard.
- **Fix:**
  ```js
  let lastF=null;
  function modal(html,focusSel){lastF=document.activeElement;$('#app').inert=true;$('#dr').inert=true; …existing… }
  function closeModal(){$('#mod').hidden=true;modalOpen=false;$('#app').inert=false;$('#dr').inert=false;lastF&&document.contains(lastF)&&lastF.focus()}
  function openDr(){if(!G||G.over||modalOpen)return; …;$('#app').inert=true}
  function closeDr(){$('#app').inert=false; …}
  // in the keydown handler, before the modalOpen return:
  if(modalOpen){if(e.key==='Escape'){const x=$('#wX,#tlX');x&&x.click()}return}
  ```

### 6. MINOR: closing the World report un-pauses a paused game
- **Repro:** set 2×, click Pause, click World, click "Back to the map".
- **Evidence:** speed 0 before, 1 after (not even the earlier 2×).
- **Root cause:** `index.html:864`: `resume=speed||resume` keeps a stale value when speed is 0, and `:866` always calls `setSpeed(resume)`.
- **Fix:** `const was=speed;setSpeed(0); … if(e.target.id==='wX'){closeModal();setSpeed(was)}`.

### 7. MINOR: event modal starts with no focus when its first choice is locked
- **Repro:** trigger backlash, attack, cable, replace, rival, jobs, treaty or retrain with 0 compute and no upgrades.
- **Evidence:** `document.activeElement` is BODY in 8 of 19 events; the next Tab lands behind the modal.
- **Root cause:** `index.html:884` focuses `#modc button`, which is the first, disabled, button.
- **Fix:** `const f=$(focusSel||'#modc button:not([disabled])')`.

### 8. MINOR: "How we got here" on the start screen discards the typed name
- **Repro:** type "MyTypedName", click "How we got here", click Back.
- **Evidence:** field shows a new random name ("Atlas-9"); origin and difficulty are kept.
- **Root cause:** `index.html:901` calls `showTimeline(intro)` and `intro()` re-rolls `nm` at `:891`.
- **Fix:** add `name:''` to `setup`; before the timeline do `setup.name=$('#nm').value`; in `intro()` use `value="'+esc(setup.name||nm)+'"`.

### 9. MINOR: stale ticker after "Play again"
- **Repro A:** lose to the off-switch, Play again, Start. The new headline "X finishes training…" is blue (`#tk.style.color` still `var(--blue)`, computed rgb(70,194,255)).
- **Repro B:** end a game whose last headline was a real event, Play again, Start. "Real event · source" is still visible and links to the old article (`https://openai.com/index/chatgpt/`) beside the fictional headline.
- **Root cause:** `start()` at `index.html:942` sets `#tk` text only; colour and source link are reset only inside `news()` (`:685`).
- **Fix:** in `start()` add `$('#tk').style.color='';tkSrc(G.news[0]&&G.news[0].k==='r'?G.news[0].u:'');`.

### 10. MINOR: end-screen headline overflows the card for wide names
- **Repro:** name "WWWWWWWWWWWWWW" (14 or more wide letters; maxlength is 18), reach any ending.
- **Evidence:** at 375px the card is 348 wide inside 342 with the h2 clipped by 6px; with 18 W's 443/342. At 1280px and 800px it is 657/623 and a horizontal scrollbar appears in the card (screenshot). Realistic names such as "DeepThought-9000XL" fit.
- **Root cause:** `.card h2` at `index.html:120` and `:290` has no wrapping for an unbreakable word.
- **Fix:** `.card h2,.who b{overflow-wrap:anywhere}`.

### 11. MINOR: boot cinematic shows the old brand
- **Repro:** start any game; the terminal header reads "HARD/TAKEOFF TRAINING RUN ####" while every other screen says MIS/ALIGNED.
- **Root cause:** `fx/cinema.js:196`.
- **Fix:** `add(brand, document.createTextNode('MIS'), el('i','','/'), document.createTextNode('ALIGNED'));`

### 12. MINOR: "Finish it" copy contradicts the numbers
- **Evidence:** "Release an engineered pandemic" is described as "Fastest", but under identical state it took 69 days, against 48 for nanomachines ("Almost instant") and 58 for nuclear war ("Very fast"). Rates are plague 1.5, nuke 1.8, nano 2.2.
- **Root cause:** `index.html:698` versus the `FIN` table at `:693`.
- **Fix:** change the text to `'Fast. The off-switch surges'`.

### 13. MINOR: contrast and touch-target failures (measured)
- "Shut out" chip in the World report: white on rgb(70,194,255) at 11px is 2.02:1 (`index.html:865`). Fix: `color:#04121c`.
- "Real today" chip (`.c-now`, `:94`) and node cost badges (`.cost`): white on rgb(255,61,36) at 11–13px is 3.53:1.
- Upgrades count badge `#upN` (`:67`): red on white at 13px is 3.53:1. Fix for both: use a darker red such as `#c9220d` for these small-text cases.
- `a.src` links are 21px tall: ability links on the end screen (the copy says "Tap an ability"), "Read the source" in the drawer, and the ticker's "Real event · source" (111x20). Fix: `a.src{display:inline-block;padding:10px 0}`.

## Unconfirmed suspicions
- **Balance:** my in-browser bot won 37 of 37 games across all 4 origins and 3 difficulties, in 611–816 days, and "Your replacement is ready" never fired. The bot collected every ring and audits never expired because it stepped via `__HT.step`, so this overstates a human player; the balance testers should check it.
- **Copy:** the timeline's last row says "Jan 2027 · Your model finishes training" while the game clock starts in Nov 2022 with "X finishes training".
- **Timeline Back button:** "Back" sits after 271 rows and is focused without scrolling, so mouse and touch users must scroll the whole list; a sticky Back would help.
- **Enter in the name field:** it does not start the game (verified), which may be intended.
- **Speed shortcuts:** key "3" selects the button labelled "4×", there are no "4" or "0" keys, and Space after pausing with the button resumes at the last Space-paused speed (read from code; the Space half was not exercised).
- **Missing wires:** prerequisites more than one tier apart have no wire (for example Lobbying → Blackmail), by the filter at `index.html:853`.
- **Map scroll on touch:** `pointerdown` on the scrollable mobile map selects a region or collects a ring at the start of a scroll drag (read from code; could not be exercised with a real touch drag).

## Coverage
**Covered**
- **Start screen:** all 4 origins and 3 difficulties toggle correctly; 10 name edge cases (empty, whitespace, HTML and script strings, quotes, emoji, RTL override, 40 characters) with no injection in the HUD, cinematic or end screen.
- **Timeline:** 271 rows, all https, all `target=_blank rel=noopener`.
- **Map and rings:** taps on all 11 regions plus ocean at 1280 and 375; compute ring, audit ring, miss just outside the hit radius, overlapping rings.
- **Keyboard:** Space, 1/2/3, U, Escape, Tab, Enter, Ctrl+U, 4 and 0, all with real key events.
- **Mute:** state, aria-pressed and localStorage persistence.
- **Drawer:** all 4 tabs, all 50 nodes selected, 60 jump buttons followed, wire counts, exact-cost and insufficient-cost buys, all 50 bought through the UI.
- **World report**, both reach-limit messages, shut-out display.
- **Events:** all 19 events × every choice in poor and rich states (128 modal runs), including locked and unaffordable choices.
- **Benchmarks toggle** and its numeric effect.
- **"Finish it":** all 10 methods played to a win, with the Extinction meter and 3 of 3 headlines each.
- **End screens:** all four, plus the exfil backup path; Play again; timeline round trip. Share links were inspected only, never clicked: `x.com/intent/tweet`, `noopener`, text at most 258 characters, ends with the game URL.
- **Stress:** 200 rapid clicks each on buy (spent exactly 6), tabs, speed, Benchmarks, mute and map taps, with state consistent afterwards.
- **Soak:** 37 full games (26,244 days, 636 event decisions through DOM clicks) with invariant checks each day: 0 errors, 0 NaN, 0 stuck modals.

**Not covered**
- The real pane width: the pane was hidden, so the unemulated viewport was 0x0 (the game did not throw at 0x0). I used 800x450, the pane's screenshot frame, instead.
- Real-time behaviour: animation frames stalled in the background tab, so ring expiry after 7 seconds, toast timing, HUD count-up, particle and cinematic visuals, and audio were not observed.
- "Copy result": it returned "Copy failed" because the background tab has no clipboard access, so the success path is untested.
- Real touch gestures, hover states, and focus-ring visibility.
- "Play as humanity" (the other mode).