//! Groth16 verifier over BN254 using Soroban host functions (Protocol 25+).
//!
//! Checks  e(A, B) = e(alpha, beta) * e(vk_x, gamma) * e(C, delta)
//! as      e(-A, B) * e(alpha, beta) * e(vk_x, gamma) * e(C, delta) == 1
//! where   vk_x = IC[0] + sum_i input_i * IC[i+1]
use soroban_sdk::{
    crypto::bn254::{Bn254Fr, Bn254G1Affine, Bn254G2Affine},
    vec, Env, Vec, U256,
};

use crate::types::{Proof, VerifyingKey};

/// BN254 scalar field modulus r.
pub fn field_modulus(env: &Env) -> U256 {
    U256::from_parts(
        env,
        0x30644e72e131a029,
        0xb85045b68181585d,
        0x2833e84879b97091,
        0x43e1f593f0000001,
    )
}

pub fn is_field_element(env: &Env, x: &U256) -> bool {
    x < &field_modulus(env)
}

/// Returns false on a wrong proof. Malformed points (not on curve / wrong
/// subgroup) make the host trap, which also fails the transaction.
pub fn verify(env: &Env, vk: &VerifyingKey, proof: &Proof, public_inputs: &Vec<U256>) -> bool {
    if vk.ic.len() != public_inputs.len() + 1 {
        return false;
    }
    let bn = env.crypto().bn254();

    let mut vk_x = Bn254G1Affine::from_bytes(vk.ic.get(0).unwrap());
    for i in 0..public_inputs.len() {
        let input = public_inputs.get(i).unwrap();
        if !is_field_element(env, &input) {
            return false;
        }
        let point = Bn254G1Affine::from_bytes(vk.ic.get(i + 1).unwrap());
        let term = bn.g1_mul(&point, &Bn254Fr::from_u256(input));
        vk_x = bn.g1_add(&vk_x, &term);
    }

    let neg_a = -Bn254G1Affine::from_bytes(proof.a.clone());
    let g1 = vec![
        env,
        neg_a,
        Bn254G1Affine::from_bytes(vk.alpha.clone()),
        vk_x,
        Bn254G1Affine::from_bytes(proof.c.clone()),
    ];
    let g2 = vec![
        env,
        Bn254G2Affine::from_bytes(proof.b.clone()),
        Bn254G2Affine::from_bytes(vk.beta.clone()),
        Bn254G2Affine::from_bytes(vk.gamma.clone()),
        Bn254G2Affine::from_bytes(vk.delta.clone()),
    ];
    bn.pairing_check(g1, g2)
}
