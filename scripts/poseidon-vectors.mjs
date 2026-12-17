// Writes Poseidon test vectors (circomlibjs) for the Rust compatibility test.
// Covers every arity the system uses: 1 (key), 2 (tree), 3 (nullifier), 5 (leaf),
// plus edge values near the field modulus.
// Usage: node scripts/poseidon-vectors.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getPoseidon, poseidonSync, FIELD_MODULUS } from "./lib/poseidon.mjs";
import { be32 } from "./lib/encode.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const p = await getPoseidon();

// deterministic pseudo-random field elements (xorshift, no deps)
let s = 0x9e3779b97f4a7c15n;
const rnd = () => {
  let acc = 0n;
  for (let i = 0; i < 4; i++) {
    s ^= (s << 13n) & 0xffffffffffffffffn;
    s ^= s >> 7n;
    s ^= (s << 17n) & 0xffffffffffffffffn;
    acc = (acc << 64n) | s;
  }
  return acc % FIELD_MODULUS;
};

const vectors = [];
for (const arity of [1, 2, 3, 5]) {
  const cases = [
    Array.from({ length: arity }, (_, i) => BigInt(i + 1)),
    Array.from({ length: arity }, () => 0n),
    Array.from({ length: arity }, () => FIELD_MODULUS - 1n),
  ];
  for (let k = 0; k < 10; k++) cases.push(Array.from({ length: arity }, rnd));
  for (const inputs of cases) {
    vectors.push({ inputs: inputs.map(be32), output: be32(poseidonSync(p, inputs)) });
  }
}

const out = path.join(ROOT, "contracts/nomina/test_fixtures/poseidon_vectors.json");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(vectors, null, 2));
console.log(`${vectors.length} vectors -> ${path.relative(ROOT, out)}`);
process.exit(0);
