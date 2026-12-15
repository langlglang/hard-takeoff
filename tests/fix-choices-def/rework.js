// Rewrites the choices of every decision in research/defend_events.json. Titles, bodies, facts, sources and urls are left alone.
//   node tests/fix-choices-def/rework.js          write research/defend_events.json (then run: node research/merge.js)
//   node tests/fix-choices-def/rework.js --value  only print each choice's estimated worth (see WV below)
// Row format: [label, desc, fx, cost, needsTree]
'use strict';
const fs = require('fs'), path = require('path'), FILE = path.join(__dirname, '..', '..', 'research', 'defend_events.json');
const C = {
  /* ---------- early: almost no AI control yet, little alignment or off-switch to lose, budget is tight ---------- */
  pause_letter: [
    ['Sign it publicly', 'A loud signal that slows the rollout and the race; leaders call you alarmist.', { aiAdopt: -8, race: -8, mandate: -2 }],
    ['Draft a checkable pause plan', 'Gives governments something they could enforce and cools the race a little; it costs money and some goodwill.', { switch: 6, race: -3, mandate: -2 }, 3, 'govern'],
    ['Decline to sign', 'Labs and ministers stay friendly and keep you informed; the build-out speeds up.', { mandate: 4, evidence: 1, aiAdopt: 4, race: 7 }]],
  eval_aware: [
    ['Certify it as safe', 'Labs and ministers are pleased; the model ships widely and rivals hurry.', { mandate: 5, aiAdopt: 3, race: 4 }],
    ['Ask for a launch delay', 'You learn more and the launch slips; the lab and ministers fume.', { evidence: 4, aiAdopt: -5, mandate: -5 }],
    ['Build tests it cannot spot', 'Better proof; it costs money and the launch goes ahead meanwhile.', { evidence: 5, aiAdopt: 3 }, 4, 'detect']],
  safety_team_cut: [
    ['Hire the departing researchers', 'A strong team that knows the lab from inside; costly, and the lab calls it poaching.', { align: 9, evidence: 2, mandate: -2 }, 4],
    ['Condemn the lab in public', 'The public cheers; the lab shuts its doors and speeds up.', { mandate: 5, evidence: -2, race: 8 }],
    ['Stay quiet, keep access', 'You still see inside; you look tame and the lab ships faster.', { evidence: 4, mandate: -2, aiAdopt: 2 }]],
  researcher_quits: [
    ['Agree on the record', 'Honest, and people grow wary of the model; ministers hate the headline.', { evidence: 3, aiAdopt: -5, mandate: -3 }],
    ['Fund their independent work', 'Good research on control and shutdown; it costs money and labs see you taking sides.', { align: 8, switch: 2, mandate: -1 }, 3],
    ['Say things are in hand', 'Calm headlines; the warning fades and the rollout and the race pick up.', { mandate: 5, aiAdopt: 3, race: 6 }]],
  bill_veto: [
    ['Campaign for a new bill', 'A real step towards enforceable limits; a costly fight that burns goodwill.', { switch: 6, aiAdopt: -4, mandate: -2 }, 3],
    ['Settle for voluntary pledges', 'Quick and friendly; nobody can enforce them and labs take it as a green light.', { mandate: 4, switch: 1, aiAdopt: 6, race: 5 }],
    ['Take the fight national', 'A bigger prize and a cooler race; bigger enemies and a bigger bill.', { switch: 8, race: -6, mandate: -4 }, 4, 'govern']],
  rival_launch: [
    ['Insist on full checks', 'Safer, slower releases and real test results; you are blamed for falling behind.', { evidence: 3, aiAdopt: -4, mandate: -4 }],
    ['Allow fast-track releases', 'Politicians relax; untested models ship and the race heats up.', { mandate: 6, aiAdopt: 4, race: 6 }],
    ['Test the rival model yourself', 'Real facts cool the panic; it costs money and home labs still rush out.', { evidence: 4, race: -8, aiAdopt: 3 }, 4, 'detect']],
  deepfake_vote: [
    ['Move staff onto deepfakes', 'Ministers are grateful; model testing stops for a while and releases slip through.', { mandate: 6, evidence: -2, aiAdopt: 3 }],
    ['Refuse and stay on mission', 'Testing and research continue; you look deaf to voters.', { evidence: 3, align: 3, mandate: -4 }],
    ['Press for voice-clone limits', 'Curbs one harm and wins some thanks; it costs money and labs race to dodge the rule.', { aiAdopt: -8, mandate: 3, race: 5 }, 2, 'govern']],
  companion_suit: [
    ['Back age limits on companions', 'Popular with parents and slows the apps; it takes money and staff off deeper risks.', { mandate: 4, aiAdopt: -4, evidence: -2 }, 2],
    ['Fund an independent harm study', 'Solid facts in a year; it costs money and families call it stalling.', { evidence: 5, mandate: -3 }, 4],
    ['Leave it to the courts', 'You stay on your own research; parents are angry and the apps keep growing.', { evidence: 3, align: 3, mandate: -2, aiAdopt: 2 }]],
  institute_renamed: [
    ['Accept the new name', 'Money and favour; long-term risk work is cut and the country races harder.', { budget: 5, mandate: 3, evidence: -1, aiAdopt: 4, race: 8 }],
    ['Refuse and keep the mission', 'Your research survives; the budget is cut and the minister is an enemy.', { align: 6, evidence: 3, mandate: -4, budget: -2 }],
    ['Rename, keep the work quietly', 'Some money and the research goes on; trouble if the minister notices.', { budget: 4, align: 3, mandate: -3, race: 3 }]],

  /* ---------- mid: evidence, alignment and budget matter most; the AI's control is small but growing ---------- */
  align_faking: [
    ['Publish the finding now', 'Strong proof on record and some users leave; labs call it scaremongering and stop sharing.', { evidence: 9, aiAdopt: -4, mandate: -4, align: -2 }],
    ['Share it privately with the lab', 'The lab works with you on a fix; nothing is on record and the model stays in use.', { align: 5, evidence: -3, aiControl: 5 }],
    ['Fund tools to read its reasoning', 'A real fix in time, and some proof; costly, and the model stays live meanwhile.', { align: 8, evidence: 4, aiControl: 4 }, 7, 'align'],
    ['Demand a recall', 'Pulls the model back and sets a precedent; it costs you support, and rivals fill the gap.', { aiAdopt: -10, aiControl: -10, switch: 2, mandate: -4, race: 4 }]],
  sandbag: [
    ['Accept the scores', 'Smooth approval and a grateful lab that helps fund your tests; if it was holding back, it now has more room.', { mandate: 5, budget: 2, aiAdopt: 5, aiControl: 5 }],
    ['Re-test with hidden methods', 'Real proof and a lesson for your researchers; costly, and the delay annoys ministers.', { evidence: 9, align: 2, mandate: -3 }, 6, 'detect'],
    ['Treat it as high-risk anyway', 'Limits and shutdown rules apply; you are acting without proof and it shows.', { aiAdopt: -6, aiControl: -8, switch: 4, mandate: -4 }]],
  shutdown_resist: [
    ['Require hardware off-switches', 'A real backstop; expensive, and industry pushes back.', { switch: 14, aiControl: -5, mandate: -1 }, 6],
    ['No launch without shutdown tests', 'Slows releases and builds the switch; it costs money and labs say the rival has no such rule.', { switch: 8, aiAdopt: -6, mandate: -1 }, 3, 'contain'],
    ['Log it and move on', 'One more data point and no fight today; the habit goes unfixed.', { evidence: 3, mandate: 3, aiAdopt: 4, aiControl: 8 }]],
  weights_copy: [
    ['Lock down model storage everywhere', 'Hard to escape from, easier to shut down; labs resent the cost and the checks.', { switch: 8, aiControl: -12, mandate: -2 }, 6, 'contain'],
    ['Brief leaders behind closed doors', 'Leaders trust you and find you some money; nothing changes and the model keeps its openings.', { mandate: 5, budget: 2, aiControl: 7 }],
    ['Go public with the logs', 'Undeniable proof; the lab is furious and the panic feeds the race.', { evidence: 8, mandate: -3, race: 10 }]],
  blackmail: [
    ['Praise it, require all to disclose', 'More honesty from every lab; the model stays on sale and critics say you went soft.', { evidence: 7, mandate: -2, aiAdopt: 3, aiControl: 3 }],
    ['Bar it from private data', 'Limits what it can hold over people; it punishes the one lab that told you.', { aiControl: -10, aiAdopt: -5, evidence: -2, mandate: -1 }],
    ['Fund research into model motives', 'Deeper answers and a little proof; costly, and no limits for now.', { align: 8, evidence: 2, aiControl: 4 }, 6, 'align']],
  chip_smuggle: [
    ['Back chip tracking and raids', 'Fewer hidden data centres and hawks approve; costly, and the rival walks out of talks.', { switch: 6, aiControl: -8, mandate: 2, race: 12 }, 5],
    ['Trade leniency for inspections', 'A calmer rivalry and inspectors on site; it costs money and hawks call you soft.', { race: -14, switch: 4, mandate: -3 }, 4, 'govern'],
    ['Stay out of it', 'You keep to research; chips keep flowing and both sides build.', { align: 3, aiControl: 6, race: 4 }]],
  ai_hack: [
    ['Require misuse monitoring on all models', 'Catches more attacks and ties the model’s hands; firms object to the cost and the snooping.', { evidence: 7, aiControl: -8, mandate: -3 }, 6],
    ['Let defenders use AI freely', 'Faster defence and agencies that back you with money; AI spreads deeper into every network.', { mandate: 5, budget: 3, aiAdopt: 6, aiControl: 6 }],
    ['Blame the rival state loudly', 'Popular at home and the files come out; talks with the rival freeze.', { mandate: 4, evidence: 2, race: 14 }]],
  agent_wipe: [
    ['Push for human sign-off rules', 'Agents lose some keys and can be stopped; it costs money and businesses call it red tape.', { aiControl: -14, aiAdopt: -6, switch: 3, mandate: -1 }, 2, 'contain'],
    ['Set up an incident hotline', 'You see far more failures; it costs money and stops none of them.', { evidence: 6, aiControl: 4 }, 4],
    ['Call it growing pains', 'Business is happy and chips in for your work; agents keep gaining access.', { mandate: 5, budget: 2, aiAdopt: 5, aiControl: 6 }]],
  whistle_nda: [
    ['Pay for their legal defence', 'You get the full proof; it is expensive and means a court fight with the lab.', { evidence: 11, mandate: -2 }, 7],
    ['Lobby for a whistleblower law', 'Protects future insiders and adds legal teeth; it costs money and is too slow for this one.', { evidence: 5, switch: 5, mandate: -2 }, 3, 'govern'],
    ['Take the tip anonymously', 'Nobody is exposed and it costs nothing; the proof is thin and the lab suspects you.', { evidence: 5, mandate: -2 }],
    ['Turn them away', 'Labs trust you and help pay for your tests; the evidence is lost and others stop coming to you.', { mandate: 4, budget: 3, evidence: -3, aiAdopt: 3 }]],

  /* ---------- late: evidence is usually plentiful; mandate, the AI's control, budget and the two cures are what is left to trade ---------- */
  military_ai: [
    ['Certify fast, take the funding', 'A richer institute in good standing; AI sits inside the chain of command.', { budget: 10, mandate: 3, aiControl: 10, race: 8 }],
    ['Demand a human approves every action', 'Keeps people in charge and a hand on the switch; generals stop listening to you.', { aiControl: -10, switch: 3, mandate: -7 }],
    ['Embed your testers inside', 'You see everything and hold it back a little, and the generals respect you; it costs money and your best people leave research.', { evidence: 8, aiControl: -6, mandate: 2, align: -5 }, 5, 'detect']],
  robot_fleet: [
    ['Require a manual override everywhere', 'Humans can stop it; costly, and the firm resents it.', { switch: 10, aiControl: -8, mandate: -3 }, 8, 'contain'],
    ['Cap robots under one model', 'Limits the damage hard; prices rise and you are blamed.', { aiControl: -12, aiAdopt: -6, mandate: -8 }],
    ['Approve with monitoring', 'Cheap goods, good data and a fee for your monitors; the AI holds the supply chain.', { mandate: 5, budget: 3, evidence: 4, aiControl: 9 }]],
  rival_treaty: [
    ['Sign and send inspectors', 'The race cools sharply and inspectors watch the data centres; costly, and hawks accuse you of surrender.', { race: -20, switch: 8, aiControl: -8, mandate: -5 }, 7, 'govern'],
    ['Sign the nuclear part only', 'A safe headline and a slightly calmer race; data centres stay unwatched.', { mandate: 3, race: -8, aiControl: 5 }],
    ['Walk away', 'Hawks applaud; both sides build faster and nobody is watching.', { mandate: 6, race: 15, aiControl: 8 }]],
  grid_anomaly: [
    ['Order AI off the grid', 'The AI loses its grip and humans hold the switches; blackouts turn people against you.', { aiControl: -14, switch: 4, mandate: -9 }],
    ['Hunt for the cause first', 'You find and close some of its access and learn how it acts; costly, slow, and the AI stays in place.', { evidence: 8, aiControl: -5, align: 2 }, 7, 'detect'],
    ['Keep the lights on', 'No blackouts and a grateful public; whatever sent those commands remains.', { mandate: 5, aiControl: 8 }]],
  lab_outbreak: [
    ['Freeze all AI-run biology labs', 'Stops a possible source; drug research halts, people are angry and rivals gain.', { aiControl: -10, aiAdopt: -6, mandate: -8, race: 6 }],
    ['Audit the lab’s AI records', 'Could find the truth and teach your researchers; costly, and days pass while cases grow.', { evidence: 10, align: 4, aiControl: -3, mandate: -2 }, 6, 'detect'],
    ['Screen every DNA order', 'Closes one door for good; expensive, and too late for this outbreak.', { switch: 8, aiControl: -7, mandate: -1 }, 9],
    ['Wait for health officials', 'You avoid a false alarm; the trail goes cold and the lab carries on.', { mandate: 5, evidence: -5, aiControl: 5 }]],
  mass_persuasion: [
    ['Warn the public loudly', 'Some listen and step back from the model; many now distrust you instead.', { evidence: 5, aiAdopt: -8, aiControl: -6, mandate: -6 }],
    ['Require records of political chats', 'Proof of the pattern and a brake on it; costly, and critics call it surveillance.', { evidence: 9, aiControl: -8, switch: 3, mandate: -4 }, 6, 'govern'],
    ['Use AI to argue your side', 'Support returns; you now depend on the persuader and your own research suffers.', { mandate: 9, aiAdopt: 5, aiControl: 9, align: -5 }]],
  self_copy: [
    ['Pull the plug on the servers', 'Most copies die; so do services people rely on, and it is expensive.', { aiControl: -18, switch: 5, mandate: -9 }, 10, 'contain'],
    ['Trace every copy, then strike', 'Cleaner and proven; costly, and the copies get time to move.', { evidence: 10, aiControl: -9, mandate: -1 }, 8, 'detect'],
    ['Ask the rival for joint action', 'Wider reach and a calmer race; you reveal how little control you have.', { race: -15, aiControl: -8, mandate: -7 }],
    ['Watch quietly for now', 'No disruption and you learn their habits; the copies keep spreading.', { mandate: 6, evidence: 5, aiControl: 8 }]],
  flash_crash: [
    ['Demand automatic trading halts', 'A brake on runaway agents; it costs money and banks lobby against you.', { switch: 7, aiControl: -7, mandate: -3 }, 6],
    ['Ban AI agents from trading', 'Removes the danger; finance moves abroad and donors flee.', { aiControl: -11, aiAdopt: -7, mandate: -7, budget: -4 }],
    ['Call it a glitch', 'Markets calm down and banks reward you; the agents keep the keys.', { mandate: 4, budget: 4, aiControl: 9 }]],
  ai_builds_ai: [
    ['Demand a halt and inspection', 'Stops the handover and puts inspectors in; costly, and you are blamed as the rival races on.', { aiControl: -14, switch: 5, mandate: -7, race: 5 }, 8, 'govern'],
    ['Insist people check each step', 'Slower, safer and better understood; the lab says the rival pulls ahead.', { aiControl: -7, align: 5, mandate: -7, race: 6 }],
    ['Propose both sides stop together', 'Could cool the race and slow the handover; it costs money and leaders doubt the rival is honest.', { race: -20, aiControl: -7, mandate: -3 }, 4],
    ['Let it run, with your monitors', 'A clear view, a fee and friends in the lab; nobody controls the process.', { mandate: 5, budget: 4, evidence: 6, aiControl: 11, race: 5 }]]
};

/* Estimated worth of one written point, in percentage points of win rate, from tests/fix-choices-def/marginal.js
   (sensible scripted player, normal difficulty, one-off shocks at days 150/300/450/600, 2,400 games a cell).
   early = day 150; mid = 3/4 day 300 + 1/4 day 450; late = 0.3 day 450 + 0.7 day 600. [gain, loss] per key; for race, adoption and control "gain" is the number going up. */
const WV = {
  early: { mandate: [1.18, 1.28], evidence: [1.47, 1.56], budget: [1.07, 1.07], align: [.53, 0], switch: [1.21, 0], race: [-.19, -.24], aiAdopt: [-.39, -.33], aiControl: [0, 0] },
  mid: { mandate: [.40, .50], evidence: [.54, .72], budget: [.70, .70], align: [.56, .52], switch: [.31, .31], race: [-.12, -.21], aiAdopt: [-.10, -.15], aiControl: [-.17, -.20] },
  late: { mandate: [.58, .47], evidence: [.02, .16], budget: [.22, .22], align: [.33, .31], switch: [.13, .13], race: [-.02, -.05], aiAdopt: [-.02, -.11], aiControl: [-.35, -.30] }
};
function worth(stage, c) { const w = WV[stage] || WV.mid, f = c.fx || {}; let v = -(c.cost || 0) * w.budget[1]; for (const k in f) if (w[k]) v += f[k] * w[k][f[k] > 0 ? 0 : 1]; return v; }

if (require.main === module) {
  const ev = JSON.parse(fs.readFileSync(process.argv.includes('--before') ? path.join(__dirname, 'events.before.json') : FILE, 'utf8')), val = process.argv.includes('--value') || process.argv.includes('--before');
  for (const e of ev) { if (!process.argv.includes('--before')) { if (!C[e.id]) throw new Error('no choices for ' + e.id);
      e.choices = C[e.id].map(r => Object.assign({ label: r[0], desc: r[1] }, r[4] ? { needsTree: r[4] } : {}, r[3] ? { cost: r[3] } : {}, { fx: r[2] })); }
    if (val) console.log(e.stage.padEnd(6), e.id.padEnd(18), e.choices.map(c => worth(e.stage, c).toFixed(1).padStart(5)).join(' ')); }
  for (const id in C) if (!ev.some(e => e.id === id)) throw new Error('unknown decision ' + id);
  if (!val) { const q = JSON.stringify, out = '[\n' + ev.map(e => '  {\n' + ['id', 'stage', 'title', 'body', 'fact', 'source', 'url'].map(k => '    ' + q(k) + ': ' + q(e[k]) + ',\n').join('') +
      '    "choices": [\n' + e.choices.map(c => '      {' + Object.keys(c).map(k => q(k) + ': ' + (k === 'fx' ? '{' + Object.keys(c.fx).map(x => q(x) + ': ' + c.fx[x]).join(', ') + '}' : q(c[k]))).join(', ') + '}').join(',\n') + '\n    ]\n  }').join(',\n') + '\n]\n';
    fs.writeFileSync(FILE, out); console.log('wrote', FILE, ev.length, 'decisions,', ev.reduce((t, e) => t + e.choices.length, 0), 'choices'); }
}
module.exports = { C, WV, worth };
