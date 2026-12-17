use soroban_sdk::{contractevent, Address, U256};

/// Emitted on every payroll payment. Everything here is already public via the
/// token transfer itself; the event lets wallets rebuild their Merkle paths and
/// lets the Privacy Risk Analyzer compute anonymity sets.
#[contractevent(topics = ["nomina", "payment"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PaymentRecorded {
    #[topic]
    pub recipient: Address,
    pub employer_id: u32,
    pub amount: i128,
    pub period: u32,
    pub payment_id: u32,
    pub index: u32,
    pub leaf: U256,
    pub root: U256,
}

#[contractevent(topics = ["nomina", "request"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RequestCreated {
    #[topic]
    pub request_id: u64,
    pub verifier: Address,
    pub threshold: u64,
    pub period_start: u32,
    pub period_end: u32,
}

#[contractevent(topics = ["nomina", "verified"])]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct IncomeVerified {
    #[topic]
    pub request_id: u64,
    pub verifier: Address,
}
