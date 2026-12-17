// Replays scenario.json off-chain exactly like the contract, generates a REAL
// proof with the PINNED artifacts, and writes test fixtures for the Rust tests.
// Never touches the VK (artifacts/vk.soroban.json is pinned).
//
// Usage: node scripts/gen-fixture.mjs
import fs from "node:fs";
import path from "node:path";
import * as snarkjs from "snarkjs";
import { getPoseidon } from "./lib/poseidon.mjs";
import { MerkleTree } from "./lib/tree.mjs";
import { encodeProof, encodePublic, be32 } from "./lib/encode.mjs";
import { ROOT, artifactPath, verifyArtifacts } from "./lib/artifacts.mjs";
import { buildInput, keyOf, leafOf, pickReceipts } from "./lib/witness.mjs";

verifyArtifacts(); // circuit source + wasm + zkey + vk all match the manifest
const OUT = path.join(ROOT, "contracts/nomina/test_fixtures");
const scenario = JSON.parse(fs.readFileSync(path.join(ROOT, "scripts/scenario.json")));
const p = await getPoseidon();

const secrets = {
  recipient: BigInt(scenario.recipient_secret),
  decoy: BigInt(scenario.decoy_secret),
};
const keys = { recipient: keyOf(p, secrets.recipient), decoy: keyOf(p, secrets.decoy) };

// Replay payments the way the contract does.
const tree = await MerkleTree.create(scenario.depth);
const mine = [];
scenario.payments.forEach((pay, i) => {
  const r = {
    paymentId: BigInt(i + 1), // contract counter starts at 1
    period: BigInt(Math.floor(pay.timestamp / scenario.period_secs)),
    amount: BigInt(pay.amount),
    employerId: BigInt(pay.employer),
  };
  r.index = tree.insert(leafOf(p, { key: keys[pay.who], ...r }));
  if (pay.who === "recipient") mine.push(r);
});

const req = scenario.request;
const request = {
  threshold: req.threshold,
  periodStart: req.period_start,
  periodEnd: req.period_end,
  verifierId: req.verifier_id,
  challenge: req.challenge,
};
const picked = pickReceipts(mine, request);
if (!picked) throw new Error("scenario has no 3 consecutive periods with receipts");
const input = buildInput(p, { tree, secret: secrets.recipient, receipts: picked.receipts, request });

fs.mkdirSync(path.join(ROOT, "build"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "build/input.json"), JSON.stringify(input, null, 2));
console.log("root           ", input.root);
console.log("periods        ", input.period.join(", "));
console.log("sum of picked  ", picked.total.toString(), " threshold", req.threshold);

const t0 = Date.now();
const { proof, publicSignals } = await snarkjs.groth16.fullProve(
  input,
  artifactPath("income.wasm"),
  artifactPath("income.zkey"),
);
console.log(`proof generated in ${Date.now() - t0} ms`);

const vk = JSON.parse(fs.readFileSync(artifactPath("verification_key.json"), "utf8"));
if (!(await snarkjs.groth16.verify(vk, publicSignals, proof))) {
  throw new Error("snarkjs failed to verify its own proof");
}
console.log("snarkjs verify: OK (pinned VK)");

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(
  path.join(OUT, "proof.json"),
  JSON.stringify({ ...encodeProof(proof), public: encodePublic(publicSignals) }, null, 2) + "\n",
);
fs.writeFileSync(
  path.join(OUT, "expected.json"),
  JSON.stringify(
    {
      recipient_key: be32(keys.recipient),
      decoy_key: be32(keys.decoy),
      root: be32(tree.root()),
      nullifier: be32(BigInt(input.nullifier)),
      leaves: tree.leaves.map(be32),
    },
    null,
    2,
  ) + "\n",
);
console.log(`fixtures written to ${path.relative(ROOT, OUT)}`);
process.exit(0);
