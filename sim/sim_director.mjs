// Offline check of the director with simulated players (piece-level, no real-time input).
// Per skill level and condition: practice (fair, PRAC s) -> goal -> one 90 s game. Same seeds across conditions (paired).
// usage: node sim/sim_director.mjs [--N 40] [--skill casual] [--cond kl_low] [--cS 10] [--cW 3] [--pStar 0.6]
//                                  [--Bhigh 2.5] [--qGate 0.01] [--stepFrac 0.04] [--prac 45] [--json out.jsonl]
// Prints one summary line per (skill, cond); with --json also appends per-game records.
import * as C from "../js/core.js";
import fs from "node:fs";

const A = Object.fromEntries(process.argv.slice(2).reduce((acc, x, i, a) => (x.startsWith("--") ? [...acc, [x.slice(2), a[i + 1]]] : acc), []));
const N = +(A.N || 40), PRAC = +(A.prac || 45), DUR = 90;
if (A.Bhigh) C.CONDITIONS.kl_high.B = +A.Bhigh;
const OPT = { cS: A.cS && +A.cS, cW: A.cW && +A.cW, pStar: A.pStar && +A.pStar, qGate: A.qGate && +A.qGate, stepFrac: A.stepFrac && +A.stepFrac };
Object.keys(OPT).forEach(k => OPT[k] === undefined && delete OPT[k]);
export const SKILLS = [{ name: "novice", beta: 0.6, spp: 2.2 }, { name: "casual", beta: 1.5, spp: 1.6 }, { name: "expert", beta: 6, spp: 1.0 }];
const CONDS = ["fair", "kl_low", "kl_high", "greedy"];
export const goalOf = lp => Math.max(4, Math.min(48, 2 * lp + 2));
const U = [0.25, 0.5, 0.75, 1];

function play(cond, sk, seed, dur, goal, r0, pm) {
  const rng = C.mulberry32(seed), dir = new C.Director(cond, { T: dur, seed: seed + 1, ...OPT });
  const bot = new C.PlayerModel(sk.beta, sk.spp);
  let b = C.newBoard(), lines = 0, t = 0, cur = Math.floor(rng() * 7), next = Math.floor(rng() * 7);
  const ps = [], ms = [], trace = []; let top = false;
  while (t < dur) {
    const el = t, rate = C.lineRate(lines, el, r0);
    const tm = performance.now();
    const d = dir.decide({ board: b, cur, lines, goal, tLeft: dur - t, elapsed: el, rate, pm });
    ms.push(performance.now() - tm); trace.push([el / dur, dir.spent]);
    ps.push(C.belief({ lines, goal, tLeft: dur - t, maxH: C.features(b).maxH }, rate));
    const pls = C.placements(b, cur);
    if (!pls.length) { top = true; break; }
    const i = bot.pick(pls, rng()); pm.observe(pls, i);
    const dt = sk.spp * (0.6 + 0.8 * rng()); pm.observeTime(dt);
    b = pls[i].board; lines += pls[i].lines; t += dt;
    if (pls[i].top) { top = true; break; }
    cur = next; next = d.kind;
  }
  const success = lines >= goal;
  const pAll = ps.slice(); ps.push(success ? 1 : 0);
  let sus = 0; for (let i = 1; i < ps.length; i++) sus += (ps[i] - ps[i - 1]) ** 2;
  const B = C.CONDITIONS[cond].B, at = u => { let v = 0; for (const [x, s] of trace) if (x <= u) v = s; return v; };
  const pace = B > 0 && isFinite(B) ? U.map(u => at(u) / B) : U.map(() => null);
  return { lines, success, top, sus, kl: dir.spent, B, pace, ms: ms.reduce((a, c) => a + c, 0) / ms.length, sec: Math.min(t, dur),
           p: pAll.map(x => +x.toFixed(3)) };
}

const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const se = a => Math.sqrt(mean(a.map(x => (x - mean(a)) ** 2)) / a.length);
const skills = A.skill ? SKILLS.filter(s => s.name === A.skill) : SKILLS, conds = A.cond ? [A.cond] : CONDS;
for (const sk of skills) for (const cond of conds) {
  const R = [];
  for (let n = 0; n < N; n++) {
    const pm = new C.PlayerModel(1.0, 1.6), seed = 1000 * n + 17;
    const pr = play("fair", sk, seed + 7, PRAC, 999, 0.08, pm);
    const goal = goalOf(pr.lines), r0 = (pr.lines + 0.5) / PRAC;
    const r = play(cond, sk, seed, DUR, goal, r0, pm); r.goal = goal; r.prac = pr.lines; R.push(r);
  }
  const f = k => mean(R.map(r => +r[k]));
  const pace = U.map((_, j) => R[0].pace[j] === null ? NaN : mean(R.map(r => r.pace[j])));
  const klmax = Math.max(...R.map(r => r.kl));
  console.log(JSON.stringify({ skill: sk.name, cond, B: C.CONDITIONS[cond].B === Infinity ? "inf" : C.CONDITIONS[cond].B, N,
    success: +f("success").toFixed(3), topout: +f("top").toFixed(3), lines: +f("lines").toFixed(2), goal: +f("goal").toFixed(1),
    prac: +f("prac").toFixed(1), sus: +f("sus").toFixed(4), susSE: +se(R.map(r => r.sus)).toFixed(4), kl: +f("kl").toFixed(3),
    klmax: +klmax.toFixed(4), pace: pace.map(x => +x.toFixed(3)), ms: +f("ms").toFixed(1), opt: OPT }));
  if (A.json) fs.appendFileSync(A.json, R.map(r => JSON.stringify({ skill: sk.name, cond, ...r })).join("\n") + "\n");
}
