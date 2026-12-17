// Poseidon over BN254, circomlib-compatible (same params as soroban-poseidon).
import { buildPoseidon } from "circomlibjs";

let _poseidon = null;

export async function getPoseidon() {
  if (!_poseidon) _poseidon = await buildPoseidon();
  return _poseidon;
}

/** Hash an array of bigints (1..5 inputs) -> bigint field element. */
export async function poseidon(inputs) {
  const p = await getPoseidon();
  return p.F.toObject(p(inputs.map((x) => BigInt(x))));
}

/** Synchronous variant once getPoseidon() has been awaited. */
export function poseidonSync(p, inputs) {
  return p.F.toObject(p(inputs.map((x) => BigInt(x))));
}

export const FIELD_MODULUS =
  21888242871839275222246405745257275088548364400416034343698204186575808495617n;
