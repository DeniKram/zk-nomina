// Browser regressions on the REAL built site (web/dist), all network blocked:
//   - no literal "null" on the instant demo's first state
//   - focus stays on the control / moves to the new step after a re-render
//   - no horizontal overflow on every page at 390 px, mobile nav visible
//   - no Stellar RPC after leaving the verifier page (polling stops)
//   - no external request on the home page and the instant demo
// Needs Chrome/Chromium (CHROME_PATH or a standard path); skips otherwise.
// Run: npm run test:site
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";

const chrome = [process.env.CHROME_PATH, "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => p && existsSync(p));
if (!chrome) { console.log("site tests SKIPPED: no Chrome found (set CHROME_PATH)"); process.exit(0); }
const { default: puppeteer } = await import("puppeteer-core");

const root = path.resolve(import.meta.dirname, "..");
execFileSync("npm", ["run", "-s", "web:build"], { cwd: root, stdio: "ignore" });
const dist = path.join(root, "web/dist");
const deployment = JSON.parse(readFileSync(path.join(dist, "deployment.json"), "utf8"));
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".json": "application/json", ".woff2": "font/woff2" };
const server = http.createServer((q, s) => {
  const p = decodeURIComponent(new URL(q.url, "http://x").pathname);
  const f = path.join(dist, p === "/" ? "index.html" : p);
  if (!f.startsWith(dist) || !existsSync(f)) { s.writeHead(404).end(); return; }
  s.writeHead(200, { "content-type": types[path.extname(f)] ?? "application/octet-stream" }).end(readFileSync(f));
}).listen(0);
const base = `http://127.0.0.1:${server.address().port}/`;

let checks = 0;
const ok = (c, m) => { if (!c) throw new Error(`FAIL: ${m}`); checks++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: chrome, args: ["--no-sandbox"] });

async function page(width, { storage = null } = {}) {
  const p = await browser.newPage();
  await p.setViewport({ width, height: 900 });
  const external = [];
  const errors = [];
  await p.setRequestInterception(true);
  p.on("request", (r) => {
    if (r.url().startsWith(base)) return r.continue();
    external.push({ url: r.url(), at: Date.now() });
    r.abort();
  });
  p.on("pageerror", (e) => errors.push(e.message));
  if (storage) await p.evaluateOnNewDocument((kv) => { for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v); }, storage);
  return { p, external, errors };
}
const go = async (p, hash, wait = 800) => { await p.goto(`${base}${hash}`, { waitUntil: "domcontentloaded" }); await sleep(wait); };
const width = (p) => p.evaluate(() => document.documentElement.scrollWidth);
const text = (p) => p.evaluate(() => document.body.innerText);
const click = async (p, label) => {
  for (const b of await p.$$("button")) if ((await b.evaluate((e) => e.textContent.trim())).startsWith(label)) { await b.click(); return; }
  throw new Error(`no button ${label}`);
};

try {
  // ---- home + demo: no external requests, no null, focus handling
  {
    const { p, external, errors } = await page(1280);
    await go(p, "#/", 1200);
    ok(external.length === 0, `home: external requests ${external.map((e) => e.url)}`);
    await go(p, "#/demo");
    const t = await text(p);
    ok(!/\bnull\b/.test(t), "demo first state shows no literal null");
    await click(p, "Same verifier");
    ok(await p.evaluate(() => document.activeElement?.dataset?.mode === "same"), "focus stays on the pressed mode button");
    await click(p, "Colluding");
    await click(p, "Prove ≥");
    ok(await p.evaluate(() => document.activeElement?.hasAttribute("data-focus-step")), "focus moves to the next step after answering");
    for (let i = 0; i < 3; i++) await click(p, i < 2 ? "Prove" : "Prove anyway");
    ok(await p.evaluate(() => document.activeElement?.textContent === "Result"), "focus moves to the result");
    ok(!/\bnull\b/.test(await text(p)), "demo end state shows no literal null");
    ok(external.length === 0, `demo: external requests ${external.map((e) => e.url)}`);
    ok(!errors.length, `home/demo errors: ${errors}`);
    await p.close();
  }

  // ---- every page at 320 and 390 px: no horizontal overflow, nav reachable
  for (const vw of [320, 390]) for (const hash of ["#/", "#/demo", "#/contracts", "#/freelancer", "#/verifier", "#/prove/3"]) {
    const { p } = await page(vw);
    await go(p, hash, 1500);
    const w = await width(p);
    ok(w <= vw, `${hash} at ${vw} px: document width ${w}`);
    const nav = await p.$$eval("nav.tabs a", (as) => as.filter((a) => a.offsetParent !== null).length);
    ok(nav === 5, `${hash} at ${vw} px: ${nav} of 5 nav links visible`);
    await p.close();
  }

  // ---- verifier polling stops after leaving the page
  {
    const { p, external } = await page(1280, { storage: { [`nomina.requests.${deployment.contractId}`]: JSON.stringify(["3"]) } });
    await go(p, "#/verifier", 2500);
    ok(external.some((e) => /soroban|stellar/.test(e.url)), "verifier page does talk to Stellar RPC (sanity)");
    await p.evaluate(() => { location.hash = "#/demo"; });
    await sleep(1500);
    const after = Date.now();
    await sleep(7000); // longer than the 6 s polling interval
    const late = external.filter((e) => e.at >= after && /soroban|stellar/.test(e.url));
    ok(late.length === 0, `RPC after leaving the verifier: ${late.map((e) => e.url).slice(0, 3)}`);
    await p.close();
  }
} finally {
  await browser.close();
  server.close();
}
console.log(`site OK: ${checks} checks (demo first state, focus, 320/390 px widths + nav on 6 pages, no RPC after the verifier, no external requests on home/demo)`);
