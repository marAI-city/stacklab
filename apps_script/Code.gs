/**
 * Stack Lab data receiver (standalone Google Apps Script web app; runs as the researcher, so the folder need not be shared).
 * - the full JSON (all telemetry) as one file per participant in the Drive folder FOLDER_ID
 * - one summary row per participant in the spreadsheet "StackLab_sessions" (created inside that folder on first use)
 * Setup: script.google.com > New project > paste this file > set FOLDER_ID > run setup() once (authorise) >
 *        Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone) > send the /exec URL to the site config.
 */
const FOLDER_ID = "PUT_DRIVE_FOLDER_ID_HERE";
const SHEET_FILE = "StackLab_sessions";
const SHEET = "sessions_v2";   // v0.2+ (v0.1 rows stay in "sessions")
const MAX_BYTES = 5 * 1024 * 1024;

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const raw = e.postData && e.postData.contents;
    if (!raw || raw.length > MAX_BYTES) return out({ ok: false, error: "size" });
    const d = JSON.parse(raw);
    if (!d.pid || !/^[a-z0-9]{10}$/.test(d.pid)) return out({ ok: false, error: "pid" });
    const folder = DriveApp.getFolderById(FOLDER_ID);
    const name = `${d.test ? "TEST_" : ""}${d.pid}.json`;
    if (folder.getFilesByName(name).hasNext()) return out({ ok: true, duplicate: true });   // retries are idempotent
    folder.createFile(name, raw, MimeType.PLAIN_TEXT);
    const sh = sheet_(folder);
    const row = summarize(d);
    if (sh.getLastRow() === 0) sh.appendRow(Object.keys(row));
    sh.appendRow(Object.values(row));
    return out({ ok: true });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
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

/** GET ?counts=1&phase=pilot -> completed non-test sessions per (directed condition | order) cell, for balanced assignment */
function doGet(e) {
  const q = (e && e.parameter) || {};
  if (!q.counts) return out({ ok: true, service: "stacklab", v: 2 });
  try {
    const sh = sheet_(DriveApp.getFolderById(FOLDER_ID)), n = sh.getLastRow();
    const counts = {};
    if (n > 1) {
      const v = sh.getRange(1, 1, n, sh.getLastColumn()).getValues(), h = v[0];
      const iD = h.indexOf("directed"), iO = h.indexOf("order"), iT = h.indexOf("test"), iP = h.indexOf("phase");
      for (let r = 1; r < n; r++) {
        const row = v[r];
        if (row[iT] === true || String(row[iT]).toUpperCase() === "TRUE") continue;
        if (q.phase && iP >= 0 && row[iP] !== q.phase) continue;
        const key = `${row[iD]}|${String(row[iO]).startsWith("fair") ? "fair-first" : "directed-first"}`;
        counts[key] = (counts[key] || 0) + 1;
      }
    }
    return out({ ok: true, counts });
  } catch (err) { return out({ ok: false, error: String(err) }); }
}

function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function summarize(d) {
  const g = d.games || [], main = g.filter(x => x.label === "게임 1" || x.label === "게임 2");
  const post = d.post || [], c = d.compare || {}, dm = d.demo || {};
  const r = {
    received: new Date().toISOString(), pid: d.pid, code: d.code, version: d.v, test: !!d.test,
    started: d.started, finished: d.finished, directed: d.directed, order: (d.order || []).join(">"),
    goal: d.goal, practiceLines: d.practiceLines,
  };
  const blurSec = x => { let t = 0, t0 = null; for (const ev of (x.events || [])) { if (ev[1] === "pause" && ev[2] === "blur") t0 = ev[0]; else if (ev[1] === "resume" && t0 !== null) { t += ev[0] - t0; t0 = null; } } return Math.round(t) / 1000; };
  main.forEach((x, i) => {
    const p = `g${i + 1}_`, res = x.result || {}, q = post[i] || {}, pr = (x.probes || [])[0] || {};
    Object.assign(r, {
      [p + "cond"]: x.cond, [p + "B"]: x.B, [p + "lines"]: res.lines, [p + "success"]: res.success, [p + "topout"]: res.topout,
      [p + "sec"]: res.sec, [p + "pieces"]: res.pieces, [p + "kl"]: res.klTotal,
      [p + "enj1"]: q.enj1, [p + "enj2"]: q.enj2, [p + "ten1"]: q.ten1, [p + "ten2"]: q.ten2, [p + "nat"]: q.nat, [p + "comp"]: q.comp,
      [p + "probe_t"]: pr.sec, [p + "probe_tension"]: pr.tension, [p + "probe_p"]: pr.p, [p + "blur_s"]: blurSec(x),
    });
  });
  Object.assign(r, {
    c_fun: c.fun, c_rig: c.rig, c_rigDir: c.rigDir, c_rigWhy: c.rigWhy, c_whyOther: c.whyOther, c_free: c.free,
    age: dm.age, exp: dm.exp, phase: d.phase, assign: d.assign && d.assign.how,
    bonus: d.bonus && d.bonus.accepted, bonus_cond: d.bonus && d.bonus.cond,
    bonus_sec: (g.find(x => x.label === "추가 게임") || { result: {} }).result.sec,
    coarse: d.env && d.env.coarse, vw: d.env && d.env.vw, vh: d.env && d.env.vh,
  });
  return r;
}
