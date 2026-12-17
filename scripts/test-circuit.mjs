// Negative tests for circuits/income.circom (statement B).
// Each case builds a witness with the PINNED income.wasm; invalid statements
// must fail witness generation (a constraint is violated).
//
// Usage: node scripts/test-circuit.mjs
import assert from "node:assert/strict";
import * as snarkjs from "snarkjs";
import { getPoseidon } from "./lib/poseidon.mjs";
import { MerkleTree } from "./lib/tree.mjs";
import { artifactPath, verifyArtifacts } from "./lib/artifacts.mjs";
import { buildInput, keyOf, leafOf, pickReceipts } from "./lib/witness.mjs";

verifyArtifacts();
const p = await getPoseidon();
const WASM = artifactPath("income.wasm");

const SECRET = 4242n;
const OTHER = 777n;
const me = keyOf(p, SECRET);
const other = keyOf(p, OTHER);

// Tree: my receipts in periods 100, 101, 101 (two clients), 102, 104; one stranger receipt.
const tree = await MerkleTree.create(12);
const R = {};
let pid = 0;
const add = (name, key, amount, period, employerId) => {
  const r = { paymentId: BigInt(++pid), amount: BigInt(amount), period: BigInt(period), employerId: BigInt(employerId) };
  r.index = tree.insert(leafOf(p, { key, ...r }));
  R[name] = r;
};
add("m100", me, 1_000, 100, 1);
add("s100", other, 9_000, 100, 2);
add("m101a", me, 1_000, 101, 1);
add("m101b", me, 500, 101, 3);
add("m102", me, 1_000, 102, 1);
add("m104", me, 1_000, 104, 1);
add("s101", other, 9_000, 101, 2);
add("s102", other, 9_000, 102, 2);

const baseReq = { threshold: 3_000, periodStart: 100, periodEnd: 104, verifierId: 1, challenge: 99n };

async function witnessOk(input) {
  // The witness calculator prints "ERROR: 4 ..." for violated constraints —
  // expected here, so silence it while computing.
  const saved = [console.log, console.error];
  console.log = console.error = () => {};
  try {
    await snarkjs.wtns.calculate(input, WASM, { type: "mem" });
    return true;
  } catch {
    return false;
  } finally {
    [console.log, console.error] = saved;
  }
}

const cases = [];
const ok = (name, mk) => cases.push({ name, mk, expect: true });
const bad = (name, mk) => cases.push({ name, mk, expect: false });
const inp = ({ secret = SECRET, receipts, req = {} }) =>
  buildInput(p, { tree, secret, receipts, request: { ...baseReq, ...req } });

ok("valid: 3 consecutive periods, sum == threshold", () => inp({ receipts: [R.m100, R.m101a, R.m102] }));
ok("valid: threshold below sum", () => inp({ receipts: [R.m100, R.m101a, R.m102], req: { threshold: 1 } }));
bad("threshold = sum + 1", () => inp({ receipts: [R.m100, R.m101a, R.m102], req: { threshold: 3_001 } }));
bad("two receipts in the same period", () => inp({ receipts: [R.m100, R.m101a, R.m101b] }));
bad("non-consecutive periods (100, 101, 102 -> 101, 102, 104)", () => inp({ receipts: [R.m101a, R.m102, R.m104] }));
bad("same receipt counted twice", () => inp({ receipts: [R.m100, R.m100, R.m101a] }));
bad("periods in reverse order", () => inp({ receipts: [R.m102, R.m101a, R.m100] }));
bad("receipt outside window", () => inp({ receipts: [R.m100, R.m101a, R.m102], req: { periodStart: 101 } }));
bad("someone else's receipts", () => inp({ receipts: [R.s100, R.s101, R.s102] }));
bad("wrong secret for my receipts", () => inp({ secret: OTHER, receipts: [R.m100, R.m101a, R.m102] }));
bad("nullifier for another challenge", () => {
  const i = inp({ receipts: [R.m100, R.m101a, R.m102] });
  i.challenge = "100";
  return i;
});
bad("nullifier for another verifier", () => {
  const i = inp({ receipts: [R.m100, R.m101a, R.m102] });
  i.verifierId = "2";
  return i;
});
bad("non-binary Merkle path bit", () => {
  const i = inp({ receipts: [R.m100, R.m101a, R.m102] });
  i.pathIndices[0][0] = "2";
  return i;
});
bad("forged amount (leaf mismatch)", () => {
  const i = inp({ receipts: [R.m100, R.m101a, R.m102] });
  i.amount[0] = "100000";
  return i;
});
bad("amount >= 2^64 (range check)", () => {
  const i = inp({ receipts: [R.m100, R.m101a, R.m102] });
  i.amount[0] = (1n << 64n).toString();
  return i;
});

// pickReceipts must choose a valid consecutive run with the best total.
const picked = pickReceipts([R.m100, R.m101a, R.m101b, R.m102, R.m104], baseReq);
assert.deepEqual(picked.receipts.map((r) => Number(r.period)), [100, 101, 102]);
assert.equal(picked.total, 3_000n);
assert.equal(pickReceipts([R.m100, R.m102, R.m104], baseReq), null);

let failed = 0;
for (const c of cases) {
  const got = await witnessOk(c.mk());
  const pass = got === c.expect;
  if (!pass) failed++;
  console.log(`${pass ? "PASS" : "FAIL"}  ${c.expect ? "accept" : "reject"}  ${c.name}`);
}
console.log(`\n${cases.length - failed}/${cases.length} circuit cases + pickReceipts checks`);
process.exit(failed ? 1 : 0);
