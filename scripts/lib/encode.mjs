// Encodes snarkjs Groth16 artifacts into the byte layout Soroban's BN254
// host functions expect (soroban-sdk crypto::bn254):
//   G1  (64 B) = be32(X) || be32(Y)
//   G2 (128 B) = be32(X.c1) || be32(X.c0) || be32(Y.c1) || be32(Y.c0)
//   Fr  (32 B) = be32(value)
// snarkjs JSON: G1 = [x, y, "1"], G2 = [[x.c0, x.c1], [y.c0, y.c1], ["1","0"]]
// NOTE the c1||c0 order for G2 — the classic source of "valid proof fails on-chain".

export function be32(v) {
  const n = BigInt(v);
  if (n < 0n || n >= 1n << 256n) throw new Error(`out of range: ${v}`);
  return n.toString(16).padStart(64, "0");
}

export function g1(p) {
  if (BigInt(p[2]) !== 1n) throw new Error("G1 point not affine-normalized");
  return be32(p[0]) + be32(p[1]);
}

export function g2(p) {
  if (BigInt(p[2][0]) !== 1n || BigInt(p[2][1]) !== 0n) {
    throw new Error("G2 point not affine-normalized");
  }
  return be32(p[0][1]) + be32(p[0][0]) + be32(p[1][1]) + be32(p[1][0]);
}

export function encodeVk(vk) {
  if (vk.protocol !== "groth16" || vk.curve !== "bn128") {
    throw new Error(`expected groth16/bn128, got ${vk.protocol}/${vk.curve}`);
  }
  return {
    alpha: g1(vk.vk_alpha_1),
    beta: g2(vk.vk_beta_2),
    gamma: g2(vk.vk_gamma_2),
    delta: g2(vk.vk_delta_2),
    ic: vk.IC.map(g1),
  };
}

export function encodeProof(proof) {
  return { a: g1(proof.pi_a), b: g2(proof.pi_b), c: g1(proof.pi_c) };
}

export function encodePublic(publicSignals) {
  return publicSignals.map(be32);
}
