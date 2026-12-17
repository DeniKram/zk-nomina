use soroban_sdk::{contracttype, Address, Env, IntoVal, TryFromVal, Val, U256};

// TTL policy: the contract never extends TTL implicitly. New entries get the
// network's minimum TTL; extending is an explicit, paid action (`extend_ttl`
// or `stellar contract extend`). Implicit bumps on every call made deploy cost
// ~617 test XLM: extending the instance also extends the 66 KB Wasm code, and
// rent = size x ledgers. Reads therefore never write.

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    // ---- instance ----
    Admin,
    Token,
    PeriodSecs,
    OpenPayers,
    Vk,
    NextPaymentId,
    NextEmployerId,
    NextVerifierId,
    NextRequestId,
    // Merkle tree state
    NextIndex,
    Zeros,
    Filled,
    Roots,
    RootIdx,
    // ---- persistent ----
    Employer(Address),
    RecipientKey(Address),
    KeyOwner(U256),
    VerifierId(Address),
    Request(u64),
    ChallengeUsed(U256),
    /// Receipts stored in pages of receipts::PAGE_SIZE (index / PAGE_SIZE).
    ReceiptPage(u32),
}

pub fn get_inst<V: TryFromVal<Env, Val>>(env: &Env, key: &DataKey) -> V {
    env.storage()
        .instance()
        .get(key)
        .expect("instance key missing")
}

pub fn set_inst<V: IntoVal<Env, Val>>(env: &Env, key: &DataKey, val: &V) {
    env.storage().instance().set(key, val);
}

pub fn get_p<V: TryFromVal<Env, Val>>(env: &Env, key: &DataKey) -> Option<V> {
    env.storage().persistent().get(key)
}

pub fn has_p(env: &Env, key: &DataKey) -> bool {
    env.storage().persistent().has(key)
}

pub fn set_p<V: IntoVal<Env, Val>>(env: &Env, key: &DataKey, val: &V) {
    env.storage().persistent().set(key, val);
}

/// Extends a persistent entry if it exists (used by `extend_ttl`).
pub fn extend_p(env: &Env, key: &DataKey, ledgers: u32) {
    if env.storage().persistent().has(key) {
        env.storage().persistent().extend_ttl(key, ledgers, ledgers);
    }
}

/// Increments a u32/u64-style counter stored in instance storage, returns the old value.
pub fn next_u32(env: &Env, key: &DataKey) -> u32 {
    let v: u32 = get_inst(env, key);
    set_inst(env, key, &(v + 1));
    v
}

pub fn next_u64(env: &Env, key: &DataKey) -> u64 {
    let v: u64 = get_inst(env, key);
    set_inst(env, key, &(v + 1));
    v
}
