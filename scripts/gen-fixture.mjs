// Builds the scenario off-chain exactly like the contract will, generates a
// real Groth16 proof, and writes test fixtures for the Rust contract tests.
//
// Usage: node scripts/gen-fixture.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as snarkjs from "snarkjs";
import { getPoseidon, poseidonSync } from "./lib/poseidon.mjs";
import { MerkleTree } from "./lib/tree.mjs";
import { encodeVk, encodeProof, encodePublic, be32 } from "./lib/encode.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BUILD = path.join(ROOT, "build");
const OUT = path.join(ROOT, "contracts/nomina/test_fixtures");
const N = 3; // payments per proof (circuit constant)

const scenario = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/scenario.json")));
const p = await getPoseidon();
const H = (xs) => poseidonSync(p, xs);

const secrets = {
  recipient: BigInt(scenario.recipient_secret),
  decoy: BigInt(scenario.decoy_secret),
};
const keys = { recipient: H([secrets.recipient]), decoy: H([secrets.decoy]) };

// Replay payments the way the contract does.
const tree = await MerkleTree.create(scenario.depth);
const mine = [];
scenario.payments.forEach((pay, i) => {
  const paymentId = BigInt(i + 1); // contract counter starts at 1
  const period = BigInt(Math.floor(pay.timestamp / scenario.period_secs));
  const amount = BigInt(pay.amount);
  const employerId = BigInt(pay.employer);
  const leaf = H([keys[pay.who], amount, period, employerId, paymentId]);
  const index = tree.insert(leaf);
  if (pay.who === "recipient") mine.push({ index, amount, period, employerId, paymentId, leaf });
});
if (mine.length !== N) throw new Error(`scenario must have exactly ${N} recipient payments`);

const req = scenario.request;
const nullifier = H([secrets.recipient, BigInt(req.verifier_id), BigInt(req.challenge)]);
const paths = mine.map((m) => tree.proof(m.index));

const input = {
  root: tree.root().toString(),
  threshold: req.threshold,
  periodStart: String(req.period_start),
  periodEnd: String(req.period_end),
  verifierId: String(req.verifier_id),
  challenge: req.challenge,
  nullifier: nullifier.toString(),
  secret: secrets.recipient.toString(),
  amount: mine.map((m) => m.amount.toString()),
  period: mine.map((m) => m.period.toString()),
  employerId: mine.map((m) => m.employerId.toString()),
  paymentId: mine.map((m) => m.paymentId.toString()),
  pathElements: paths.map((pp) => pp.pathElements.map(String)),
  pathIndices: paths.map((pp) => pp.pathIndices.map(String)),
};
fs.writeFileSync(path.join(BUILD, "input.json"), JSON.stringify(input, null, 2));

console.log("root           ", input.root);
console.log("sum of payments", mine.reduce((a, m) => a + m.amount, 0n).toString(), "threshold", req.threshold);

const t0 = Date.now();
const { proof, publicSignals } = await snarkjs.groth16.fullProve(
  input,
  path.join(BUILD, "income_js/income.wasm"),
  path.join(BUILD, "income.zkey"),
);
console.log(`proof generated in ${Date.now() - t0} ms`);

const vk = JSON.parse(fs.readFileSync(path.join(BUILD, "verification_key.json")));
const ok = await snarkjs.groth16.verify(vk, publicSignals, proof);
if (!ok) throw new Error("snarkjs failed to verify its own proof");
console.log("snarkjs verify: OK");

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(BUILD, "proof.json"), JSON.stringify(proof, null, 2));
fs.writeFileSync(path.join(BUILD, "public.json"), JSON.stringify(publicSignals, null, 2));
fs.writeFileSync(path.join(OUT, "vk.json"), JSON.stringify(encodeVk(vk), null, 2));
fs.writeFileSync(
  path.join(OUT, "proof.json"),
  JSON.stringify({ ...encodeProof(proof), public: encodePublic(publicSignals) }, null, 2),
);
fs.writeFileSync(
  path.join(OUT, "expected.json"),
  JSON.stringify(
    {
      recipient_key: be32(keys.recipient),
      decoy_key: be32(keys.decoy),
      root: be32(tree.root()),
      nullifier: be32(nullifier),
      leaves: tree.leaves.map(be32),
    },
    null,
    2,
  ),
);
console.log(`fixtures written to ${path.relative(ROOT, OUT)}`);
process.exit(0);
