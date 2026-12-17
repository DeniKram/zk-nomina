//! Loads JSON fixtures produced by scripts/*.mjs.
extern crate std;

use serde_json::Value;
use soroban_sdk::{BytesN, Env, Vec, U256};
use std::string::{String, ToString};

use crate::types::{Proof, VerifyingKey};

pub const SCENARIO: &str = include_str!("../../../../scripts/scenario.json");
pub const VK: &str = include_str!("../../test_fixtures/vk.json");
pub const PROOF: &str = include_str!("../../test_fixtures/proof.json");
pub const EXPECTED: &str = include_str!("../../test_fixtures/expected.json");
pub const POSEIDON_VECTORS: &str = include_str!("../../test_fixtures/poseidon_vectors.json");

pub fn json(s: &str) -> Value {
    serde_json::from_str(s).expect("bad fixture json")
}

pub fn hex_bytes<const N: usize>(hex: &str) -> [u8; N] {
    assert_eq!(hex.len(), N * 2, "hex length mismatch for {hex}");
    let mut out = [0u8; N];
    for i in 0..N {
        out[i] = u8::from_str_radix(&hex[2 * i..2 * i + 2], 16).unwrap();
    }
    out
}

pub fn bytes_n<const N: usize>(env: &Env, v: &Value) -> BytesN<N> {
    BytesN::from_array(env, &hex_bytes::<N>(v.as_str().unwrap()))
}

pub fn u256_hex(env: &Env, v: &Value) -> U256 {
    let arr = hex_bytes::<32>(v.as_str().unwrap());
    U256::from_be_bytes(env, &soroban_sdk::Bytes::from_array(env, &arr))
}

/// Decimal string -> U256 (values used here fit in u128).
pub fn u256_dec(env: &Env, v: &Value) -> U256 {
    let s: String = v.as_str().map(String::from).unwrap_or_else(|| v.to_string());
    U256::from_u128(env, s.parse::<u128>().unwrap())
}

pub fn load_vk(env: &Env) -> VerifyingKey {
    let v = json(VK);
    let mut ic: Vec<BytesN<64>> = Vec::new(env);
    for p in v["ic"].as_array().unwrap() {
        ic.push_back(bytes_n::<64>(env, p));
    }
    VerifyingKey {
        alpha: bytes_n(env, &v["alpha"]),
        beta: bytes_n(env, &v["beta"]),
        gamma: bytes_n(env, &v["gamma"]),
        delta: bytes_n(env, &v["delta"]),
        ic,
    }
}

pub fn load_proof(env: &Env) -> Proof {
    let v = json(PROOF);
    Proof {
        a: bytes_n(env, &v["a"]),
        b: bytes_n(env, &v["b"]),
        c: bytes_n(env, &v["c"]),
    }
}
