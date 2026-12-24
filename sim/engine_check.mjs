// Fair games in the real engine (js/game.js: gravity, lock delay, key inputs) on a virtual clock, compared with the
// placement-only assumption of sim_director.mjs (pieces never fall while the player thinks). Writes sim/engine_v030.json.
//   node sim/engine_check.mjs [N]
import { writeFileSync } from "node:fs";
import * as C from "../js/core.js";
import { Game } from "../js/game.js";
const N = +(process.argv[2] || 400); let T = 0; performance.now = () => T;
C.Director.prototype.decide = () => ({ kind: Math.floor(Math.random() * C.NK), spent: 0 });      // fair draws; skips the rollouts
const SK = { novice: [0.6, 2.2], casual: [1.5, 1.6], expert: [6, 1.0] };
const mean = a => a.reduce((x, y) => x + y, 0) / a.length, reach = (r, a, b) => r.topout ? (Math.min(b, Math.max(a, r.sec)) - a) / (b - a) : 1;
function play(beta, spp, dur, goal, r0, gravity) {
  const g = new Game({ cond: "fair", duration: dur, goal, seed: Math.floor(Math.random() * 2 ** 31), r0, pm: new C.PlayerModel(1, 1.6), label: "x" });
  const bot = new C.PlayerModel(beta); let pc = -1, at = 0; g.start();
  while (!g.over) {
    if (pc !== g.pieces.length) { pc = g.pieces.length; at = g.gt() + 1000 * spp * (0.7 + 0.6 * Math.random()); }
    if (g.cur && g.gt() >= at) {
      const pls = C.placements(g.board, g.cur.k);
      if (pls.length) { const q = pls[bot.pick(pls, Math.random())];
        for (let k = 0; k < 4 && g.cur.r !== q.r; k++) g.rotate(1);
        for (let k = 0; k < C.W && g.cur.x !== q.x; k++) g.move(Math.sign(q.x - g.cur.x)); }
      g.hardDrop();
    }
    T += 16; if (!gravity) { g.fallT = g.gt(); g.lockT = g.gt(); }
    g.update();
  }
  return g.result;
}
const out = [];
for (const [skill, [b, s]] of Object.entries(SK)) for (const gravity of [true, false]) {
  const R = Array.from({ length: N }, () => { const p = play(b, s, 45, 99, 0.08, gravity).lines; return play(b, s, 90, Math.max(4, Math.min(48, 2 * p + 2)), (p + 0.5) / 45, gravity); });
  const r = { skill, gravity, N, sec: mean(R.map(x => x.sec)), topout: mean(R.map(x => +x.topout)), success: mean(R.map(x => +x.success)), pieces: mean(R.map(x => x.pieces)),
    probe3555: mean(R.map(x => reach(x, 35, 55))), probe5070: mean(R.map(x => reach(x, 50, 70))) };
  for (const k in r) if (typeof r[k] === "number") r[k] = +r[k].toFixed(3);
  out.push(r); console.log(JSON.stringify(r));
}
writeFileSync(new URL("engine_v030.json", import.meta.url), JSON.stringify(out, null, 1));
