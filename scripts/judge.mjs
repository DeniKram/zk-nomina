// npm run judge — check every claim of zk-Nómina yourself, in one command.
//
// Offline (always): pinned artifacts, circuit accept/reject cases, wallet
// pipeline, privacy math, simulator, history, contract tests, browser UI tests.
// Online (Stellar testnet, skip with --offline): the deployed Wasm hash, the
// on-chain receipt log rebuilt into the contract's Merkle root, the Verified
// requests answered from the live site, and the real-chain experiment where a
// per-request analyzer gives false safety.
//
// Usage: npm run judge            # everything
//        npm run judge -- --offline
//        npm run judge -- --quick  # skip the slow suites (contract, UI)
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./lib/artifacts.mjs";

const args = new Set(process.argv.slice(2));
const OFFLINE = args.has("--offline");
const QUICK = args.has("--quick");
const results = [];
const C = { g: (s) => `\x1b[32m${s}\x1b[0m`, r: (s) => `\x1b[31m${s}\x1b[0m`, y: (s) => `\x1b[33m${s}\x1b[0m`, b: (s) => `\x1b[1m${s}\x1b[0m`, d: (s) => `\x1b[2m${s}\x1b[0m` };
const mark = { PASS: C.g("PASS"), FAIL: C.r("FAIL"), SKIP: C.y("SKIP") };

function record(claim, status, detail) {
  results.push({ claim, status, detail });
  console.log(`  ${mark[status]}  ${claim}${detail ? C.d(` — ${detail}`) : ""}`);
}

function run(claim, cmd, argv, { summary = /OK|passed|ok\./, skipIf = null } = {}) {
  const t0 = Date.now();
  const r = spawnSync(cmd, argv, { cwd: ROOT, encoding: "utf8", env: process.env });
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  if (r.error?.code === "ENOENT") return record(claim, "SKIP", `${cmd} not installed`);
  if (skipIf && skipIf.test(out)) return record(claim, "SKIP", out.match(skipIf)[0]);
  const line = out.split("\n").filter((l) => summary.test(l)).pop()?.trim();
  if (r.status === 0) record(claim, "PASS", `${line ?? "ok"} (${secs} s)`);
  else { record(claim, "FAIL", `exit ${r.status} (${secs} s)`); console.log(C.d(out.split("\n").slice(-15).join("\n"))); }
}

// The public testnet RPC sometimes sheds load ("preflight queue full", 429/503,
// dropped connections). Such errors say nothing about the claim, so a step that
// hits one is retried with a pause; any other error fails at once.
const TRANSIENT = /queue full|too many requests|\b429\b|\b50[234]\b|timed? ?out|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|socket hang up|fetch failed|network error/i;
const RETRIES = 4;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function step(claim, fn) {
  for (let attempt = 1; ; attempt++) {
    try {
      const detail = await fn();
      record(claim, "PASS", attempt > 1 ? `${detail} (after ${attempt - 1} RPC retr${attempt > 2 ? "ies" : "y"})` : detail);
      return;
    } catch (e) {
      const msg = String(e?.message ?? e);
      if (!e?.skip && attempt <= RETRIES && TRANSIENT.test(msg)) {
        console.log(C.d(`  …testnet RPC busy (${msg.slice(0, 60)}), retrying in ${5 * attempt} s`));
        await sleep(5000 * attempt);
        continue;
      }
      record(claim, e?.skip ? "SKIP" : "FAIL", msg);
      return;
    }
  }
}
const skip = (m) => Object.assign(new Error(m), { skip: true });
const must = (c, m) => { if (!c) throw new Error(m); };

console.log(C.b("\nzk-Nómina — judge mode: check every claim yourself\n"));

// ------------------------------------------------------------------ offline
console.log(C.b("Cryptography and contract (offline)"));
run("Pinned Groth16 artifacts match their SHA-256 manifest (circuit income-v2-b)", "node", ["scripts/fetch-artifacts.mjs", "--verify"], { summary: /OK|verified/ });
run("Circuit accepts 2 valid statements and rejects 13 kinds of cheating", "node", ["scripts/test-circuit.mjs"], { summary: /cases|OK|passed/ });
run("Wallet pipeline: on-chain receipts → Merkle tree → proof verified with the pinned VK", "node", ["scripts/test-client.mjs"]);
if (QUICK) record("Soroban contract: router, tree, Groth16 verifier, requests, storage keys (21 tests)", "SKIP", "--quick");
else run("Soroban contract: router, tree, Groth16 verifier, requests, storage keys (21 tests)", "cargo", ["test", "--quiet"], { summary: /test result/ });

console.log(C.b("\nPrivacy analysis (offline)"));
run("Single-request analyzer: exact anonymity sets for the proven statement", "node", ["scripts/test-analyzer.mjs"]);
run("Intersection math, assessment states, simulator (incl. a real proof on the demo data)", "node", ["scripts/test-privacy.mjs"]);
run("Privacy History: snapshots, linkage, fail-closed gate, concurrent tabs", "node", ["scripts/test-history.mjs"]);
if (QUICK) record("Browser UI regressions (1100 px and 390 px)", "SKIP", "--quick");
else run("Browser UI regressions (1100 px and 390 px)", "node", ["scripts/test-ui.mjs"], { summary: /ui OK/, skipIf: /SKIPPED[^\n]*/ });

await step("Demo story numbers (synthetic, 72 wallets)", async () => {
  const { generateDemoData, UNIT } = await import("./lib/privacy/demo-data.mjs");
  const { simulate } = await import("./lib/privacy/simulator.mjs");
  const d = generateDemoData();
  const P = ["proceed", "proceed", "proceed", "proceed"];
  const sizes = (m, c = P) => simulate(d, m, c).rows.map((r) => r.after.size).join("→");
  const colluding = sizes("colluding");
  const safe = simulate(d, "colluding", ["proceed", "proceed", "lower", "lower"]);
  const q3 = simulate(d, "colluding", P).rows[2].assessment.recommended / UNIT;
  must(colluding === "30→12→4→1", `colluding ${colluding}`);
  must(q3 === 4850n, `Q3 recommendation ${q3}`);
  must(safe.rows.map((r) => r.after.size).join("→") === "30→12→5→5", "protected path");
  return `as asked ${colluding} (identified); with the analyzer's thresholds 5100/5100/4850/3250 → ${safe.rows.map((r) => r.after.size).join("→")}`;
});

// ------------------------------------------------------------------ online
console.log(C.b("\nLive on Stellar testnet"));
if (OFFLINE) {
  record("Live checks", "SKIP", "--offline");
} else {
  const deployment = JSON.parse(fs.readFileSync(path.join(ROOT, "web/public/deployment.json"), "utf8"));
  const evidence = JSON.parse(fs.readFileSync(path.join(ROOT, "evidence/live-demo.json"), "utf8"));
  const { contract, rpc } = await import("@stellar/stellar-sdk");
  const server = new rpc.Server(deployment.rpcUrl);
  let client = null;
  for (let attempt = 1; !client; attempt++) {
    try {
      client = await contract.Client.from({ contractId: deployment.contractId, rpcUrl: deployment.rpcUrl, networkPassphrase: deployment.networkPassphrase });
    } catch (e) {
      if (attempt <= RETRIES && TRANSIENT.test(String(e?.message ?? e))) { await sleep(5000 * attempt); continue; }
      record("Live checks", "SKIP", `testnet RPC unreachable from here (${String(e?.message ?? e).slice(0, 80)}); run again online or use the explorer links in README`);
      break;
    }
  }
  if (client) {
  const read = async (method, a = {}) => {
    const v = (await client[method](a)).result;
    return v && typeof v.unwrap === "function" ? v.unwrap() : v;
  };

  await step(`Deployed Wasm at ${deployment.contractId.slice(0, 8)}… matches deployment.json`, async () => {
    const wasm = await server.getContractWasmByContractId(deployment.contractId);
    const h = crypto.createHash("sha256").update(wasm).digest("hex");
    must(h === deployment.wasmSha256, `on-chain ${h} ≠ ${deployment.wasmSha256}`);
    return `sha256 ${h.slice(0, 16)}…, circuit ${deployment.circuit}`;
  });

  await step("Public demo entries are live (not archived): instance, Wasm, receipt pages, evidence requests", async () => {
    const sdkAll = await import("@stellar/stellar-sdk");
    const k = await import("./keep-alive.mjs");
    const keys = [
      ["instance", k.instanceKey(sdkAll, deployment.contractId)],
      ["wasm", k.codeKey(sdkAll, deployment.wasmSha256)],
      ...[0, 1, 2, 3].map((p) => [`page ${p}`, k.persistentKey(sdkAll, deployment.contractId, k.dataKeyScVal(sdkAll.xdr, "ReceiptPage", p))]),
      ...evidence.verifiedRequests.map((v) => [`request #${v.id}`, k.persistentKey(sdkAll, deployment.contractId, k.dataKeyScVal(sdkAll.xdr, "Request", v.id))]),
    ];
    const latest = (await server.getLatestLedger()).sequence;
    const res = await server.getLedgerEntries(...keys.map(([, key]) => key));
    const live = new Map(res.entries.map((e) => [e.key.toXdr("base64"), e.liveUntilLedgerSeq]));
    const rows = keys.map(([label, key]) => [label, live.get(key.toXdr("base64"))]).filter(([, l]) => l !== undefined);
    const missing = keys.filter(([, key]) => !live.has(key.toXdr("base64"))).map(([label]) => label);
    must(!missing.length, `not found (archived or never created): ${missing.join(", ")} — run npm run testnet:keep-alive`);
    const dead = rows.filter(([, l]) => l < latest).map(([label]) => label);
    must(!dead.length, `archived: ${dead.join(", ")} — run npm run testnet:keep-alive`);
    const min = Math.min(...rows.map(([, l]) => l));
    return `${rows.length} entries, all live until ≥ ledger ${min} (~${new Date(Date.now() + (min - latest) * 5000).toISOString().slice(0, 10)})`;
  });

  let receipts = null;
  await step("Receipt log rebuilt from the contract alone reproduces the on-chain Merkle root", async () => {
    const { allReceipts } = await import("./testnet/receipts.mjs");
    const { MerkleTree } = await import("./lib/tree.mjs");
    receipts = await allReceipts(client);
    const tree = await MerkleTree.create(12);
    receipts.forEach((r, i) => { must(r.index === i, `gap at ${i}`); tree.insert(r.leaf); });
    const onchain = BigInt(await read("root"));
    must(tree.root() === onchain, "rebuilt root ≠ contract root");
    return `${receipts.length} receipts, ${new Set(receipts.map((r) => r.recipient)).size} wallets, root ${onchain.toString(16).slice(0, 12)}…`;
  });

  for (const v of evidence.verifiedRequests) {
    await step(`Request #${v.id} is Verified on-chain (${v.what})`, async () => {
      const req = await read("get_request", { request_id: BigInt(v.id) });
      must((req.status?.tag ?? req.status) === "Verified", `status ${req.status?.tag ?? req.status}`);
      if (v.leafCount && receipts) must(v.leafCount <= receipts.length, "snapshot beyond the log");
      return `≥ ${Number(BigInt(req.threshold) / 10_000_000n).toLocaleString("en-US")} XLM over periods ${req.period_start}–${req.period_end}, verifier #${req.verifier_id} · tx ${v.tx.slice(0, 10)}…`;
    });
  }

  await step(`Real-chain experiment: ${evidence.experiment.title}`, async () => {
    if (!receipts) throw skip("receipt log not loaded");
    const { statementSet } = await import("./lib/privacy/nomina.mjs");
    const { intersect } = await import("./lib/privacy/sets.mjs");
    const ex = evidence.experiment;
    const st = async (id, leafCount, threshold = null) => {
      const r = await read("get_request", { request_id: BigInt(id) });
      return { threshold: threshold ?? BigInt(r.threshold), periodStart: Number(r.period_start), periodEnd: Number(r.period_end), leafCount };
    };
    const earlier = statementSet(receipts, await st(ex.earlier.request, ex.earlier.leafCount));
    const got = [];
    for (const e of ex.expected) {
      const later = statementSet(receipts, await st(ex.later.request, ex.later.leafCount, BigInt(e.threshold) * 10_000_000n));
      const linked = intersect([earlier, later]).size;
      got.push(`${e.threshold.toLocaleString("en-US")}: alone ${later.size}, linked ${linked}`);
      must(later.size === e.alone && linked === e.linked, `at ${e.threshold}: alone ${later.size}/${e.alone}, linked ${linked}/${e.linked}`);
    }
    return got.join(" · ");
  });
  }
}

// ------------------------------------------------------------------ summary
const n = (s) => results.filter((r) => r.status === s).length;
console.log(C.b(`\n${n("PASS")} passed, ${n("FAIL")} failed, ${n("SKIP")} skipped`));
if (n("FAIL")) console.log(C.r("Some claims did not hold — see the lines marked FAIL above."));
else console.log(C.g("Every checked claim holds."), n("SKIP") ? C.d("(skipped items need a tool or the network; see README → Check every claim)") : "");
process.exit(n("FAIL") ? 1 : 0);
