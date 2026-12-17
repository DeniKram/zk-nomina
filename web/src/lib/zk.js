// Zero-knowledge side, entirely in the browser:
//  - the secret (never leaves this device; only K = Poseidon(secret) goes on-chain)
//  - Merkle tree rebuilt from the contract's on-chain receipt log
//  - Groth16 proving with the PINNED artifacts (same SHA-256 as the repo)
// Shared logic is imported from scripts/lib (the same modules the tests cover).
import * as snarkjs from "snarkjs";
import { Buffer } from "buffer";
import { getPoseidon } from "../../../scripts/lib/poseidon.mjs";
import { MerkleTree } from "../../../scripts/lib/tree.mjs";
import { buildInput, keyOf, pickReceipts } from "../../../scripts/lib/witness.mjs";
import { encodeProof } from "../../../scripts/lib/encode.mjs";
import { allReceipts } from "../../../scripts/testnet/receipts.mjs";
import { contract } from "@stellar/stellar-sdk";
import { config } from "./config.js";

const DEPTH = 12;
const artifact = (name) => new URL(`./artifacts/${name}`, document.baseURI).href;

// ---------------------------------------------------------------- secret
const secretKey = (address) => `nomina.secret.${config().contractId}.${address}`;

export function loadSecret(address) {
  const s = localStorage.getItem(secretKey(address));
  return s ? BigInt(s) : null;
}

export function newSecret(address) {
  const bytes = crypto.getRandomValues(new Uint8Array(31)); // < 2^248 < field modulus
  const s = BigInt("0x" + [...bytes].map((b) => b.toString(16).padStart(2, "0")).join(""));
  localStorage.setItem(secretKey(address), s.toString());
  return s;
}

export function importSecret(address, text) {
  const data = JSON.parse(text);
  if (data.address !== address) throw new Error(`backup belongs to ${data.address}`);
  if (data.contractId !== config().contractId) throw new Error("backup is for another contract");
  localStorage.setItem(secretKey(address), BigInt(data.secret).toString());
  return BigInt(data.secret);
}

export function backupBlob(address, secret) {
  const data = { app: "zk-nomina", contractId: config().contractId, address, secret: secret.toString() };
  return new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
}

export async function keyFor(secret) {
  return keyOf(await getPoseidon(), secret);
}

// ---------------------------------------------------------------- receipts / tree
export async function readClient() {
  const c = config();
  return contract.Client.from({ contractId: c.contractId, rpcUrl: c.rpcUrl, networkPassphrase: c.networkPassphrase });
}

export async function loadReceipts() {
  return allReceipts(await readClient());
}

export async function buildTree(receipts) {
  const tree = await MerkleTree.create(DEPTH);
  receipts.forEach((r, i) => {
    if (r.index !== i) throw new Error(`receipt gap at ${i}`);
    tree.insert(r.leaf);
  });
  return tree;
}

export { pickReceipts };

// ---------------------------------------------------------------- proving
/**
 * Proves the request. Returns submit_proof args + timing.
 * request: on-chain Request struct (snake_case) + its id.
 */
export async function prove({ secret, receipts, tree, picked, request, requestId }) {
  const p = await getPoseidon();
  const input = buildInput(p, {
    tree,
    secret,
    receipts: picked,
    request: {
      threshold: BigInt(request.threshold),
      periodStart: Number(request.period_start),
      periodEnd: Number(request.period_end),
      verifierId: Number(request.verifier_id),
      challenge: BigInt(request.challenge),
    },
  });
  const t0 = performance.now();
  const { proof, publicSignals } = await snarkjs.groth16.fullProve(input, artifact("income.wasm"), artifact("income.zkey"));
  const ms = Math.round(performance.now() - t0);
  const vk = await (await fetch(artifact("verification_key.json"))).json();
  if (!(await snarkjs.groth16.verify(vk, publicSignals, proof))) throw new Error("local verification failed");
  const e = encodeProof(proof);
  return {
    ms,
    args: {
      request_id: BigInt(requestId),
      root: tree.root(),
      nullifier: BigInt(input.nullifier),
      proof: { a: Buffer.from(e.a, "hex"), b: Buffer.from(e.b, "hex"), c: Buffer.from(e.c, "hex") },
    },
  };
}
