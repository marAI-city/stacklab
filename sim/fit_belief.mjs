// States of fair games played by bots of random skill, for fitting the belief model: rows [phi..., success, game id]
//   node sim/fit_belief.mjs <N> <out.json>
import { writeFileSync } from "node:fs";
import * as C from "../js/core.js";
import { play, goalOf } from "./bot.mjs";
const [N, out] = [+process.argv[2], process.argv[3]], rows = [], games = [];
for (let i = 0; i < N; i++) {
  const beta = Math.exp(Math.log(0.8) + Math.random() * Math.log(12)), eps = 0.6 * Math.random(), spp = 0.9 * Math.exp(Math.random() * Math.log(6)), pm = new C.PlayerModel();
  const lp = play({ beta, spp, eps, dur: 45, pm, cheap: true }).lines, goal = Math.max(2, Math.round(goalOf(lp) * (0.6 + 0.7 * Math.random()))), X = [];
  const g = play({ beta, spp, eps, goal, r0: (lp + 0.5) / 45, pm, cheap: true, hook: (g, c) => { if (c.lines < goal) X.push(C.beliefPhi({ lines: c.lines, goal, tLeft: c.tLeft, f: C.features(c.board), rate: c.rate, spp: pm.spp, beta: pm.beta, eps: pm.eps })); } });
  X.forEach(x => rows.push([...x.map(v => +v.toFixed(4)), +g.result.success, i])); games.push([beta, spp, lp, goal, g.lines, g.topouts]);
}
writeFileSync(out, JSON.stringify({ rows, games }));
