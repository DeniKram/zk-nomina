//! On-chain receipt log: lets wallets rebuild the tree without RPC events.
extern crate std;

use soroban_sdk::{
    testutils::{storage::Persistent as _, Address as _, Deployer as _, Ledger},
    token::StellarAssetClient,
    xdr::ToXdr,
    Address, Env, U256,
};
use std::println;

use super::fixtures::*;
use crate::{Nomina, NominaClient};

fn setup(env: &Env) -> (NominaClient<'static>, Address, Address) {
    env.mock_all_auths();
    env.cost_estimate().budget().reset_unlimited();
    let admin = Address::generate(env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let id = env.register(Nomina, (admin, sac.address(), 60u64, load_vk(env), false));
    let c = NominaClient::new(env, &id);
    let employer = Address::generate(env);
    c.add_employer(&employer);
    StellarAssetClient::new(env, &sac.address()).mint(&employer, &1_000_000_000_000);
    let recipient = Address::generate(env);
    c.register(&recipient, &U256::from_u32(env, 7));
    (c, employer, recipient)
}

#[test]
fn receipts_match_scenario_leaves() {
    let env = Env::default();
    env.mock_all_auths();
    env.cost_estimate().budget().reset_unlimited();
    let sc = json(SCENARIO);
    let ex = json(EXPECTED);
    let admin = Address::generate(&env);
    let sac = env.register_stellar_asset_contract_v2(admin.clone());
    let id = env.register(Nomina, (admin, sac.address(), 60u64, load_vk(&env), false));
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

    let rs = c.receipts(&0, &100);
    let leaves = ex["leaves"].as_array().unwrap();
    assert_eq!(rs.len() as usize, leaves.len());
    for (i, r) in rs.iter().enumerate() {
        assert_eq!(r.leaf, u256_hex(&env, &leaves[i]), "leaf {i}");
        assert_eq!(r.payment_id, i as u32 + 1);
    }
    assert_eq!(rs.get(1).unwrap().recipient, decoy);
    assert_eq!(rs.get(2).unwrap().amount, 9_000_000_000);
    assert_eq!(rs.get(3).unwrap().period, 102);
}

#[test]
fn receipts_paging_across_page_boundaries() {
    let env = Env::default();
    let (c, employer, recipient) = setup(&env);
    env.ledger().set_timestamp(6_000);
    for i in 0..70i128 {
        c.pay(&employer, &recipient, &(i + 1));
    }
    assert_eq!(c.receipts(&0, &1000).len(), 32); // capped per call
    assert_eq!(c.receipts(&64, &1000).len(), 6); // capped by total
    let mid = c.receipts(&30, &5); // crosses page 0 -> 1
    assert_eq!(mid.len(), 5);
    for (k, r) in mid.iter().enumerate() {
        assert_eq!(r.amount, 31 + k as i128);
        assert_eq!(r.payment_id, 31 + k as u32);
    }
    assert_eq!(c.receipts(&68, &10).len(), 2);
    assert_eq!(c.receipts(&70, &10).len(), 0);
    assert_eq!(c.receipts(&1_000, &10).len(), 0);
}

#[test]
fn receipts_page_fits_network_return_limit() {
    // txMaxContractEventsSizeBytes (events + return value) is 16 KB on testnet.
    let env = Env::default();
    let (c, employer, recipient) = setup(&env);
    env.ledger().set_timestamp(6_000);
    for _ in 0..40 {
        c.pay(&employer, &recipient, &1_000); // i128 has a fixed XDR size
    }
    let page = c.receipts(&0, &100);
    assert_eq!(page.len(), 32);
    let bytes = page.to_xdr(&env).len();
    println!("receipts(0, 32) return value: {bytes} bytes of XDR");
    assert!(bytes < 12_000, "page too large: {bytes}");
}

#[test]
fn reads_and_writes_never_extend_ttl_but_extend_ttl_does() {
    let env = Env::default();
    let (c, employer, recipient) = setup(&env);
    env.ledger().set_timestamp(6_000);
    c.pay(&employer, &recipient, &5);
    let id = c.address.clone();
    let page_key = crate::storage::DataKey::ReceiptPage(0);
    let inst0 = env.deployer().get_contract_instance_ttl(&id);
    let page0 = env.as_contract(&id, || env.storage().persistent().get_ttl(&page_key));

    // more traffic, reads included: no implicit extension
    c.pay(&employer, &recipient, &6);
    c.receipts(&0, &32);
    c.root();
    assert_eq!(env.deployer().get_contract_instance_ttl(&id), inst0);
    assert_eq!(env.as_contract(&id, || env.storage().persistent().get_ttl(&page_key)), page0);

    // explicit extension: instance, code and receipt pages
    let target = 500_000u32;
    c.extend_ttl(&target);
    assert!(env.deployer().get_contract_instance_ttl(&id) >= target);
    assert!(env.as_contract(&id, || env.storage().persistent().get_ttl(&page_key)) >= target);
    println!(
        "TTL before extend_ttl: instance {inst0}, receipt page {page0}; after: {}",
        env.deployer().get_contract_instance_ttl(&id)
    );
}

#[test]
fn pay_cost_with_full_page() {
    let env = Env::default();
    let (c, employer, recipient) = setup(&env);
    env.ledger().set_timestamp(6_000);
    for i in 0..31i128 {
        c.pay(&employer, &recipient, &(i + 1));
    }
    env.cost_estimate().budget().reset_unlimited();
    c.pay(&employer, &recipient, &1_000); // 32nd receipt: largest page read + write
    let res = env.cost_estimate().resources();
    println!("pay with full receipt page: {} CPU instructions", res.instructions);
    assert!(res.instructions < 100_000_000);
}
