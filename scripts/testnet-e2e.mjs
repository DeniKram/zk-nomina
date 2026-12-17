// zk-Nómina end-to-end on Stellar TESTNET.
//
//  1. accounts (friendbot): admin, issuer, 3 employers, recipient, decoy, landlord
//  2. demo token tUSDC (classic asset + SAC), trustlines, funding employers
//  3. upload wasm + deploy nomina (constructor: admin, token, period_secs, pinned VK)
//  4. admin approves 3 employers; recipient + decoy register their keys
//  5. payments: recipient paid in 3 CONSECUTIVE periods (+ an extra smaller one,
//     + a decoy payment), waiting for real period boundaries
//  6. landlord opens a request ("≥ 3,000 tUSDC over these 3 periods")
//  7. recipient side: rebuild the tree from the contract's on-chain receipts
//     (cross-checked against RPC events), pick receipts, prove
//  8. landlord submits the proof -> Verified; then shows rejections on-chain
//     (replay, wrong request) via simulation
//  Every tx hash goes to evidence/testnet-<timestamp>.json.
//
// Prereq: `stellar contract build` (target/wasm32v1-none/release/nomina.wasm),
//         pinned artifacts (npm run artifacts:verify).
// Usage:  node scripts/testnet-e2e.mjs          (resumes from .testnet/state.json)
//         FRESH=1 node scripts/testnet-e2e.mjs  (start over with new accounts)
//         KEEP_ALIVE_LEDGERS=535680 ...          (also extend contract TTL ~31 days)
import fs from "node:fs";
import path from "node:path";
import * as snarkjs from "snarkjs";
import { Asset, Operation } from "@stellar/stellar-sdk";

import {
  DECIMALS, EVIDENCE_DIR, EXPLORER, PASSPHRASE, PERIOD_SECS, STATE_PATH, TOKEN_CODE, WASM_PATH,
  loadState, saveState, usd,
} from "./testnet/config.mjs";
import { ensureFunded, keypairs, randomField, server, sha256, sleep, submit } from "./testnet/chain.mjs";
import { connect, deploy, expectContractError, read, send } from "./testnet/nomina.mjs";
import { paymentEvents, rebuildTree } from "./testnet/events.mjs";
import { allReceipts } from "./testnet/receipts.mjs";
import { artifactPath, readManifest, verifyArtifacts } from "./lib/artifacts.mjs";
import { encodeProof } from "./lib/encode.mjs";
import { getPoseidon } from "./lib/poseidon.mjs";
import { buildInput, keyOf, pickReceipts } from "./lib/witness.mjs";

// ---------------------------------------------------------------- setup
verifyArtifacts();
const manifest = readManifest();
if (!fs.existsSync(WASM_PATH)) {
  throw new Error(`missing ${path.relative(process.cwd(), WASM_PATH)} — run \`stellar contract build\` first`);
}
if (process.env.FRESH && fs.existsSync(STATE_PATH)) fs.renameSync(STATE_PATH, `${STATE_PATH}.${Date.now()}.bak`);

const state = loadState();
const wasm = fs.readFileSync(WASM_PATH);
const wasmHash = sha256(wasm).toString("hex");
// A resumed run must use the same contract build, VK and periods, otherwise the
// saved contract/receipts/proofs belong to a different configuration.
const config = {
  wasm_sha256: wasmHash,
  vk_sha256: manifest.files["vk.soroban.json"],
  circuit: manifest.circuit.version,
  period_secs: PERIOD_SECS,
  rpc: process.env.RPC_URL || "default",
};
if (state.config) {
  const diff = Object.keys(config).filter((k) => state.config[k] !== config[k]);
  if (diff.length) {
    throw new Error(`saved state was made with a different ${diff.join(", ")} — rerun with FRESH=1`);
  }
} else if (state.steps.deploy) {
  throw new Error("saved state predates config tracking — rerun with FRESH=1");
} else {
  state.config = config;
  saveState(state);
}
const evidence = { network: "testnet", passphrase: PASSPHRASE, circuit: manifest.circuit.version, txs: {} };
const log = (step, info) => {
  console.log(`✔ ${step}${info?.hash ? `  ${EXPLORER}/tx/${info.hash}` : ""}`);
  if (info?.hash) evidence.txs[step] = { hash: info.hash, url: `${EXPLORER}/tx/${info.hash}`, ...(info.cpu ? { cpu: info.cpu } : {}) };
};
/** Runs fn once; result persisted in state.steps[name]. */
async function step(name, fn) {
  if (state.steps[name]) {
    console.log(`· ${name} (done earlier)`);
    if (state.steps[name].hash) evidence.txs[name] = { hash: state.steps[name].hash, url: `${EXPLORER}/tx/${state.steps[name].hash}` };
    return state.steps[name];
  }
  const out = (await fn()) ?? {};
  state.steps[name] = out;
  saveState(state);
  log(name, out);
  return out;
}

const K = keypairs(state, ["admin", "issuer", "employer1", "employer2", "employer3", "recipient", "decoy", "landlord"]);
saveState(state);
const employers = [K.employer1, K.employer2, K.employer3];
const p = await getPoseidon();
state.zk ??= { recipient_secret: randomField().toString(), decoy_secret: randomField().toString() };
saveState(state);
const secret = BigInt(state.zk.recipient_secret);

// ---------------------------------------------------------------- 1. accounts
await step("fund_accounts", async () => {
  for (const [name, kp] of Object.entries(K)) {
    if (await ensureFunded(kp)) console.log(`  funded ${name} ${kp.publicKey()}`);
  }
  return {};
});

// ---------------------------------------------------------------- 2. token
const asset = new Asset(TOKEN_CODE, K.issuer.publicKey());
const tokenId = asset.contractId(PASSPHRASE);
await step("token_trustlines_and_funding", async () => {
  const holders = [...employers, K.recipient, K.decoy];
  const ops = holders.map((kp) => Operation.changeTrust({ asset, source: kp.publicKey() }));
  for (const e of employers) {
    ops.push(Operation.payment({ destination: e.publicKey(), asset, amount: "100000" }));
  }
  return submit({ ops, signers: [K.issuer, ...holders] });
});
await step("token_sac_deploy", async () =>
  submit({ ops: [Operation.createStellarAssetContract({ asset })], signers: [K.issuer], soroban: true }),
);

// ---------------------------------------------------------------- 3. contract
await step("upload_wasm", async () => ({
  ...(await submit({ ops: [Operation.uploadContractWasm({ wasm })], signers: [K.admin], soroban: true })),
  wasmHash,
}));
const vkJson = JSON.parse(fs.readFileSync(artifactPath("vk.soroban.json"), "utf8"));
const vk = {
  alpha: Buffer.from(vkJson.alpha, "hex"),
  beta: Buffer.from(vkJson.beta, "hex"),
  gamma: Buffer.from(vkJson.gamma, "hex"),
  delta: Buffer.from(vkJson.delta, "hex"),
  ic: vkJson.ic.map((h) => Buffer.from(h, "hex")),
};
const deployed = await step("deploy", async () => {
  const startLedger = (await server.getLatestLedger()).sequence;
  const d = await deploy(K.admin, wasmHash, {
    admin: K.admin.publicKey(),
    token: tokenId,
    period_secs: BigInt(PERIOD_SECS),
    vk,
    open_payers: false, // production-like: admin approves payers
  });
  return { ...d, startLedger };
});
const contractId = deployed.contractId;
const clients = new Map();
const as = (kp) => {
  if (!clients.has(kp.publicKey())) clients.set(kp.publicKey(), connect(contractId, kp));
  return clients.get(kp.publicKey());
};
console.log(`  contract ${EXPLORER}/contract/${contractId}`);

// ---------------------------------------------------------------- 4. roles
for (let i = 0; i < 3; i++) {
  await step(`add_employer_${i + 1}`, async () =>
    send(await as(K.admin), "add_employer", { employer: employers[i].publicKey() }),
  );
}
await step("register_recipient", async () =>
  send(await as(K.recipient), "register", { recipient: K.recipient.publicKey(), key: keyOf(p, secret) }),
);
await step("register_decoy", async () =>
  send(await as(K.decoy), "register", { recipient: K.decoy.publicKey(), key: keyOf(p, BigInt(state.zk.decoy_secret)) }),
);

// ---------------------------------------------------------------- 5. payments
async function currentPeriod() {
  return Number(await read(await as(K.admin), "current_period"));
}
async function waitForPeriod(target) {
  for (;;) {
    const cur = await currentPeriod();
    if (cur >= target) return cur;
    process.stdout.write(`  waiting for period ${target} (now ${cur})...\r`);
    await sleep(5000);
  }
}
const pay = async (emp, to, amount) =>
  send(await as(emp), "pay", { employer: emp.publicKey(), recipient: to.publicKey(), amount });

state.p0 ??= await currentPeriod();
saveState(state);
const p0 = state.p0;
await step("pay_1", async () => pay(employers[0], K.recipient, usd(1200)));
await step("pay_decoy", async () => pay(employers[1], K.decoy, usd(5000)));
await step("pay_2", async () => {
  await waitForPeriod(p0 + 1); // wait FIRST, then pay
  return pay(employers[1], K.recipient, usd(900));
});
await step("pay_2_extra", async () => pay(employers[2], K.recipient, usd(300))); // same period, smaller
await step("pay_3", async () => {
  await waitForPeriod(p0 + 2);
  return pay(employers[2], K.recipient, usd(1500));
});

// Receipts are read from the contract's on-chain log (never expires); periods
// come from the contract, not from the client clock.
const receipts = await allReceipts(await as(K.landlord));
const mine = receipts.filter((e) => e.recipient === K.recipient.publicKey());
for (const e of mine) console.log(`  receipt #${e.paymentId}: ${Number(e.amount) / Number(DECIMALS)} tUSDC, period ${e.period}, employer ${e.employerId}`);
const minP = Math.min(...mine.map((e) => Number(e.period)));
const maxP = Math.max(...mine.map((e) => Number(e.period)));
const window = pickReceipts(mine, { periodStart: minP, periodEnd: maxP });
if (!window) throw new Error("receipts did not land in 3 consecutive periods — rerun with FRESH=1");
const periods = window.receipts.map((r) => Number(r.period));

// ---------------------------------------------------------------- 6. request
const THRESHOLD = usd(3000);
const req = await step("create_request", async () => {
  const challenge = randomField();
  const out = await send(await as(K.landlord), "create_request", {
    verifier: K.landlord.publicKey(),
    threshold: THRESHOLD,
    period_start: periods[0],
    period_end: periods[2],
    challenge,
    ttl_secs: 3600n,
  });
  return { ...out, requestId: out.value.toString(), challenge: challenge.toString() };
});
const requestId = BigInt(req.requestId);
const onchainReq = await read(await as(K.landlord), "get_request", { request_id: requestId });
console.log(`  request #${requestId}: ≥ ${Number(THRESHOLD) / Number(DECIMALS)} tUSDC, periods ${periods[0]}–${periods[2]}, verifier_id ${onchainReq.verifier_id}`);

// ---------------------------------------------------------------- 7. prove (recipient side, off-chain)
const tree = await rebuildTree(receipts);
const onchainRoot = BigInt(await read(await as(K.landlord), "root"));
if (tree.root() !== onchainRoot) throw new Error("tree rebuilt from receipts does not match contract root");
console.log(`✔ rebuilt tree from ${receipts.length} on-chain receipts, root matches contract`);
// Cross-check against RPC events while they are still retained. Missing
// (expired) events are tolerated; DIFFERENT data is a hard failure.
let events = null;
try {
  events = await paymentEvents(contractId, deployed.startLedger);
} catch (e) {
  console.log(`! event cross-check skipped: events unavailable (${e.message})`);
}
if (events) {
  if (events.length !== receipts.length) {
    console.log(`! event cross-check skipped: ${events.length} events vs ${receipts.length} receipts (retention)`);
  } else {
    events.forEach((e, i) => {
      const r = receipts[i];
      for (const k of ["recipient", "employerId", "amount", "period", "paymentId", "leaf"]) {
        if (e[k] !== r[k]) throw new Error(`event/receipt mismatch at leaf ${i}, field ${k}: ${e[k]} vs ${r[k]}`);
      }
    });
    await rebuildTree(events); // throws if any intermediate root differs
    console.log(`✔ cross-check: ${events.length} RPC events match on-chain receipts, every intermediate root matches`);
  }
}

const request = {
  threshold: THRESHOLD,
  periodStart: periods[0],
  periodEnd: periods[2],
  verifierId: onchainReq.verifier_id,
  challenge: BigInt(req.challenge),
};
const picked = pickReceipts(mine, request);
if (!picked) throw new Error("no 3 consecutive periods with receipts");
console.log(`  picked receipts ${picked.receipts.map((r) => `#${r.paymentId}@p${r.period}`).join(", ")}, total ${Number(picked.total) / Number(DECIMALS)} tUSDC`);
const input = buildInput(p, { tree, secret, receipts: picked.receipts, request });
const t0 = Date.now();
const { proof, publicSignals } = await snarkjs.groth16.fullProve(input, artifactPath("income.wasm"), artifactPath("income.zkey"));
const vkFull = JSON.parse(fs.readFileSync(artifactPath("verification_key.json"), "utf8"));
if (!(await snarkjs.groth16.verify(vkFull, publicSignals, proof))) throw new Error("local verify failed");
console.log(`✔ proof generated in ${Date.now() - t0} ms, verified locally`);
const enc = encodeProof(proof);
const proofArg = { a: Buffer.from(enc.a, "hex"), b: Buffer.from(enc.b, "hex"), c: Buffer.from(enc.c, "hex") };
const submitArgs = { request_id: requestId, root: tree.root(), nullifier: BigInt(input.nullifier), proof: proofArg };

// ---------------------------------------------------------------- 8. verify on-chain
await step("submit_proof", async () => send(await as(K.landlord), "submit_proof", submitArgs));
const after = await read(await as(K.landlord), "get_request", { request_id: requestId });
if (after.status?.tag !== "Verified") throw new Error(`request status is ${JSON.stringify(after.status)}, expected Verified`);
console.log("✔ request status on-chain: Verified");

// Rejections (simulation only — nothing is spent). Exact contract errors only.
evidence.rejections = {};
evidence.rejections.replay_same_request = await expectContractError(
  await as(K.landlord), "submit_proof", submitArgs, 14, // RequestNotPending
);
const other = await step("create_request_2", async () => {
  const challenge = randomField();
  const out = await send(await as(K.landlord), "create_request", {
    verifier: K.landlord.publicKey(), threshold: THRESHOLD, period_start: periods[0], period_end: periods[2], challenge, ttl_secs: 3600n,
  });
  return { ...out, requestId: out.value.toString() };
});
evidence.rejections.proof_for_other_request = await expectContractError(
  await as(K.landlord), "submit_proof", { ...submitArgs, request_id: BigInt(other.requestId) }, 16, // InvalidProof
);
for (const [k, v] of Object.entries(evidence.rejections)) console.log(`✔ rejected as expected: ${k} — ${v}`);

// ---------------------------------------------------------------- keep alive (optional)
// Entries only get the network's minimum TTL. Before judging, extend the
// contract (instance + code + receipt pages): KEEP_ALIVE_LEDGERS=535680 (~31 days).
const keepAlive = Number(process.env.KEEP_ALIVE_LEDGERS || 0);
if (keepAlive > 0) {
  const out = await send(await as(K.admin), "extend_ttl", { ledgers: keepAlive });
  log(`extend_ttl_${keepAlive}`, out);
}

// ---------------------------------------------------------------- evidence
Object.assign(evidence, {
  contract_id: contractId,
  contract_url: `${EXPLORER}/contract/${contractId}`,
  wasm_sha256: wasmHash,
  token: { code: TOKEN_CODE, issuer: K.issuer.publicKey(), contract_id: tokenId, note: "demo token, not real USDC" },
  period_secs: PERIOD_SECS,
  config,
  request: { id: requestId.toString(), threshold: THRESHOLD.toString(), periods },
  receipts_in_tree: receipts.length,
  root: tree.root().toString(),
  finished_at: new Date().toISOString(),
});
fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
const file = path.join(EVIDENCE_DIR, `testnet-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
fs.writeFileSync(file, JSON.stringify(evidence, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2) + "\n");
console.log(`\nevidence -> ${path.relative(process.cwd(), file)}`);
process.exit(0);
