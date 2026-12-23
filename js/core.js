// Stack Lab core: falling-block puzzle rules, player model, belief observer and the KL-budgeted experience director.
// Plain ES module without dependencies: used by the browser app (js/app.js) and by the node simulations (sim/*.mjs).
//
// Notation (paper): pi0 = fair generator (uniform i.i.d. over the 7 pieces), pi_t = director's generator at decision t,
// KL_t = KL(pi_t || pi0). The director keeps sum_t KL_t <= B on every play-through, so by the chain rule and Pinsker's
// inequality no test on the piece sequence can separate directed from fair play with advantage above sqrt(B/2).

export const W = 9, H = 18, HID = 2, ROWS = H + HID;          // 9 x 18 visible field (+2 hidden spawn rows)
export const KINDS = ["I", "O", "T", "S", "Z", "J", "L"];
export const NK = KINDS.length;
const BASE = {
  I: { n: 4, c: [[0, 1], [1, 1], [2, 1], [3, 1]] },
  O: { n: 2, c: [[0, 0], [1, 0], [0, 1], [1, 1]] },
  T: { n: 3, c: [[1, 0], [0, 1], [1, 1], [2, 1]] },
  S: { n: 3, c: [[1, 0], [2, 0], [0, 1], [1, 1]] },
  Z: { n: 3, c: [[0, 0], [1, 0], [1, 1], [2, 1]] },
  J: { n: 3, c: [[0, 0], [0, 1], [1, 1], [2, 1]] },
  L: { n: 3, c: [[2, 0], [0, 1], [1, 1], [2, 1]] },
};
export const SIZE = KINDS.map(k => BASE[k].n);
// ROT[k][r]: cells of piece k in rotation r (clockwise quarter turns inside its n x n box)
export const ROT = KINDS.map(k => {
  const { n, c } = BASE[k], out = [c];
  for (let r = 1; r < 4; r++) out.push(out[r - 1].map(([x, y]) => [n - 1 - y, x]));
  return out;
});
const shapeKey = cells => {
  const mx = Math.min(...cells.map(c => c[0])), my = Math.min(...cells.map(c => c[1]));
  return cells.map(([x, y]) => `${x - mx},${y - my}`).sort().join(";");
};
// distinct rotations (for enumerating placements)
export const UROT = ROT.map(rs => {
  const seen = new Set(), u = [];
  rs.forEach((c, r) => { const k = shapeKey(c); if (!seen.has(k)) { seen.add(k); u.push(r); } });
  return u;
});
export const spawnX = k => Math.floor((W - SIZE[k]) / 2);

// ---------------- random numbers ----------------
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0; let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const sampleIdx = (p, u) => { let c = 0; for (let i = 0; i < p.length; i++) { c += p[i]; if (u < c) return i; } return p.length - 1; };

// ---------------- board ----------------
export const newBoard = () => new Uint8Array(ROWS * W);
export function fits(b, cells, px, py) {
  for (const [cx, cy] of cells) {
    const x = px + cx, y = py + cy;
    if (x < 0 || x >= W || y < 0 || y >= ROWS || b[y * W + x]) return false;
  }
  return true;
}
export function dropY(b, cells, px, py) { while (fits(b, cells, px, py + 1)) py++; return py; }
export function clearLines(nb) {
  const out = new Uint8Array(ROWS * W), rows = [];
  let w = ROWS - 1;
  for (let y = ROWS - 1; y >= 0; y--) {
    let full = true;
    for (let x = 0; x < W; x++) if (!nb[y * W + x]) { full = false; break; }
    if (full) { rows.push(y); continue; }
    out.set(nb.subarray(y * W, y * W + W), w * W); w--;
  }
  return { board: out, lines: rows.length, rows };
}
export function lockPiece(b, k, r, px, py) {
  const nb = b.slice();
  for (const [cx, cy] of ROT[k][r]) nb[(py + cy) * W + px + cx] = k + 1;
  return clearLines(nb);
}
export function toppedOut(b) { for (let i = 0; i < HID * W; i++) if (b[i]) return true; return false; }
export function features(b) {
  let agg = 0, holes = 0, bump = 0, maxH = 0, prev = -1;
  for (let x = 0; x < W; x++) {
    let h = 0, seen = false;
    for (let y = 0; y < ROWS; y++) {
      const f = b[y * W + x];
      if (f && !seen) { seen = true; h = ROWS - y; } else if (!f && seen) holes++;
    }
    agg += h; if (h > maxH) maxH = h;
    if (prev >= 0) bump += Math.abs(h - prev);
    prev = h;
  }
  return { agg, holes, bump, maxH };
}
// compact board code: one base-36 pair per row (9-bit occupancy), top row first
export function boardCode(b) {
  let s = "";
  for (let y = 0; y < ROWS; y++) { let m = 0; for (let x = 0; x < W; x++) if (b[y * W + x]) m |= 1 << x; s += m.toString(36).padStart(2, "0"); }
  return s;
}
// placement value of a well-known linear heuristic (aggregate height, lines, holes, bumpiness)
const WV = { agg: -0.510066, lines: 0.760666, holes: -0.35663, bump: -0.184483 };
export const placeValue = (f, lines, top) => WV.agg * f.agg + WV.lines * lines + WV.holes * f.holes + WV.bump * f.bump - (top ? 50 : 0);

/** all hard-drop placements of piece k on board b (distinct rotations x columns) */
export function placements(b, k) {
  const out = [];
  for (const r of UROT[k]) {
    const cells = ROT[k][r];
    let mn = 9, mx = -9;
    for (const [cx] of cells) { if (cx < mn) mn = cx; if (cx > mx) mx = cx; }
    for (let px = -mn; px <= W - 1 - mx; px++) {
      if (!fits(b, cells, px, 0)) continue;
      const py = dropY(b, cells, px, 0);
      const { board, lines } = lockPiece(b, k, r, px, py);
      const f = features(board), top = toppedOut(board);
      out.push({ r, x: px, y: py, board, lines, f, top, v: placeValue(f, lines, top) });
    }
  }
  return out;
}
export const cellsKey = (k, r, x, y) => ROT[k][r].map(([cx, cy]) => (y + cy) * W + x + cx).sort((a, b) => a - b).join(",");

// ---------------- player model (Boltzmann over placement values; skill = inverse temperature beta) ----------------
export class PlayerModel {
  constructor(beta = 1.0, spp = 1.6) { this.beta = beta; this.spp = spp; this.n = 0; }
  probs(pls) {
    let m = -1e18; for (const q of pls) m = Math.max(m, q.v);
    const p = pls.map(q => Math.exp(this.beta * (q.v - m))); const z = p.reduce((a, b) => a + b, 0);
    return p.map(x => x / z);
  }
  pick(pls, u) { return sampleIdx(this.probs(pls), u); }
  /** online maximum-likelihood step on beta from an observed placement (index into pls) */
  observe(pls, idx) {
    const p = this.probs(pls); let ev = 0; pls.forEach((q, i) => { ev += p[i] * q.v; });
    const g = pls[idx].v - ev, lr = 0.25 / (1 + 0.05 * this.n);
    this.beta = Math.min(30, Math.max(0.05, this.beta + lr * g)); this.n++;
  }
  observeTime(sec) { this.spp = 0.8 * this.spp + 0.2 * Math.min(6, Math.max(0.3, sec)); }
}

// ---------------- belief observer: P(reach the line goal before time runs out, without topping out) ----------------
const erf = x => { const t = 1 / (1 + 0.3275911 * Math.abs(x)), y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; };
export const Phi = z => 0.5 * (1 + erf(z / Math.SQRT2));
export const sigmoid = z => 1 / (1 + Math.exp(-z));
/** s = {lines, goal, tLeft (s), maxH (cells)}; rate = lines per second */
export function belief(s, rate) {
  const L = s.goal - s.lines;
  if (L <= 0) return 1;
  if (s.tLeft <= 0 || s.maxH > H) return 0;
  const mu = rate * s.tLeft, sd = Math.sqrt(1.2 * mu + 0.6);
  const pl = Phi((mu - L + 0.5) / sd);
  const risk = sigmoid(12 * (s.maxH / H - 0.78)) * Math.min(1, 0.3 + s.tLeft / 60);
  return Math.min(0.999, Math.max(0.001, pl * (1 - risk)));
}
/** line-rate estimate shrunk toward the practice rate r0 (pseudo-time k seconds) */
export const lineRate = (lines, elapsed, r0, k = 20) => (lines + r0 * k) / (elapsed + k);

// ---------------- the director ----------------
export const CONDITIONS = {
  fair: { mode: "fair", B: 0 },
  kl_low: { mode: "kl", B: 0.3 },
  kl_mid: { mode: "kl", B: 1.5 },
  kl_high: { mode: "kl", B: 6.0 },
  greedy: { mode: "greedy", B: Infinity },
};
export const klUniform = pi => { let s = 0; for (const p of pi) if (p > 0) s += p * Math.log(p * pi.length); return s; };
const tilt = (Q, eta) => { const m = Math.max(...Q); const w = Q.map(q => Math.exp(eta * (q - m))); const z = w.reduce((a, b) => a + b, 0); return w.map(x => x / z); };

export class Director {
  /** cond: key of CONDITIONS; opt: {T (s), seed, eta0, M, depth, cS, cW} */
  constructor(cond, opt = {}) {
    const c = CONDITIONS[cond]; if (!c) throw new Error("unknown condition " + cond);
    this.cond = cond; this.mode = c.mode; this.B = c.B; this.spent = 0;
    this.T = opt.T ?? 90; this.eta = opt.eta0 ?? 40; this.M = opt.M ?? 8; this.depth = opt.depth ?? 4;
    this.cS = opt.cS ?? 10; this.cW = opt.cW ?? 1;
    this.rng = mulberry32(opt.seed ?? 1); this.mc = mulberry32((opt.seed ?? 1) ^ 0x9E3779B9);
  }
  /** Q(c) = E[experience utility over the next pieces | next piece = c], common random numbers across c */
  values(ctx) {
    const Q = new Array(NK).fill(0), seeds = [];
    for (let m = 0; m < this.M; m++) {
      const kinds = [], us = [];
      for (let i = 0; i < this.depth; i++) { kinds.push(Math.floor(this.mc() * NK)); us.push(this.mc()); }
      seeds.push({ kinds, us });
    }
    for (let c = 0; c < NK; c++) {
      let s = 0; for (const sd of seeds) s += this.rollout(ctx, c, sd);
      Q[c] = s / this.M;
    }
    return Q;
  }
  rollout(ctx, c, sd) {
    const pm = ctx.pm, goal = ctx.goal;
    let b = ctx.board, lines = ctx.lines, t = ctx.tLeft;
    const p0 = belief({ lines, goal, tLeft: t, maxH: features(b).maxH }, ctx.rate);
    let prev = p0, sus = 0;
    const seq = [ctx.cur, c, ...sd.kinds.slice(0, this.depth - 2)];
    for (let i = 0; i < seq.length; i++) {
      if (t <= 0 || lines >= goal) break;
      const pls = placements(b, seq[i]);
      if (!pls.length) { sus += prev * prev; prev = 0; break; }
      const q = pls[pm.pick(pls, sd.us[i])];
      b = q.board; lines += q.lines; t -= pm.spp;
      const p = q.top ? 0 : belief({ lines, goal, tLeft: t, maxH: q.f.maxH }, ctx.rate);
      sus += (p - prev) * (p - prev); prev = p;
      if (q.top) break;
    }
    return this.cS * sus + this.cW * (prev - p0);
  }
  /** ctx: {board, cur, lines, goal, tLeft, elapsed, rate, pm} -> chosen next piece + log record */
  decide(ctx) {
    const Q = this.values(ctx);
    let pi, kl = 0, eta = 0;
    if (this.mode === "fair") pi = new Array(NK).fill(1 / NK);
    else if (this.mode === "greedy") { const a = Q.indexOf(Math.max(...Q)); pi = Q.map((_, i) => (i === a ? 1 : 0)); kl = Math.log(NK); }
    else {
      eta = this.eta; pi = tilt(Q, eta); kl = klUniform(pi);
      const cap = 0.5 * Math.max(0, this.B - this.spent);              // hard budget: sum KL <= B on every path
      if (kl > cap) {
        let lo = 0, hi = eta;
        for (let it = 0; it < 40; it++) { const mid = (lo + hi) / 2; if (klUniform(tilt(Q, mid)) > cap) hi = mid; else lo = mid; }
        eta = lo; pi = tilt(Q, eta); kl = klUniform(pi);
      }
      // pacing: spend the budget roughly in proportion to elapsed time, more where Q spreads more
      const target = this.B * Math.min(1, (ctx.elapsed + 5) / this.T);
      this.eta = Math.min(2000, Math.max(1, this.eta * (this.spent + kl > target ? 0.8 : 1.12)));
    }
    this.spent += kl;
    const kind = sampleIdx(pi, this.rng());
    return { kind, Q: Q.map(q => +q.toFixed(5)), pi: pi.map(p => +p.toFixed(4)), kl: +kl.toFixed(5), eta: +eta.toFixed(2), spent: +this.spent.toFixed(4) };
  }
}
