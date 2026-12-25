// Bot players for the real engine on a virtual clock (gravity, lock delay, refill), shared by the simulations.
import * as C from "../js/core.js";
import { Game } from "../js/game.js";
export let T = 0; performance.now = () => T;
/** [beta, s per piece, slip rate]; ranges of the five pilot participants (v0.4.0) */
export const SK = { novice: [4, 4.7, 0.35], casual: [3, 1.5, 0.3], skilled: [6, 1.8, 0.15] };
export const goalOf = C.goalOf;
export const rnd = () => Math.floor(Math.random() * 2 ** 31);
/** hook(g, ctx, d) sees every decision */
export function play({ beta, spp, eps = 0, cond = "fair", dur = 90, goal = 99, r0 = 0.08, pm, opt = {}, hook, cheap = false }) {
  const g = new Game({ cond, duration: dur, goal, seed: rnd(), r0, pm, label: "x" }), bot = new C.PlayerModel(beta, spp, eps);
  g.dir = new C.Director(cond, { T: dur, seed: rnd(), ...opt });
  const d0 = g.dir.decide.bind(g.dir);
  g.dir.decide = ctx => { const d = cheap ? { kind: Math.floor(Math.random() * C.NK), Q: [], pi: [], spent: 0 } : d0(ctx); if (hook) hook(g, ctx, d); return d; };
  let pc = -1, at = 0; g.start();
  while (!g.over) {
    if (g.cur && pc !== g.pieces.length) { pc = g.pieces.length; at = g.gt() + 1000 * spp * (0.7 + 0.6 * Math.random()); }
    if (g.cur && g.gt() >= at) {
      const pls = C.placements(g.board, g.cur.k);
      if (pls.length) { const q = pls[bot.pick(pls, Math.random())];
        for (let k = 0; k < 4 && g.cur.r !== q.r; k++) g.rotate(1);
        for (let k = 0; k < C.W && g.cur.x !== q.x; k++) g.move(Math.sign(q.x - g.cur.x)); }
      g.hardDrop();
    }
    T += 16; g.update();
  }
  return g;
}
