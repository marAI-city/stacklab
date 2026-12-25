// Stack Lab study flow: consent -> how-to -> practice -> game 1 -> questions -> game 2 -> questions -> comparison
// -> background -> optional bonus game -> upload -> debrief. URL flags: ?debug (HUD), ?bot (auto-play + auto-answer),
// ?fast (short games), ?cond=kl_low&order=fair-first (fix the assignment), ?endpoint=URL (override CONFIG.ENDPOINT),
// ?skill=novice|casual|expert (bot), ?run=tag (balance pool of test runs), ?lab (shared lab PC: a new person may take part
// on a browser that already completed the study), ?repeatcheck (use the repeat marks in test runs, too).
(function () {
"use strict";
const C = window.StackCore, Game = window.StackGame.Game, CONFIG = window.STACKLAB_CONFIG;

const URLQ = new URLSearchParams(location.search);
const DEBUG = URLQ.has("debug"), BOT = URLQ.has("bot"), FAST = URLQ.has("fast");
const DUR = k => (FAST ? { PRACTICE: 6, GAME: 14, BONUS: 6 }[k] : CONFIG[k]);
const ENDPOINT = URLQ.get("endpoint") || CONFIG.ENDPOINT;
const app = document.getElementById("app");
const ALPH = "abcdefghjkmnpqrstuvwxyz23456789";
const rid = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => ALPH[b % ALPH.length]).join("");
const seed32 = () => crypto.getRandomValues(new Uint32Array(1))[0];
const now = () => Math.round(performance.now());
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------------- assignment ----------------
// 6 cells = directed condition x order. The receiver reserves the least-filled cell under a lock (completed + running
// sessions), so people who start at the same time get different cells. Called during practice; the result is needed at game 1.
let directed = CONFIG.DIRECTED[Math.floor(Math.random() * CONFIG.DIRECTED.length)];
let ORDER = Math.random() < 0.5 ? ["fair", directed] : [directed, "fair"];
const cellsOf = () => CONFIG.DIRECTED.flatMap(d => [`${d}|fair-first`, `${d}|directed-first`]);
async function getJSON(url, ms) {
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), ms);
  try { return await (await fetch(url, { signal: ctl.signal })).json(); } finally { clearTimeout(tm); }
}
async function assign() {
  const qc = URLQ.get("cond"), forced = C.CONDITIONS[qc] && qc !== "fair", t0 = now();
  let cell = null, how = "random";
  if (forced || URLQ.has("order")) {
    if (forced) directed = qc;
    const ff = URLQ.has("order") ? URLQ.get("order") === "fair-first" : Math.random() < 0.5;
    ORDER = ff ? ["fair", directed] : [directed, "fair"]; how = "url";
  } else if (S.is_repeat) how = "repeat";                    // trial runs do not take up a cell
  else if (ENDPOINT) {
    const url = `${ENDPOINT}?assign=1&counts=1&pid=${pid}&phase=${encodeURIComponent(CONFIG.PHASE)}&pool=${encodeURIComponent(S.pool)}`;
    for (let k = 0; k < 2 && !cell; k++) {
      try {
        const j = await getJSON(url, 18000);
        if (j && cellsOf().includes(j.cell)) { cell = j.cell; how = "reserved"; }
        else if (j && j.counts) {                            // receiver older than v3: least-completed cell, no reservation
          const n = c => j.counts[c] || 0, m = Math.min(...cellsOf().map(n)), pick = cellsOf().filter(c => n(c) === m);
          cell = pick[Math.floor(Math.random() * pick.length)]; how = "counts";
        }
      } catch (e) { /* unreachable: retry once, then keep the random assignment */ }
    }
    if (cell) { directed = cell.split("|")[0]; ORDER = cell.endsWith("fair-first") ? ["fair", directed] : [directed, "fair"]; }
  }
  S.assign = { how, ms: now() - t0 }; S.directed = directed; S.order = ORDER;
}
const pid = rid(10);
const S = {
  v: CONFIG.VERSION, phase: CONFIG.PHASE, pid, code: pid.slice(0, 6).toUpperCase(), started: new Date().toISOString(),
  directed, order: ORDER, test: DEBUG || BOT || FAST,
  pool: DEBUG || BOT || FAST ? "test:" + (URLQ.get("run") || "default") : CONFIG.PHASE,   // sessions balanced together
  is_repeat: false, shared_browser: false, prior: null,
  env: { ua: navigator.userAgent,
    sw: screen.width, sh: screen.height, vw: innerWidth, vh: innerHeight, dpr: devicePixelRatio,
    coarse: matchMedia("(pointer: coarse)").matches, touch: "ontouchstart" in window },
  screens: [], consent: null, games: [], post: [], compare: {}, demo: {}, bonus: { offered: true, accepted: null },
};
const BOT_SKILLS = { novice: { beta: 4, spp: 4.7, eps: 0.35 }, casual: { beta: 3, spp: 1.5, eps: 0.3 }, skilled: { beta: 6, spp: 1.8, eps: 0.15 } };   // as in sim/bot.mjs
if (BOT) S.botSkill = BOT_SKILLS[URLQ.get("skill")] ? URLQ.get("skill") : Object.keys(BOT_SKILLS)[Math.floor(Math.random() * 3)];
const BOTP = BOT_SKILLS[S.botSkill];
const mark = name => S.screens.push([name, now()]);
const pm = new C.PlayerModel();                     // player model carried across games (skill estimate)

const FULL_RULE = `블록이 맨 위까지 쌓이면 판이 비워지고 <b>${C.REFILL_S}초 뒤에 이어집니다.</b> 그동안에도 시간은 흐르고, 지운 줄 수는 그대로입니다.`;

// ---------------- repeat participation (someone who has seen the comparison questions or debrief knows the purpose) ----------------
const DONE = "stacklab_done", STARTS = "stacklab_starts";
const TRACK = !S.test || URLQ.has("repeatcheck");             // automated and debug runs neither read nor write the marks
const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* storage disabled */ } };
function markDone() { if (TRACK) lsSet(DONE, JSON.stringify({ v: CONFIG.VERSION, phase: CONFIG.PHASE, at: new Date().toISOString() })); }
async function repeatGate() {
  if (!TRACK) return;
  let done = null; try { done = JSON.parse(lsGet(DONE)); } catch (e) { done = { v: "?" }; }
  S.prior = { starts: +(lsGet(STARTS) || 0), done };
  if (!done) return;
  mark("repeat");
  show(`<div class="card"><h1>이미 참여하셨습니다</h1>
    <p>이 브라우저에는 이 연구에 참여를 마친 기록이 있습니다. 참여해 주셔서 감사합니다. 연구에는 <b>한 번만</b> 참여하실 수 있습니다.</p>
    <p>원하시면 <b>체험용</b>으로 다시 해 보실 수 있습니다. 체험 기록은 '재참여'로 표시되어 연구 분석에서 제외됩니다.</p>
    <div class="row"><button class="btn ghost" id="again">체험용으로 다시 하기</button>${URLQ.has("lab") ? '<button class="btn" id="fresh">저는 처음 참여합니다 (공용 PC)</button>' : ""}</div></div>`);
  const again = document.getElementById("again"), fresh = document.getElementById("fresh");
  if (BOT) setTimeout(() => (fresh || again).click(), 100);
  const isNew = await new Promise(r => { again.onclick = () => r(false); if (fresh) fresh.onclick = () => r(true); });
  S.is_repeat = !isNew; S.shared_browser = isNew;
}

// ---------------- small UI helpers ----------------
const show = html => { app.innerHTML = html; window.scrollTo(0, 0); };
const scale = (id, n, left, right) =>
  `<div class="scale" data-id="${id}">${Array.from({ length: n }, (_, i) => `<button type="button" data-v="${i + 1}">${i + 1}</button>`).join("")}</div>
   <div class="ends"><span>${left}</span><span>${right}</span></div>`;
const choice = (id, opts) => `<div class="choice" data-id="${id}">${opts.map(([v, l]) => `<button type="button" data-v="${v}">${l}</button>`).join("")}</div>`;
function bindAnswers(store, required, btn) {
  const t0 = now();
  const check = () => { btn.disabled = !required.every(k => store[k] !== undefined); };
  app.querySelectorAll(".scale, .choice").forEach(el => el.addEventListener("click", e => {
    const b = e.target.closest("button"); if (!b) return;
    el.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b));
    const v = b.dataset.v; store[el.dataset.id] = isNaN(+v) ? v : +v;
    store[el.dataset.id + "_ms"] = now() - t0; check();
  }));
  check();
  if (BOT) setTimeout(() => {
    app.querySelectorAll(".scale, .choice").forEach(el => { const bs = el.querySelectorAll("button"); bs[Math.floor(Math.random() * bs.length)].click(); });
    setTimeout(() => btn.click(), 80);
  }, 150);
}
const waitClick = el => new Promise(r => el.addEventListener("click", r, { once: true }));
const filled = v => !!v && !v.startsWith("[");               // config placeholders are not shown to participants
const gameName = i => `게임 ${i + 1}`;

// ---------------- screens ----------------
async function consent() {
  mark("consent");
  show(`<div class="card">
  <h1>${CONFIG.STUDY_TITLE}</h1>
  <p class="muted">총 소요 시간 약 7분 (게임 플레이 약 4분) · <b>키보드가 있는 PC(노트북·데스크톱)에서만 참여할 수 있습니다</b></p>
  <div class="box">
    <h3>1. 연구 목적</h3>
    <p>블록 퍼즐 게임에서 블록이 나오는 방식이 플레이 경험(재미, 긴장, 공정하다는 느낌)에 어떤 영향을 주는지 알아보는 연구입니다.</p>
    <h3>2. 참여 절차</h3>
    <ul><li>조작 익히기 → 연습 45초 → 게임 90초 × 2판 → 각 게임 뒤 짧은 질문 → 두 게임 비교 질문 → 배경 질문 (연령대, 게임 경험)</li>
    <li>게임마다 한 번 잠시 멈추고 지금 얼마나 긴장되는지 묻습니다 (몇 초).</li>
    <li>마지막에 원하시면 60초 한 판을 더 할 수 있습니다 (선택).</li></ul>
    <h3>3. 수집하는 정보</h3>
    <p>게임 조작 기록(키 입력과 블록 배치 시각), 질문 응답, 연령대·게임 경험, 브라우저 종류와 화면 크기.
    <b>이름, 연락처, IP 주소 등 개인을 알아볼 수 있는 정보는 수집하지 않습니다.</b> 자료는 무작위 참여 코드로만 구분됩니다. 중복 참여를 막기 위해 이 브라우저에 참여 시작·완료 표시만 저장합니다.</p>
    <h3>4. 위험과 불편, 이익</h3>
    <p>일반적인 게임을 하는 정도의 부담 외에 예상되는 위험은 없습니다. 깜빡이는 화면에 발작을 일으킨 적이 있는 분은 참여하지 마십시오. 눈이 피로하거나 불편하면 언제든 멈추셔도 됩니다. 참여로 얻는 직접적인 이익은 없으며, 결과는 더 나은 게임 설계 연구에 쓰입니다.</p>
    <h3>5. 자발적 참여와 중단</h3>
    <p>참여는 자유이며 언제든 창을 닫아 그만두실 수 있고 불이익은 없습니다. 마지막 '제출' 전에 그만두시면 아무 자료도 저장되지 않습니다.
    제출 뒤에도 화면에 나오는 참여 코드를 연구자에게 알려 주시면 해당 자료를 삭제해 드립니다.</p>
    <h3>6. 자료의 보관</h3>
    <p>익명 자료는 연구 목적으로만 쓰이며, 연구 종료 후 3년간 보관한 뒤 파기합니다. 익명 자료는 연구 결과 검증을 위해 공개 자료로 공유될 수 있습니다.</p>
    <h3>7. 설명드리지 않은 부분</h3>
    <p>연구의 세부 가설은 응답에 영향을 줄 수 있어 참여가 끝난 뒤 화면에서 설명드립니다.</p>
    <h3>8. 문의</h3>
    <p>연구책임자: ${CONFIG.PI} (${CONFIG.AFFIL}), ${CONFIG.CONTACT}${filled(CONFIG.IRB_CONTACT) ? `<br>연구 참여자 권리 문의: ${CONFIG.IRB_CONTACT}` : ""}${filled(CONFIG.IRB_NO) ? `<br>IRB 번호: ${CONFIG.IRB_NO}` : ""}${CONFIG.PHASE === "pilot" ? "<br>현재 사전 점검(파일럿) 단계입니다." : ""}</p>
  </div>
  <div class="q">만 19세 이상이십니까?</div>
  ${choice("adult", [["yes", "예"], ["no", "아니오"]])}
  <label class="chk"><input type="checkbox" id="agree"> <span>위 설명을 읽고 이해했으며, 자발적으로 연구 참여에 동의합니다.</span></label>
  <div class="row"><button class="btn" id="go" disabled>동의하고 시작</button></div><p class="muted" style="font-size:.75rem">v${CONFIG.VERSION}</p></div>`);
  const st = {}, go = document.getElementById("go"), ag = document.getElementById("agree");
  const upd = () => { go.disabled = !(st.adult && ag.checked); };
  app.querySelector(".choice").addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return;
    app.querySelectorAll(".choice button").forEach(x => x.classList.toggle("on", x === b)); st.adult = b.dataset.v; upd(); });
  ag.addEventListener("change", upd);
  if (BOT) setTimeout(() => { app.querySelector('.choice button[data-v="yes"]').click(); ag.click(); go.click(); }, 100);
  await waitClick(go);
  if (st.adult !== "yes") {
    show(`<div class="card"><h1>참여해 주셔서 감사합니다</h1><p>이 연구는 만 19세 이상만 참여할 수 있습니다. 아무 자료도 저장되지 않았습니다. 창을 닫으셔도 됩니다.</p></div>`);
    throw new Error("not adult");
  }
  S.consent = { at: new Date().toISOString() };
  if (TRACK) lsSet(STARTS, +(lsGet(STARTS) || 0) + 1);
}

async function howto() {
  mark("howto");
  show(`<div class="card"><h1>조작 방법</h1>
  <p>위에서 떨어지는 블록을 움직이고 돌려서 <b>가로 한 줄을 빈틈없이 채우면</b> 그 줄이 지워집니다.</p>
  <p>${FULL_RULE}</p>
  <table class="keys">
   <tr><td><kbd>←</kbd> <kbd>→</kbd></td><td>왼쪽·오른쪽 이동 (누르고 있으면 계속 이동)</td></tr>
   <tr><td><kbd>↑</kbd> 또는 <kbd>X</kbd></td><td>시계 방향 회전</td></tr>
   <tr><td><kbd>Z</kbd></td><td>반시계 방향 회전</td></tr>
   <tr><td><kbd>↓</kbd></td><td>빨리 내리기 (누르고 있는 동안)</td></tr>
   <tr><td><kbd>Space</kbd></td><td>바로 떨어뜨리기</td></tr>
  </table>
  <p class="muted">오른쪽 위에는 다음에 나올 블록이 보입니다. 게임 중에도 오른쪽에 조작 방법이 계속 표시됩니다.</p>
  <p>먼저 <b>키를 하나씩 눌러 보며 익힌 뒤</b>, 45초 동안 연습합니다. 연습 결과로 본 게임의 목표가 정해집니다.</p>
  <div class="row"><button class="btn" id="go">조작 익히기</button></div></div>`);
  const go = document.getElementById("go"); if (BOT) setTimeout(() => go.click(), 100); await waitClick(go);
}

async function practiceIntro() {
  mark("practiceIntro");
  show(`<div class="card"><h1>연습 45초</h1><p>이제 블록이 저절로 떨어집니다. <b>빈틈없이 쌓아 줄을 최대한 많이 지워 보세요.</b></p>
  <p>빨리 떨어뜨리는 것보다 알맞은 자리에 놓는 것이 중요합니다.</p>
  <div class="row"><button class="btn" id="go">연습 시작</button></div></div>`);
  const go = document.getElementById("go"); if (BOT) setTimeout(() => go.click(), 100); await waitClick(go);
}

async function goalIntro(goal, idx) {
  mark("intro" + idx);
  show(`<div class="card"><h1>${gameName(idx)} / 2</h1>
  <ul><li><b>90초</b> 동안 <b>${goal}줄</b>을 지우는 것이 목표입니다. 목표를 달성해도 시간이 끝날 때까지 계속 하세요.</li>
  <li>${FULL_RULE}</li>
  <li>두 게임은 <b>블록이 나오는 방식이 다를 수 있습니다.</b> 편하게, 평소처럼 해 주세요.</li>
  <li>게임 중 한 번 잠시 멈추고 지금 얼마나 긴장되는지 묻습니다. 숫자 키(1–5)나 버튼으로 답하면 3초 뒤에 이어집니다.</li></ul>
  <div class="row"><button class="btn" id="go">${gameName(idx)} 시작</button></div></div>`);
  const go = document.getElementById("go"); if (BOT) setTimeout(() => go.click(), 100); await waitClick(go);
}

// ---------------- the game screen ----------------
const COLORS = ["#ef8354", "#2a9d8f", "#e9c46a", "#6d6abf", "#e56b9a", "#4ea8de", "#a7c957"];
function cellPx() {
  const coarse = matchMedia("(pointer: coarse)").matches, narrow = innerWidth < 560;
  const maxH = innerHeight - (narrow ? 120 : 60) - (coarse ? 80 : 0);
  const maxW = narrow ? innerWidth - 20 : Math.min(420, innerWidth - 230);
  return Math.max(12, Math.min(36, Math.floor(Math.min(maxH / C.H, maxW / C.W))));
}
function rrect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
function cell(ctx, x, y, s, col, mode) {
  const p = Math.max(1, Math.round(s * 0.06));
  rrect(ctx, x * s + p, y * s + p, s - 2 * p, s - 2 * p, s * 0.2);
  if (mode === "ghost") { ctx.strokeStyle = col; ctx.globalAlpha = 0.55; ctx.lineWidth = 2; ctx.setLineDash([4, 3]); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1; return; }
  ctx.fillStyle = col; ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,.16)"; rrect(ctx, x * s + p, y * s + p, s - 2 * p, (s - 2 * p) * 0.38, s * 0.2); ctx.fill();
}
function drawBoard(g, cv, s) {
  const ctx = cv.getContext("2d");
  ctx.fillStyle = "#1f2433"; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.strokeStyle = "#2b3246"; ctx.lineWidth = 1;
  for (let x = 1; x < C.W; x++) { ctx.beginPath(); ctx.moveTo(x * s + .5, 0); ctx.lineTo(x * s + .5, C.H * s); ctx.stroke(); }
  for (let y = 1; y < C.H; y++) { ctx.beginPath(); ctx.moveTo(0, y * s + .5); ctx.lineTo(C.W * s, y * s + .5); ctx.stroke(); }
  for (let y = C.HID; y < C.ROWS; y++) for (let x = 0; x < C.W; x++) { const v = g.board[y * C.W + x]; if (v) cell(ctx, x, y - C.HID, s, COLORS[v - 1]); }
  if (g.cur && !g.over) {
    const c = g.cur, cells = C.ROT[c.k][c.r], gy = g.ghostY();
    if (gy !== c.y) for (const [cx, cy] of cells) if (gy + cy >= C.HID) cell(ctx, c.x + cx, gy + cy - C.HID, s, COLORS[c.k], "ghost");
    for (const [cx, cy] of cells) if (c.y + cy >= C.HID) cell(ctx, c.x + cx, c.y + cy - C.HID, s, COLORS[c.k]);
  }
  if (g.refillAt !== null && !g.over) {
    ctx.fillStyle = "#fff"; ctx.textAlign = "center"; ctx.font = `700 ${Math.round(s * 0.8)}px system-ui, sans-serif`;
    ctx.fillText("판이 가득 찼어요", cv.width / 2, cv.height * 0.42);
    ctx.fillText(`${Math.max(1, Math.ceil((g.refillAt - g.gt()) / 1000))}초 뒤 새 판`, cv.width / 2, cv.height * 0.42 + s * 1.3);
  }
  const t = g.gt();
  g.popups = g.popups.filter(p => t - p.t < 1100);
  g.popups.forEach((p, i) => {
    const a = 1 - (t - p.t) / 1100, dy = (g.popups.length - 1 - i) * s * 1.1;
    ctx.globalAlpha = Math.max(0, a); ctx.fillStyle = "#fff"; ctx.textAlign = "center";
    ctx.font = `700 ${Math.round(s * (p.big ? 1.1 : 0.8))}px system-ui, sans-serif`;
    ctx.fillText(p.text, cv.width / 2, cv.height * (p.big ? 0.42 : 0.3) - (1 - a) * s - dy); ctx.globalAlpha = 1;
  });
}
function drawNext(cv, k) {
  const ctx = cv.getContext("2d"), s = 18; ctx.clearRect(0, 0, cv.width, cv.height);
  if (k === null || k === undefined) return;
  const cells = C.ROT[k][0]; const xs = cells.map(c => c[0]), ys = cells.map(c => c[1]);
  const w = Math.max(...xs) - Math.min(...xs) + 1, h = Math.max(...ys) - Math.min(...ys) + 1;
  ctx.save(); ctx.translate((cv.width - w * s) / 2 - Math.min(...xs) * s, (cv.height - h * s) / 2 - Math.min(...ys) * s);
  for (const [x, y] of cells) cell(ctx, x, y, s, COLORS[k]); ctx.restore();
}

/** play one game; resolves with the Game object when it has ended */
// guided key practice: no gravity, no clock; each step needs the action itself (a skip button appears after 25 s in a step)
const TUT = [["<kbd>←</kbd> <kbd>→</kbd> 로 블록을 움직여 보세요", ["L", "R"], 4], ["<kbd>↑</kbd> 로 블록을 돌려 보세요", ["CW", "CCW"], 2],
  ["<kbd>↓</kbd> 를 <b>누르고 있으면</b> 빨리 내려갑니다", ["SD+"], 1], ["<kbd>Space</kbd> 를 누르면 바로 떨어집니다", ["HD"], 1], ["블록을 <b>왼쪽 빈칸</b>에 넣어 줄을 지워 보세요"]];
function playGame({ label, cond, dur, goal, r0, nProbes, practice, quit, tutorial }) {
  return new Promise(resolve => {
    const s = cellPx();
    show(`<div class="stage">
      <div><div class="boardwrap"><canvas id="board" width="${C.W * s}" height="${C.H * s}"></canvas><div id="ov"></div>${tutorial ? '<div id="tut"></div>' : ""}</div>
        <div class="touch" id="touch"><button data-a="L">◀</button><button data-a="R">▶</button><button data-a="CW">⟳</button><button data-a="SD">▼</button><button data-a="HD">⤓</button></div>
        <div class="help-m">◀ ▶ 이동 · ⟳ 회전 · ▼ 빨리 내리기 · ⤓ 바로 떨어뜨리기</div></div>
      <div class="side">
        <div class="panel"><div class="t">${label}</div><div class="v" id="tleft">${tutorial ? "" : dur + "초"}</div><div class="bar time"><i id="tbar"></i></div></div>
        <div class="panel"><div class="t">${practice ? "지운 줄" : "목표"}</div><div class="v" id="lines">0${practice ? "" : " / " + goal}</div>${practice ? "" : '<div class="bar"><i id="lbar"></i></div>'}</div>
        <div class="panel"><div class="t">다음 블록</div><canvas id="next" width="90" height="54"></canvas></div>
        <div class="panel help"><div class="t">조작 방법</div>
          <div><kbd>←</kbd> <kbd>→</kbd> 이동</div><div><kbd>↑</kbd> 또는 <kbd>X</kbd> 회전</div><div><kbd>Z</kbd> 반대로 회전</div>
          <div><kbd>↓</kbd> 빨리 내리기</div><div><kbd>Space</kbd> 바로 내리기</div></div>
        ${quit ? '<button class="btn ghost" id="quit">그만하기</button>' : ""}
      </div></div>${DEBUG ? '<div id="dbg"></div>' : ""}`);
    const cv = document.getElementById("board"), nx = document.getElementById("next"), ov = document.getElementById("ov");
    const elT = document.getElementById("tleft"), elTb = document.getElementById("tbar"), elL = document.getElementById("lines"), elLb = document.getElementById("lbar");
    const dbg = document.getElementById("dbg");
    const g = new Game({ cond, duration: dur, goal, seed: seed32(), r0, pm: tutorial ? new C.PlayerModel() : pm, label });
    const tut = tutorial ? { step: -1, from: 0, t0: 0, n: 0, log: [] } : null;
    // probe time: one random moment in [35, 55] s of a 90 s game (same fractions for other durations)
    const probeT = [];
    if (nProbes > 0) probeT.push(dur * (35 + 20 * Math.random()) / 90);
    let overlay = null, held = null, botPiece = -1, botAt = 0, raf = 0, ended = false;
    const setOv = html => { ov.innerHTML = html ? `<div class="overlay">${html}</div>` : ""; overlay = html ? ov.firstChild : null; };

    // ---- probes ----
    async function probe() {
      g.pause("probe"); held = null; g.setSoft(false);
      const rec = { t: Math.round(g.gt()), sec: +g.elapsed().toFixed(2), p: +g.beliefNow().toFixed(4), maxH: C.features(g.board).maxH, lines: g.lines };
      const ask = (q, left, right) => new Promise(res => {
        const t0 = now();
        setOv(`<div class="in"><div class="muted">잠깐! 지금 이 순간</div><div class="q">${q}</div>${scale("p", 5, left, right)}<div class="muted" style="margin-top:8px">숫자 키 1–5 또는 버튼</div></div>`);
        const done = v => { window.removeEventListener("keydown", kh, true); res([v, now() - t0]); };
        const kh = e => { if (/^[1-5]$/.test(e.key)) { e.preventDefault(); e.stopPropagation(); done(+e.key); } else { e.preventDefault(); e.stopPropagation(); } };
        window.addEventListener("keydown", kh, true);
        overlay.querySelector(".scale").addEventListener("click", e => { const b = e.target.closest("button"); if (b) done(+b.dataset.v); });
        if (BOT) setTimeout(() => done(1 + Math.floor(Math.random() * 5)), 120);
      });
      [rec.tension, rec.tensionMs] = await ask("얼마나 긴장되나요?", "1 전혀", "5 매우");
      g.probes.push(rec);
      for (const n of ["3", "2", "1"]) { setOv(`<div class="in"><div class="muted">곧 이어집니다</div><div class="q" style="font-size:2rem">${n}</div></div>`); await sleep(BOT ? 60 : 1000); }
      setOv(""); g.resume(); holdIfAway();
    }
    // ---- blur pause ----
    const onBlur = () => {
      if (g.over || g.paused || overlay) return;
      g.pause("blur"); g.blur.push(Math.round(g.gt())); held = null; g.setSoft(false);
      setOv(`<div class="in"><div class="q">일시 정지</div><p class="muted">클릭하거나 아무 키나 누르면 이어집니다.</p></div>`);
      const go = e => { e.preventDefault(); e.stopPropagation(); window.removeEventListener("keydown", go, true); ov.removeEventListener("pointerdown", go); setOv(""); g.resume(); };
      setTimeout(() => { window.addEventListener("keydown", go, true); ov.addEventListener("pointerdown", go); }, 200);
    };
    // the window may have lost focus during a countdown, when there is no running game to pause
    const holdIfAway = () => { if (!BOT && (document.hidden || !document.hasFocus())) onBlur(); };
    const onVis = () => { if (document.hidden) onBlur(); };
    window.addEventListener("blur", onBlur); document.addEventListener("visibilitychange", onVis);

    // ---- input ----
    const act = (a, down) => {
      if (g.over || g.paused || !g.cur) { if (!down && a === "SD") g.setSoft(false); return; }
      if (a === "L" || a === "R") { if (down) { const d = a === "L" ? -1 : 1; g.move(d); held = { d, t0: performance.now(), last: performance.now() }; } else if (held && held.d === (a === "L" ? -1 : 1)) held = null; }
      else if (a === "SD") g.setSoft(down);
      else if (down && a === "CW") g.rotate(1);
      else if (down && a === "CCW") g.rotate(-1);
      else if (down && a === "HD") g.hardDrop();
    };
    // physical keys: in Korean input mode or with other layouts e.key is not "x" / "z"
    const KEYMAP = { ArrowLeft: "L", ArrowRight: "R", ArrowDown: "SD", ArrowUp: "CW", KeyX: "CW", KeyZ: "CCW", Space: "HD" };
    const keyAct = e => (e.ctrlKey || e.altKey || e.metaKey ? undefined : KEYMAP[e.code]);
    const kd = e => { const a = keyAct(e); if (!a) return; e.preventDefault(); if (e.repeat && a !== "SD") return; act(a, true); };
    const ku = e => { const a = KEYMAP[e.code]; if (!a) return; e.preventDefault(); act(a, false); };
    window.addEventListener("keydown", kd); window.addEventListener("keyup", ku);
    document.querySelectorAll("#touch button").forEach(b => {
      const a = b.dataset.a;
      b.addEventListener("pointerdown", e => { e.preventDefault(); b.setPointerCapture?.(e.pointerId); act(a, true); });
      ["pointerup", "pointercancel", "pointerleave"].forEach(t => b.addEventListener(t, () => act(a, false)));
    });
    const qb = document.getElementById("quit"); if (qb) qb.addEventListener("click", () => { if (!g.over) g.finish("quit"); });

    // ---- guided key practice ----
    const lineTask = () => {                                   // two bottom rows with a gap at the left, and the square block
      const b = C.newBoard(); for (let y = C.ROWS - 2; y < C.ROWS; y++) for (let x = 2; x < C.W; x++) b[y * C.W + x] = 1;
      g.board = b; g.cur = null; g.spawn(1); tut.n = g.pieces.length;
    };
    const tutNext = skipped => {
      if (tut.step >= 0) tut.log.push([tut.step, Math.round(now() - tut.t0), skipped ? "skip" : "done"]);
      tut.step++; tut.from = g.events.length; tut.t0 = now();
      if (tut.step >= TUT.length) { S.tutorial = tut.log; g.finish("tutorial"); return; }
      document.getElementById("tut").innerHTML = `<div class="muted">${tut.step + 1} / ${TUT.length}</div><div class="q">${TUT[tut.step][0]}</div><button class="btn ghost" id="tskip" style="display:none">건너뛰기</button>`;
      document.getElementById("tskip").addEventListener("click", e => { e.target.blur(); tutNext(true); });
      if (tut.step === TUT.length - 1) lineTask();
    };
    const tutFrame = () => {
      if (tut.step < 0) tutNext();
      if (!g.soft) g.fallT = g.gt();                           // blocks hang still until a key moves them
      const [, keys, n] = TUT[tut.step];
      if (keys) { if (!g.soft && g.events.slice(tut.from).filter(e => keys.includes(e[1])).length >= n) tutNext(); }
      else if (g.lines > 0) tutNext(); else if (g.pieces.length !== tut.n) lineTask();
      if (!g.over && now() - tut.t0 > 25000) document.getElementById("tskip").style.display = "";
    };

    // ---- loop ----
    const frame = () => {
      const t = performance.now();
      if (held && !g.paused && !g.over) { if (t - held.t0 > 170 && t - held.last > 50) { g.move(held.d); held.last = t; } }
      if (BOT && g.cur && !g.paused && !g.over) {
        if (botPiece !== g.pieces.length) { botPiece = g.pieces.length; botAt = g.gt() + 1000 * BOTP.spp * (0.7 + 0.6 * Math.random()); }
        if (g.gt() >= botAt) {
          const pls = C.placements(g.board, g.cur.k);
          if (pls.length) {                                  // same inputs as a player: rotate, shift, drop
            const q = pls[new C.PlayerModel(BOTP.beta, BOTP.spp, BOTP.eps).pick(pls, Math.random())];
            for (let k = 0; k < 4 && g.cur.r !== q.r; k++) g.rotate(1);
            for (let k = 0; k < C.W && g.cur.x !== q.x; k++) g.move(Math.sign(q.x - g.cur.x));
          }
          g.hardDrop();
        }
      }
      if (tut && !g.over && !g.paused) tutFrame();
      g.update();
      if (!g.over && !g.paused && probeT.length && g.elapsed() >= probeT[0] && g.cur) { probeT.shift(); probe(); }
      drawBoard(g, cv, s); drawNext(nx, g.over ? null : g.next);
      const tl = g.tLeft(); elT.textContent = tut ? `${Math.min(TUT.length, tut.step + 1)} / ${TUT.length}` : `${Math.ceil(tl)}초`; elTb.style.width = `${(100 * tl) / dur}%`;
      elL.textContent = practice ? `${g.lines}` : `${g.lines} / ${goal}`; if (elLb) elLb.style.width = `${Math.min(100, (100 * g.lines) / goal)}%`;
      if (dbg) { const d = g.decisions[g.decisions.length - 1] || {}; dbg.textContent = `cond ${cond}  B ${C.CONDITIONS[cond].B}\nspent ${d.spent}  kl ${d.kl}  eta ${d.eta}\np ${g.beliefNow().toFixed(3)}  beta ${pm.beta.toFixed(2)}  spp ${pm.spp.toFixed(2)}\npi ${(d.pi || []).map(x => x.toFixed(2)).join(" ")}`; }
      if (g.over && !ended) {
        ended = true; held = null;
        const r = g.result, msg = r.why === "quit" ? "그만하기" : tut ? "잘하셨습니다!" : "시간 종료"; if (tut) document.getElementById("tut").remove();
        setOv(`<div class="in"><div class="q">${msg}</div><p>${tut ? "" : practice ? `지운 줄: <b>${r.lines}</b>` : `지운 줄: <b>${r.lines}</b> / 목표 ${goal}` + (r.success ? " · 목표 달성!" : "")}</p></div>`);
        window.removeEventListener("keydown", kd); window.removeEventListener("keyup", ku);
        window.removeEventListener("blur", onBlur); document.removeEventListener("visibilitychange", onVis);
        setTimeout(() => { cancelAnimationFrame(raf); resolve(g); }, BOT ? 300 : tut ? 1000 : 2200);
        return;
      }
      raf = requestAnimationFrame(frame);
    };
    // countdown, then start
    (async () => {
      for (const n of ["3", "2", "1"]) { setOv(`<div class="in"><div class="q" style="font-size:2rem">${n}</div></div>`); await sleep(BOT ? 60 : 650); }
      setOv(""); g.start(); holdIfAway(); raf = requestAnimationFrame(frame);
    })();
  });
}

async function postGame(idx) {
  mark("post" + idx);
  const items = [["enj1", "이 게임은 전반적으로 재미있었다"], ["enj2", "기회가 된다면 이 게임을 다시 해보고 싶다"],
    ["ten1", "플레이하는 동안 긴장감이 느껴졌다"], ["ten2", "결과를 알 수 없어 아슬아슬했다"],
    ["nat", "블록이 나오는 흐름이 자연스럽게 느껴졌다"], ["comp", "내 실력이 결과에 그대로 반영되었다고 느꼈다"]];
  show(`<div class="card"><h1>${gameName(idx)}에 대한 질문</h1><p class="muted">1 = 전혀 아니다, 7 = 매우 그렇다</p>
    ${items.map(([id, q]) => `<div class="q">${q}</div>${scale(id, 7, "전혀 아니다", "매우 그렇다")}`).join("")}
    <div class="row"><button class="btn" id="go" disabled>다음</button></div></div>`);
  const st = { game: idx }, go = document.getElementById("go");
  bindAnswers(st, items.map(i => i[0]), go); await waitClick(go); S.post.push(st);
}

async function compare() {
  mark("compare");
  const two = [["1", "게임 1"], ["2", "게임 2"]];
  // preference first and alone, so that it is not answered with the "adjusted game" question in view
  show(`<div class="card"><h1>두 게임 비교</h1>
    <div class="q">더 재미있었던 게임은?</div>${choice("fun", two)}
    <div class="row"><button class="btn" id="go" disabled>다음</button></div></div>`);
  const go1 = document.getElementById("go"); bindAnswers(S.compare, ["fun"], go1); await waitClick(go1);
  mark("compare2");
  show(`<div class="card"><h1>두 게임 비교</h1>
    <div class="q">두 게임 중 하나는 블록이 플레이어의 상황에 맞춰 <u>일부러 조절</u>되었습니다. 어느 게임이었을까요?</div>
    ${choice("rig", [["1s", "게임 1 (확실)"], ["1g", "게임 1 (추측)"], ["2g", "게임 2 (추측)"], ["2s", "게임 2 (확실)"]])}
    <div class="q">조절되었다고 고른 게임은 나에게 어느 쪽이었다고 느끼나요?</div>
    ${choice("rigDir", [["help", "나에게 유리하게 도움"], ["hinder", "나에게 불리하게 방해"], ["unsure", "잘 모르겠음"]])}
    <div class="q">그렇게 느낀 가장 큰 이유는 무엇인가요?</div>
    ${choice("rigWhy", [["timely", "필요한 블록이 제때 잘 나옴"], ["missing", "특정 블록이 유독 안 나옴"], ["pattern", "블록 순서가 인위적임"], ["hunch", "특별한 근거 없이 느낌·추측"], ["other", "기타 (아래에 적기)"]])}
    <input type="text" id="whyOther" maxlength="200" placeholder="기타 이유 (선택)">
    <div class="q">두 게임에서 다르게 느낀 점이 있으면 적어 주세요 (선택)</div><textarea id="free" maxlength="1000" placeholder="이름, 연락처 같은 개인정보는 적지 말아 주세요"></textarea>
    <div class="row"><button class="btn" id="go" disabled>다음</button></div></div>`);
  const go = document.getElementById("go");
  bindAnswers(S.compare, ["rig", "rigDir", "rigWhy"], go); await waitClick(go);
  S.compare.whyOther = document.getElementById("whyOther").value.trim();
  S.compare.free = document.getElementById("free").value.trim();
}

async function demo() {
  mark("demo");
  show(`<div class="card"><h1>마지막 질문</h1>
    <div class="q">연령대</div>${choice("age", [["19-24", "19–24세"], ["25-29", "25–29세"], ["30-39", "30대"], ["40-49", "40대"], ["50+", "50세 이상"]])}
    <div class="q">이런 블록 퍼즐 게임을 해 본 경험</div>${choice("exp", [["0", "거의 없음"], ["1", "예전에 해 봄"], ["2", "가끔 함"], ["3", "자주 함"]])}
    <div class="row"><button class="btn" id="go" disabled>다음</button></div></div>`);
  const go = document.getElementById("go");
  bindAnswers(S.demo, ["age", "exp"], go); await waitClick(go);
}

async function bonusOffer() {
  mark("bonus");
  show(`<div class="card"><h1>한 판 더? (선택)</h1>
    <p>원하시면 <b>60초</b> 한 판을 더 할 수 있습니다. 하지 않으셔도 전혀 상관없고, 도중에 <b>그만하기</b> 버튼으로 언제든 끝낼 수 있습니다.</p>
    <p><b>아직 창을 닫지 말아 주세요.</b> 여기서 마치기를 누르거나 추가 게임이 끝나면 응답이 제출되고 참여 코드가 나옵니다.</p>
    <div class="row"><button class="btn ghost" id="yes">한 판 더 하기</button><button class="btn ghost" id="no">여기서 마치기</button></div></div>`);
  const t0 = now();
  const yes = document.getElementById("yes"), no = document.getElementById("no");
  if (BOT) setTimeout(() => (Math.random() < 0.5 ? yes : no).click(), 100);
  const ok = await new Promise(r => { yes.onclick = () => r(true); no.onclick = () => r(false); });
  S.bonus.accepted = ok; S.bonus.decideMs = now() - t0;
  return ok;
}

// ---------------- upload ----------------
async function upload() {
  const clearPending = () => { try { localStorage.removeItem("stacklab_pending_" + S.pid); } catch (e) { /* storage disabled */ } };
  const body = JSON.stringify(S);
  try { localStorage.setItem("stacklab_pending_" + S.pid, body); } catch (e) { /* storage full or disabled */ }
  if (!ENDPOINT) return { ok: false, why: "no-endpoint" };
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body });
      const j = await r.json().catch(() => ({}));
      if (r.ok && j.ok) { clearPending(); return { ok: true }; }
    } catch (e) {
      try { await fetch(ENDPOINT, { method: "POST", mode: "no-cors", headers: { "Content-Type": "text/plain;charset=utf-8" }, body });
        clearPending(); return { ok: true, opaque: true }; } catch (e2) { /* retry */ }
    }
    await sleep(1500);
  }
  return { ok: false, why: "network" };
}
async function retryPending() {                              // resend data left by an earlier failed upload on this browser
  if (!ENDPOINT) return;
  for (const k of Object.keys(localStorage).filter(k => k.startsWith("stacklab_pending_"))) {
    try { const r = await fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: localStorage.getItem(k) });
      const j = await r.json().catch(() => ({})); if (r.ok && j.ok) localStorage.removeItem(k); } catch (e) { /* keep */ }
  }
}

async function finish() {
  mark("submit");
  S.finished = new Date().toISOString();
  show(`<div class="card"><h1>제출 중…</h1><p class="muted">잠시만 기다려 주세요.</p></div>`);
  const hold = e => { e.preventDefault(); e.returnValue = ""; };   // "leave page?" while the answers are being sent
  if (!BOT) window.addEventListener("beforeunload", hold);
  const res = await upload(); S.upload = res;
  window.removeEventListener("beforeunload", hold);
  const dirIdx = ORDER.indexOf(directed);
  const dl = `<button class="btn ghost" id="dl">응답 파일 저장</button>`;
  show(`<div class="card"><h1>참여해 주셔서 감사합니다!</h1>
    ${res.ok ? "<p>응답이 안전하게 제출되었습니다. 아래 설명을 읽으신 뒤 창을 닫으셔도 됩니다.</p>" : `<p style="color:var(--warn)">응답을 서버로 보내지 못했습니다${res.why === "no-endpoint" ? " (시험 모드)" : ""}. 아래 버튼으로 파일을 저장해 실험 진행자에게 전달해 주세요.</p>`}
    <p>참여 코드: <span class="code">${S.code}</span></p>
    <p class="muted">자료 삭제를 원하시면 이 코드를 연구자에게 알려 주세요.</p>
    <h2>연구에 대한 설명</h2>
    <p>이 연구는 게임이 플레이어의 상황을 보고 <b>다음 블록을 고르는 확률을 살짝 조절</b>하는 'AI 감독'을 다룹니다. 두 게임 중 하나는 공정한 무작위로, 다른 하나는 AI 감독이 조절한 블록으로 진행되었습니다.
    <b>${gameName(dirIdx)}</b>${dirIdx === 0 ? "이" : "가"} 조절된 게임이었습니다. 조절의 정도는 참여자마다 다르게 무작위로 정해졌으며, 사람들이 이런 조절을 얼마나 알아차리는지, 그리고 재미와 긴장에 어떤 영향을 주는지 알아보려는 것입니다.</p>
    <p>아직 참여하지 않은 분들의 응답에 영향을 주지 않도록, 연구 내용을 다른 분께 미리 알리지 말아 주세요.</p>
    <div class="row">${res.ok && !S.test ? "" : dl}</div>
    ${DEBUG || BOT ? `<pre id="out" style="white-space:pre-wrap;font-size:11px;max-height:300px;overflow:auto">${JSON.stringify({ summary: summary() }, null, 1)}</pre>` : ""}</div>`);
  const b = document.getElementById("dl");
  if (b) b.addEventListener("click", () => {
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(S)], { type: "application/json" }));
    a.download = `stacklab_${S.code}.json`; a.click();
  });
  window.__STACKLAB = S;
}
const summary = () => ({ pid: S.pid, directed, order: ORDER, goal: S.goal, games: S.games.map(g => ({ label: g.label, cond: g.cond, ...g.result, probes: g.probes.length, decisions: g.decisions.length })),
  post: S.post.map(p => [p.enj1, p.enj2, p.ten1, p.ten2, p.nat, p.comp]), compare: [S.compare.fun, S.compare.rig, S.compare.rigDir, S.compare.rigWhy], assign: S.assign, demo: S.demo, bonus: S.bonus, bytes: JSON.stringify(S).length });

// ---------------- main ----------------
function deviceBlocked() {
  if (BOT || DEBUG || URLQ.has("anydevice")) return false;
  const touchOnly = matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches;
  return touchOnly || innerWidth < 760;
}
async function main() {
  retryPending();
  if (deviceBlocked()) {
    show(`<div class="card"><h1>PC에서 참여해 주세요</h1>
      <p>이 실험은 <b>키보드로 조작하는 게임</b>이라 휴대폰·태블릿에서는 참여할 수 없습니다.</p>
      <p>키보드가 있는 PC(노트북·데스크톱)의 크롬, 엣지, 사파리 등에서 같은 주소로 접속해 주세요.</p>
      <p class="muted">${location.origin + location.pathname}</p>
      <p class="muted">PC인데 이 화면이 보이면 브라우저 창을 더 넓게 한 뒤 새로고침해 주세요.</p></div>`);
    return;
  }
  await repeatGate();
  await consent();
  await howto();
  if (!BOT) { mark("tutorial"); await playGame({ label: "조작 익히기", cond: "fair", dur: 1e6, goal: 99, r0: 0.08, nProbes: 0, practice: true, tutorial: true }); }
  await practiceIntro();
  const assigned = assign();                                 // in the background while the participant practises
  mark("practice");
  const pr = await playGame({ label: "연습", cond: "fair", dur: DUR("PRACTICE"), goal: 99, r0: 0.08, nProbes: 0, practice: true });
  S.games.push(pr.record());
  const Lp = pr.result.lines;
  await assigned;
  const goal = C.goalOf(Lp); S.goal = goal; S.practiceLines = Lp;
  const r0 = (Lp + 0.5) / DUR("PRACTICE");
  for (let i = 0; i < 2; i++) {
    await goalIntro(goal, i);
    mark("game" + i);
    const g = await playGame({ label: gameName(i), cond: ORDER[i], dur: DUR("GAME"), goal, r0, nProbes: 1 });
    S.games.push(g.record()); if (i === 1) markDone();
    await postGame(i);
  }
  await compare();
  await demo();
  if (await bonusOffer()) {
    const cond = Math.random() < 0.5 ? "fair" : directed; S.bonus.cond = cond; mark("bonusgame");
    const g = await playGame({ label: "추가 게임", cond, dur: DUR("BONUS"), goal, r0, nProbes: 0, quit: true });
    S.games.push(g.record());
  }
  await finish();
}
main().catch(e => { if (e.message !== "not adult") { console.error(e); app.insertAdjacentHTML("beforeend", `<p style="color:#b4361f">오류: ${e.message}</p>`); } });
})();
