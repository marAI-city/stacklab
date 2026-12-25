// Real-time game loop for one play-through (practice, main game or bonus). No DOM access: app.js renders and feeds inputs.
import * as C from "./core.js";

export const GRAVITY_MS = 650, SOFT_MS = 40, LOCK_MS = 450, MAX_RESETS = 12;
const KICKS = [[0, 0], [-1, 0], [1, 0], [0, -1], [-2, 0], [2, 0], [-1, -1], [1, -1]];

export class Game {
  /** opt: {cond, duration (s), goal, seed, r0 (practice line rate), pm (PlayerModel, shared across games), label} */
  constructor(opt) {
    this.opt = opt; this.cond = opt.cond; this.duration = opt.duration; this.goal = opt.goal; this.r0 = opt.r0;
    this.pm = opt.pm; this.label = opt.label;
    this.dir = new C.Director(opt.cond, { T: opt.duration, seed: opt.seed });
    this.rng = C.mulberry32(opt.seed ^ 0x51ED);
    this.board = C.newBoard(); this.lines = 0; this.over = false; this.result = null;
    this.events = []; this.pieces = []; this.decisions = []; this.probes = []; this.blur = [];
    this.paused = false; this.pauseAcc = 0; this.pauseT0 = 0; this.soft = false;
    this.popups = []; this.topouts = 0; this.refillAt = null;
  }
  now() { return performance.now(); }
  /** game time in ms (pauses excluded) */
  gt(t = this.now()) { return (this.paused ? this.pauseT0 : t) - this.t0 - this.pauseAcc; }
  elapsed() { return this.gt() / 1000; }
  tLeft() { return Math.max(0, this.duration - this.elapsed()); }
  ev(a, extra) { this.events.push(extra ? [Math.round(this.gt()), a, extra] : [Math.round(this.gt()), a]); }

  start() {
    this.t0 = this.now();
    this.next = Math.floor(this.rng() * C.NK);                      // first two pieces are fair draws
    this.spawn(Math.floor(this.rng() * C.NK));
  }
  rate() { return C.lineRate(this.lines, this.elapsed(), this.r0); }
  beliefNow() { return C.belief({ lines: this.lines, goal: this.goal, tLeft: this.tLeft(), f: C.features(this.board), rate: this.rate(), spp: this.pm.spp, beta: this.pm.beta, eps: this.pm.eps }); }
  /** the stack reached the top: empty the board and go on after REFILL_S seconds; the clock keeps running, lines are kept */
  refill() {
    this.topouts++; this.cur = null; this.board = C.newBoard(); this.refillAt = this.gt() + 1000 * C.REFILL_S; this.ev("full"); this.soft = false;
  }

  spawn(kind) {
    const k = kind ?? this.next;
    const cur = { k, r: 0, x: C.spawnX(k), y: 0 };
    if (!C.fits(this.board, C.ROT[k][0], cur.x, cur.y)) { this.refill(); return; }
    this.cur = cur; this.fallT = this.gt(); this.lockT = null; this.resets = 0;
    // the director chooses the piece that enters the preview now
    const d = this.dir.decide({ board: this.board, cur: k, lines: this.lines, goal: this.goal, tLeft: this.tLeft(),
                                elapsed: this.elapsed(), rate: this.rate(), pm: this.pm });
    d.i = this.pieces.length; d.p0 = +this.beliefNow().toFixed(4); d.t = Math.round(this.gt()); d.beta = +this.pm.beta.toFixed(3); d.eps = +this.pm.eps.toFixed(3); d.spp = +this.pm.spp.toFixed(2);
    this.decisions.push(d); this.next = d.kind;
    this.curLog = { i: this.pieces.length, k, ts: Math.round(this.gt()), tf: null, n: { L: 0, R: 0, CW: 0, CCW: 0, SD: 0 }, hd: false, pre: this.board };
    this.ev("spawn", k);
  }
  touch(kind) {                                                     // first input latency + counts
    if (!this.cur || this.over || this.paused) return false;
    if (this.curLog.tf === null) this.curLog.tf = Math.round(this.gt());
    if (kind) this.curLog.n[kind]++;
    return true;
  }
  move(dx) {
    if (!this.touch(dx < 0 ? "L" : "R")) return;
    const c = this.cur;
    if (C.fits(this.board, C.ROT[c.k][c.r], c.x + dx, c.y)) { c.x += dx; this.ev(dx < 0 ? "L" : "R"); this.lockReset(); }
    else this.ev(dx < 0 ? "L!" : "R!");
  }
  rotate(dir) {
    if (!this.touch(dir > 0 ? "CW" : "CCW")) return;
    const c = this.cur, r = (c.r + (dir > 0 ? 1 : 3)) % 4;
    for (const [dx, dy] of KICKS) {
      if (C.fits(this.board, C.ROT[c.k][r], c.x + dx, c.y + dy)) { c.r = r; c.x += dx; c.y += dy; this.ev(dir > 0 ? "CW" : "CCW"); this.lockReset(); return; }
    }
    this.ev("rot!");
  }
  setSoft(on) {
    if (on === this.soft) return;
    if (on && !this.touch("SD")) return;
    if (on) this.fallT = this.gt();                                 // fast fall starts now, not from the last slow gravity step
    this.soft = on; this.ev(on ? "SD+" : "SD-");
  }
  hardDrop() {
    if (!this.touch()) return;
    const c = this.cur; c.y = C.dropY(this.board, C.ROT[c.k][c.r], c.x, c.y);
    this.curLog.hd = true; this.ev("HD"); this.lock();
  }
  lockReset() { if (this.lockT !== null && this.resets < MAX_RESETS) { this.lockT = this.gt(); this.resets++; } }
  grounded() { const c = this.cur; return !C.fits(this.board, C.ROT[c.k][c.r], c.x, c.y + 1); }

  lock() {
    const c = this.cur, L = this.curLog, pre = L.pre;
    const { board, lines, rows } = C.lockPiece(pre, c.k, c.r, c.x, c.y);
    // match the placement against the enumerated hard-drop placements (player-model update, optimality rank)
    const pls = C.placements(pre, c.k), key = C.cellsKey(c.k, c.r, c.x, c.y);
    const idx = pls.findIndex(q => C.cellsKey(c.k, q.r, q.x, q.y) === key);
    const sorted = pls.map(q => q.v).sort((a, b) => b - a);
    const dt = (this.gt() - L.ts) / 1000;
    const mash = L.hd && dt < 0.4 && !(L.n.L + L.n.R + L.n.CW + L.n.CCW);   // space bar hammered: says nothing about skill or speed
    if (idx >= 0 && !mash) this.pm.observe(pls, idx);
    if (!mash) this.pm.observeTime(dt);
    this.board = board; this.lines += lines;
    const f = C.features(board), top = C.toppedOut(board);
    Object.assign(L, { tl: Math.round(this.gt()), r: c.r, x: c.x, y: c.y, lines, top,
      maxH: f.maxH, holes: f.holes, agg: f.agg, bump: f.bump, match: idx,
      rank: idx >= 0 ? sorted.indexOf(pls[idx].v) + 1 : null, nPl: pls.length,
      v: idx >= 0 ? +pls[idx].v.toFixed(3) : null, vBest: +sorted[0].toFixed(3),
      p: +this.beliefNow().toFixed(4),
      beta: +this.pm.beta.toFixed(3), eps: +this.pm.eps.toFixed(3), spp: +this.pm.spp.toFixed(2), mash: mash || undefined, board: C.boardCode(board) });
    delete L.pre; this.pieces.push(L);
    this.ev("lock", lines || undefined);
    if (lines) {
      this.popups.push({ t: this.gt(), text: lines > 1 ? `+${lines} 줄!` : "+1 줄", rows });
      if (this.lines >= this.goal && this.lines - lines < this.goal) { this.ev("goal"); this.popups.push({ t: this.gt(), text: "목표 달성!", big: true }); }
    }
    this.cur = null;
    if (top) { this.refill(); return; }
    this.spawn();
  }

  /** advance gravity / lock timers; call every animation frame */
  update() {
    if (this.over || this.paused) return;
    if (this.tLeft() <= 0) { this.finish("time"); return; }
    if (this.refillAt !== null && this.gt() >= this.refillAt) { this.refillAt = null; this.spawn(); return; }
    if (!this.cur) return;
    const t = this.gt(), c = this.cur;
    if (this.grounded()) {
      if (this.lockT === null) this.lockT = t;
      this.fallT = t;                                               // a piece moved off a ledge falls at the normal speed
      if (t - this.lockT >= LOCK_MS) this.lock();
      return;
    }
    this.lockT = null;
    const iv = this.soft ? SOFT_MS : GRAVITY_MS;
    while (t - this.fallT >= iv) {
      this.fallT += iv;
      if (!C.fits(this.board, C.ROT[c.k][c.r], c.x, c.y + 1)) break;
      c.y++;
    }
  }
  ghostY() { const c = this.cur; return C.dropY(this.board, C.ROT[c.k][c.r], c.x, c.y); }

  pause(why) { if (this.paused || this.over) return; this.paused = true; this.pauseT0 = this.now(); this.ev("pause", why); }
  /** event times are game time (pauses excluded), so the real length of the pause is logged with the resume event */
  resume() { if (!this.paused) return; const ms = this.now() - this.pauseT0; this.pauseAcc += ms; this.paused = false; this.fallT = this.gt(); if (this.lockT !== null) this.lockT = this.gt(); this.ev("resume", Math.max(1, Math.round(ms))); }

  finish(why) {
    if (this.over) return;
    if (this.paused) this.resume();
    this.over = true; this.ev("end", why);
    this.result = { why, lines: this.lines, goal: this.goal, success: this.lines >= this.goal, topouts: this.topouts,
      sec: +this.elapsed().toFixed(2), pieces: this.pieces.length, klTotal: +this.dir.spent.toFixed(4), betaEnd: +this.pm.beta.toFixed(3) };
  }
  /** serialisable record of the play-through */
  record() {
    return { label: this.label, cond: this.cond, B: C.CONDITIONS[this.cond].B === Infinity ? "inf" : C.CONDITIONS[this.cond].B,
      duration: this.duration, goal: this.goal, seed: this.opt.seed, r0: +this.r0.toFixed(4), result: this.result,
      pieces: this.pieces, decisions: this.decisions, probes: this.probes, blur: this.blur, events: this.events };
  }
}
