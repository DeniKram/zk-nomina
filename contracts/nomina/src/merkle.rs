//! Incremental (append-only) Poseidon Merkle tree, Tornado-style.
//! Mirror implementations: circuits/lib/merkle.circom, scripts/lib/tree.mjs.
//!   zeros[0] = 0, zeros[i+1] = H(zeros[i], zeros[i]), H = Poseidon(2) / BN254.
use soroban_poseidon::PoseidonSponge;
use soroban_sdk::{crypto::bn254::Bn254Fr, vec, Env, Vec, U256};

use crate::errors::Error;
use crate::storage::{get_inst, set_inst, DataKey};

pub const DEPTH: u32 = 12; // 4096 receipts — must match circuits/income.circom
pub const ROOT_HISTORY: u32 = 30; // proofs against any of the last 30 roots are accepted

type Sponge2 = PoseidonSponge<3, Bn254Fr>;

fn hash2(env: &Env, sponge: &mut Sponge2, l: &U256, r: &U256) -> U256 {
    sponge.compute_hash(&vec![env, l.clone(), r.clone()])
}

pub fn init(env: &Env) {
    let mut sponge = Sponge2::new(env);
    let mut zeros: Vec<U256> = Vec::new(env);
    let mut z = U256::from_u32(env, 0);
    zeros.push_back(z.clone());
    for _ in 0..DEPTH {
        z = hash2(env, &mut sponge, &z, &z);
        zeros.push_back(z.clone());
    }
    let mut filled: Vec<U256> = Vec::new(env);
    for i in 0..DEPTH {
        filled.push_back(zeros.get(i).unwrap());
    }
    set_inst(env, &DataKey::Zeros, &zeros);
    set_inst(env, &DataKey::Filled, &filled);
    set_inst(env, &DataKey::Roots, &vec![env, zeros.get(DEPTH).unwrap()]);
    set_inst(env, &DataKey::RootIdx, &0u32);
    set_inst(env, &DataKey::NextIndex, &0u32);
}

/// Appends a leaf, returns its index. Costs DEPTH Poseidon hashes.
pub fn insert(env: &Env, leaf: U256) -> Result<u32, Error> {
    let index: u32 = get_inst(env, &DataKey::NextIndex);
    if index >= (1u32 << DEPTH) {
        return Err(Error::TreeFull);
    }
    let zeros: Vec<U256> = get_inst(env, &DataKey::Zeros);
    let mut filled: Vec<U256> = get_inst(env, &DataKey::Filled);
    let mut sponge = Sponge2::new(env);

    let mut cur = leaf;
    let mut idx = index;
    for level in 0..DEPTH {
        let (l, r) = if idx & 1 == 0 {
            filled.set(level, cur.clone());
            (cur.clone(), zeros.get(level).unwrap())
        } else {
            (filled.get(level).unwrap(), cur.clone())
        };
        cur = hash2(env, &mut sponge, &l, &r);
        idx >>= 1;
    }

    let mut roots: Vec<U256> = get_inst(env, &DataKey::Roots);
    let root_idx: u32 = get_inst(env, &DataKey::RootIdx);
    let new_idx = (root_idx + 1) % ROOT_HISTORY;
    if roots.len() < ROOT_HISTORY {
        roots.push_back(cur);
    } else {
        roots.set(new_idx, cur);
    }
    set_inst(env, &DataKey::Roots, &roots);
    set_inst(env, &DataKey::RootIdx, &new_idx);
    set_inst(env, &DataKey::Filled, &filled);
    set_inst(env, &DataKey::NextIndex, &(index + 1));
    Ok(index)
}

pub fn current_root(env: &Env) -> U256 {
    let roots: Vec<U256> = get_inst(env, &DataKey::Roots);
    let idx: u32 = get_inst(env, &DataKey::RootIdx);
    roots.get(idx).unwrap()
}

pub fn is_known_root(env: &Env, root: &U256) -> bool {
    let roots: Vec<U256> = get_inst(env, &DataKey::Roots);
    roots.iter().any(|r| &r == root)
}
