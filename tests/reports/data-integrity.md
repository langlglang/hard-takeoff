# Data and content integrity report (`tests/data-integrity/`)

No critical or major defects in the data tables. 12 confirmed defects (2 major, 10 minor), with 3 further inconsistencies listed under unconfirmed suspicions. No content URL is proven broken; 29 are blocked or timed out. No existing file was edited; everything I wrote is in `C:\Users\xl687\dev\hard-takeoff\tests\data-integrity\`.

## Confirmed defects

**1. MAJOR: flipped-mode intro says "You now direct <the AI's name>"**
- Repro: start "Play as humanity" and click "Open the institute". The briefing overlay reads `You now direct Mirror-4` while the HUD reads `Tracking Mirror-4`.
- Evidence: `xss2_results.json`, row `def-boot`.
- Cause: `defend/defend.js:108` passes the AI model's name (`g.name`) to `DEFCinema.boot`, and `fx/defcinema.js:277` prints it under "You now direct". The intended default at `defcinema.js:504` is `'The Institute'`.
- Fix (`defend.js:108`): `if (!fx('DEFCinema', 'boot', 'The AI Safety Institute')) {}`

**2. MAJOR: AI-mode boot cinematic shows the old brand "HARD/TAKEOFF"**
- Repro: start any AI game. The overlay text is `HARD/TAKEOFF TRAINING RUN 7294`; the page brand is `MIS/ALIGNED`.
- Cause: `fx/cinema.js:197`.
- Fix: `add(brand, document.createTextNode('MIS'), el('i', '', '/'), document.createTextNode('ALIGNED'));`

**3. MINOR: endgame option "Release an engineered pandemic" is labelled "Fastest" but is third fastest**
- Evidence: `FIN` rates are nano 2.2 ("Almost instant"), nuke 1.8 ("Very fast"), plague 1.5 ("Fastest"), swarm 1.3 and robots 1.1 ("Fast").
- Cause: `index.html:698`.
- Fix: `d:'Fast. The off-switch surges'`

**4. MINOR: lone-surrogate name crashes the end screen**
- Repro: set `#nm.value = 'a' + '😀'.repeat(9)`, start, then reach any ending.
- Evidence: `G.name.length` is 18 and ends in a lone high surrogate; `end()` throws `URIError: URI malformed`; `G.over` is set but the modal never opens, so the game is stuck (`xss_results.json`, `emoji-split/lose`).
- Reach: Chrome's own typing path truncated safely to 17, so this needs a path that bypasses `maxlength` (script, autofill, or possibly IME, which I did not test).
- Cause: `index.html:902` `.slice(0,18)` cuts UTF-16 units, and `:918` calls `encodeURIComponent(share)`. `defend.js:282` has the same call.
- Fix (`:902`): `const n=[...($('#nm').value.trim()||nm)].slice(0,18).join('').slice(0,18).replace(/[\uD800-\uDBFF]$/,'');`

**5. MINOR: 18-character wide names overflow the end-screen heading**
- Repro: name `WWWWWWWWWWWWWWWWWW` (typed normally, legal length).
- Evidence:

| Viewport | Heading text right edge | Modal right edge | Modal scroll width / client width |
|---|---|---|---|
| 1200 px | 938 | 920 | 657 / 638 |
| 375 px | 460 | 359 (viewport 375) | 443 / 341 |

- `M`×18 at 375 px also overflows (373 vs 359). Emoji×9 and Arabic names fit.
- Cause: `#modc h2` has `overflow-wrap: normal`.
- Fix (CSS): `#modc h2{overflow-wrap:anywhere}`

**6. MINOR, latent: model name reaches `innerHTML` unescaped on the flipped-mode "defunded" screen**
- Repro: `HTCore.G.name='<b id=__inj>x</b>'`, then run out of mandate.
- Evidence: `#__inj` exists in the DOM; with `<svg onload=…>` an `<svg>` element is created inside `p.big` (`xss3_results.json`).
- Reach: not reachable by a player today, because flipped-mode names come only from `NAMES`.
- Cause: `defend/defend.js:269` (`' + nm + ' already controlled '`).
- Fix: use `H.esc(nm)` there.
- All four AI-mode endings were clean across 16 hostile names (62 end screens): no injected element, no handler fired, and the share link encoded the name correctly.

**7. MINOR: 8 duplicate headline pairs in `REAL`, two of them self-contradictory**
- All 16 show as adjacent rows in "How we got here".
- Evidence: over 300 seeded games, both halves of a pair appeared in the same game 179 times (`plan.js`).
- Contradictory pairs:
  - #54 / #55 (Altman firing): "returned as CEO 12 days later" vs "returned within five days".
  - #258 / #260 (Anthropic IPO at $83 a share): "raised about $81.3 billion" vs "gross proceeds of about $93.5 billion".
- Plain duplicates: #59/#60 (NYT lawsuit), #101/#103 (SB 1047 veto), #120/#122 (Nvidia and DeepSeek, also tagged with different `kind`), #137/#139 (Take It Down Act), #152/#155 (Pentagon $200M contracts), #240/#243 (Pentagon blacklisting ruling).
- Fix: delete #55, #60, #103, #122, #137, #155, #243, #260, and reword #54 to "he was back within five days".

**8. MINOR: two "future" headlines have already happened according to the game's own facts**
- `FUT` 596, "A country appoints an AI system as a cabinet adviser", contradicts `U.officials` and `REAL#166` (Albania put Diella in its cabinet, Sept 2025).
- `FUT` 545, "AI system proves a decades-old maths conjecture with no human help", sits against `REAL#224` (OpenAI model disproved Erdős's 1946 conjecture, May 2026).
- Cause: `index.html:680`.
- Fix: replace with, for example, "A country hands a full ministry to an AI system." and "AI system resolves a Millennium Prize problem."

**9. MINOR: timeline says the model finishes training in "Jan 2027", but the game starts in Nov 2022**
- Evidence: day 0 is `Nov 2022` and the ticker reads "<name> finishes training"; the same modal says "The game starts in November 2022"; "present day" is `Dec 2026`.
- Cause: `index.html:911`.
- Fix: change the last row to `<span class="num">Dec 2026</span><span>Present day.<small>Everything after this in the game is speculation</small></span>`.

**10. MINOR: a real headline is scheduled after "present day"**
- Evidence: `realPlan()` always puts a Dec 2026 headline on day 495, while `PRESENT` is 492 and the day-492 toast says everything after is speculation (300 of 300 games).
- Cause: `index.html:682`.
- Fix: `out.push([Math.min(PRESENT-1,Math.max(1,Math.round(...))),i])`

**11. MINOR: two measures share the name "Chip Tracking"**
- `d_chips` (Detection) and `c_chiptrack` (Containment) in `defend/data.js`, sourced from `research/defend_measures_*.json`. They are indistinguishable in the end-screen list.
- Fix: rename `c_chiptrack` to "Chip Usage Reports".
- Related: two source URLs are each reused by two measures (RAND RR-A2849-1 by `d_weights` and `c_weightsec`; the SB 53 page by `d_incident` and `g_whistle`).

**12. MINOR: copy and style inconsistencies (no outright typos found in 2,253 strings)**
- Date format: 9 facts in the detect/align measures use "September 29, 2025" style; 33 strings elsewhere use "29 September 2025". SB 53 appears both ways (`d_incident` vs `g_whistle`). The 9 are `d_incident`, `d_dangereval`, `d_whistle`, `d_audit`, `d_weights`, `d_interp`, `d_sae`, `a_steer`, `a_auto`.
- Month names: "Sept" in 12 strings vs "September" in 13; "Jun 2025" (`hack`, `leverage`) vs "June 2025" (`absorb`); "Jul 2025" (`backdoor`) vs "July 2026" (`rfm`, `chat`).
- Spelling is mixed British and American:

| British (count) | American (count) | American-side examples |
|---|---|---|
| centre(s) 18 | center(s) 19 | `U.dc`, `EV.jobs`, `FUT#5`, `MS#12/13`, `REAL#123` |
| behaviour 5 | behavior 4 | `EV.whistle.b`, `d_redteam`, `a_rlhf`, `a_orgs` |
| defence 6 | defense 2 | |
| maths 5 | math 1 | "Math Safety Proofs" |
| adviser 4 | advisor 1 | |
| -ise forms (several) | sexualized, annualized, unauthorized, specialized, modeled, organization | `REAL#187`, `#238`, `#250`, `d_chips`, `d_dangereval`, `U.enterprise` |

- Apostrophes: 133 data strings use straight `'`, 29 use curly `’`. The straight ones are the SRC-supplied facts, e.g. "Apple's", "can't" in `U.home`.
- Undisclosed effect: `EV.eval` "Sandbag it" says "Look harmless. Alignment research −5%" but `go()` also applies Suspicion −2 (`index.html:738`). Correction: "Alignment research −5%. Suspicion −2".
- Grammar:
  - Share text reads "1 of the 1 abilities I used already exist" and "1 of the 1 measures I used are real today" when the count is 1 (`index.html:915`, `defend.js:273`).
  - `defend.js:256` "the less hubs comply" should be "the less the hubs comply".
  - `DEFe.ai_builds_ai.fact` "…about 50 minutes, half the time." should be "…about 50 minutes, with 50% reliability."
  - `DEFe.companion_suit.fact` "alleging its chatbot" should be "alleging Character.AI's chatbot".

## URLs

388 unique URLs (470 references) checked; full results are in `urls.csv`.

- **OK:** 357.
- **Broken (404 / 410 / DNS):** 0 content links. The only 404s are the two font preconnect origins, where a root 404 is expected.
- **Blocked, not proven broken:** 29.
  - 403 (22): axios.com (REAL#251), jamanetwork (#22), nber.org (#20), ai.mil (`U.gov`), bloomberg ×3 (#70, #107, #203), coe.int ×2 (`g_treaty`, #100), dawn.com ×2 (#113, #200), healthcaredive (#57), hpcwire (#102), imf.org (`U.finance`), iso.org (`c_robots`), npr.org ×2 (#1, #61), sec.gov PDF (`flash_crash`), upi.com (#220), utilitydive ×3 (#111, #231, #268).
  - 400 (2): ai.meta.com ×2 (#34, #97).
  - Timeout (2): mckinsey.com (`U.enterprise`), orrick.com (#137).
  - TLS closed (3): submarinenetworks.com ×3 (#126, #160, #197).
- A soft-404 pass over the 357 OK pages (`url_titles.csv`) found no "not found" titles; one page (orrick, #236) returned an empty body.

## Unconfirmed suspicions

- `U.fake` says Claude 3 Opus complied in "about 12% of cases"; the `align_faking` event says "14% of the time" for the same experiment. From memory the paper has 14% compliance and 12% alignment-faking reasoning, so `U.fake` likely conflates them; not checked against the source.
- `U.persuade` gives "64% of debates"; `mass_persuasion` gives "820 participants, 81.7% higher odds". These look like the journal and preprint versions of one study.
- `REAL#209` dates the Pentagon "supply chain risk" label to 2026-03; #240 says it happened "in February".
- `g_pause` says "over 31,000 signatures" and `pause_letter` says "more than 30,000" for the same letter.
- `REAL#214` is dated 2026-04 but its source URL is dated 2026/09/17; the text is consistent, so the date is probably just the event date.
- I could not fact-check content dated after mid-2026 (e.g. GPT-6 Astra, Anthropic IPO, the Counterpoint and METR Nov–Dec 2026 figures).
- `REG.nb` is asymmetric (`sasia→na`, `oceania→jk`) and `nbi` is never read: dead data, no gameplay effect.
- `U.policy` is the only upgrade with no source URL ("No public example").

## Coverage

**Covered**
- Table extraction: `U` 50, `SRC` 43, `REAL` 270, `EV` 19 (58 choices), `FUT` 16, `FIN` 10, `REG` 11, `CAB` 20, `ICON` 50, `ORIG` 4, `NAMES` 10, `FILL` 13, `MS` 23, `DEFDATA` 56 measures and 27 events (87 choices), plus the `sim.js` cross-references.
- `validate.js` came back clean on:
  - IDs and fields: no duplicate ids; no missing or empty fields; every upgrade has an icon and all but `policy` a URL.
  - Requirements: all requirement ids resolve; no cycles.
  - Events: event costs match their text and `go()`; no event lacks a free choice.
  - Endgame: `FIN` matches the endgame choices and `FIN_REQ`.
  - Dates: all are `YYYY-MM`, in order, none after 2026-12.
- Text-length scan: `c_cyber`'s 28-char name and `c_biosec`'s 75-char source exceed my thresholds; I did not check either for visual overflow.
- Mechanical prose scan of 2,253 strings (`textscan.js`), plus a manual read of all table text.
- Headline schedule over 300 seeded games (28,200 headlines; none shown before its real date).
- Headless Chrome via same-origin iframe: 62 AI end screens across 16 names, 20 flipped-mode end screens, 3 defunded screens, 20 layout measurements at 1200 and 375 px, both boot cinematics, and the timeline (271 rows, all https, all `target=_blank rel=noopener`).
- Share links were inspected by href only, never clicked.

**Not covered**
- The shared Browser pane: the tab cap was reached, so all browser work ran in a separate headless Chrome.
- Real IME or paste entry of the name on a phone.
- Safari and Firefox.
- Copy-to-clipboard.
- The `claude.hot` resume path.
- Truth of the facts against their source pages (reachability only).
- Visual overflow of long data strings in the upgrade and measure cards.