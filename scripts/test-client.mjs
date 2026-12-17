// Offline test of the wallet-side pipeline used by testnet-e2e.mjs:
// contract-shaped events (real XDR) -> decode -> rebuild tree -> pick receipts
// -> build input -> Groth16 proof with PINNED artifacts -> verify with pinned VK.
// No network. Usage: node scripts/test-client.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import * as snarkjs from "snarkjs";
import { Keypair, nativeToScVal, xdr } from "@stellar/stellar-sdk";
import { decodePaymentEvent, rebuildTree } from "./testnet/events.mjs";
import { fromReceipt } from "./testnet/receipts.mjs";
import { cpu, expectContractError } from "./testnet/nomina.mjs";
import { MerkleTree } from "./lib/tree.mjs";
import { getPoseidon } from "./lib/poseidon.mjs";
import { artifactPath, verifyArtifacts } from "./lib/artifacts.mjs";
import { buildInput, keyOf, leafOf, pickReceipts } from "./lib/witness.mjs";

verifyArtifacts();
const p = await getPoseidon();
const me = Keypair.random().publicKey();
const other = Keypair.random().publicKey();
const secret = 123456789n;
const keys = { [me]: keyOf(p, secret), [other]: keyOf(p, 987n) };

// Emulate the contract: compute leaf + root exactly as `pay` does, emit event XDR.
const shadow = await MerkleTree.create(12);
const events = [];
let pid = 0;
function pay(to, amount, period, employerId) {
  const r = { amount: BigInt(amount), period: BigInt(period), employerId: BigInt(employerId), paymentId: BigInt(++pid) };
  const leaf = leafOf(p, { key: keys[to], ...r });
  const index = shadow.insert(leaf);
  const entry = (k, v) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(k), val: v });
  const value = xdr.ScVal.scvMap([ // contract map data, keys sorted
    entry("amount", nativeToScVal(r.amount, { type: "i128" })),
    entry("employer_id", nativeToScVal(Number(employerId), { type: "u32" })),
    entry("index", nativeToScVal(index, { type: "u32" })),
    entry("leaf", nativeToScVal(leaf, { type: "u256" })),
    entry("payment_id", nativeToScVal(Number(r.paymentId), { type: "u32" })),
    entry("period", nativeToScVal(Number(period), { type: "u32" })),
    entry("root", nativeToScVal(shadow.root(), { type: "u256" })),
  ]);
  const topic = [xdr.ScVal.scvSymbol("nomina"), xdr.ScVal.scvSymbol("payment"), nativeToScVal(to, { type: "address" })];
  // round-trip through XDR like the RPC response
  events.push({
    topic: topic.map((t) => xdr.ScVal.fromXDR(t.toXDR("base64"), "base64")),
    value: xdr.ScVal.fromXDR(value.toXDR("base64"), "base64"),
    txHash: "00",
  });
}
const U = 10_000_000n;
pay(me, 1200n * U, 500, 1);
pay(other, 5000n * U, 500, 2);
pay(me, 900n * U, 501, 2);
pay(me, 300n * U, 501, 3);
pay(me, 1500n * U, 502, 3);

const decoded = events.map(decodePaymentEvent);
assert.equal(decoded[0].recipient, me);
assert.equal(decoded[1].amount, 5000n * U);
const tree = await rebuildTree(decoded);
assert.equal(tree.root(), shadow.root());

// Same tree from the on-chain receipt log (contract.Client decodes the struct
// with snake_case keys; u32 -> number, i128/u256 -> bigint).
const receiptStructs = decoded.map((e) => ({
  recipient: e.recipient,
  employer_id: Number(e.employerId),
  amount: e.amount,
  period: Number(e.period),
  payment_id: Number(e.paymentId),
  leaf: e.leaf,
}));
const fromLog = receiptStructs.map((r, i) => fromReceipt(r, i));
assert.equal((await rebuildTree(fromLog)).root(), shadow.root());

const mine = fromLog.filter((e) => e.recipient === me);
const picked = pickReceipts(mine, { periodStart: 500, periodEnd: 502 });
assert.deepEqual(picked.receipts.map((r) => Number(r.amount / U)), [1200, 900, 1500]); // 300 skipped (smaller, same period)

const request = { threshold: 3000n * U, periodStart: 500, periodEnd: 502, verifierId: 1, challenge: 31337n };
const input = buildInput(p, { tree, secret, receipts: picked.receipts, request });
const { proof, publicSignals } = await snarkjs.groth16.fullProve(input, artifactPath("income.wasm"), artifactPath("income.zkey"));
const vk = JSON.parse(fs.readFileSync(artifactPath("verification_key.json"), "utf8"));
assert.ok(await snarkjs.groth16.verify(vk, publicSignals, proof));
// expectContractError accepts ONLY the exact contract error.
const fake = (behaviour) => ({
  m: async () => {
    if (behaviour === "timeout") throw new Error("RPC timed out");
    if (behaviour === "ok") return { simulation: { result: {} } };
    return { simulation: { error: `HostError: Error(Contract, #${behaviour})` } };
  },
});
assert.equal(await expectContractError(fake(14), "m", {}, 14), "Error(Contract, #14)");
await assert.rejects(expectContractError(fake(16), "m", {}, 14), /got #16/);
await assert.rejects(expectContractError(fake("timeout"), "m", {}, 14), /non-contract failure/);
await assert.rejects(expectContractError(fake("ok"), "m", {}, 14), /simulation succeeded/);
// cpu(): SDK 17 xdr fields are properties
assert.equal(cpu({ simulationData: { transactionData: { resources: { instructions: 1234 } } } }), 1234);

console.log("client pipeline OK: XDR events + on-chain receipts -> tree -> picked [1200, 900, 1500] -> proof verified with pinned VK");
process.exit(0);
