//! On-chain receipt log: lets wallets rebuild the tree without RPC events.
extern crate std;

use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::StellarAssetClient,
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
    let id = env.register(Nomina, (admin, sac.address(), 60u64, load_vk(env)));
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
    let id = env.register(Nomina, (admin, sac.address(), 60u64, load_vk(&env)));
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
    assert_eq!(c.receipts(&0, &1000).len(), 70); // capped by total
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
fn receipts_call_cap_is_256() {
    let env = Env::default();
    let (c, employer, recipient) = setup(&env);
    env.ledger().set_timestamp(6_000);
    for i in 0..300i128 {
        c.pay(&employer, &recipient, &(i + 1));
    }
    assert_eq!(c.receipts(&0, &300).len(), 256);
    assert_eq!(c.receipts(&256, &300).len(), 44);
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
