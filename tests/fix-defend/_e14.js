module.exports = [
[`g.O = clamp(g.O + T.sw * F.switch * (T.pE0`, `g.O = clamp(g.O + T.sw * Math.pow(F.switch, T.swP) * (T.pE0`],
[`sw: .42, roll: 1.1,`, `sw: .4, swP: .6, roll: 1.1,                                   // swP below 1: the first off-switch measures count for most`],
[`hid: .07, hidI: .04,`, `hid: .05, hidI: .03,`],
];
