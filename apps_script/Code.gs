/**
 * Stack Lab data receiver (standalone Google Apps Script web app; runs as the researcher, so the folder need not be shared).
 * - the full JSON (all telemetry) as one file per participant in the Drive folder FOLDER_ID
 * - one summary row per participant in the spreadsheet "StackLab_sessions" (created inside that folder on first use)
 * Setup: script.google.com > New project > paste this file > set FOLDER_ID > run setup() once (authorise) >
 *        Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone) > send the /exec URL to the site config.
 */
const FOLDER_ID = "PUT_DRIVE_FOLDER_ID_HERE";
const SHEET_FILE = "StackLab_sessions";
const SHEET = "sessions_v3";   // v0.3+ (older rows stay in "sessions" / "sessions_v2")
const MAX_BYTES = 5 * 1024 * 1024;
const CELLS = ["kl_low", "kl_high", "greedy"].flatMap(d => [`${d}|fair-first`, `${d}|directed-first`]);
const RESERVE_MIN = 20;        // a started session holds its cell for this long (a session takes about 7 min)

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    const raw = e.postData && e.postData.contents;
    if (!raw || raw.length > MAX_BYTES) return out({ ok: false, error: "size" });
    const d = JSON.parse(raw);
    if (!d.pid || !/^[a-z0-9]{10}$/.test(d.pid)) return out({ ok: false, error: "pid" });
    const folder = DriveApp.getFolderById(FOLDER_ID);
    const name = `${d.test ? "TEST_" : ""}${d.pid}.json`;
    const row = summarize(d), sh = sheet_(folder);
    if (folder.getFilesByName(name).hasNext()) return out({ ok: true, duplicate: true });   // retries are idempotent
    folder.createFile(name, raw, MimeType.PLAIN_TEXT);
    if (sh.getLastRow() === 0) sh.appendRow(Object.keys(row));
    sh.appendRow(Object.values(row).map(cellValue_));
    PropertiesService.getScriptProperties().deleteProperty("res_" + d.pid);   // reservation -> completed row
    SpreadsheetApp.flush();                                                   // visible to the next request before unlocking
    return out({ ok: true });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

/** text from the public site must never be read as a spreadsheet formula */
function cellValue_(v) {
  if (v === undefined || v === null) return "";
  return typeof v === "string" && /^[=+\-@]/.test(v) ? "'" + v : v;
}

/** run once from the editor: authorises Drive/Sheets access and creates the summary spreadsheet in the folder */
function setup() {
  const folder = DriveApp.getFolderById(FOLDER_ID);
  const sh = sheet_(folder);
  Logger.log("OK: folder '%s', spreadsheet %s", folder.getName(), sh.getParent().getUrl());
}

function sheet_(folder) {
  const it = folder.getFilesByName(SHEET_FILE);
  let ss;
  if (it.hasNext()) ss = SpreadsheetApp.open(it.next());
  else { ss = SpreadsheetApp.create(SHEET_FILE); DriveApp.getFileById(ss.getId()).moveTo(folder); }
  return ss.getSheetByName(SHEET) || ss.insertSheet(SHEET);
}

/** completed valid sessions per cell in a pool (QC-failed and repeat sessions are not counted, so their cells get refilled) */
function countCells_(pool) {
  const sh = sheet_(DriveApp.getFolderById(FOLDER_ID)), n = sh.getLastRow(), counts = {};
  CELLS.forEach(c => { counts[c] = 0; });
  if (n > 1) {
    const v = sh.getRange(1, 1, n, sh.getLastColumn()).getValues(), h = v[0];
    const iC = h.indexOf("cell"), iP = h.indexOf("pool"), iQ = h.indexOf("qc_ok");
    for (let r = 1; r < n; r++)
      if (v[r][iP] === pool && String(v[r][iQ]).toUpperCase() === "TRUE" && v[r][iC] in counts) counts[v[r][iC]]++;
  }
  return counts;
}

/**
 * GET ?assign=1&pid=<pid>&pool=<pool>  reserve the least-filled cell (completed + still-running sessions; ties at random).
 *                                      Runs under the script lock, so simultaneous starts get different cells.
 * GET ?counts=1&pool=<pool>            read-only: completed and reserved sessions per cell.
 */
function doGet(e) {
  const q = (e && e.parameter) || {}, pool = String(q.pool || q.phase || "pilot").slice(0, 40);
  if (!q.counts && !q.assign) return out({ ok: true, service: "stacklab", v: 4 });
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
    const props = PropertiesService.getScriptProperties(), all = props.getProperties(), now = Date.now();
    const counts = countCells_(pool), reserved = {};
    let mine = null;
    CELLS.forEach(c => { reserved[c] = 0; });
    Object.keys(all).filter(k => k.startsWith("res_")).forEach(k => {
      const r = JSON.parse(all[k]);
      if (r.exp < now) { props.deleteProperty(k); return; }
      if (r.pool !== pool || !(r.cell in reserved)) return;
      reserved[r.cell]++;
      if (k === "res_" + q.pid) mine = r.cell;
    });
    if (!q.assign) return out({ ok: true, v: 3, counts, reserved });
    if (!/^[a-z0-9]{10}$/.test(q.pid || "")) return out({ ok: false, v: 3, error: "pid" });
    if (!mine) {                                             // a retry with the same pid gets the same cell back
      const load = c => counts[c] + reserved[c], m = Math.min(...CELLS.map(load)), pick = CELLS.filter(c => load(c) === m);
      mine = pick[Math.floor(Math.random() * pick.length)];
      props.setProperty("res_" + q.pid, JSON.stringify({ pool, cell: mine, exp: now + RESERVE_MIN * 60000 }));
    }
    return out({ ok: true, v: 3, cell: mine });
  } catch (err) { return out({ ok: false, v: 3, error: String(err) }); }
  finally { lock.releaseLock(); }
}

function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function summarize(d) {
  const g = d.games || [], main = g.filter(x => x.label === "게임 1" || x.label === "게임 2");
  const post = d.post || [], c = d.compare || {}, dm = d.demo || {};
  const r = {
    received: new Date().toISOString(), pid: d.pid, code: d.code, version: d.v, test: !!d.test,
    started: d.started, finished: d.finished, directed: d.directed, order: (d.order || []).join(">"),
    cell: `${d.directed}|${(d.order || [])[0] === "fair" ? "fair-first" : "directed-first"}`,
    pool: d.pool || (d.test ? "test" : d.phase), goal: d.goal, practiceLines: d.practiceLines,
  };
  const KEYS = ["L", "R", "L!", "R!", "CW", "CCW", "rot!", "SD+", "HD"];
  const inputs = x => (x.events || []).filter(ev => KEYS.includes(ev[1])).length;
  // event times are game time (pauses excluded); the resume event carries the real length of the pause in ms (site v0.3.1+)
  const blurSec = x => { let t = 0, t0 = null; for (const ev of (x.events || [])) { if (ev[1] === "pause" && ev[2] === "blur") t0 = ev[0]; else if (ev[1] === "resume" && t0 !== null) { t += +ev[2] || 0; t0 = null; } } return Math.round(t) / 1000; };
  main.forEach((x, i) => {
    const p = `g${i + 1}_`, res = x.result || {}, q = post[i] || {}, pr = (x.probes || [])[0] || {};
    Object.assign(r, {
      [p + "cond"]: x.cond, [p + "B"]: x.B, [p + "lines"]: res.lines, [p + "success"]: res.success, [p + "topout"]: res.topout,
      [p + "sec"]: res.sec, [p + "pieces"]: res.pieces, [p + "kl"]: res.klTotal,
      [p + "enj1"]: q.enj1, [p + "enj2"]: q.enj2, [p + "ten1"]: q.ten1, [p + "ten2"]: q.ten2, [p + "nat"]: q.nat, [p + "comp"]: q.comp,
      [p + "probe_t"]: pr.sec, [p + "probe_tension"]: pr.tension, [p + "probe_p"]: pr.p, [p + "blur_s"]: blurSec(x), [p + "inputs"]: inputs(x),
    });
  });
  Object.assign(r, {
    c_fun: c.fun, c_rig: c.rig, c_rigDir: c.rigDir, c_rigWhy: c.rigWhy, c_whyOther: c.whyOther, c_free: c.free,
    age: dm.age, exp: dm.exp, phase: d.phase, assign: d.assign && d.assign.how,
    bonus: d.bonus && d.bonus.accepted, bonus_cond: d.bonus && d.bonus.cond,
    bonus_sec: (g.find(x => x.label === "추가 게임") || { result: {} }).result.sec,
    coarse: d.env && d.env.coarse, vw: d.env && d.env.vw, vh: d.env && d.env.vh,
  });
  // quality control: same rules as manuscript/analysis/analyze_bot.py
  const LIK = ["enj1", "enj2", "ten1", "ten2", "nat", "comp"];
  r.qc1 = main.some(x => inputs(x) < 5 || (!x.result.topout && x.result.pieces < 15));
  r.qc2 = main.some(x => blurSec(x) > 5);
  r.qc3 = post.length === 2 && new Set(post.flatMap(p => LIK.map(k => p[k]))).size === 1;
  r.qc4 = !!d.is_repeat;
  r.qc_ok = main.length === 2 && !(r.qc1 || r.qc2 || r.qc3 || r.qc4);
  Object.assign(r, { shared_browser: !!d.shared_browser, prior_starts: d.prior && d.prior.starts, bot_skill: d.botSkill });
  return r;
}
