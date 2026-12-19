//! Locks the ScVal encoding of the storage keys that scripts/keep-alive.mjs
//! builds by hand: ExtendFootprintTTL needs the exact ledger keys, and the
//! contract's `extend_ttl` does not cover `Request` entries.
extern crate std;
use crate::storage::DataKey;
use std::format;
use soroban_sdk::xdr::{Limits, ScVal, WriteXdr};
use soroban_sdk::{Env, IntoVal, TryFromVal, Val};

fn hex(env: &Env, k: DataKey) -> std::string::String {
    let v: Val = k.into_val(env);
    let sc = ScVal::try_from_val(env, &v).unwrap();
    sc.to_xdr(Limits::none()).unwrap().iter().map(|b| format!("{b:02x}")).collect()
}

#[test]
fn data_key_xdr_matches_keep_alive_script() {
    let env = Env::default();
    // the same hex is asserted for dataKeyScVal() in scripts/test-keep-alive.mjs
    assert_eq!(hex(&env, DataKey::Request(7)), "0000001000000001000000020000000f000000075265717565737400000000050000000000000007");
    assert_eq!(hex(&env, DataKey::ReceiptPage(3)), "0000001000000001000000020000000f0000000b5265636569707450616765000000000300000003");
}
