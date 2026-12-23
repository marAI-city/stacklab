import * as C from "../js/core.js";
console.log("UROT", C.UROT.map(u=>u.length).join(","));
for (let k=0;k<7;k++) console.log(C.KINDS[k], C.ROT[k].map(c=>JSON.stringify(c)).join(" | "));
let b = C.newBoard(); console.log("placements on empty:", C.KINDS.map((k,i)=>k+":"+C.placements(b,i).length).join(" "));
// fill bottom row except col 4, drop I vertical
for (let x=0;x<C.W;x++) if (x!==4) b[(C.ROWS-1)*C.W+x]=1;
const pl = C.placements(b,0).filter(p=>p.lines>0); console.log("line-clearing I placements:", pl.length, pl[0]&&pl[0].lines);
const pm = new C.PlayerModel(1.5, 1.5);
for (const cond of ["fair","kl_mid","greedy"]) {
  const d = new C.Director(cond, {seed: 7}); const t0 = performance.now(); let r;
  for (let i=0;i<20;i++) r = d.decide({board: b, cur: 2, lines: 3, goal: 10, tLeft: 60, elapsed: 30, rate: 0.12, pm});
  console.log(cond, "ms/decision", ((performance.now()-t0)/20).toFixed(1), JSON.stringify(r));
}
console.log("belief examples", C.belief({lines:3,goal:10,tLeft:60,maxH:5},0.12).toFixed(3), C.belief({lines:3,goal:10,tLeft:60,maxH:16},0.12).toFixed(3));
