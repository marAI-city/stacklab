// Effect of the director in the real engine, and its detectability for an ideal observer who knows the algorithm:
// LLR = sum_t log(7 pi_t(k_t)), pi_t replayed from Q_t in the fair and the directed game; 2AFC accuracy = P(LLR_dir > LLR_fair).
//   node sim/engine_effect.mjs <N> <out.json> '[{"tag":"a","B":2.5,"opt":{}}, ...]' [skills]
import { writeFileSync } from "node:fs";
import * as C from "../js/core.js";
import { play, goalOf, SK } from "./bot.mjs";
const N = +process.argv[2], out = process.argv[3], V = JSON.parse(process.argv[4]), skills = (process.argv[5] || "novice,casual,skilled").split(","), R = [];
for (const v of V) {
  const cond = v.B === "inf" ? "greedy" : "kl_high"; if (v.B !== "inf") C.CONDITIONS.kl_high.B = v.B;
  for (const skill of skills) for (let i = 0; i < N; i++) {
    const [beta, spp, eps] = SK[skill], pm = new C.PlayerModel(), lp = play({ beta, spp, eps, dur: 45, pm, cheap: true }).lines, goal = goalOf(lp), r0 = (lp + 0.5) / 45;
    const one = c => {
      let llr = 0; const sh = new C.Director(cond, { T: 90, seed: 1, ...v.opt }), p = [];
      const g = play({ beta, spp, eps, cond: c, goal, r0, pm, opt: v.opt, hook: (g, ctx, d) => { p.push(g.beliefNow()); if (cond !== "greedy" || c === "greedy") { sh.values = () => d.Q; llr += Math.log(Math.max(1e-6, 7 * sh.decide(ctx).pi[d.kind])); } } });
      p.push(+g.result.success); let sus = 0; for (let j = 1; j < p.length; j++) sus += (p[j] - p[j - 1]) ** 2;
      return { s: +g.result.success, lines: g.lines, top: g.topouts, sus, kl: g.dir.spent, llr, late: p[Math.floor(p.length * 0.8)] };
    };
    const a = i % 2, x = one(a ? cond : "fair"), y = one(a ? "fair" : cond);
    R.push({ tag: v.tag, skill, goal, d: a ? x : y, f: a ? y : x });
  }
}
writeFileSync(out, JSON.stringify(R));
