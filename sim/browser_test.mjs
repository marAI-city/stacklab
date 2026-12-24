// End-to-end browser test via the Chrome DevTools Protocol (no extra packages; Node >= 22 has WebSocket).
// usage: node sim/browser_test.mjs "<url>" <outdir> [maxSeconds] [shotEverySeconds] [width] [height] [mobile]
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";

const [url, outdir, maxS = "120", every = "6", width = "1280", height = "860", mobile = "0"] = process.argv.slice(2);
mkdirSync(outdir, { recursive: true });
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-first-run", ...(url.includes("endpoint=http://127.0.0.1") ? ["--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests"] : []), `--remote-debugging-port=${port}`,
  `--user-data-dir=${outdir}/profile`, `--window-size=${width},${height}`, "about:blank"], { stdio: "ignore" });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let ws, id = 0; const pending = new Map(); const logs = [];
async function connect() {
  for (let i = 0; i < 50; i++) {
    try { const t = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); const p = t.find(x => x.type === "page"); if (p) return p.webSocketDebuggerUrl; } catch (e) { }
    await sleep(200);
  }
  throw new Error("no chrome");
}
const send = (method, params = {}) => new Promise(res => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const evaluate = async expr => (await send("Runtime.evaluate", { expression: expr, returnByValue: true })).result?.result?.value;
try {
  ws = new WebSocket(await connect());
  await new Promise(r => ws.addEventListener("open", r));
  ws.addEventListener("message", e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === "Runtime.consoleAPICalled") logs.push(m.params.type + ": " + m.params.args.map(a => a.value ?? a.description).join(" "));
    if (m.method === "Runtime.exceptionThrown") logs.push("EXC: " + JSON.stringify(m.params.exceptionDetails).slice(0, 600)); });
  await send("Runtime.enable"); await send("Page.enable");
  if (mobile === "1") await send("Emulation.setDeviceMetricsOverride", { width: +width, height: +height, deviceScaleFactor: 2, mobile: true });
  if (mobile === "1") await send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await send("Page.navigate", { url });
  const t0 = Date.now(); let k = 0, done = false;
  while ((Date.now() - t0) / 1000 < +maxS) {
    await sleep(+every * 1000);
    const shot = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(`${outdir}/shot_${String(k++).padStart(2, "0")}.png`, Buffer.from(shot.result.data, "base64"));
    const h1 = await evaluate("(document.querySelector('h1')||{}).textContent || (document.querySelector('.panel .t')||{}).textContent");
    console.log(`${((Date.now() - t0) / 1000).toFixed(0)}s: ${h1}`);
    if (await evaluate("!!window.__STACKLAB")) { done = true; break; }
  }
  const data = await evaluate("window.__STACKLAB ? JSON.stringify(window.__STACKLAB) : null");
  if (data) writeFileSync(`${outdir}/data.json`, data);
  console.log("done:", done, "bytes:", data ? data.length : 0);
  console.log(logs.slice(0, 20).join("\n"));
} finally { try { await send("Browser.close"); await sleep(800); } catch (e) { } chrome.kill(); }
