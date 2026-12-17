//! Who must sign what. `mock_all_auths` records every require_auth; we assert
//! that each entry point demands exactly the expected signer — and that
//! `submit_proof` demands nobody (so the recipient's wallet never appears).
extern crate std;

use soroban_sdk::{
    testutils::{Address as _, AuthorizedFunction, Ledger},
    token::StellarAssetClient,
    Address, Env, IntoVal, Symbol, U256,
};

use super::fixtures::*;
use crate::{Error, Nomina, NominaClient};

/// Returns (signer, function name) of the top-level auths of the last call.
fn last_auths(env: &Env) -> std::vec::Vec<(Address, Symbol)> {
    env.auths()
        .into_iter()
        .map(|(addr, inv)| match inv.function {
            AuthorizedFunction::Contract((_, name, _)) => (addr, name),
            _ => panic!("unexpected non-contract auth"),
        })
        .collect()
}

fn sym(env: &Env, s: &str) -> Symbol {
    Symbol::new(env, s)
}

#[test]
fn each_call_requires_the_right_signer() {
    let env = Env::default();
    env.mock_all_auths();
    env.cost_estimate().budget().reset_unlimited();

    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let id = env.register(Nomina, (admin.clone(), sac.address(), 60u64, load_vk(&env), false));
    let c = NominaClient::new(&env, &id);

    let employer = Address::generate(&env);
    c.add_employer(&employer);
    assert_eq!(last_auths(&env), [(admin.clone(), sym(&env, "add_employer"))]);

    let recipient = Address::generate(&env);
    c.register(&recipient, &U256::from_u32(&env, 7));
    assert_eq!(last_auths(&env), [(recipient.clone(), sym(&env, "register"))]);

    StellarAssetClient::new(&env, &sac.address()).mint(&employer, &1_000);
    env.ledger().set_timestamp(6_000);
    c.pay(&employer, &recipient, &100);
    // employer signs `pay`; the token transfer is a sub-invocation of that same auth
    let auths = env.auths();
    assert_eq!(auths.len(), 1);
    assert_eq!(auths[0].0, employer);
    assert_eq!(
        auths[0].1.function,
        AuthorizedFunction::Contract((
            id.clone(),
            sym(&env, "pay"),
            (employer.clone(), recipient.clone(), 100i128).into_val(&env)
        ))
    );
    assert_eq!(auths[0].1.sub_invocations.len(), 1, "token transfer must be authorized by the employer");

    let landlord = Address::generate(&env);
    c.create_request(&landlord, &50, &0, &1_000, &U256::from_u32(&env, 1), &60);
    assert_eq!(last_auths(&env), [(landlord, sym(&env, "create_request"))]);
}

#[test]
fn submit_proof_requires_no_signature() {
    // Uses the full scenario + real proof from the e2e fixtures.
    let env = Env::default();
    env.mock_all_auths();
    env.cost_estimate().budget().reset_unlimited();
    let sc = json(SCENARIO);
    let ex = json(EXPECTED);

    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let id = env.register(
        Nomina,
        (admin, sac.address(), sc["period_secs"].as_u64().unwrap(), load_vk(&env), false),
    );
    let c = NominaClient::new(&env, &id);
    let mut employers = std::vec::Vec::new();
    for _ in 0..3 {
        let e = Address::generate(&env);
        c.add_employer(&e);
        StellarAssetClient::new(&env, &sac.address()).mint(&e, &1_000_000_000_000);
        employers.push(e);
    }
    let recipient = Address::generate(&env);
    let decoy = Address::generate(&env);
    c.register(&recipient, &u256_hex(&env, &ex["recipient_key"]));
    c.register(&decoy, &u256_hex(&env, &ex["decoy_key"]));
    for pay in sc["payments"].as_array().unwrap() {
        env.ledger().set_timestamp(pay["timestamp"].as_u64().unwrap());
        let to = if pay["who"] == "recipient" { &recipient } else { &decoy };
        c.pay(
            &employers[pay["employer"].as_u64().unwrap() as usize - 1],
            to,
            &pay["amount"].as_str().unwrap().parse::<i128>().unwrap(),
        );
    }
    let r = &sc["request"];
    env.ledger().set_timestamp(7_000);
    let req = c.create_request(
        &Address::generate(&env),
        &r["threshold"].as_str().unwrap().parse::<u64>().unwrap(),
        &(r["period_start"].as_u64().unwrap() as u32),
        &(r["period_end"].as_u64().unwrap() as u32),
        &u256_dec(&env, &r["challenge"]),
        &3_600,
    );

    c.submit_proof(
        &req,
        &u256_hex(&env, &ex["root"]),
        &u256_hex(&env, &ex["nullifier"]),
        &load_proof(&env),
    );
    assert!(env.auths().is_empty(), "submit_proof must not require any signature");
}

#[test]
fn same_key_cannot_be_registered_by_two_wallets() {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let id = env.register(Nomina, (admin, sac.address(), 60u64, load_vk(&env), false));
    let c = NominaClient::new(&env, &id);

    let k = U256::from_u32(&env, 12345);
    c.register(&Address::generate(&env), &k);
    assert_eq!(
        c.try_register(&Address::generate(&env), &k),
        Err(Ok(Error::KeyInUse))
    );
}

#[test]
fn open_payers_demo_mode_lets_payer_self_register() {
    let env = Env::default();
    env.mock_all_auths();
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());

    // closed (production): admin signs
    let closed = NominaClient::new(&env, &env.register(Nomina, (admin.clone(), sac.address(), 60u64, load_vk(&env), false)));
    let e1 = Address::generate(&env);
    closed.add_employer(&e1);
    assert_eq!(last_auths(&env), [(admin.clone(), sym(&env, "add_employer"))]);
    assert!(!closed.open_payers());

    // open (demo): the payer itself signs, admin is not involved
    let open = NominaClient::new(&env, &env.register(Nomina, (admin.clone(), sac.address(), 60u64, load_vk(&env), true)));
    let e2 = Address::generate(&env);
    assert_eq!(open.add_employer(&e2), 1);
    assert_eq!(last_auths(&env), [(e2.clone(), sym(&env, "add_employer"))]);
    assert!(open.open_payers());

    // recipient_key view
    let r = Address::generate(&env);
    assert_eq!(open.recipient_key(&r), None);
    open.register(&r, &U256::from_u32(&env, 99));
    assert_eq!(open.recipient_key(&r), Some(U256::from_u32(&env, 99)));
    assert_eq!(open.period_secs(), 60);
}
