use soroban_sdk::{contracttype, Address, BytesN, Vec, U256};

/// Groth16 verifying key in Soroban BN254 encoding (see scripts/lib/encode.mjs).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct VerifyingKey {
    pub alpha: BytesN<64>,
    pub beta: BytesN<128>,
    pub gamma: BytesN<128>,
    pub delta: BytesN<128>,
    /// IC[0] + one point per public input.
    pub ic: Vec<BytesN<64>>,
}

/// Groth16 proof (A in G1, B in G2, C in G1).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Proof {
    pub a: BytesN<64>,
    pub b: BytesN<128>,
    pub c: BytesN<64>,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum RequestStatus {
    Pending,
    Verified,
}

/// A verifier's (e.g. landlord's) request: "prove you earned >= threshold
/// between period_start and period_end". Single use, expires.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Request {
    pub verifier: Address,
    pub verifier_id: u32,
    pub threshold: u64,
    pub period_start: u32,
    pub period_end: u32,
    pub challenge: U256,
    pub expires_at: u64,
    pub status: RequestStatus,
}

/// One payroll receipt as stored on-chain (all fields are already public via
/// the token transfer). Wallets rebuild the Merkle tree from these, so the
/// app keeps working after RPC event retention expires.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Receipt {
    pub recipient: Address,
    pub employer_id: u32,
    pub amount: i128,
    pub period: u32,
    pub payment_id: u32,
    pub leaf: U256,
}
