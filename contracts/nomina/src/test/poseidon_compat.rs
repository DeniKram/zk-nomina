//! Poseidon in Soroban == Poseidon in circomlib(js) == Poseidon in the circuit.
//! Vectors: scripts/poseidon-vectors.mjs (arity 1, 2, 3, 5 incl. edge values).
extern crate std;

use soroban_poseidon::PoseidonSponge;
use soroban_sdk::{crypto::bn254::Bn254Fr, Env, Vec, U256};

use super::fixtures::{json, u256_hex, POSEIDON_VECTORS};

fn hash(env: &Env, inputs: &Vec<U256>) -> U256 {
    match inputs.len() {
        1 => PoseidonSponge::<2, Bn254Fr>::new(env).compute_hash(inputs),
        2 => PoseidonSponge::<3, Bn254Fr>::new(env).compute_hash(inputs),
        3 => PoseidonSponge::<4, Bn254Fr>::new(env).compute_hash(inputs),
        5 => PoseidonSponge::<6, Bn254Fr>::new(env).compute_hash(inputs),
        n => panic!("unsupported arity {n}"),
    }
}

#[test]
fn poseidon_matches_circomlib_all_arities() {
    let env = Env::default();
    env.cost_estimate().budget().reset_unlimited();
    let vectors = json(POSEIDON_VECTORS);
    let vectors = vectors.as_array().unwrap();
    assert!(vectors.len() >= 50);
    for (i, v) in vectors.iter().enumerate() {
        let mut inputs: Vec<U256> = Vec::new(&env);
        for x in v["inputs"].as_array().unwrap() {
            inputs.push_back(u256_hex(&env, x));
        }
        let expected = u256_hex(&env, &v["output"]);
        assert_eq!(hash(&env, &inputs), expected, "vector #{i} mismatch");
    }
}
