// Runs the real apps_script/Code.gs locally behind HTTP with mocked Google services, to test balanced assignment without
// touching the study's Drive folder. Like Apps Script, every request runs in its own thread, service calls are slow, and
// sheet writes become visible only at flush() or when the script ends, so missing locks would show up as wrong counts.
//   node sim/receiver_emulator.mjs serve <port> <outdir>      emulator for browser tests (?endpoint=http://127.0.0.1:<port>)
//   node sim/receiver_emulator.mjs stress                     simultaneous starts, drop-outs, retries, QC refills; with and without the lock
import { Worker, isMainThread, workerData, parentPort } from "node:worker_threads";
import { createServer } from "node:http";
import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, unlinkSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import vm from "node:vm";

const SELF = fileURLToPath(import.meta.url), CODE = new URL("../apps_script/Code.gs", import.meta.url);

if (!isMainThread) {
  const { dir, sab, useLock, method, param, body, slow } = workerData, L = new Int32Array(sab), nap = new Int32Array(new SharedArrayBuffer(4));
  const lag = () => Atomics.wait(nap, 0, 0, Math.random() * slow);
  const SH = `${dir}/sheet.json`, PR = `${dir}/props`; mkdirSync(PR, { recursive: true });
  const rows = () => { lag(); return existsSync(SH) ? JSON.parse(readFileSync(SH, "utf8")) : []; };
  let pending = [], locked = false;
  const flush = () => { if (pending.length) { const r = rows(); writeFileSync(SH, JSON.stringify(r.concat(pending))); pending = []; } };
  const cell = v => v instanceof Date ? v.toISOString() : v;
  const sheet = { getLastRow: () => rows().length + pending.length, getLastColumn: () => rows()[0].length,
    getRange: () => ({ getValues: () => rows().map(r => r.slice()) }), appendRow: r => { pending.push(r.map(cell)); } };
  const file = { getId: () => "x", moveTo() { } }, it = ok => ({ hasNext: () => ok, next: () => file });
  const folder = { getName: () => "emu", getFilesByName: n => { lag(); return it(n === "StackLab_sessions" || existsSync(`${dir}/${n}`)); },
    createFile: (n, raw) => { lag(); writeFileSync(`${dir}/${n}`, raw); } };
  const ctx = {
    LockService: { getScriptLock: () => ({
      waitLock(ms) { if (!useLock) return; const t0 = Date.now();
        while (Atomics.compareExchange(L, 0, 0, 1) !== 0) { if (Date.now() - t0 > ms) throw new Error("lock timeout"); Atomics.wait(L, 0, 1, 50); } locked = true; },
      releaseLock() { if (locked) { locked = false; Atomics.store(L, 0, 0); Atomics.notify(L, 0, 1); } } }) },
    DriveApp: { getFolderById: () => folder, getFileById: () => file },
    SpreadsheetApp: { open: () => ({ getSheetByName: () => sheet }), flush },
    PropertiesService: { getScriptProperties: () => ({
      getProperties: () => { lag(); const o = {}; for (const f of readdirSync(PR)) try { o[f] = readFileSync(`${PR}/${f}`, "utf8"); } catch (e) { } return o; },
      setProperty: (k, v) => { lag(); writeFileSync(`${PR}/${k}`, v); }, deleteProperty: k => { try { unlinkSync(`${PR}/${k}`); } catch (e) { } } }) },
    ContentService: { MimeType: { JSON: 1 }, createTextOutput: s => ({ setMimeType: () => s }) },
    MimeType: { PLAIN_TEXT: 1 }, Logger: console, console,
  };
  vm.createContext(ctx); vm.runInContext(readFileSync(CODE, "utf8"), ctx);
  const res = method === "POST" ? ctx.doPost({ postData: { contents: body } }) : ctx.doGet({ parameter: param });
  flush();                                                   // end of script
  parentPort.postMessage(res);
} else {
  const mk = (dir, useLock = true, slow = 15) => {
    const sab = new SharedArrayBuffer(4);
    return (method, param, body) => new Promise((ok, no) => {
      const w = new Worker(SELF, { workerData: { dir, sab, useLock, method, param, body, slow } }); w.once("message", ok); w.once("error", no); });
  };
  const [mode, port, outdir] = process.argv.slice(2);
  if (mode === "serve") {
    mkdirSync(outdir, { recursive: true }); const call = mk(outdir);
    createServer((q, r) => {
      let b = ""; q.setEncoding("utf8"); q.on("data", d => { b += d; }); q.on("end", async () => {
        const h = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Private-Network": "true", "Content-Type": "application/json" };
        if (q.method === "OPTIONS") { r.writeHead(204, h); r.end(); return; }
        const s = await call(q.method, Object.fromEntries(new URL(q.url, "http://x").searchParams), b); r.writeHead(200, h); r.end(s); });
    }).listen(+port, "127.0.0.1", () => console.log("emulator on", port));
  } else {
    const AL = "abcdefghjkmnpqrstuvwxyz23456789", rid = () => Array.from({ length: 10 }, () => AL[Math.floor(Math.random() * 31)]).join("");
    const sess = (pid, cell, bad) => { const [d, o] = cell.split("|"), order = o === "fair-first" ? ["fair", d] : [d, "fair"];
      return JSON.stringify({ pid, v: "0.3.1", phase: "x", pool: "stress", directed: d, order, is_repeat: bad === "repeat",
        games: order.map((c, i) => ({ label: `게임 ${i + 1}`, cond: c, events: Array.from({ length: bad === "idle" ? 0 : 20 }, (_, k) => [k, "L"]), result: { pieces: 40, topout: false } })),
        post: [0, 1].map(i => ({ game: i, enj1: 3, enj2: 4 + i, ten1: 2, ten2: 5, nat: 4, comp: 4 })) }); };
    const J = async p => JSON.parse(await p), span = o => { const v = Object.values(o); return Math.max(...v) - Math.min(...v); };
    for (const useLock of [true, false]) {
      const dir = mkdtempSync(`${tmpdir()}/emu-`), call = mk(dir, useLock), pool = "stress";
      console.log(`\n== script lock ${useLock ? "ON (deployed code)" : "OFF (negative control)"}`);
      const start = async n => { const p = Array.from({ length: n }, rid), r = await Promise.all(p.map(pid => J(call("GET", { assign: 1, pid, pool })))); return p.map((pid, i) => ({ pid, cell: r[i].cell })); };
      const status = () => J(call("GET", { counts: 1, pool }));
      const a = await start(36); let s = await status();
      console.log("36 simultaneous starts, reserved:", JSON.stringify(s.reserved), "max-min", span(s.reserved));
      const again = await J(call("GET", { assign: 1, pid: a[0].pid, pool })); console.log("retry returns the same cell:", again.cell === a[0].cell);
      await Promise.all(a.map((x, i) => call("POST", {}, sess(x.pid, x.cell, i === 0 ? "idle" : i === 1 ? "repeat" : null))));
      const dup = await J(call("POST", {}, sess(a[2].pid, a[2].cell))); s = await status();
      console.log("36 simultaneous submissions (1 idle, 1 repeat), valid completed:", JSON.stringify(s.counts), "sum", Object.values(s.counts).reduce((x, y) => x + y), "duplicate upload ignored:", !!dup.duplicate);
      const b = await start(14); await Promise.all(b.map(x => call("POST", {}, sess(x.pid, x.cell)))); s = await status();
      console.log("14 more, valid completed:", JSON.stringify(s.counts), "max-min", span(s.counts));
    }
  }
}
