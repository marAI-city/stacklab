// Offline check of the director with simulated players (piece-level, no real-time input).
// For each skill level and condition: practice 30 s (fair) -> goal -> 90 s game. Reports success rate, realised suspense
// (sum of squared belief changes), final belief swing, KL spent and decision time.
// usage: node sim/sim_director.mjs [nGames=40] [eta0]
import * as C from "../js/core.js";

const N = +(process.argv[2] || 40), ETA0 = process.argv[3] ? +process.argv[3] : undefined;
const SKILLS = [{ name: "novice", beta: 0.6, spp: 2.2 }, { name: "casual", beta: 1.5, spp: 1.6 }, { name: "expert", beta: 6, spp: 1.0 }];
const CONDS = ["fair", "kl_low", "kl_mid", "kl_high", "greedy"];

function play(cond, sk, seed, dur, goal, r0, pm) {
  const rng = C.mulberry32(seed), dir = new C.Director(cond, { T: dur, seed: seed + 1, eta0: ETA0 });
  const bot = new C.PlayerModel(sk.beta, sk.spp);
  let b = C.newBoard(), lines = 0, t = 0, cur = Math.floor(rng() * 7), next = Math.floor(rng() * 7);
  const ps = [], ms = []; let top = false;
  while (t < dur) {
    const el = t, rate = C.lineRate(lines, el, r0);
    const tm = performance.now();
    const d = dir.decide({ board: b, cur, lines, goal, tLeft: dur - t, elapsed: el, rate, pm });
    ms.push(performance.now() - tm);
    ps.push(C.belief({ lines, goal, tLeft: dur - t, maxH: C.features(b).maxH }, rate));
    const pls = C.placements(b, cur);
    if (!pls.length) { top = true; break; }
    const i = bot.pick(pls, rng()); pm.observe(pls, i);
    const dt = sk.spp * (0.6 + 0.8 * rng()); pm.observeTime(dt);
    b = pls[i].board; lines += pls[i].lines; t += dt;
    if (pls[i].top) { top = true; break; }
    cur = next; next = d.kind;
  }
  ps.push(lines >= goal ? 1 : 0);
  let sus = 0; for (let i = 1; i < ps.length; i++) sus += (ps[i] - ps[i - 1]) ** 2;
  return { lines, success: lines >= goal, top, sus, kl: dir.spent, ms: ms.reduce((a, c) => a + c, 0) / ms.length,
           minP: Math.min(...ps.slice(0, -1)), maxP: Math.max(...ps.slice(0, -1)) };
}

const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const se = a => Math.sqrt(mean(a.map(x => (x - mean(a)) ** 2)) / a.length);
console.log(`N=${N} per cell` + (ETA0 ? ` eta0=${ETA0}` : ""));
for (const sk of SKILLS) {
  console.log(`\n## ${sk.name} (beta ${sk.beta}, ${sk.spp} s/piece)`);
  console.log("cond      success  topout  lines   suspense(±se)     KL     ms");
  for (const cond of CONDS) {
    const R = [];
    for (let n = 0; n < N; n++) {
      const pm = new C.PlayerModel(1.0, 1.6), seed = 1000 * n + 17;
      const pr = play("fair", sk, seed + 7, 30, 99, 0.08, pm);
      const goal = Math.max(4, Math.min(30, 3 * pr.lines + 2)), r0 = (pr.lines + 0.5) / 30;
      R.push(play(cond, sk, seed, 90, goal, r0, pm));             // same seed across conditions (paired)
    }
    const f = k => mean(R.map(r => +r[k]));
    console.log(`${cond.padEnd(9)} ${f("success").toFixed(2).padStart(6)} ${f("top").toFixed(2).padStart(7)} ${f("lines").toFixed(1).padStart(6)}   ${f("sus").toFixed(3)} ± ${se(R.map(r => r.sus)).toFixed(3)}   ${f("kl").toFixed(2).padStart(6)} ${f("ms").toFixed(1).padStart(5)}`);
  }
}
