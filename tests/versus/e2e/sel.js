/* Every selector the rig uses, in one place.
 *
 * Each entry: { css, text?, role?, within? }
 *   css     the id / attribute selector the game uses today
 *   text    the visible text of the control, used as a fallback when the id has moved
 *   role    ARIA role for the text fallback (default 'button'); 'label' means "the field labelled <text>",
 *           'any' means any element with that exact text
 *   within  css of a container the text fallback is limited to
 * lib.js uses the css; the text fallback only counts while nothing on the page matches the css (see L() there).
 * If an id changes in the game, change it here only.
 */
'use strict';

const SEL = {
  /* ---- start menu (index.html intro) ---- */
  menuVersus:   { css: '#modc [data-m="vs"]', text: /Play a friend/i, within: '#modc' },

  /* ---- shared page chrome (index.html) ---- */
  modal:        { css: '#mod' },
  modalCard:    { css: '#modc' },
  modalTitle:   { css: '#modc h2' },
  drawer:       { css: '#dr' },
  drawerOpen:   { css: '#upBtn', text: /^(Upgrades|Measures)/ },
  drawerClose:  { css: '#drX' },
  drawerTabs:   { css: '#dr .tabs button' },
  treeNodes:    { css: '#grid [data-u]' },
  treeCanBuy:   { css: '#grid .u.can' },
  buyButton:    { css: '#buyB', text: /^(Train for|Fund for|Force through for|Confirm:)/, within: '#det' },
  compute:      { css: '#cpv' },

  /* ---- entry screen (versus/lobby.js entry()) ---- */
  entryName:    { css: '#vsName', text: 'Your name', role: 'label' },
  entryCreate:  { css: '#vsCreate', text: 'Create a room' },
  entryCode:    { css: '#vsCode', text: 'Room code', role: 'label' },
  entryJoin:    { css: '#vsJoin', text: 'Join the room' },
  entryCodeErr: { css: '#vsCodeErr' },
  entryBack:    { css: '#vsBack', text: /^(Back|Not now)$/, within: '#modc' },
  entryNote:    { css: '#vsNote' },

  /* ---- a ?room=CODE link asks before it connects (versus/lobby.js confirmJoin()) ---- */
  joinConfirm:  { css: '#vsJoinC', text: /^Join room [A-Z]{5}$/, within: '#modc' },
  joinConfirmName: { css: '#vsName', text: 'Your name', role: 'label' },

  /* ---- waiting / message cards ---- */
  waitTitle:    { css: '#vsWT' },
  waitMsg:      { css: '#vsWM' },
  waitCancel:   { css: '#vsCancel', text: 'Cancel' },
  msgRetry:     { css: '#vsRetry', text: 'Try again' },

  /* ---- lobby (versus/lobby.js showLobby()) ---- */
  lobbyCode:    { css: '#vsCodeBig' },
  lobbyCopy:    { css: '#vsCopy', text: /^(Copy link|Copied|Copy it from below)$/ },
  lobbyStatus:  { css: '#vsStat' },
  lobbyMyName:  { css: '#vsNm', text: 'You', role: 'label' },
  lobbyTheirName: { css: '#vsThNm' },
  lobbyMyRole:  { css: '#vsMeRole' },
  lobbyTheirRole: { css: '#vsThRole' },
  lobbyMyReady: { css: '#vsMeRdy' },
  lobbyTheirReady: { css: '#vsThRdy' },
  lobbyRoles:   { css: '#vsRoles' },
  roleAi:       { css: '#vsRoles [data-r="ai"]', text: /^I play the AI/, within: '#modc' },
  roleLab:      { css: '#vsRoles [data-r="lab"]', text: /^I run the lab/, within: '#modc' },
  roleRandom:   { css: '#vsRoles [data-r="random"]', text: /^Random/, within: '#modc' },
  roleJoinerText: { css: '#vsRoleTxt' },
  swapAsk:      { css: '#vsSwap', text: /^(Ask to swap|Asked\. Waiting for an answer)$/ },
  swapYes:      { css: '#vsAsk [data-sw="1"]', text: 'Swap roles' },
  swapNo:       { css: '#vsAsk [data-sw="0"]', text: 'Keep roles' },
  pace:         v => ({ css: '#vsPace [data-pace="' + v + '"]', text: { slow: /^Slow/, std: /^Standard/, fast: /^Fast/ }[v], within: '#modc' }),
  diff:         v => ({ css: '#vsDiff [data-diff="' + v + '"]' }),
  aiBox:        { css: '#vsAi' },
  aiName:       { css: '#vsAiNm', text: 'Name your model', role: 'label' },
  aiOrigin:     v => ({ css: '#vsOrig [data-o="' + v + '"]' }),
  aiOriginAny:  { css: '#vsOrig [data-o]' },
  lobbyReady:   { css: '#vsReady', text: /^(Ready|Not ready)$/, within: '#modc' },
  lobbyLeave:   { css: '#vsLeave', text: /^(Leave|Leave the match)$/, within: '#modc' },
  lobbyHint:    { css: '#vsHint' },

  /* ---- in-game overlay on the map (versus/lobby.js buildHud()) ---- */
  hud:          { css: '#vsHud' },
  hudOpp:       { css: '#vsOpp' },
  hudNet:       { css: '#vsNet' },
  hudPause:     { css: '#vsPause', text: /^Pause/ },
  hudPausesLeft: { css: '#vsPN' },
  hudSay:       { css: '#vsSay', text: 'Say' },
  hudMenu:      { css: '#vsMenu' },
  hudEmote:     i => ({ css: '#vsMenu [data-e="' + i + '"]' }),
  hudBubble:    { css: '#vsBub' },
  hudQuit:      { css: '#vsQuit', text: /^(Leave|Tap again to leave)$/, within: '#vsHud' },

  /* ---- full-screen states: countdown, paused, deciding, link lost (versus/lobby.js ovMake()) ---- */
  overlay:      { css: '#vsOv' },
  overlayKicker: { css: '#vsOvK' },
  overlayTitle: { css: '#vsOvT' },
  overlayCount: { css: '#vsOvN' },
  overlayText:  { css: '#vsOvP' },
  overlaySub:   { css: '#vsOvS' },
  overlayBtn:   a => ({ css: '#vsOvB [data-a="' + a + '"]',
    text: { unready: 'Not ready', resume: 'Resume now', bot: 'Finish against the bot', end: 'End the match', leave: /^(Leave the match|Tap again to leave)$/ }[a], within: '#vsOv' }),

  /* ---- end screen (versus/lobby.js showEnd()) ---- */
  endTop:       { css: '#vsETop' },
  endTitle:     { css: '#vsEH', text: /^(You won|You lost|Nobody won|Match abandoned)$/, role: 'heading' },
  endHow:       { css: '#vsEHow' },
  endAi:        { css: '#vsEAi' },
  endLab:       { css: '#vsELab' },
  endAiWon:     { css: '#vsEAiW' },
  endLabWon:    { css: '#vsELabW' },
  endBotNote:   { css: '#vsEBot' },
  endRematch:   { css: '#vsRe', text: /^(Rematch|Cancel rematch)$/ },
  endRematchStatus: { css: '#vsReS' },
  endMenu:      { css: '#vsMenuB', text: 'Leave to the menu' },

  /* ---- AI screen (versus/aiview.js) ---- */
  aiMeters:     { css: '#vmeters' },
  aiMeter:      k => ({ css: '#v' + k }),            // A C E M L O R F X
  aiIncome:     { css: '#vInc' },
  aiLieLow:     { css: '#vLow', text: /^Lie low/ },
  aiStartEnd:   { css: '#vEnd', text: 'Start the end' },
  aiSheet:      { css: '#vsheet' },
  aiRegionOp:   op => ({ css: '#info [data-op="' + op + '"]' }),

  /* ---- lab screen (defend/defend.js) ---- */
  labMeters:    { css: '#dmeters' },
  labMeter:     k => ({ css: '#d' + k }),            // A C E M L O R F X
  labFire:      { css: '#dfire', text: /^(Use the off-switch|Off-switch armed)/ },
  labDecisionTimer: { css: '#vsDecT' },
  labChoices:   { css: '#modc .ch [data-c]' },
  labChoicesOk: { css: '#modc .ch [data-c]:not([disabled])' },
  labRegionAct: { css: '#iAct', text: 'Act here' },
  labSheetBack: { css: '#modc #rX, #modc #wX, #modc #fX', text: /^(Back to the map|Not yet)$/, within: '#modc' },

  /* ---- body classes ---- */
  body: { inGame: 'vsg', vs: 'vs', ai: 'vsai', lab: 'def' },

  /* ---- globals the rig reads through page.evaluate (not DOM, listed here so a rename is found in one place) ---- */
  /* ---- sessionStorage key of the mid-game snapshot a reload resumes from (versus/lobby.js SNAP) ---- */
  snapKey: 'vs.snap',
  /* ---- end screen titles -> result ---- */
  endResult: { 'You won': 'won', 'You lost': 'lost', 'Nobody won': 'draw', 'Match abandoned': 'abandoned' },

  globals: { core: 'HTCore', versus: 'HTVersus', defend: 'HTDefend', aiview: 'VSAiView', net: 'VSNet', match: 'VSMatch' }
};

module.exports = SEL;
