use soroban_sdk::{contracttype, Address, Env, IntoVal, TryFromVal, Val, U256};

// ~30 days / ~1 year in ledgers (5s ledgers)
pub const INSTANCE_BUMP_THRESHOLD: u32 = 518_400;
pub const INSTANCE_BUMP_TO: u32 = 6_307_200;
pub const PERSISTENT_BUMP_THRESHOLD: u32 = 518_400;
pub const PERSISTENT_BUMP_TO: u32 = 6_307_200;

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    // ---- instance ----
    Admin,
    Token,
    PeriodSecs,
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

pub fn bump_instance(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(INSTANCE_BUMP_THRESHOLD, INSTANCE_BUMP_TO);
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
    let v = env.storage().persistent().get(key);
    if v.is_some() {
        env.storage()
            .persistent()
            .extend_ttl(key, PERSISTENT_BUMP_THRESHOLD, PERSISTENT_BUMP_TO);
    }
    v
}

pub fn has_p(env: &Env, key: &DataKey) -> bool {
    env.storage().persistent().has(key)
}

pub fn set_p<V: IntoVal<Env, Val>>(env: &Env, key: &DataKey, val: &V) {
    env.storage().persistent().set(key, val);
    env.storage()
        .persistent()
        .extend_ttl(key, PERSISTENT_BUMP_THRESHOLD, PERSISTENT_BUMP_TO);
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
