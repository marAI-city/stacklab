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

// ---------------- fast placements for the rollouts: a board is an array of row bit masks (bit x = column x) ----------------
const FULL = (1 << W) - 1, POP = Uint8Array.from({ length: 1 << W }, (_, m) => { let n = 0; for (; m; m &= m - 1) n++; return n; });
export const toRows = b => { const r = new Uint16Array(ROWS); for (let y = 0; y < ROWS; y++) { let m = 0; for (let x = 0; x < W; x++) if (b[y * W + x]) m |= 1 << x; r[y] = m; } return r; };
export function rowFeatures(r) {
  let cov = 0, agg = 0, holes = 0, bump = 0, maxH = 0;
  for (let y = 0; y < ROWS; y++) {
    cov |= r[y]; if (!cov) continue;
    if (!maxH) maxH = ROWS - y;
    const n = POP[cov]; agg += n; holes += n - POP[r[y]]; bump += POP[(cov ^ (cov >> 1)) & (FULL >> 1)];
  }
  return { agg, holes, bump, maxH };
}
// SHAPES[k] = one entry per distinct rotation: row masks (at the leftmost column), bottom offset, columns to try
const SHAPES = KINDS.map((_, k) => UROT[k].map(rot => {
  const c = ROT[k][rot], mn = Math.min(...c.map(p => p[0])), mx = Math.max(...c.map(p => p[0])), m = [0, 0, 0, 0];
  for (const [x, y] of c) m[y] |= 1 << (x - mn);
  let hi = 3; while (!m[hi]) hi--;
  return { m, hi, n: W - (mx - mn) };
}));
/** same placements, order and values as placements(), on row masks */
export function placementsRows(r, k) {
  const out = [];
  for (const { m, hi, n } of SHAPES[k]) for (let sx = 0; sx < n; sx++) {
    const bad = y => { for (let i = 0; i <= hi; i++) if (m[i] && (y + i >= ROWS || (r[y + i] & (m[i] << sx)))) return true; return false; };
    if (bad(0)) continue;
    let y = 0; while (!bad(y + 1)) y++;
    let nr = r.slice(), lines = 0;
    for (let i = 0; i <= hi; i++) nr[y + i] |= m[i] << sx;
    for (let i = 0; i <= hi; i++) if (nr[y + i] === FULL) lines++;
    if (lines) { const o = new Uint16Array(ROWS); let w = ROWS - 1; for (let q = ROWS - 1; q >= 0; q--) if (nr[q] !== FULL) o[w--] = nr[q]; nr = o; }
    const f = rowFeatures(nr); let top = false; for (let q = 0; q < HID; q++) if (nr[q]) top = true;
    out.push({ rows: nr, lines, f, top, v: placeValue(f, lines, top) });
  }
  return out;
}

// ---------------- player model: with probability 1 - eps a Boltzmann choice over placement values (inverse temperature beta), else a slip (any placement) ----------------
const GB = [0.5, 1, 2, 4, 8], GE = [0.02, 0.1, 0.2, 0.35, 0.5, 0.7, 0.9], FORGET = 0.97;
export class PlayerModel {
  constructor(beta = 3.0, spp = 2.5, eps = 0.3) { this.beta = beta; this.spp = spp; this.eps = eps; this.n = 0; this.lp = null; }
  probs(pls, beta = this.beta, eps = this.eps) {
    let m = -1e18; for (const q of pls) m = Math.max(m, q.v);
    const p = pls.map(q => Math.exp(beta * (q.v - m))); const z = p.reduce((a, b) => a + b, 0);
    return p.map(x => (1 - eps) * x / z + eps / pls.length);
  }
  pick(pls, u) { return sampleIdx(this.probs(pls), u); }
  /** Bayesian update of (beta, eps) on a grid from an observed placement (index into pls), with slow forgetting */
  observe(pls, idx) {
    if (!this.lp) this.lp = GB.flatMap(b => GE.map(e => -0.5 * (Math.log(b / 3) ** 2) - 2 * (e - 0.3) ** 2 / 0.09));
    let i = 0; for (const b of GB) for (const e of GE) { this.lp[i] = FORGET * this.lp[i] + Math.log(this.probs(pls, b, e)[idx]); i++; }
    const m = Math.max(...this.lp); let z = 0, lb = 0, ee = 0; i = 0;
    for (const b of GB) for (const e of GE) { const w = Math.exp(this.lp[i++] - m); z += w; lb += w * Math.log(b); ee += w * e; }
    this.beta = Math.exp(lb / z); this.eps = ee / z; this.n++;
  }
  observeTime(sec) { this.spp = 0.8 * this.spp + 0.2 * Math.min(8, Math.max(0.3, sec)); }
}

// ---------------- belief observer: P(reach the line goal before time runs out, without topping out) ----------------
const erf = x => { const t = 1 / (1 + 0.3275911 * Math.abs(x)), y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; };
export const Phi = z => 0.5 * (1 + erf(z / Math.SQRT2));
export const sigmoid = z => 1 / (1 + Math.exp(-z));
export const REFILL_S = 3;                                   // a full board is emptied; play resumes after this many seconds of game time
/** state features for the belief; s = {lines, goal, tLeft (s), f: features(board), rate (lines/s), spp (s/piece), beta, eps} */
export function beliefPhi(s) {
  const L = s.goal - s.lines, mu = s.rate * s.tLeft, sd = Math.sqrt(1.2 * mu + 0.6), n = s.tLeft / s.spp;
  const cap = (4 * n + s.f.agg - s.f.holes) / W;             // rows that the coming and the stored cells could fill
  const h = s.f.maxH / H, late = 1 - Math.min(1, s.tLeft / 90);
  return [1, (mu - L + 0.5) / sd, (cap - L) / Math.sqrt(L + 1), Math.min(4, s.f.holes / 5) / Math.sqrt(L), h * h * Math.min(1, L / 3), Math.log(s.beta), late, Math.min(3, L / Math.max(0.5, cap)),
          late * (mu - L + 0.5) / sd, s.eps];
}
export const BELIEF_W = [-0.6742, 0.3711, 0.1604, -0.2906, -0.8879, 0.504, 0.4478, -1.0918, 0.7113, -2.1117];   // logistic weights (sim/fit_belief.mjs + manuscript/analysis/fit_belief.py)
export function belief(s) {
  if (s.lines >= s.goal) return 1;
  if (s.tLeft <= 0) return 0;
  const x = beliefPhi(s); let z = 0; for (let i = 0; i < x.length; i++) z += BELIEF_W[i] * x[i];
  return Math.min(0.999, Math.max(0.001, sigmoid(z)));
}
/** line-rate estimate shrunk toward the practice rate r0 (pseudo-time k seconds) */
export const lineRate = (lines, elapsed, r0, k = 20) => (lines + r0 * k) / (elapsed + k);

// ---------------- the director ----------------
export const CONDITIONS = {
  fair: { mode: "fair", B: 0 },
  kl_low: { mode: "kl", B: 5 },
  kl_high: { mode: "kl", B: 20 },
  greedy: { mode: "greedy", B: Infinity },  // argmax, no budget
};
/** goal of a 90 s game from the lines of the 45 s practice */
export const goalOf = lp => Math.max(2, Math.min(48, 2 * lp + 1));
/** cumulative spending target f(u), u = elapsed / T (late-weighted) */
export const PACE_GAMMA = 1.3;
export const paceTarget = (B, u) => B * Math.pow(Math.min(1, Math.max(0, u)), PACE_GAMMA);
export const klUniform = pi => { let s = 0; for (const p of pi) if (p > 0) s += p * Math.log(p * pi.length); return s; };
const tilt = (Q, eta) => { const m = Math.max(...Q); const w = Q.map(q => Math.exp(eta * (q - m))); const z = w.reduce((a, b) => a + b, 0); return w.map(x => x / z); };

export class Director {
  /** cond: key of CONDITIONS; opt: {T (s), seed, M, depth, cS, cW, pStar, stepFrac, qGate, etaMax} */
  constructor(cond, opt = {}) {
    const c = CONDITIONS[cond]; if (!c) throw new Error("unknown condition " + cond);
    this.cond = cond; this.mode = c.mode; this.B = c.B; this.spent = 0;
    this.T = opt.T ?? 90; this.M = opt.M ?? 8; this.depth = opt.depth ?? 4;
    this.cS = opt.cS ?? 10; this.cW = opt.cW ?? 40; this.pStar = opt.pStar ?? 0.6;
    this.stepFrac = opt.stepFrac ?? 0.05;      // delta: total lead allowed over the pacing curve, as a fraction of B
    this.qGate = opt.qGate ?? 0.01;            // sd of Q below which intervention is damped (calm board)
    this.etaMax = opt.etaMax ?? 4000;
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
  /** utility U = cS * sum (dp)^2 - cW * ((p_end - p*)^2 - (p_0 - p*)^2): suspense + pull of the win chance toward p* */
  rollout(ctx, c, sd) {
    const pm = ctx.pm, goal = ctx.goal;
    let b = toRows(ctx.board), lines = ctx.lines, t = ctx.tLeft;
    const bel = (f, l, tl) => belief({ lines: l, goal, tLeft: tl, f, rate: ctx.rate, spp: pm.spp, beta: pm.beta, eps: pm.eps });
    const p0 = bel(rowFeatures(b), lines, t);
    let prev = p0, sus = 0;
    const seq = [ctx.cur, c, ...sd.kinds.slice(0, this.depth - 2)];
    for (let i = 0; i < seq.length; i++) {
      if (t <= 0 || lines >= goal) break;
      const pls = placementsRows(b, seq[i]);
      if (!pls.length) { b = new Uint16Array(ROWS); t -= REFILL_S; const p = bel(rowFeatures(b), lines, t); sus += (p - prev) * (p - prev); prev = p; continue; }
      const q = pls[pm.pick(pls, sd.us[i])];
      b = q.rows; lines += q.lines; t -= pm.spp;
      let f = q.f; if (q.top) { b = new Uint16Array(ROWS); f = rowFeatures(b); t -= REFILL_S; }
      const p = bel(f, lines, t);
      sus += (p - prev) * (p - prev); prev = p;
    }
    const ps = this.pStar;
    return this.cS * sus - this.cW * ((prev - ps) * (prev - ps) - (p0 - ps) * (p0 - ps));
  }
  /** per-step KL allowance kappa_t = min(B - s_t, max(0, B f(u) + delta B - s_t)), damped on calm boards */
  cap(elapsed, sdQ) {
    const left = Math.max(0, this.B - this.spent);
    // carry-over: unspent budget stays available; lead over the curve is limited to stepFrac * B in total
    let k = Math.min(left, Math.max(0, paceTarget(this.B, elapsed / this.T) + this.stepFrac * this.B - this.spent));
    if (sdQ < this.qGate) k *= sdQ / this.qGate;  // calm board: little to gain, carry the budget over
    return k;
  }
  /** ctx: {board, cur, lines, goal, tLeft, elapsed, rate, pm} -> chosen next piece + log record */
  decide(ctx) {
    const Q = this.values(ctx);
    const mq = Q.reduce((a, b) => a + b, 0) / NK, sdQ = Math.sqrt(Q.reduce((a, b) => a + (b - mq) * (b - mq), 0) / NK);
    let pi, kl = 0, eta = 0, cap = 0;
    if (this.mode === "fair") pi = new Array(NK).fill(1 / NK);
    else if (this.mode === "greedy") { const a = Q.indexOf(Math.max(...Q)); pi = Q.map((_, i) => (i === a ? 1 : 0)); kl = Math.log(NK); }
    else {
      cap = this.cap(ctx.elapsed, sdQ);                      // hard budget: cap <= B - spent, so sum KL <= B on every path
      eta = this.etaMax; pi = tilt(Q, eta); kl = klUniform(pi);
      if (kl > cap) {
        let lo = 0, hi = eta;
        for (let it = 0; it < 50; it++) { const mid = (lo + hi) / 2; if (klUniform(tilt(Q, mid)) > cap) hi = mid; else lo = mid; }
        eta = lo; pi = tilt(Q, eta); kl = klUniform(pi);
      }
    }
    this.spent += kl;
    const kind = sampleIdx(pi, this.rng());
    return { kind, Q: Q.map(q => +q.toFixed(5)), pi: pi.map(p => +p.toFixed(4)), kl: +kl.toFixed(5), eta: +eta.toFixed(2),
             spent: +this.spent.toFixed(4), cap: +cap.toFixed(5), sdQ: +sdQ.toFixed(5) };
  }
}
