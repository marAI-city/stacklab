/**
 * Stack Lab data receiver (Google Apps Script web app, bound to a Google Sheet).
 * - one summary row per participant in sheet "sessions"
 * - the full JSON (all telemetry) as one file per participant in the Drive folder FOLDER_ID
 * Deploy: Extensions > Apps Script in the Sheet, paste this file, set FOLDER_ID, Deploy > New deployment > Web app,
 *         Execute as: Me, Who has access: Anyone. Put the /exec URL into js/config.js (ENDPOINT).
 */
const FOLDER_ID = "PUT_DRIVE_FOLDER_ID_HERE";
const SHEET = "sessions";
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
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sh = ss.getSheetByName(SHEET) || ss.insertSheet(SHEET);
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

function doGet() { return out({ ok: true, service: "stacklab" }); }

function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

function summarize(d) {
  const g = d.games || [], main = g.filter(x => x.label === "게임 1" || x.label === "게임 2");
  const post = d.post || [], c = d.compare || {}, dm = d.demo || {};
  const r = {
    received: new Date().toISOString(), pid: d.pid, code: d.code, version: d.v, test: !!d.test,
    started: d.started, finished: d.finished, directed: d.directed, order: (d.order || []).join(">"),
    goal: d.goal, practiceLines: d.practiceLines,
  };
  main.forEach((x, i) => {
    const p = `g${i + 1}_`, res = x.result || {}, q = post[i] || {};
    Object.assign(r, {
      [p + "cond"]: x.cond, [p + "lines"]: res.lines, [p + "success"]: res.success, [p + "topout"]: res.topout,
      [p + "sec"]: res.sec, [p + "pieces"]: res.pieces, [p + "kl"]: res.klTotal,
      [p + "fun"]: q.fun, [p + "tense"]: q.tense, [p + "frus"]: q.frus, [p + "control"]: q.control,
      [p + "luck"]: q.luck, [p + "fair"]: q.fair, [p + "again"]: q.again,
      [p + "probe_tension"]: (x.probes || []).map(z => z.tension).join("|"), [p + "probe_luck"]: (x.probes || []).map(z => z.luck).join("|"),
    });
  });
  Object.assign(r, {
    c_fun: c.fun, c_tense: c.tense, c_again: c.again, c_rig: c.rig, c_rigConf: c.rigConf, c_rigDir: c.rigDir, c_free: c.free,
    age: dm.age, gender: dm.gender, exp: dm.exp, play: dm.play, device: dm.device,
    bonus: d.bonus && d.bonus.accepted, bonus_cond: d.bonus && d.bonus.cond,
    bonus_sec: (g.find(x => x.label === "추가 게임") || { result: {} }).result.sec,
    coarse: d.env && d.env.coarse, vw: d.env && d.env.vw, vh: d.env && d.env.vh,
  });
  return r;
}
