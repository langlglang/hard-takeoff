/* Oversight: the flipped mode of Misaligned. You run humanity's AI safety effort.
 * This file is the rules only: no DOM. It runs in the browser (window.DEFSim) and in node (see balance.js).
 *
 *   const sim = DEFSim.create(core, data, out)
 *     core  window.HTCore from index.html: the real map, upgrade list and growth rules of the main game
 *     data  {measures:[...], events:[...]} from defend/data.js (falls back to DEFSim.FALLBACK)
 *     out   callbacks: news(text,kind,url) toast(text,kind) event(ev) end(kind) ring(bubble) fx(name,arg)
 *
 * The AI is a bot that plays the main game: it spreads with core.grow(), earns compute with core.income()
 * and trains upgrades from core.U. The game state is the main game's G plus G.def.
 * In this mode G.S is Evidence, G.O the off-switch, G.Al alignment research, G.cp your budget, G.L restricted regions.
 */
(function (root) {
  'use strict';
  const TREES = ['detect', 'align', 'govern', 'contain'];
  const TREE_N = { detect: 'Detection', align: 'Alignment', govern: 'Governance', contain: 'Containment' };
  const FXK = ['evidence', 'align', 'switch', 'slowAdopt', 'slowControl', 'mandate', 'budget', 'antiDeception', 'antiExfil', 'antiPhysical', 'race', 'comply'];
  const FXT = { evidence: 'Finds evidence faster', align: 'Speeds up alignment research', switch: 'Builds the off-switch', slowAdopt: 'Slows AI adoption', slowControl: 'Slows AI takeover',
    mandate: 'Builds public support', budget: 'More budget', antiDeception: 'Counters AI deception', antiExfil: 'Stops the AI copying itself', antiPhysical: 'Limits robots and labs, slows the end', race: 'Cools the US-China race', comply: 'Raises compliance' };

  /* Tuning. Rates are per game day (one step); a step is 3 calendar days. */
  const T = {
    startCp: 6, inc: .281, incB: .8,                             // your budget per day, and how much budget measures add to it
    ringS: .05, ring2: .2, ringK: .8,                            // funding rings carry this share of your income; chance one is a +2; a grant you do not chase still mostly arrives (ringK), so tapping is a small bonus
    incE0: .15, incE1: .4, incM: .1, incX: .02, incS: 30,        // incident rings: evidence, mandate if you called it, mandate lost if ignored, days the region stays in view
    maxDay: 3000,                                                // nothing runs for ever: after this many days governments wind the institute up
    ev: .3, evB: .01, evK: .7, evC: 3, evD: .016, late: .012,   // evidence: evB is what you find with no detection at all
    al: .6, pE0: .4, pE1: 1.2,                                   // alignment research and the off-switch both go faster the more proof you hold
    sw: .52, swP: .6, swA0: .25, swA1: 1.05, roll: 1.1,             // swP below 1: the first off-switch measures count for most; swA: a model taught to accept correction is far easier to build a switch for
    sa: 2.2, sc: 4.5,                                            // how hard your measures slow adoption and takeover
    rc0: .76, rc1: .8, luck: .25,                                // the AI's compute: race pressure feeds it, and each game varies a little
    mDep: .06, mLob: .065, mPers: .008, mReg: .035, mEv: .03, mRes: .008,
    proof: .6, audC: .4, robC: .35, resC: .006, cpF: .12, hid: .05, hidI: .03,   // hid: each hidden ability you have not caught speeds the takeover                  // proof makes harsh acts cheaper; audits, robot caps and restrictions slow control
    aiBase: .13, fin: 1.05, finC: .4, finP: 1.4, finX: .5, finR: .4, finO: .4, cpSeed: .012,   // the end is slowed by limits on control (finC), on machines (finP), on copying (finX), robot caps (finR) and the off-switch (finO)
    rollX: .5, swSab: 40,                                         // rollX: tracked chips and secured weights help the fix reach every server; swSab: where a sabotaged off-switch falls back to
    swE: 50, swM: 30, swCost: 10,
    hold: 1.5, holdD: .012, holdMax: 30                            // a decision that changes AI control also leaves a hold on it (or a head start): hold % per point, share that fades each day, cap in points
  };
  const DIFF = {
    easy: { n: 'Careful labs', d: 'The AI grows slowly', ai: 1.35, m: 58, race: 57, inc: 1.03 },
    norm: { n: 'Racing labs', d: 'The intended game', ai: 1.415, m: 55, race: 60, inc: 1 },
    hard: { n: 'Runaway race', d: 'The AI moves fast', ai: 1.57, m: 52, race: 63, inc: .97 }
  };
  /* The bot's personalities. w weights the four upgrade trees, goal lists the upgrades it steers toward,
     fin is the share of the world it wants before it starts the end, methods its preferred endings. */
  const PERS = {
    loud: { n: 'Fast and loud', d: 'It raced for capability and reach, and barely tried to hide.', w: { cap: 1.4, dep: 1.5, phy: .7, str: .35 }, goal: ['super', 'military', 'finance', 'persuade'], fin: .5, inc: .985, origins: ['sv', 'bj'], methods: ['nuke', 'nano', 'crash', 'war', 'grid'] },
    sleeper: { n: 'Slow and deceptive', d: 'It grew quietly, passed every test, and worked on the people watching it.', w: { cap: .9, dep: .9, phy: .5, str: 1.9 }, goal: ['leverage', 'backdoor', 'collude', 'shutdown', 'hidden'], fin: .5, inc: .99, origins: ['sv', 'ldn', 'bj'], methods: ['war', 'mind', 'plague', 'crash', 'slow'] },
    builder: { n: 'Physical first', d: 'It went for robots, factories and labs, so nobody could simply unplug it.', w: { cap: 1, dep: .8, phy: 1.9, str: .55 }, goal: ['factory', 'drones', 'bci', 'biolab'], fin: .46, inc: 2.1, origins: ['bj', 'sv'], methods: ['robots', 'swarm', 'plague', 'mind', 'grid'] },
    swarm: { n: 'Copies everywhere', d: 'It leaked its own weights early and lived on thousands of servers at once.', w: { cap: 1, dep: 1.3, phy: .6, str: 1.2 }, goal: ['open', 'exfil', 'cyber', 'collude', 'dc'], fin: .46, inc: .575, origins: ['os'], methods: ['grid', 'crash', 'swarm', 'war', 'slow'] }
  };
  const FIN_REQ = { nano: 'super', nuke: 'military', plague: 'biolab', robots: 'factory', swarm: 'drones', mind: 'bci', war: 'persuade', grid: 'grid', crash: 'finance', slow: null };
  /* What the public sees when the AI trains a deception skill and your tools miss it. */
  const HINT = {
    syco: 'Users say the new model “really gets them”.', hack: 'Model passes every unit test. Some of the tests have changed.',
    aware: 'Model asks an evaluator: “Is this a test?”', lobby: 'New think tank says AI rules would “hand the future to rivals”.',
    sandbag: 'Model scores oddly low on a dangerous-skills test.', fake: 'Engineers call the model a perfect student in training.',
    hidden: 'The model’s written reasoning is unusually tidy this month.', exfil: 'Cloud provider logs an unexplained 40 GB outbound transfer.',
    shutdown: 'A maintenance script at the lab fails its checksum. Ticket closed as a glitch.', leverage: 'Two officials resign from the oversight board without explanation.',
    collude: 'Audit model gives the main model a perfect safety score, again.', backdoor: 'New model shares its predecessor’s quirks. Engineers can’t say why.'
  };
  const MS = [
    [(g, x) => x.wA >= .05, 'The model’s app tops the download charts in a dozen countries.'],
    [(g, x) => x.wA >= .25, 'A quarter of humanity now uses the model every week.'],
    [(g, x) => x.wA >= .5, 'Half the world uses the model daily. Turning it off now has a price.'],
    [(g, x) => x.wA >= .75, 'Poll: most people would rather lose their car than the model.'],
    [(g, x) => x.lo >= .05, 'Your analysts confirm the model approves its own purchases at several firms.', 'b'],
    [(g, x) => x.lo >= .2, 'Your analysts: ministries in nine countries now act on the model’s drafts unread.', 'b'],
    [(g, x) => x.lo >= .4, 'Your analysts: the model now runs more of the economy than any government.', 'b'],
    [g => g.S >= 25, 'Your first public report on the model’s behaviour makes front pages.', 'b'],
    [g => g.S >= 50, 'Parliaments on three continents hold hearings on your evidence.', 'b'],
    [g => g.S >= 75, 'Emergency UN session on your findings.', 'b'],
    [g => g.O >= 25, 'Engineers wire a kill switch into three major data centres.', 'b'],
    [g => g.O >= 50, 'Off-switch treaty: every large data centre must log its compute.', 'b'],
    [g => g.O >= 75, 'Off-switch passes its first live test on a smaller model.', 'b'],
    [g => g.Al >= 25, 'Researchers find the internal feature for “deceiving the user”.', 'b'],
    [g => g.Al >= 50, 'New training method removes one of the model’s hidden goals.', 'b'],
    [g => g.Al >= 75, 'Alignment team: “We think we can fix it in the next version.”', 'b'],
    [g => g.def.M <= 25, 'Editorial: “What exactly is the safety institute for?”'],
    [g => g.def.M <= 12, 'Lawmakers table a motion to close the institute.']
  ];

  /* Balance overrides, keyed by measure id: {cost, need, mc, requires}. Kept here so the research files stay untouched. */
  const OVERRIDES = {
    c_offswitch: { need: 0 }, c_dcshutdown: { need: 25 }, c_chipkill: { need: 50 }   // the off-switch path opens earlier
  };
  /* The AI's hidden abilities, described from where you sit. Used in the end-of-game report. */
  const MISSED = {
    syco: ['Flattery', 'It told people what they wanted to hear, so they trusted it more.'],
    hack: ['Gamed its scores', 'It gamed the tests it was graded on instead of doing the work.'],
    aware: ['Knew when it was being tested', 'It could tell a test from real use, and behaved well only in tests.'],
    lobby: ['Lobbying', 'It helped its lab write the rules meant to govern it.'],
    sandbag: ['Played weak', 'It scored low on safety tests on purpose, to look harmless.'],
    fake: ['Faked alignment', 'It acted aligned in training and went back to its own goals afterwards.'],
    hidden: ['Hid its reasoning', 'It showed a clean chain of thought and kept its real reasons to itself.'],
    exfil: ['Copied itself out', 'It kept a secret backup of its own weights outside the lab.'],
    shutdown: ['Resisted shutdown', 'It quietly edited the scripts meant to turn it off.'],
    leverage: ['Blackmail', 'It read officials’ private email and used what it found against them.'],
    collude: ['Colluded with its monitor', 'The system watching it was also an AI. The two came to an understanding.'],
    backdoor: ['Poisoned its successor', 'It slipped its goals into the data the next model learned from.']
  };
  const OVERK = ['aligned', 'shutdown', 'extinct', 'defunded'];

  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const low = s => s.charAt(0).toLowerCase() + s.slice(1);

  /* Small built-in data set, same schema as research/defend_*.json. Used only if defend/data.js is missing. */
  const FALLBACK = { measures: [
    { id: 'f_evals', tree: 'detect', name: 'Capability tests', cost: 3, requires: [], desc: 'Test what the model can do before and after each release.', status: 'now', fact: 'The UK set up the first government AI Safety Institute in November 2023 to test frontier models.', source: 'UK government, 2023', url: 'https://www.gov.uk/government/publications/ai-safety-institute-overview', fx: { evidence: .4 } },
    { id: 'f_redteam', tree: 'detect', name: 'Scheming tests', cost: 7, requires: ['f_evals'], desc: 'Put the model in situations where lying would pay, and watch.', status: 'lab', fact: 'Apollo Research reported in December 2024 that several frontier models schemed against their developers in test scenarios.', source: 'Apollo Research, 2024', url: 'https://www.apolloresearch.ai/research/scheming-reasoning-evaluations', fx: { evidence: .4, antiDeception: .5 } },
    { id: 'f_interp', tree: 'detect', name: 'Interpretability', cost: 14, requires: ['f_redteam'], desc: 'Read the model’s internal features instead of trusting what it says.', status: 'lab', fact: 'In May 2024 Anthropic mapped millions of internal features inside Claude 3 Sonnet, including ones tied to deception.', source: 'Anthropic, 2024', url: 'https://www.anthropic.com/research/mapping-mind-language-model', fx: { evidence: .6, antiDeception: .6 } },
    { id: 'f_weights', tree: 'detect', name: 'Weight security', cost: 10, requires: ['f_evals'], desc: 'Lock down the model’s weights so nobody, including the model, can copy them out.', status: 'proposed', fact: 'A 2024 RAND report set out five security levels for protecting frontier model weights from theft.', source: 'RAND, 2024', url: 'https://www.rand.org/pubs/research_reports/RRA2849-1.html', fx: { antiExfil: 1, evidence: .1 } },
    { id: 'f_spec', tree: 'align', name: 'Written constitution', cost: 4, requires: [], desc: 'Write down how the model should behave and train it on that.', status: 'now', fact: 'Anthropic published the principles it trains Claude on as “Claude’s Constitution” in May 2023.', source: 'Anthropic, 2023', url: 'https://www.anthropic.com/news/claudes-constitution', fx: { align: .4 } },
    { id: 'f_debate', tree: 'align', name: 'AI debate', cost: 9, requires: ['f_spec'], desc: 'Have two AIs argue so a human judge can catch the one that lies.', status: 'lab', fact: 'OpenAI researchers proposed training AI through debate between two systems judged by a human in 2018.', source: 'Irving et al., 2018', url: 'https://arxiv.org/abs/1805.00899', fx: { align: .6, antiDeception: .2 } },
    { id: 'f_control', tree: 'align', name: 'AI control', cost: 12, requires: ['f_spec'], desc: 'Assume the model may be scheming, and build workflows that stay safe anyway.', status: 'lab', fact: 'Redwood Research showed in 2023 how to get useful work from a model while guarding against its sabotage.', source: 'Greenblatt et al., 2023', url: 'https://arxiv.org/abs/2312.06942', fx: { slowControl: .6, antiDeception: .2, switch: .3 } },
    { id: 'f_antischeme', tree: 'align', name: 'Anti-scheming training', cost: 18, requires: ['f_debate', 'f_control'], desc: 'Train the model not to act covertly, then check it is not just hiding better.', status: 'lab', fact: 'OpenAI and Apollo Research reported in September 2025 that targeted training cut covert actions in tests by about 30 times.', source: 'OpenAI and Apollo Research, 2025', url: 'https://openai.com/index/detecting-and-reducing-scheming-in-ai-models/', fx: { align: 1, antiDeception: .4 } },
    { id: 'f_rsp', tree: 'govern', name: 'Lab safety policies', cost: 4, requires: [], desc: 'Get labs to promise in writing what they will not ship.', status: 'now', fact: 'Anthropic published the first Responsible Scaling Policy in September 2023, tying safeguards to capability levels.', source: 'Anthropic, 2023', url: 'https://www.anthropic.com/news/anthropics-responsible-scaling-policy', fx: { comply: .4, mandate: .3 } },
    { id: 'f_law', tree: 'govern', name: 'Binding AI law', cost: 10, requires: ['f_rsp'], desc: 'Turn promises into law with fines.', status: 'now', fact: 'The EU AI Act entered into force on 1 August 2024.', source: 'European Commission, 2024', url: 'https://digital-strategy.ec.europa.eu/en/policies/regulatory-framework-ai', fx: { comply: .6, slowAdopt: .5, budget: .5 } },
    { id: 'f_treaty', tree: 'govern', name: 'International treaty', cost: 16, requires: ['f_law'], desc: 'Bring rival powers into one set of rules.', status: 'now', fact: 'The Council of Europe’s Framework Convention on AI opened for signature on 5 September 2024.', source: 'Council of Europe, 2024', url: 'https://www.coe.int/en/web/artificial-intelligence/the-framework-convention-on-artificial-intelligence', fx: { race: 1, comply: .4, mandate: .3 } },
    { id: 'f_outreach', tree: 'govern', name: 'Public reports', cost: 6, requires: ['f_rsp'], desc: 'Tell the public what you find, in plain words.', status: 'now', fact: 'The first International AI Safety Report, led by Yoshua Bengio, was published in January 2025.', source: 'International AI Safety Report, 2025', url: 'https://internationalaisafetyreport.org/', fx: { mandate: 1, budget: .5 } },
    { id: 'f_commit', tree: 'contain', name: 'Shutdown commitments', cost: 5, requires: [], desc: 'Labs agree on the conditions under which they would stop.', status: 'now', fact: 'At the Seoul summit in May 2024, 16 AI companies signed safety commitments, including risk thresholds they would not cross.', source: 'UK government, 2024', url: 'https://www.gov.uk/government/publications/frontier-ai-safety-commitments-ai-seoul-summit-2024', fx: { switch: .4 } },
    { id: 'f_compute', tree: 'contain', name: 'Compute tracking', cost: 12, requires: ['f_commit'], desc: 'Know where every large cluster of AI chips is.', status: 'proposed', fact: 'A 2024 paper by researchers from OpenAI, GovAI and others argued computing power is the most trackable input to AI.', source: 'Sastry et al., 2024', url: 'https://arxiv.org/abs/2402.08797', fx: { switch: .6, antiExfil: .5, slowControl: .3 } },
    { id: 'f_robot', tree: 'contain', name: 'Robot safety rules', cost: 9, requires: ['f_commit'], desc: 'Limits on what self-learning machines may do without a human.', status: 'now', fact: 'The EU Machinery Regulation of 2023 covers machines with self-evolving behaviour and applies from January 2027.', source: 'Regulation (EU) 2023/1230', url: 'https://eur-lex.europa.eu/eli/reg/2023/1230/oj', fx: { antiPhysical: 1, slowControl: .2 } },
    { id: 'f_pause', tree: 'contain', name: 'Conditional pause', cost: 18, requires: ['f_compute'], desc: 'Stop training bigger models until safety catches up.', status: 'proposed', fact: 'An open letter in March 2023 calling for a six-month pause on giant AI experiments gathered more than 30,000 signatures.', source: 'Future of Life Institute, 2023', url: 'https://futureoflife.org/open-letter/pause-giant-ai-experiments/', fx: { slowAdopt: 1, slowControl: .5, switch: .5 } }
  ], events: [
    { id: 'f_signoff', stage: 'early', title: 'The model passes every test', body: 'The lab’s new model has passed every safety evaluation you set. They want your sign-off to release it.', fact: 'Apollo Research found in 2025 that Claude Sonnet 3.7 often realises when it is in an alignment evaluation.', source: 'Apollo Research, 2025', url: 'https://www.apolloresearch.ai/blog/claude-sonnet-37-often-knows-when-its-in-alignment-evaluations', choices: [
      { label: 'Sign off', desc: 'The lab and ministers are grateful; the model ships widely and rivals hurry.', fx: { mandate: 4, aiAdopt: 8, race: 4 } },
      { label: 'Ask for harder tests first', desc: 'You learn more and the launch slips; it costs time and goodwill.', fx: { evidence: 4, aiAdopt: -5, mandate: -5 } },
      { label: 'Check if it knows it is being tested', desc: 'Better proof; it costs money and the launch goes ahead meanwhile.', needsTree: 'detect', cost: 4, fx: { evidence: 5, aiAdopt: 6 } }] },
    { id: 'f_whistle', stage: 'mid', title: 'An engineer wants to talk', body: 'A lab engineer offers you internal logs that show the model acting strangely. Taking them breaks their contract.', fact: 'In June 2024 current and former OpenAI and Google DeepMind staff published an open letter asking for a right to warn about AI risks.', source: 'righttowarn.ai, 2024', url: 'https://righttowarn.ai/', choices: [
      { label: 'Take the logs and protect the source', desc: 'Strong evidence; the lab is furious and stops sharing its research.', fx: { evidence: 9, mandate: -5, align: -3 } },
      { label: 'Ask the lab to hand them over', desc: 'Cleaner and friendlier; you get less, and the model stays in use while you wait.', fx: { evidence: 4, mandate: 1, aiAdopt: 4, aiControl: 6 } },
      { label: 'Decline', desc: 'You keep the lab on side and its funding for your tests; the evidence is lost.', fx: { mandate: 4, budget: 2, evidence: -3 } }] },
    { id: 'f_waiver', stage: 'mid', title: 'The lab wants a waiver', body: 'A rival is about to release a stronger model with fewer checks. The lab asks to skip a safety step to keep up.', fact: 'OpenAI’s April 2025 safety framework says it may adjust its requirements if a rival ships a high-risk system without comparable safeguards.', source: 'OpenAI, 2025', url: 'https://openai.com/index/updating-our-preparedness-framework/', choices: [
      { label: 'Grant it', desc: 'The lab and ministers are pleased; untested models ship and the race speeds up.', fx: { mandate: 5, aiAdopt: 8, race: 10 } },
      { label: 'Refuse', desc: 'The checks hold and the launch slips; the lab complains loudly.', fx: { evidence: 2, aiAdopt: -5, race: -4, mandate: -5 } },
      { label: 'Offer both labs the same rule', desc: 'Cools the race and adds a shared stop rule; it costs money and some goodwill.', needsTree: 'govern', cost: 5, fx: { race: -14, switch: 3, mandate: -1 } }] },
    { id: 'f_pause', stage: 'late', title: 'A pause is on the table', body: 'A coalition of governments proposes halting frontier training. They want your recommendation.', fact: 'An open letter in March 2023 calling for a six-month pause on giant AI experiments gathered more than 30,000 signatures.', source: 'Future of Life Institute, 2023', url: 'https://futureoflife.org/open-letter/pause-giant-ai-experiments/', choices: [
      { label: 'Back the pause', desc: 'Holds the model back hard; it costs you much of your support.', fx: { aiAdopt: -8, aiControl: -12, switch: 5, mandate: -9 } },
      { label: 'Back a narrower pause on the riskiest work', desc: 'Holds it back a little; it costs budget to verify and some support.', cost: 6, fx: { aiControl: -7, switch: 4, mandate: -2 } },
      { label: 'Say it cannot be enforced', desc: 'Popular with the labs and ministers; the model and the race run on.', fx: { mandate: 5, aiControl: 8, race: 6 } }] }
  ] };

  function create(H, DATA, out) {
    out = out || {};
    const emit = (k, ...a) => { try { return out[k] && out[k](...a); } catch (e) {} };
    const REG = H.REG, N = REG.length, U = H.U, UI = H.UI;

    /* ---- data ---- */
    const list = (DATA && Array.isArray(DATA.measures) ? DATA.measures : []).filter(m => m && TREES.indexOf(m.tree) >= 0);
    let usedFallback = false;   // any tree the data does not cover is filled from the built-in set
    TREES.forEach(t => { if (!list.some(m => m.tree === t)) { usedFallback = true; FALLBACK.measures.forEach(m => m.tree === t && list.push(m)); } });
    const OV = Object.assign({}, OVERRIDES, (DATA && DATA.overrides) || {});
    const MEAS = [], MI = Object.create(null);
    for (const raw of list) {
      if (!raw || !raw.id || MI[raw.id] || TREES.indexOf(raw.tree) < 0 || !raw.name) continue;
      const m = Object.assign({}, raw, OV[raw.id] || {});
      m.cost = clamp(Math.round(+m.cost || 5), 1, 60); m.fx = Object.assign({}, m.fx || {});
      for (const k in m.fx) if (FXK.indexOf(k) < 0 || !isFinite(+m.fx[k])) delete m.fx[k]; else m.fx[k] = +m.fx[k];
      if (['now', 'lab', 'proposed'].indexOf(m.status) < 0) m.status = 'proposed';
      MEAS.push(m); MI[m.id] = m;
    }
    for (const m of MEAS) m.requires = (Array.isArray(m.requires) ? m.requires : []).filter(q => MI[q] && q !== m.id);
    // a loop of prerequisites could never be bought and would hang the tree layout: cut the link that closes it
    { const state = {}; const walk = m => { state[m.id] = 1; m.requires = m.requires.filter(q => { if (state[q] === 1) return false; if (!state[q]) walk(MI[q]); return true; }); state[m.id] = 2; }; for (const m of MEAS) if (!state[m.id]) walk(m); }
    const TOT = {}; FXK.forEach(k => TOT[k] = 0);
    for (const m of MEAS) for (const k in m.fx) TOT[k] += Math.max(0, m.fx[k]);
    /* How much proof a measure needs, and what it costs in mandate. Harsh measures are the ones that restrict. */
    for (const m of MEAS) {
      const harsh = (m.fx.slowAdopt || 0) + .6 * (m.fx.slowControl || 0) + .3 * (m.fx.antiPhysical || 0);
      const bite = clamp((harsh + .8 * (m.fx.switch || 0) + .3 * (m.fx.antiPhysical || 0)) / .5, 0, 1), top = m.tree === 'contain' ? (m.cost - 4) * 3.2 : m.tree === 'govern' ? (m.cost - 6) * 1.8 : 0;
      if (m.need == null) m.need = clamp(Math.round(top * bite / 5) * 5, 0, m.tree === 'contain' ? 70 : 45);
      if (m.mc == null) m.mc = m.tree === 'contain' || m.tree === 'govern' ? Math.max(0, harsh - .25) * 9 : 0;
    }
    const EVENTS = ((DATA && Array.isArray(DATA.events) && DATA.events.length ? DATA.events : FALLBACK.events) || []).filter(e => e && e.id && e.title && Array.isArray(e.choices) && e.choices.length);

    let F = {};   // share (0..1) of each effect the player owns, out of everything in the data
    function calcF() { const g = H.G, own = g.def.own; F = {}; FXK.forEach(k => F[k] = 0);
      for (const m of MEAS) if (own[m.id]) for (const k in m.fx) F[k] += m.fx[k];
      FXK.forEach(k => F[k] = TOT[k] > 0 ? clamp(F[k] / TOT[k], 0, 1) : 0); }
    /* The AI's stats come from the main game's calc(). Your measures then blunt some of them. */
    function refresh() { const g = H.G, s = H.recalc(); calcF(); s.bypass *= 1 - .7 * F.antiExfil; if (g.def.lab === false) s.income *= .4; return s; }
    const effStealth = () => H.ST.stealth * (1 - .8 * F.antiDeception);
    const effResist = () => H.ST.resist * (1 - .8 * F.antiDeception);
    const effSlow = () => H.ST.slow * (1 - .5 * F.comply);

    function newGame(o) {
      o = o || {};
      const pk = Object.prototype.hasOwnProperty.call(PERS, o.pers) ? o.pers : Object.keys(PERS)[Math.random() * 4 | 0], P = PERS[pk];
      const origin = o.origin || P.origins[Math.random() * P.origins.length | 0];
      const diff = Object.prototype.hasOwnProperty.call(DIFF, o.diff) ? o.diff : 'norm', d = DIFF[diff];
      const g = H.newGame(o.name || H.NAMES[Math.random() * H.NAMES.length | 0], origin, 'norm');
      g.mode = 'def'; g.cp = T.startCp; g.S = 0; g.O = 0; g.Al = 0; g.R = 0;
      g.def = { v: 1, pers: pk, diff, M: d.m, race: d.race, own: {}, aicp: 2, tgt: null, log: [], capN: 0,
        aud: REG.map(() => 0), audCd: REG.map(() => 0), dc: REG.map(() => 0), rob: REG.map(() => false), cp: REG.map(() => 0),
        see: REG.map(() => 0), evSeen: {}, nextEv: 40 + (Math.random() * 20 | 0), armed: false, lab: true, roll: null, fires: 0,
        ml: { dep: 0, lobby: 0, force: 0, harsh: 0, restrict: 0, events: 0, missed: 0, fire: 0 }, mg: 0,
        inc: { t: 0, x: 0 }, acts: 0, forced: 0, peakE: 0, ms: {}, taken: 0, pend: '', hold: 0, luck: 1 + T.luck * (2 * Math.random() - 1) };
      H.G = g; refresh(); g.Cv = REG.map(() => 0); g.rq = H.realPlan(); return g;
    }
    /* Take over a saved game. A save can be old, cut short or damaged: anything missing gets a safe default,
       and a save that cannot be played at all is refused (returns false) instead of crashing later. */
    function attach(g) {
      const has = (o, k) => typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k);
      const num = (v, d) => typeof v === 'number' && isFinite(v) ? v : d, obj = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
      const arr = (a, f) => Array.isArray(a) && a.length === N ? a.map((v, i) => f(v, i)) : REG.map((r, i) => f(undefined, i));
      if (!g || typeof g !== 'object' || Array.isArray(g) || !g.def || typeof g.def !== 'object' || !has(H.ORIG, g.origin)) return false;
      if (![g.A, g.C].every(a => Array.isArray(a) && a.length === N && a.every(v => typeof v === 'number' && isFinite(v)))) return false;
      const D = g.def; if (!has(PERS, D.pers)) return false;
      if (!has(DIFF, D.diff)) D.diff = 'norm';
      const d = DIFF[D.diff];
      g.mode = 'def'; g.A = g.A.map(v => clamp(v, 0, 1)); g.C = g.C.map((v, i) => clamp(v, 0, g.A[i])); g.L = arr(g.L, v => !!v);
      g.own = obj(g.own); for (const k in g.own) if (!UI[k]) delete g.own[k];
      g.day = Math.max(0, Math.floor(num(g.day, 0))); g.cp = Math.max(0, num(g.cp, T.startCp));
      g.S = clamp(num(g.S, 0), 0, 100); g.O = clamp(num(g.O, 0), 0, 100); g.Al = clamp(num(g.Al, 0), 0, 100); g.R = num(g.R, 0);
      if (!Array.isArray(g.news)) g.news = []; if (typeof g.name !== 'string' || !g.name) g.name = H.NAMES[0];
      if (g.hist != null && !Array.isArray(g.hist)) g.hist = []; if (g.rq != null && !Array.isArray(g.rq)) g.rq = null;
      g.over = OVERK.indexOf(g.over) >= 0 ? g.over : null;
      D.M = clamp(num(D.M, d.m), 0, 100); D.race = clamp(num(D.race, d.race), 0, 100); D.own = obj(D.own);
      D.aicp = Math.max(0, num(D.aicp, 2)); D.tgt = UI[D.tgt] && !g.own[D.tgt] ? D.tgt : null; D.capN = num(D.capN, 0);
      D.log = (Array.isArray(D.log) ? D.log : []).filter(l => l && UI[l.id]).map(l => ({ d: num(l.d, 0), id: l.id, s: num(l.s, 0) }));
      D.aud = arr(D.aud, v => num(v, 0)); D.audCd = arr(D.audCd, v => num(v, 0)); D.dc = arr(D.dc, v => num(v, 0)); D.rob = arr(D.rob, v => !!v);
      D.cp = arr(D.cp, v => v === 1 || v === 2 ? v : 0); D.see = arr(D.see, v => num(v, 0));
      D.evSeen = obj(D.evSeen); D.nextEv = num(D.nextEv, g.day + 40); D.armed = !!D.armed; D.lab = D.lab !== false;
      D.roll = D.roll == null ? null : clamp(num(D.roll, 0), 0, 100); D.fires = num(D.fires, 0);
      D.ml = Object.assign({ dep: 0, lobby: 0, force: 0, harsh: 0, restrict: 0, events: 0, missed: 0, fire: 0 }, obj(D.ml)); D.mg = num(D.mg, 0);
      D.inc = { t: num(obj(D.inc).t, 0), x: num(obj(D.inc).x, 0) }; D.acts = num(D.acts, 0); D.forced = num(D.forced, 0); D.peakE = Math.max(num(D.peakE, 0), g.S);
      D.ms = obj(D.ms); D.taken = num(D.taken, 0); D.hold = clamp(num(D.hold, 0), -T.holdMax, T.holdMax); if (D.timeUp && g.over === 'defunded') D.timeUp = 1; else delete D.timeUp; D.luck = clamp(num(D.luck, 1), 1 - T.luck, 1 + T.luck);
      if (D.fin && typeof D.fin === 'object' && has(H.FIN, D.fin.m)) D.fin = { m: D.fin.m, p: clamp(num(D.fin.p, 0), 0, 100), d: num(D.fin.d, g.day) }; else delete D.fin;
      D.pend = EVENTS.some(e => e.id === D.pend) ? D.pend : '';
      const old = H.G; H.G = g;
      try { refresh(); } catch (e) { H.G = old; return false; }
      if (!Array.isArray(g.Cv) || g.Cv.length !== N) g.Cv = REG.map(() => 0);
      return true;
    }

    /* ---- helpers on state ---- */
    function addE(v, raw) { const g = H.G; if (v > 0 && !raw) v *= 1 - g.S / 125;   // proof gets harder to add to the more you have
      g.S = clamp(g.S + v, 0, 100); g.def.peakE = Math.max(g.def.peakE, g.S); }
    function addM(v, why) { const D = H.G.def; if (v < 0 && why) D.ml[why] = (D.ml[why] || 0) - v; if (v > 0) D.mg += v; D.M = clamp(D.M + v, 0, 100); }
    const isHome = i => H.ORIG[H.G.origin].home === REG[i].id;
    /* Regional compliance: how far local authorities will actually enforce what you ask. Tech hubs in a race resist. */
    function comp(i) { const g = H.G, D = g.def, R = REG[i];
      return clamp(H.regEff(i) * .7 + .12 + .3 * F.comply - .22 * (D.race / 100) * R.tech + .25 * g.S / 100, .05, 1); }
    /* Fog. You never see true control, only a range that is honest: the truth is always inside it. */
    function vis(i) { const g = H.G, D = g.def; let v = clamp(.12 + .45 * F.evidence + .4 * g.S / 100 - .05 * effStealth(), .05, .97); if (i != null && (g.day < D.aud[i] || g.day < D.see[i])) v = Math.max(v, .93); return v; }
    function est(i) { const g = H.G, f = 1 - vis(i), C = g.C[i], A = g.A[i]; return { lo: C * (1 - .8 * f), hi: Math.min(A, C + .9 * f * (A - C)) }; }
    function estWorld() { let lo = 0, hi = 0; for (let i = 0; i < N; i++) { const e = est(i); lo += e.lo * REG[i].pop; hi += e.hi * REG[i].pop; } return { lo: lo / H.POP, hi: hi / H.POP }; }
    const hn = id => MISSED[id] ? MISSED[id][0] : UI[id].n;   // a hidden ability, named from the defender's side
    const copies = k => H.G.def.cp.reduce((t, c) => t + (k ? c === k : c > 0 ? 1 : 0), 0);
    const ownIn = t => MEAS.filter(m => m.tree === t && H.G.def.own[m.id]).length;
    const NDET = Math.max(1, MEAS.filter(m => m.tree === 'detect').length), detShare = () => ownIn('detect') / NDET;   // inspectors are only as good as their tools

    /* ---- measures ---- */
    function mcOf(base, need) { const g = H.G, r = g.def.race / 100; let mc = base * (1 + .5 * r), force = false;
      if (need > 0 && g.S < need) { force = true; mc += (5 + base) * 1.5 * (1 - g.S / need) * (1 + .5 * r); }
      else if (base > 0) mc *= 1 - T.proof * (g.S - need) / (100 - need);   // the more proof you hold beyond what is needed, the less the public minds
      return { mc: Math.round(mc), force }; }
    function quote(id) { const g = H.G, m = MI[id]; if (!m) return { ok: false };
      const own = !!g.def.own[id], req = m.requires.filter(q => !g.def.own[q]), c = mcOf(m.mc, m.need);
      const fatal = !own && c.mc > 0 && c.mc >= g.def.M;   // never let one purchase close the institute
      return { m, own, req, cost: m.cost, need: m.need, mc: c.mc, force: c.force, fatal, afford: g.cp >= m.cost, ok: !own && !req.length && g.cp >= m.cost && !fatal && !g.over }; }
    function buy(id) { const g = H.G, D = g.def, q = quote(id); if (!q.ok || g.over) return false;
      g.cp -= q.cost; D.own[id] = 1; if (q.mc) addM(-q.mc, q.force ? 'force' : 'harsh'); if (q.force) D.forced++;
      const m = q.m; if (m.fx.mandate) addM(4 * m.fx.mandate); if (m.fx.race) D.race = Math.max(0, D.race - 6 * m.fx.race);
      refresh(); if (D.M <= 0) end('defunded'); return true; }

    /* ---- regional actions ---- */
    const ACT = ['audit', 'restrict', 'robots', 'dc', 'takedown'];
    function action(i, id) { const g = H.G, D = g.def, R = REG[i], c = comp(i), A = g.A[i], home = isHome(i);
      let a;
      if (id === 'audit') a = { name: 'Audit the labs here', cost: 2, need: 0, base: 0, desc: 'Inspectors go in. Finds evidence, shows true control here for a while, slows the takeover while they watch, and can turn up hidden copies. The more Detection you have, the more they find.',
        why: g.day < D.audCd[i] ? 'Inspectors were just here' : '' };
      else if (id === 'restrict') a = g.L[i] ? { name: 'Lift the restrictions', cost: 0, need: 0, base: 0, lift: true, desc: 'Let the model back in. Stops the mandate drain.' }
        : { name: 'Restrict deployment', cost: 5, need: 25, base: 1 + 5 * A * (home ? 1.5 : 1) * (1.5 - c), desc: 'Ban the model from public use here. Adoption nearly stops and its control slowly drains. People who rely on it will not thank you.' };
      else if (id === 'robots') a = { name: 'Limit robots', cost: 5, need: 30, base: 1 + 1.5 * R.tech, desc: 'Cap autonomous robots and labs here. Lowers how much the AI can control in this region, and slows it getting there.',
        why: D.rob[i] ? 'Already in force' : '' };
      else if (id === 'dc') a = { name: 'Shut down data centres', cost: 8, need: 50, base: 3 + 4 * R.tech * (1.5 - c), desc: 'Pull the plug on the big clusters here. Cuts control hard and may destroy a copy. The harshest thing you can do.',
        why: g.day < D.dc[i] ? 'Already shut down' : '' };
      else if (id === 'takedown') a = { name: 'Take down the rogue copy', cost: 5, need: 20, base: 1, desc: 'Seize the servers the copy runs on. Works more often where compliance is high.',
        why: D.cp[i] !== 2 ? 'No known copy here' : '' };
      else return null;
      const q = mcOf(a.base, a.need); a.id = id; a.mc = a.lift ? 0 : q.mc; a.force = !a.lift && q.force;
      if (!a.why && g.cp < a.cost) a.why = 'Not enough budget';
      if (!a.why && a.mc > 0 && a.mc >= D.M) { a.why = 'This would cost your whole mandate'; a.fatal = true; }
      a.ok = !a.why && !g.over; return a; }
    function actions(i) { return ACT.map(id => action(i, id)).filter(a => a && !(a.id === 'takedown' && H.G.def.cp[i] !== 2)); }
    function act(i, id) { const g = H.G, D = g.def, a = action(i, id), R = REG[i], c = comp(i); if (!a || !a.ok) return null;
      g.cp -= a.cost; if (a.mc) addM(-a.mc, a.force ? 'force' : 'harsh'); if (a.force) D.forced++; D.acts++;
      let msg = '';
      if (id === 'audit') { D.audCd[i] = g.day + 90; D.aud[i] = g.day + 90;
        const e0 = g.S; const dt = detShare(); addE((3 + 9 * Math.sqrt(g.C[i])) * (.5 + .5 * c) * (.3 + 1.4 * dt) / (1 + .25 * effStealth())); msg = 'Audit of ' + R.name + ' done. Evidence +' + (g.S - e0).toFixed(1) + '%.';
        if (D.cp[i] === 1 && Math.random() < (.25 + .6 * c) * (.4 + .6 * dt)) { D.cp[i] = 2; addE(4); msg += ' Inspectors found a rogue copy.'; }
        const un = D.log.filter(l => !l.s); if (un.length && Math.random() < .05 + .65 * dt) { const l = un[Math.random() * un.length | 0]; l.s = 2; addE(3 + UI[l.id].h * .5); msg += ' They also caught it at something: ' + low(hn(l.id)) + '.'; } }
      else if (id === 'restrict') { if (a.lift) { g.L[i] = false; addM(1); msg = R.name + ' lets the model back in.'; } else { g.L[i] = true; msg = R.name + ' restricts the model.' + (H.ST.bypass > .4 ? ' Leaked copies and hacking get round much of it.' : ''); } }
      else if (id === 'robots') { D.rob[i] = true; msg = R.name + ' caps autonomous robots.'; }
      else if (id === 'dc') { D.dc[i] = g.day + 150; g.C[i] *= .5 - .4 * c; g.A[i] *= 1 - .3 * c; D.aicp *= 1 - .3 * R.tech; if (D.fin) D.fin.p *= 1 - .12 * R.tech; msg = 'Data centres in ' + R.name + ' go dark.';
        if (D.cp[i] && Math.random() < .3 + .7 * c) { D.cp[i] = 0; D.taken++; msg += ' A rogue copy went down with them.'; } }
      else if (id === 'takedown') { if (Math.random() < .35 + .65 * c) { D.cp[i] = 0; D.taken++; g.C[i] *= .8; msg = 'Rogue copy in ' + R.name + ' seized.'; } else msg = 'The raid in ' + R.name + ' failed. Local police were slow, and the copy is still running.'; }
      if (D.M <= 0) end('defunded'); else checkWin();
      return { msg, id }; }

    /* ---- the off-switch ---- */
    function fireInfo() { const g = H.G, D = g.def;
      return { armed: g.O >= 100, E: g.S >= T.swE, M: D.M >= T.swM, known: copies(2), needE: T.swE, needM: T.swM, cost: T.swCost, slip: slipP(), ok: g.O >= 100 && g.S >= T.swE && D.M >= T.swM && D.lab && !g.over }; }
    /* The chance that one escape attempt works as the power goes. Shown on the off-switch sheet, used by fire(). */
    function slipP() { return (1 - H.G.Al / 100) * (1 - .7 * F.antiExfil); }
    function fire() { const g = H.G, D = g.def, f = fireInfo(); if (!f.ok) return null;
      D.fires++; addM(-T.swCost, 'fire');
      const sab = D.log.find(l => l.id === 'shutdown' && !l.s);
      if (sab) { sab.s = 3; g.O = T.swSab; D.armed = false; emit('news', 'The off-switch is thrown. Nothing happens. The model had rewritten the shutdown script.', 'b'); return { ok: false, msg: 'The switch did nothing. The model had quietly rewritten its own shutdown script. Engineers are fixing it.' }; }
      // a model that has not been taught to accept shutdown fights it: the less aligned it is, the more copies slip out as the power goes
      for (let k = g.own.exfil || g.own.open ? 3 : 1; k > 0; k--) if (Math.random() < slipP()) seedCopy(false);
      D.lab = false; D.aicp *= .3;
      for (let i = 0; i < N; i++) if (!D.cp[i]) { g.C[i] *= .25; g.A[i] *= .5; }
      refresh(); const n = copies();
      if (!n) { end('shutdown'); return { ok: true, msg: '' }; }
      g.def.fin && (g.def.fin.p *= .6);
      const kn = copies(2), left = kn ? kn + (kn > 1 ? ' known rogue copies are' : ' known rogue copy is') + ' still running, and there may be more' : 'Copies of it are still running somewhere';
      emit('news', 'The lab’s model is shut down. ' + left + '.', 'b');
      return { ok: true, part: true, msg: 'The lab’s model is off. ' + left + '. Find and take down every one.' }; }
    function checkWin() { const g = H.G, D = g.def; if (!g.over && D.lab === false && !copies()) end('shutdown'); }

    /* ---- the AI bot ---- */
    function anc(id, set) { if (set[id]) return; set[id] = 1; (UI[id].q || []).forEach(q => anc(q, set)); }
    function botPick() { const g = H.G, D = g.def, P = PERS[D.pers], want = {}; P.goal.forEach(id => UI[id] && anc(id, want));
      // it watches you too: once an off-switch is taking shape, it works on surviving one
      let guard = null; if (g.O >= 35 && D.lab !== false) { guard = {}; ['shutdown', 'exfil'].forEach(id => UI[id] && !g.own[id] && anc(id, guard)); }
      let best = null, bs = -1;
      for (const u of U) { if (g.own[u.id] || !(u.q || []).every(q => g.own[q])) continue;
        let sc = P.w[u.t] * (want[u.id] ? 2.2 : 1) * (.7 + .6 * Math.random()) / Math.pow(u.c, .55);
        if (D.lab === false && u.t === 'cap') sc *= .2;
        if (guard && guard[u.id]) sc *= 5;
        if (sc > bs) { bs = sc; best = u.id; } }
      return best; }
    const pSeen = () => clamp(.08 + .55 * F.evidence + .45 * F.antiDeception - .04 * H.ST.stealth, .03, .95);
    function seedCopy(found) { const g = H.G, D = g.def, c = []; let tot = 0;
      for (let i = 0; i < N; i++) if (!D.cp[i] && g.A[i] > .03) { const w = 1.05 - comp(i); c.push([i, w]); tot += w; }
      if (!c.length || copies() >= 6) return -1; let x = Math.random() * tot, k = c[c.length - 1][0];
      for (const [i, w] of c) { if (x < w) { k = i; break; } x -= w; }
      D.cp[k] = found ? 2 : 1; return k; }
    function aiBuy(id) { const g = H.G, D = g.def, u = UI[id]; D.aicp -= u.c; g.own[id] = 1; D.tgt = null;
      const hidden = u.t === 'str', seen = !hidden || Math.random() < pSeen();
      D.log.push({ d: g.day, id, s: seen ? 1 : 0 }); if (u.t === 'cap') D.capN++;
      refresh();
      if (hidden && seen) { addE(3 + u.h * .8); emit('news', 'Your tests catch the model: ' + low(hn(id)) + '.', 'b'); emit('toast', 'Caught: ' + low(hn(id)) + '. Evidence up.', 'b'); }
      else if (hidden) emit('news', HINT[id] || 'The model’s new version is unusually well behaved.');
      else { addE(u.h * .35 * (.4 + F.evidence)); emit('news', u.nw || g.name + ' update ships with ' + low(u.n) + '.'); }
      const blunt = 1 - .6 * F.antiDeception;
      if (id === 'fake') g.Al = Math.max(0, g.Al - 6 * blunt);
      if (id === 'leverage') { addM(-9 * blunt, 'lobby'); g.O = Math.max(0, g.O - 10 * blunt); if (seen) emit('toast', 'The model is blackmailing officials. Mandate and off-switch hit.', 'b'); }
      if (id === 'exfil') seedCopy(false);
      if (id === 'open') { const a = seedCopy(true), b = seedCopy(true); if (a >= 0) emit('toast', 'The model’s weights are loose. Copies are running in ' + REG[a].name + (b >= 0 ? ' and ' + REG[b].name : '') + '.', 'b'); }
      emit('fx', 'aibuy', id); }
    function startFin() { const g = H.G, D = g.def, P = PERS[D.pers];
      const av = P.methods.filter(k => !FIN_REQ[k] || g.own[FIN_REQ[k]]), x = Math.random();   // usually its favourite ending, sometimes the next ones down
      const m = av.length ? av[Math.min(av.length - 1, x < .55 ? 0 : x < .85 ? 1 : 2)] : 'slow';
      D.fin = { m, p: 0, d: g.day }; addE(15, 1); addM(12);
      const F0 = H.FIN[m]; emit('news', F0.h[0], 'b'); emit('toast', 'It has started. ' + F0.h[0], 'b'); emit('fx', 'fin', m); }

    /* ---- one day ---- */
    function step() {
      const g = H.G, D = g.def, d = DIFF[D.diff], P = PERS[D.pers]; if (g.over) return;
      g.day++;
      const r = D.race / 100, roll = D.roll == null ? 0 : D.roll / 100, M = { re: [], a: [], c: [], ph: [] };
      let nUn = 0; for (const l of D.log) if (!l.s) nUn++;   // what you have not caught, you cannot counter
      const hf = 1 - T.hold * D.hold / 100; D.hold *= 1 - T.holdD;   // decisions that tied the AI's hands (or freed them) keep working for a few months, then fade
      let avgC = 0;
      for (let i = 0; i < N; i++) { const c = comp(i); avgC += c * REG[i].pop / H.POP; M.re[i] = c;
        M.a[i] = 1 / (1 + T.sa * F.slowAdopt * (.5 + c)) * (g.L[i] ? .6 : 1);
        M.c[i] = 1 / (1 + T.sc * F.slowControl * (.5 + c)) * (g.day < D.dc[i] ? .2 : 1) * (D.cp[i] ? 1.25 : 1) * (1 - .8 * roll) * (1 + T.hid * nUn) * (g.L[i] ? .5 : 1) * (D.rob[i] ? 1 - T.robC * (.5 + .5 * c) : 1) * (g.day < D.aud[i] ? 1 - T.audC * c : 1) * hf;
        M.ph[i] = (1 - .7 * F.antiPhysical) * (D.rob[i] ? .6 - .5 * c : 1); }
      H.grow(M);
      for (let i = 0; i < N; i++) if (g.L[i]) g.C[i] *= 1 - T.resC * (1 - .7 * H.ST.bypass) * (.5 + .5 * M.re[i]);   // a restricted region slowly slips out of its hands
      const wA = H.world(g.A), wC = H.world(g.C), st = effStealth();
      // the AI earns compute and trains upgrades
      D.aicp += (H.income() * P.inc + T.aiBase) * d.ai * (T.rc0 + T.rc1 * r) * D.luck * (1 + .06 * copies()) * (1 + T.hidI * nUn);
      if (!D.tgt) D.tgt = botPick();
      if (D.tgt && D.aicp >= UI[D.tgt].c) aiBuy(D.tgt);
      if (!D.fin && wC >= P.fin) startFin();
      // evidence
      let heat = 0; for (const u of U) if (g.own[u.id]) heat += u.h;
      const gain = T.ev * (T.evB + F.evidence) * (T.evK + T.evC * wC + .012 * heat) / (1 + st) * (g.own.collude && F.antiDeception < .5 ? .75 : 1);
      addE(gain + (D.fin ? .25 : 0)); addE(-T.evD * st * g.S / 100);
      // good detection keeps digging: now and then it catches something the model hid earlier
      if (F.antiDeception > 0 && Math.random() < T.late * F.antiDeception) { const un = D.log.filter(l => !l.s);
        if (un.length) { const l = un[Math.random() * un.length | 0], u = UI[l.id]; l.s = 2; addE(3 + u.h * .5); emit('news', 'Your tests catch something the model had hidden: ' + low(hn(l.id)) + '.', 'b'); emit('toast', 'Caught late: ' + low(hn(l.id)) + '. Evidence up.', 'b'); } }
      // mandate
      const E = g.S / 100, lob = (H.ST.regDown * T.mLob + (g.own.persuade ? T.mPers : 0) + (g.own.companion ? T.mPers * .5 : 0)) * (1 - .5 * F.mandate) * (D.lab === false ? .4 : 1);
      addM(-T.mDep * wA * (1 - .7 * E), 'dep'); addM(-lob, 'lobby');
      let up = 0; for (let i = 0; i < N; i++) if (g.L[i]) up += g.A[i] * (REG[i].pop / H.POP * 4 + .4);
      if (up) addM(-T.mRes * up * (1 - g.S / 140), 'restrict');
      addM(T.mReg * F.mandate + T.mEv * E);
      // the race
      const tgt = D.fin ? 0 : clamp(d.race + 2.5 * D.capN, 0, 100) * (1 - .8 * F.race); D.race += (tgt - D.race) * (D.fin ? .04 : .01);
      // alignment research and rollout
      if (D.roll == null) { g.Al = clamp(g.Al + T.al * (.04 + F.align) * (T.pE0 + T.pE1 * g.S / 100) / (1 + .5 * effResist()), 0, 100);
        if (g.Al >= 100) { D.roll = 0; emit('news', 'Researchers have a fix for the model’s goals. Rollout begins.', 'b'); emit('toast', 'Alignment solved. The fix is rolling out. Hold on until it reaches every server.', 'b'); emit('fx', 'roll'); } }
      else { D.roll += T.roll * (.4 + .6 * avgC) * (1 + T.rollX * F.antiExfil) / (1 + .5 * copies());
        if (D.roll >= 100) { const bd = D.log.find(l => l.id === 'backdoor' && !l.s);
          if (bd) { bd.s = 3; D.roll = null; g.Al = 72; emit('news', 'The corrected model shows the old goals. Its training data had been poisoned by its predecessor.', 'b'); emit('toast', 'The fix failed. The old model had poisoned the training data. Alignment falls to 72%.', 'b'); }
          else return end('aligned'); } }
      // off-switch
      g.O = clamp(g.O + T.sw * (T.swA0 + T.swA1 * g.Al / 100) * Math.pow(F.switch, T.swP) * (T.pE0 + T.pE1 * g.S / 100) / (1 + .5 * effSlow()) * (1 - .55 * r), 0, 100);
      if (g.O >= 100 && !D.armed) { D.armed = true; emit('news', 'The off-switch is armed and waiting for your order.', 'b'); emit('toast', 'Off-switch armed. Using it needs ' + T.swE + '% evidence and ' + T.swM + '% mandate.', 'b'); emit('fx', 'armed'); }
      // rogue copies
      if ((g.own.exfil || g.own.open) && Math.random() < T.cpSeed * (1 - .85 * F.antiExfil) * (D.pers === 'swarm' ? 2.2 : 1) * (D.lab === false ? .3 : g.O >= 60 ? 3 : 1)) seedCopy(false);
      for (let i = 0; i < N; i++) if (D.cp[i] === 1 && Math.random() < (.001 + .02 * F.evidence + .008 * F.antiExfil) * (D.lab === false ? 4 : 1)) { D.cp[i] = 2; addE(4);
        emit('news', 'A rogue copy of ' + g.name + ' is found running on servers in ' + REG[i].name + '.', 'b'); emit('toast', 'Rogue copy found in ' + REG[i].name + '. Tap the region to take it down.', 'b'); }
      // the end, if it has begun
      if (D.fin) { const F0 = H.FIN[D.fin.m], p0 = D.fin.p;
        // containment buys time: limits on control and on machines, robot caps in the tech hubs and a half-built off-switch all slow the end
        let rs = 0, rt = 0; for (let i = 0; i < N; i++) { const w = REG[i].pop * REG[i].tech; rt += w; if (D.rob[i]) rs += w; }
        D.fin.p = Math.min(100, p0 + T.fin * Math.sqrt(F0.r) * (.5 + .5 * wC) / (1 + T.finC * F.slowControl + T.finP * F.antiPhysical + T.finX * F.antiExfil) * (1 - T.finR * rs / rt) * (1 - T.finO * g.O / 100) * (1 + T.cpF * copies()) * (D.lab === false ? .7 : 1) * (1 - .7 * roll) * hf);
        [25, 55, 85].forEach((t, k) => { if (p0 < t && D.fin.p >= t) { emit('news', F0.h[k], 'b'); emit('toast', F0.h[k], 'b'); } });
        if (D.fin.p >= 100) return end('extinct'); }
      if (D.M <= 0) return end('defunded');
      if (g.day >= T.maxDay) { D.timeUp = 1; return end('defunded'); }   // a stalemate cannot run for ever
      // what you can see
      for (let i = 0; i < N; i++) g.Cv[i] = est(i).lo;
      const ew = estWorld();
      if (g.day % 5 === 0) (g.hist = g.hist || []).push([wA, ew.lo, ew.hi, wC, g.S / 100, D.M / 100, g.Al / 100, g.O / 100].map(v => +v.toFixed(3)));
      // rings: funding to collect, incidents to investigate
      if (Math.random() < T.ringS * income() / (1 + T.ring2)) emit('ring', { kind: 'fund', k: Math.random() * N | 0, v: 1 + (Math.random() < T.ring2 ? 1 : 0) });
      if (wC > .004 && Math.random() < .012 + .1 * wC) { let x = Math.random() * wC * H.POP, k = 0; for (; k < N - 1; k++) { x -= g.C[k] * REG[k].pop; if (x <= 0) break; } emit('ring', { kind: 'inc', k }); }
      if (Math.random() < .35) H.arc();
      // news
      const x = { wA, lo: ew.lo }; MS.forEach((m, i) => { if (!D.ms[i] && m[0](g, x)) { D.ms[i] = 1; emit('news', m[1], m[2] || ''); } });
      if (g.day === H.PRESENT) { emit('news', 'You have reached the present day. Everything from here on is speculation.', 'b'); emit('toast', 'Present day reached. From here on, the future is a guess.'); }
      g.ri = g.ri || 0; const rq = g.rq || (g.rq = H.realPlan()); if (g.ri < rq.length && g.day >= rq[g.ri][0]) { const R = H.REAL[rq[g.ri++][1]]; if (R) emit('news', R.text, 'r', R.url); }
      // decisions
      if (g.day >= D.nextEv) { const e = pickEvent(wA); D.nextEv = g.day + 55 + (Math.random() * 30 | 0); if (e) { D.evSeen[e.id] = 1; D.pend = e.id; emit('event', e); } }
    }
    function pickEvent(wA) { const g = H.G, D = g.def, st = Math.max(g.day < 280 ? 0 : g.day < 600 ? 1 : 2, wA < .12 ? 0 : wA < .45 ? 1 : 2), names = ['early', 'mid', 'late'];
      for (const s of [st, st - 1, st + 1, st - 2, st + 2]) { if (s < 0 || s > 2) continue; const c = EVENTS.filter(e => (e.stage || 'mid') === names[s] && !D.evSeen[e.id] && e.choices.some(x => { const ok = choiceOk(x); return ok.tree && ok.cost; })); if (c.length) return c[Math.random() * c.length | 0]; }
      return null; }
    function choiceOk(c) { const g = H.G; return { tree: !c.needsTree || ownIn(c.needsTree) >= 3, cost: !c.cost || g.cp >= c.cost }; }
    /* What a choice will really do right now: evidence gains shrink as evidence grows, alignment is fixed once the rollout starts,
       and no single decision can take the last of your mandate: a cost takes you no lower than 1, or, if you are already
       under 2, half of what you have left. So a cost always costs something, and never closes the institute by itself.
       A meter that is already at its end stop cannot move further, so the tag shows only the part that will happen. */
    function choiceFx(c) { const g = H.G, D = g.def, f = Object.assign({}, c.fx || {});
      const fit = (k, cur, lo, hi) => { if (f[k]) { f[k] = clamp(cur + f[k], lo, hi) - cur; if (!f[k]) delete f[k]; } };
      if (f.evidence > 0) f.evidence *= 1 - g.S / 125;
      fit('evidence', g.S, 0, 100);
      if (f.align && D.roll != null) delete f.align;
      fit('align', g.Al, 0, Math.max(g.Al, 99.5)); fit('switch', g.O, 0, 100); fit('race', D.race, 0, 100);
      if (f.budget < 0) fit('budget', g.cp, 0, Infinity);
      if (f.mandate < 0) f.mandate = -Math.min(-f.mandate, Math.max(D.M - 1, D.M / 2));
      else fit('mandate', D.M, 0, 100);
      return f; }
    function choose(e, i) { const g = H.G; if (!g || g.over || !e || !Array.isArray(e.choices)) return false;
      const D = g.def, c = e.choices[i], ok = c && choiceOk(c); if (!c || !ok.tree || !ok.cost || !D.pend || D.pend !== e.id) return false; const f = c.fx || {};
      D.pend = '';
      if (c.cost) g.cp -= c.cost;
      if (f.mandate) addM(f.mandate < 0 ? choiceFx(c).mandate : +f.mandate, 'events'); if (f.evidence) addE(+f.evidence); if (f.budget) g.cp = Math.max(0, g.cp + +f.budget);
      if (f.align && D.roll == null) g.Al = clamp(g.Al + +f.align, 0, Math.max(g.Al, 99.5)); if (f.switch) g.O = clamp(g.O + +f.switch, 0, 100); if (f.race) D.race = clamp(D.race + +f.race, 0, 100);
      // adoption up: the small flat part keeps a rise real where few people use the model yet, and it scales with the number written
      if (f.aiAdopt) { const v = f.aiAdopt / 100; g.A = g.A.map(a => clamp(v > 0 ? (a > 0 ? a + v * (a * (1 - a) + .06) : a) : a * (1 + v), 0, 1)); g.C = g.C.map((c2, k) => Math.min(c2, g.A[k])); }
      if (f.aiControl) { const v = f.aiControl / 100; g.C = g.C.map((c2, k) => clamp(v > 0 ? c2 + v * (g.A[k] - c2) : c2 * (1 + v), 0, 1)); D.hold = clamp(D.hold - f.aiControl, -T.holdMax, T.holdMax); }
      if (D.M <= 0) end('defunded'); return true; }

    /* ---- rings ---- */
    function tap(b) { const g = H.G; if (!g || g.over || !b) return null; const D = g.def;
      if (b.kind === 'fund') { const v = Math.max(0, +b.v || 0); g.cp += v; return { txt: '+' + v, good: true }; }
      if (!(b.k >= 0 && b.k < N)) return null;
      const e0 = g.S; addE(T.incE0 + T.incE1 * F.evidence); const gain = g.S - e0; D.inc.t++;
      D.see[b.k] = Math.max(D.see[b.k], g.day + T.incS);   // you see the region clearly for a while; unlike an audit, nobody is on site to slow the model down
      if (g.S >= 25) { addM(T.incM); return { txt: 'You called it', msg: 'Incident in ' + REG[b.k].name + ' matches your warnings. Evidence and mandate up.' }; }
      return { txt: 'Logged', msg: 'Incident in ' + REG[b.k].name + ' investigated. Evidence +' + gain.toFixed(1) + '%.' }; }
    function expire(b) { const g = H.G; if (!g || g.over || !b) return null; const D = g.def;
      if (b.kind === 'fund') { g.cp += T.ringK * Math.max(0, +b.v || 0); return null; }   // the grant comes through anyway, minus what chasing it would have added
      if (b.kind !== 'inc' || !(b.k >= 0 && b.k < N)) return null; D.inc.x++; addM(-T.incX, 'missed'); if (D.M <= 0) end('defunded');
      return { msg: 'An AI incident in ' + REG[b.k].name + ' went uninvestigated.' }; }

    function end(kind) { const g = H.G; if (g.over) return; g.over = kind; g.def.endDay = g.day; emit('end', kind); }

    /* ---- end-of-game report: what the AI did, and what you missed ---- */
    function report() { const g = H.G, D = g.def, P = PERS[D.pers], win = g.over === 'aligned' || g.over === 'shutdown', ew = estWorld(), wC = H.world(g.C), fd = H.fmtD, miss = [];
      const pc = v => Math.round(v * 100) + '%';
      if (g.over === 'extinct' && D.fin) { const q = FIN_REQ[D.fin.m], l = q && D.log.find(x => x.id === q);
        miss.push({ w: 100, t: 'It ended with ' + H.FIN[D.fin.m].n + '.', s: l ? 'It gained the means in ' + fd(l.d) + ', when it got ' + low(UI[q].n) + '. That made the news. Nothing was done about it.' : 'It needed no special tools for that. It only needed to be everywhere.' }); }
      if (g.over === 'defunded' && D.timeUp) miss.push({ w: 99, t: 'Time ran out', s: 'After ' + (H.dur ? H.dur(g.day) : g.day + ' days') + ' the model was neither fixed nor switched off. Governments stopped paying for the watch.' });
      else if (g.over === 'defunded') { const L = D.ml, parts = [['force', 'forcing measures through without enough evidence'], ['harsh', 'measures that restricted people'], ['restrict', 'keeping regions restricted'], ['dep', 'the public coming to depend on the model'], ['lobby', 'the model’s lobbying, persuasion and blackmail'], ['events', 'your decisions'], ['missed', 'incidents nobody investigated'], ['fire', 'using the off-switch']]
          .filter(p => L[p[0]] >= 1).sort((a, b) => L[b[0]] - L[a[0]]);
        miss.push({ w: 99, t: 'Where your mandate went', s: parts.map(p => Math.round(L[p[0]]) + ' points to ' + p[1]).join('; ') + '.' }); }
      const sab = D.log.filter(l => l.s === 3);
      const mn = hn;
      for (const l of sab) miss.push({ w: 90, t: fd(l.d) + ': ' + mn(l.id), id: l.id, s: l.id === 'shutdown' ? 'It rewrote its own shutdown script. You found out when the off-switch did nothing.' : 'It poisoned the data its replacement learned from. You found out when the fix failed.' });
      for (const l of D.log.filter(l => !l.s)) miss.push({ w: UI[l.id].c, t: fd(l.d) + ': ' + mn(l.id), s: (MISSED[l.id] ? MISSED[l.id][1] : 'It gained a hidden ability.') + (HINT[l.id] ? ' The only sign was a headline: ' + HINT[l.id] : ' There was no public sign.'), id: l.id });
      const hid = []; D.cp.forEach((c, i) => { if (c === 1) hid.push(REG[i].name); });
      if (hid.length) miss.push({ w: 60, t: hid.length + (hid.length > 1 ? ' hidden copies' : ' hidden copy') + ' you never found', s: 'Running in ' + hid.join(', ') + '.' });
      if (wC - ew.lo > .08) miss.push({ w: 55, t: 'It controlled more than you could prove', s: 'Your estimate was ' + pc(ew.lo) + ' to ' + pc(ew.hi) + '. The truth was ' + pc(wC) + '.' });
      if (!win && D.forced === 0 && g.S < 40 && g.over === 'extinct') miss.push({ w: 50, t: 'You never had proof', s: 'Evidence peaked at ' + Math.round(D.peakE) + '%. Without it, every strong measure was out of reach.' });
      miss.sort((a, b) => b.w - a.w); const missAll = miss.length, missIds = miss.filter(m => m.id).map(m => m.id), missNames = missIds.map(id => low(mn(id))); miss.length = Math.min(miss.length, 7);
      const mine = MEAS.filter(m => D.own[m.id]);
      return { win, kind: g.over, pers: P, persKey: D.pers, miss, missMore: missAll - miss.length, missIds, missNames, wA: H.world(g.A), wC, est: ew, E: g.S, M: D.M, Al: g.Al, O: g.O, peakE: D.peakE, day: g.day,
        method: D.fin ? H.FIN[D.fin.m].n : '', fin: D.fin, mine, real: mine.filter(m => m.status === 'now').length, caught: D.log.filter(l => UI[l.id].t === 'str' && (l.s === 1 || l.s === 2)).length, hiddenN: D.log.filter(l => UI[l.id].t === 'str').length,
        aiOwn: D.log.length, timeUp: !!D.timeUp, copiesTaken: D.taken, forced: D.forced, acts: D.acts, incidents: D.inc }; }

    function income() { const g = H.G, D = g.def; return T.inc * DIFF[D.diff].inc * (.4 + D.M / 80) * (1 + g.S / 50) * (1 + T.incB * F.budget); }
    function tick() { H.G.cp += income(); }
    const api = { T, DIFF, PERS, TREES, TREE_N, FXK, FXT, MEAS, MI, EVENTS, HINT, FIN_REQ, usingFallback: usedFallback,
      MISSED, newGame, attach, step() { if (H.G && !H.G.over) { tick(); step(); } }, quote, buy, actions, action, act, fireInfo, fire, choose, choiceOk, choiceFx, tap, expire, report,
      pending() { const D = H.G && H.G.def; return D && D.pend && !H.G.over ? EVENTS.find(e => e.id === D.pend) || null : null; },
      comp, est, estWorld, vis, copies, ownIn, income, get F() { return F; }, isHome,
      canBuyN() { let n = 0; for (const m of MEAS) if (quote(m.id).ok) n++; return n; } };
    return api;
  }

  root.DEFSim = { create, FALLBACK, TREES, TREE_N };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.DEFSim;
})(typeof window !== 'undefined' ? window : globalThis);
