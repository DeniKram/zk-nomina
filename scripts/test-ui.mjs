// Browser-level regression tests for the pre-proof privacy check (PR #9 review):
// the gate never deadlocks, never fails open, and there is ONE recommendation.
// Needs a Chrome/Chromium binary (CHROME_PATH, or a common install path);
// skips with a message if none is found. Run: npm run test:ui
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";

const chrome = [process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => p && existsSync(p));
if (!chrome) { console.log("ui tests SKIPPED: no Chrome found (set CHROME_PATH)"); process.exit(0); }
const { default: puppeteer } = await import("puppeteer-core");

const root = path.resolve(import.meta.dirname, "..");
execFileSync("npx", ["vite", "build", "--config", "scripts/ui/vite.harness.config.mjs", "--logLevel", "error"], { cwd: root, stdio: "inherit" });
const dist = path.join(root, ".ui-harness");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json" };
const server = http.createServer((q, s) => {
  let f = path.join(dist, decodeURIComponent(new URL(q.url, "http://x").pathname));
  // the harness page lives in /test/, the site's config files at the root
  if (!existsSync(f) && f.startsWith(path.join(dist, "test") + path.sep)) f = path.join(dist, path.basename(f));
  if (!f.startsWith(dist) || !existsSync(f)) { s.writeHead(404).end(); return; }
  s.writeHead(200, { "content-type": types[path.extname(f)] ?? "application/octet-stream" }).end(readFileSync(f));
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}/test/ui-harness.html`;

let checks = 0;
const ok = (c, m) => { if (!c) throw new Error(`FAIL: ${m}`); checks++; };
const browser = await puppeteer.launch({ executablePath: chrome, args: ["--no-sandbox"] });
try {
  for (const width of [1100, 390]) {
    const open = async (c) => {
      const p = await browser.newPage();
      await p.setViewport({ width, height: 1000 });
      const errs = [];
      p.on("pageerror", (e) => errs.push(e.message));
      p.on("request", (r) => { if (!r.url().startsWith("http://127.0.0.1")) errs.push(`external request ${r.url()}`); });
      await p.goto(`${base}?case=${c}`, { waitUntil: "networkidle0" });
      await p.waitForFunction("window.harness", { timeout: 20000 });
      const text = await p.evaluate(() => document.body.innerText);
      const disabled = () => p.$eval("#prove", (b) => b.disabled);
      const buttons = await p.$$eval("button, a.btn", (bs) => bs.map((b) => b.textContent.trim()));
      const wide = await p.evaluate(() => document.documentElement.scrollWidth);
      ok(wide <= width, `${c}@${width}: no horizontal overflow (${wide})`);
      return { p, text, disabled, buttons, errs, state: await p.evaluate(() => window.harness) };
    };
    const click = async (p, label) => { for (const b of await p.$$("button")) if ((await b.evaluate((e) => e.textContent.trim())) === label) { await b.click(); return; } throw new Error(`no button ${label}`); };

    // 1. first proof, tiny crowd: closed, but "Prove anyway" exists and opens it
    let t = await open("first-tiny");
    ok(t.state.status === "warn" && t.state.canProve, "first-tiny: warn");
    ok(await t.disabled(), "first-tiny: prove disabled");
    ok(t.buttons.includes("Prove anyway") && t.buttons.includes("Cancel"), "first-tiny: acknowledgement offered (no deadlock)");
    ok(/could produce this proof/.test(t.text), "first-tiny: standalone wording");
    await click(t.p, "Prove anyway");
    ok(!(await t.disabled()), "first-tiny: Prove anyway enables proving");
    ok(!t.errs.length, `first-tiny: ${t.errs}`);

    // 2. first proof, big crowd: open, no warning buttons
    t = await open("first-big");
    ok(t.state.status === "clear" && !(await t.disabled()), "first-big: open");
    ok(!t.buttons.includes("Prove anyway"), "first-big: no warning");
    ok(!t.errs.length, `first-big: ${t.errs}`);

    // 3. linked history: exactly one actionable recommendation, the linked one
    t = await open("linked");
    ok(t.state.status === "warn" && (await t.disabled()), "linked: warn + closed");
    const asks = t.buttons.filter((b) => b.startsWith("Request ≥"));
    ok(asks.length === 1 && asks[0] === "Request ≥ 4,800 XLM instead", `linked: one recommendation (${asks})`);
    ok(!/Tip:|lower the bar/.test(t.text), "linked: no standalone tip");
    ok(/ignore your earlier proofs/.test(t.text), "linked: standalone table labelled");
    ok(!t.errs.length, `linked: ${t.errs}`);

    // 4. malformed history: fails CLOSED with an explicit way forward
    t = await open("broken");
    ok(t.state.status === "unavailable" && (await t.disabled()), "broken: closed");
    ok(/could not be checked/.test(t.text) && /90000/.test(t.text), "broken: reason shown");
    ok(t.buttons.includes("Prove without the history check"), "broken: acknowledgement offered");
    await click(t.p, "Prove without the history check");
    ok(!(await t.disabled()), "broken: acknowledgement enables proving");
    ok(!t.errs.length, `broken: ${t.errs}`);

    // 5. unreadable stored history: fails CLOSED, even though no records remain to warn about
    t = await open("corrupt");
    ok(t.state.status === "unavailable" && (await t.disabled()), "corrupt: closed");
    ok(/unreadable/.test(t.text) && t.buttons.includes("Prove without the history check"), "corrupt: reason + acknowledgement");
    ok(!/\bnull\b/.test(t.text), "corrupt: no literal null");
    ok(!t.errs.length, `corrupt: ${t.errs}`);

    // 6. Freelancer: fully unreadable history -> notice + Export/Clear; Clear recovers
    for (const fc of ["fl-corrupt", "fl-throws"]) {
      t = await open(fc);
      ok(t.buttons.includes("Clear") && t.buttons.includes("Export"), `${fc}: Clear and Export available`);
      ok(fc === "fl-corrupt" ? /unreadable/.test(t.text) && !/No proofs yet/.test(t.text) : /Could not analyse/.test(t.text), `${fc}: explains the problem`);
      ok(!/\bnull\b/.test(t.text), `${fc}: no literal null`);
      t.p.once("dialog", (dlg) => dlg.accept());
      await click(t.p, "Clear");
      await t.p.waitForFunction(() => /No proofs yet/.test(document.body.innerText), { timeout: 5000 });
      ok(await t.p.evaluate((k) => localStorage.getItem(k) === null, (await t.p.evaluate(() => window.harness)).key), `${fc}: Clear removed the stored history`);
      ok(!t.errs.length, `${fc}: ${t.errs}`);
    }
  }
} finally {
  await browser.close();
  server.close();
}
console.log(`ui OK: ${checks} checks (first proof warn/clear, one recommendation, fail-closed history, corrupt storage, history recovery; 1100px and 390px)`);
