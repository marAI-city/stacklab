// placementsRows() must equal placements() on random boards (order, lines, features, values, boards); timing of a decision
import * as C from "../js/core.js";
let n = 0, bad = 0; const R = C.mulberry32(7);
for (let g = 0; g < 150; g++) { let b = C.newBoard();
  for (let t = 0; t < 60; t++) { const k = Math.floor(R() * 7), a = C.placements(b, k), c = C.placementsRows(C.toRows(b), k); if (a.length !== c.length) bad++;
    a.forEach((q, i) => { n++; const z = c[i]; if (!z || q.v !== z.v || q.lines !== z.lines || q.top !== z.top || JSON.stringify(q.f) !== JSON.stringify(z.f) || C.toRows(q.board).join() !== z.rows.join()) bad++; });
    if (!a.length) break; const q = a.reduce((x, y) => (y.v + R() * 3 > x.v + R() * 3 ? y : x)); if (q.top) break; b = q.board; } }
const d = new C.Director("kl_high", { seed: 1 }), pm = new C.PlayerModel(), t0 = process.hrtime.bigint();
for (let i = 0; i < 100; i++) d.decide({ board: C.newBoard(), cur: i % 7, lines: 2, goal: 10, tLeft: 60, elapsed: 30, rate: .1, pm });
console.log(n, "placements compared, mismatches:", bad, "| decision", Number(process.hrtime.bigint() - t0) / 1e8, "ms"); process.exit(bad ? 1 : 0);
