// The participant's path with real key events and clicks (no ?bot): Korean input mode, held down-arrow, leaving the window
// during play and during a countdown, unanswered pages, submission. Needs the local receiver:
//   node sim/receiver_emulator.mjs serve 8791 <dir>      then      node sim/human_path_test.mjs <site url> <outdir> [port]
import { spawn } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
const [site, out, rp = "8791"] = process.argv.slice(2); mkdirSync(out, { recursive: true });
const port = 9300 + Math.floor(Math.random() * 500), sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn("C:/Program Files/Google/Chrome/Application/chrome.exe", ["--headless=new", "--disable-gpu", "--no-first-run",
  "--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests", `--remote-debugging-port=${port}`, `--user-data-dir=${out}/profile`, "--window-size=1366,768", "about:blank"], { stdio: "ignore" });
let ws, id = 0, fails = 0; const pend = new Map(), exc = [];
const send = (method, params = {}) => new Promise(r => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async x => { const r = (await send("Runtime.evaluate", { expression: x, returnByValue: true, awaitPromise: true })).result; if (r.exceptionDetails) throw new Error(x + " -> " + JSON.stringify(r.exceptionDetails.exception?.description)); return r.result.value; };
const until = async (x, s = 60) => { for (let i = 0; i < s * 20; i++) { if (await ev(x)) return true; await sleep(50); } throw new Error("timeout: " + x); };
const ok = (name, c, info = "") => { if (!c) fails++; console.log(`${c ? "ok   " : "FAIL "} ${name} ${info}`); };
const shot = async n => writeFileSync(`${out}/${n}.png`, Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
const key = async (code, k, vk, hold = 30) => { const p = { code, key: k, windowsVirtualKeyCode: vk }; await send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...p }); await sleep(hold); await send("Input.dispatchKeyEvent", { type: "keyUp", ...p }); };
const K = { left: () => key("ArrowLeft", "ArrowLeft", 37), right: () => key("ArrowRight", "ArrowRight", 39), z: () => key("KeyZ", "ㅋ", 229), x: () => key("KeyX", "ㅌ", 229), space: () => key("Space", " ", 32), down: ms => key("ArrowDown", "ArrowDown", 40, ms) };
const h1 = "(document.querySelector('h1')||{}).textContent||''", ovq = "(document.querySelector('.overlay .q')||{}).textContent||''";
const click = s => ev(`document.querySelector(${JSON.stringify(s)}).click()`);
const focus = on => ev(`document.hasFocus = () => ${on}`);      // headless Chrome cannot really lose the focus
async function answer(ids) { for (const [i, v] of ids) { ok(`next locked before ${i}`, await ev("document.getElementById('go').disabled")); await click(`[data-id="${i}"] button[data-v="${v}"]`); } ok("next open", !(await ev("document.getElementById('go').disabled"))); }
async function play(extra) {                                 // until the end-of-game overlay; answers the probe with a key
  let probed = false, did = false;
  for (let i = 0; i < 3000; i++) {
    const q = await ev(ovq);
    if (/긴장/.test(q)) { if (!probed) await shot("probe"); probed = true; await key("Digit4", "4", 52); if (extra === "away-in-countdown") { await focus(false); await until(`/일시 정지/.test(${ovq})`, 8); ok("paused when away during the countdown", true); await sleep(1500); await focus(true); await K.space(); } }
    else if (/시간 종료/.test(q)) return probed;
    else if (!q) {
      if (extra === "blur" && !did && i > 6) { did = true; await ev("window.dispatchEvent(new Event('blur'))"); await sleep(6500); await shot("paused"); await K.space(); }
      await [K.left, K.right, K.z, K.x][i % 4](); if (i % 5 === 4) await K.down(400);
    }
    await sleep(40);
  }
}
try {
  let u; for (let i = 0; i < 50 && !u; i++) { try { u = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === "page")?.webSocketDebuggerUrl; } catch (e) { } await sleep(200); }
  ws = new WebSocket(u); await new Promise(r => ws.addEventListener("open", r));
  ws.addEventListener("message", e => { const m = JSON.parse(e.data); if (pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } if (m.method === "Runtime.exceptionThrown") exc.push(JSON.stringify(m.params.exceptionDetails).slice(0, 400)); if (m.method === "Page.javascriptDialogOpening") send("Page.handleJavaScriptDialog", { accept: true }); });
  await send("Runtime.enable"); await send("Page.enable"); await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await send("Page.navigate", { url: `${site}?fast&repeatcheck&run=human&endpoint=http://127.0.0.1:${rp}` });
  await until("!!document.getElementById('agree')"); await shot("consent");
  const txt = await ev("document.body.innerText"); ok("no [placeholder] on the consent page", !/\[[^\]]*IRB[^\]]*\]/.test(txt));
  await click('[data-id="adult"] button[data-v="yes"]'); ok("start locked without consent", await ev("document.getElementById('go').disabled")); await click("#agree"); await click("#go");
  await until(`/조작 방법/.test(${h1})`); await click("#go"); await sleep(2300); await shot("tutorial");
  for (const [n, f] of [[1, async () => { await K.left(); await K.right(); }], [2, K.z], [3, () => K.down(200)], [4, K.space]]) {
    for (let i = 0; i < 12 && new RegExp(`^${n} /`).test(await ev("(document.getElementById('tut')||{}).textContent||''")); i++) { await f(); await sleep(120); } }
  ok("tutorial reaches the line task", /^5/.test(await ev("document.getElementById('tut').textContent"))); await shot("tutorial5"); await K.space(); await sleep(400);
  ok("a missed gap repeats the line task", /^5/.test(await ev("(document.getElementById('tut')||{}).textContent||''"))); for (let i = 0; i < 3; i++) { await K.left(); await sleep(60); } await K.space();
  await until(`/연습 45초/.test(${h1})`, 8); ok("line task completed", true); await click("#go"); await sleep(2300); await play();
  await until(`/게임 1 \\/ 2/.test(${h1})`); await shot("intro"); await click("#go"); await sleep(2300); await shot("game"); const p1 = await play("blur");
  const LIK = [["enj1", 5], ["enj2", 4], ["ten1", 6], ["ten2", 3], ["nat", 5], ["comp", 2]];
  await until(`/게임 1에 대한/.test(${h1})`); await shot("post"); await answer(LIK); await click("#go");
  await until(`/게임 2 \\/ 2/.test(${h1})`); await click("#go"); await sleep(2300); const p2 = await play("away-in-countdown");
  await until(`/게임 2에 대한/.test(${h1})`); await answer(LIK.map(([a, b]) => [a, 8 - b])); await click("#go");
  await until("!!document.querySelector('[data-id=fun]')"); ok("preference asked alone", !(await ev("!!document.querySelector('[data-id=rig]')"))); await shot("compare1"); await answer([["fun", 2]]); await click("#go");
  await until("!!document.querySelector('[data-id=rig]')"); await shot("compare2"); await answer([["rig", "2g"], ["rigDir", "help"], ["rigWhy", "timely"]]); await ev("document.getElementById('free').value='=1+1 시험'"); await click("#go");
  await until("!!document.querySelector('[data-id=age]')"); await answer([["age", "25-29"], ["exp", 1]]); await click("#go");
  await until("!!document.getElementById('no')"); await shot("bonus"); await click("#no"); await until("!!window.__STACKLAB", 60); await sleep(200); await shot("debrief");
  const S = JSON.parse(await ev("JSON.stringify(window.__STACKLAB)")); writeFileSync(`${out}/data.json`, JSON.stringify(S));
  const evs = S.games.flatMap(g => g.events), n = a => evs.filter(e => e[1] === a).length, blur = S.games[1].events, bi = blur.findIndex(e => e[2] === "blur");
  ok("Z / X rotate in Korean input mode", n("CCW") > 3 && n("CW") > 3, `CCW ${n("CCW")}, CW ${n("CW")}`);
  ok("time away recorded", bi >= 0 && blur[bi + 1][2] >= 6000, JSON.stringify(blur.slice(bi, bi + 3)));
  ok("the key that ends a pause does not drop the block", !(blur[bi + 2]?.[1] === "HD" && blur[bi + 2][0] - blur[bi + 1][0] < 15));
  ok("probes answered", p1 && p2 && S.games.slice(1, 3).every(g => g.probes[0].tension === 4)); ok("assigned by reservation", S.assign.how === "reserved"); ok("uploaded", S.upload.ok);
  ok("no language / time zone collected", !("tz" in S.env) && !("lang" in S.env)); ok("version", true, S.v); ok("tutorial log", S.tutorial?.length === 5 && S.tutorial.every(x => x[2] === "done"), JSON.stringify(S.tutorial));
  await send("Page.navigate", { url: `${site}?fast&repeatcheck` }); await until(`/이미 참여/.test(${h1})`); ok("second visit is stopped", true);
  ok("no script errors", exc.length === 0, exc.join("\n"));
} catch (e) { fails++; console.log("FAIL ", e.message, exc.join("\n")); try { await shot("error"); } catch (e2) { } }
finally { console.log(fails ? `${fails} FAILED` : "ALL OK"); try { await send("Browser.close"); await sleep(500); } catch (e) { } chrome.kill(); process.exit(fails ? 1 : 0); }
