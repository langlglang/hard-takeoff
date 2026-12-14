module.exports = [
[`#dF,#dX{grid-column:1/-1}
@media(max-width:1100px)`, `#dF,#dX{grid-column:1/-1}
/* label above the number on wide screens too: seven meters in a row leave no room for both side by side */
@media(min-width:761px){#dmeters .m>div:first-child{flex-direction:column;align-items:flex-start;gap:0}}
@media(max-width:1100px)`],
[`#dmeters #dL,#dmeters #dO,#dmeters #dR{grid-column:span 2}#dmeters #dF,#dmeters #dX{grid-column:1/-1}`, `#dmeters #dL,#dmeters #dO,#dmeters #dR{grid-column:span 2}#dmeters #dF,#dmeters #dX{grid-column:span 3}`],
[`body.def #info{pointer-events:auto;width:min(320px,calc(100% - 32px))}`, `/* the box itself lets taps through to the map; only its button takes them */
body.def #info{pointer-events:none;width:min(320px,calc(100% - 32px))}
body.def #info #iAct{pointer-events:auto}`],
[`#iAct{height:40px;font-size:16px;margin-top:4px;justify-self:start;padding:0 16px}`, `#iAct{height:44px;font-size:16px;margin-top:4px;justify-self:start;padding:0 16px}`],
[`.dchip{background:var(--blue);color:#03141f}`, `.dchip{background:var(--blue);color:#03141f}
.chip.dneed{background:none;border:1px dashed #5a7186;color:var(--mute);box-shadow:none}
/* source links: a full-height touch target without moving the text */
body.def a.src{display:inline-block;padding:12px 0;margin:-9px 0}
body.def #modc h2{overflow-wrap:anywhere}`],
[`@media(max-width:760px){
 .dwr>button`, `@media(max-width:760px){
 /* phone: a shorter region box, with its button in the corner, so more of the map stays in view */
 body.def #info{padding:8px 10px;gap:3px}
 body.def #info>b,body.def #info #iSt{padding-right:112px;min-height:20px}
 body.def #info #iAct{position:absolute;top:6px;right:6px;margin:0;padding:0 12px;font-size:15px}
 .dwr>button`],
];
