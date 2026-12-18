#![no_std]
//! zk-Nómina — privacy-aware proof of earnings on Stellar.
//!
//! Flow
//! 1. Recipient registers K = Poseidon(secret) once (`register`).
//! 2. Approved payer pays via `pay`: USDC moves employer -> recipient AND the
//!    contract itself records leaf = Poseidon(K, amount, period, employer_id, payment_id)
//!    in an on-chain Merkle tree. No oracle, no backend signature.
//! 3. A verifier (landlord) opens a single-use `create_request`
//!    ("earned >= X in periods [a, b]").
//! 4. Recipient proves it off-chain (Groth16, circuits/income.circom); anyone can call
//!    `submit_proof` (the web app uses a one-time relayer, the e2e script the verifier). The recipient's wallet never
//!    signs anything here, so the verifier never learns it.
mod errors;
mod events;
mod groth16;
mod merkle;
mod receipts;
mod storage;
mod types;

#[cfg(test)]
mod test;

use soroban_poseidon::PoseidonSponge;
use soroban_sdk::{
    contract, contractimpl, crypto::bn254::Bn254Fr, token, vec, Address, Env, Vec, U256,
};

pub use errors::Error;
pub use types::{Proof, Receipt, Request, RequestStatus, VerifyingKey};

use events::{IncomeVerified, PaymentRecorded, RequestCreated};
use storage::{extend_p, get_inst, get_p, has_p, next_u32, next_u64, set_inst, set_p, DataKey};

/// Number of public inputs of circuits/income.circom.
const N_PUBLIC: u32 = 7;

#[contract]
pub struct Nomina;

#[contractimpl]
impl Nomina {
    /// `period_secs`: length of one "period" (30 days in production; short for demos).
    /// `open_payers`: DEMO deployments only — any address may register itself
    /// as a payer. Production deployments use `false` (admin approves payers).
    pub fn __constructor(
        env: Env,
        admin: Address,
        token: Address,
        period_secs: u64,
        vk: VerifyingKey,
        open_payers: bool,
    ) -> Result<(), Error> {
        if vk.ic.len() != N_PUBLIC + 1 {
            return Err(Error::InvalidVerifyingKey);
        }
        if period_secs == 0 {
            return Err(Error::PeriodOverflow);
        }
        set_inst(&env, &DataKey::Admin, &admin);
        set_inst(&env, &DataKey::Token, &token);
        set_inst(&env, &DataKey::PeriodSecs, &period_secs);
        set_inst(&env, &DataKey::Vk, &vk);
        set_inst(&env, &DataKey::OpenPayers, &open_payers);
        set_inst(&env, &DataKey::NextPaymentId, &1u32);
        set_inst(&env, &DataKey::NextEmployerId, &1u32);
        set_inst(&env, &DataKey::NextVerifierId, &1u32);
        set_inst(&env, &DataKey::NextRequestId, &1u64);
        merkle::init(&env);
        Ok(())
    }

    // ------------------------------------------------------------------ payers

    /// Admin approves a payer (payroll platform / employer). Returns its id.
    /// In an `open_payers` demo deployment the payer registers itself instead.
    pub fn add_employer(env: Env, employer: Address) -> Result<u32, Error> {
        let open: bool = get_inst(&env, &DataKey::OpenPayers);
        if open {
            employer.require_auth();
        } else {
            let admin: Address = get_inst(&env, &DataKey::Admin);
            admin.require_auth();
        }
        let key = DataKey::Employer(employer);
        if has_p(&env, &key) {
            return Err(Error::EmployerExists);
        }
        let id = next_u32(&env, &DataKey::NextEmployerId);
        set_p(&env, &key, &id);
        Ok(id)
    }

    // -------------------------------------------------------------- recipients

    /// Recipient binds its key K = Poseidon(secret) to its address (one time).
    /// `require_auth` ties K to the wallet that actually receives the money.
    /// K is unique across addresses: otherwise a second wallet could register
    /// the same K and "lend" its receipts to the first one's proofs.
    pub fn register(env: Env, recipient: Address, key: U256) -> Result<(), Error> {
        recipient.require_auth();
        if !groth16::is_field_element(&env, &key) {
            return Err(Error::InvalidFieldElement);
        }
        let k = DataKey::RecipientKey(recipient.clone());
        if has_p(&env, &k) {
            return Err(Error::KeyAlreadyRegistered);
        }
        let owner = DataKey::KeyOwner(key.clone());
        if has_p(&env, &owner) {
            return Err(Error::KeyInUse);
        }
        set_p(&env, &owner, &recipient);
        set_p(&env, &k, &key);
        Ok(())
    }

    // ----------------------------------------------------------------- payroll

    /// Pays `amount` of the configured token and records a receipt leaf.
    /// Returns the leaf index.
    pub fn pay(env: Env, employer: Address, recipient: Address, amount: i128) -> Result<u32, Error> {
        employer.require_auth();
        let employer_id: u32 =
            get_p(&env, &DataKey::Employer(employer.clone())).ok_or(Error::UnknownEmployer)?;
        let key: U256 = get_p(&env, &DataKey::RecipientKey(recipient.clone()))
            .ok_or(Error::RecipientNotRegistered)?;
        if amount <= 0 || amount > u64::MAX as i128 {
            return Err(Error::InvalidAmount);
        }
        let period = Self::current_period(env.clone())?;

        let token_addr: Address = get_inst(&env, &DataKey::Token);
        token::Client::new(&env, &token_addr).transfer(&employer, &recipient, &amount);

        let payment_id = next_u32(&env, &DataKey::NextPaymentId);
        let leaf = PoseidonSponge::<6, Bn254Fr>::new(&env).compute_hash(&vec![
            &env,
            key,
            U256::from_u128(&env, amount as u128),
            U256::from_u32(&env, period),
            U256::from_u32(&env, employer_id),
            U256::from_u32(&env, payment_id),
        ]);
        let index = merkle::insert(&env, leaf.clone())?;
        receipts::append(
            &env,
            index,
            Receipt {
                recipient: recipient.clone(),
                employer_id,
                amount,
                period,
                payment_id,
                leaf: leaf.clone(),
            },
        );

        PaymentRecorded {
            recipient,
            employer_id,
            amount,
            period,
            payment_id,
            index,
            leaf,
            root: merkle::current_root(&env),
        }
        .publish(&env);
        Ok(index)
    }

    // --------------------------------------------------------------- verifiers

    /// Verifier opens a single-use request. `challenge` is a fresh random field
    /// element chosen by the verifier (it is the verifier's own replay protection).
    pub fn create_request(
        env: Env,
        verifier: Address,
        threshold: u64,
        period_start: u32,
        period_end: u32,
        challenge: U256,
        ttl_secs: u64,
    ) -> Result<u64, Error> {
        verifier.require_auth();
        if threshold == 0 {
            return Err(Error::InvalidThreshold);
        }
        if period_start > period_end {
            return Err(Error::InvalidPeriodRange);
        }
        if !groth16::is_field_element(&env, &challenge) {
            return Err(Error::InvalidFieldElement);
        }
        let ck = DataKey::ChallengeUsed(challenge.clone());
        if has_p(&env, &ck) {
            return Err(Error::ChallengeUsed);
        }
        set_p(&env, &ck, &true);

        let vkey = DataKey::VerifierId(verifier.clone());
        let verifier_id: u32 = match get_p(&env, &vkey) {
            Some(id) => id,
            None => {
                let id = next_u32(&env, &DataKey::NextVerifierId);
                set_p(&env, &vkey, &id);
                id
            }
        };

        let id = next_u64(&env, &DataKey::NextRequestId);
        let req = Request {
            verifier: verifier.clone(),
            verifier_id,
            threshold,
            period_start,
            period_end,
            challenge,
            expires_at: env.ledger().timestamp().saturating_add(ttl_secs),
            status: RequestStatus::Pending,
        };
        set_p(&env, &DataKey::Request(id), &req);
        RequestCreated {
            request_id: id,
            verifier,
            threshold,
            period_start,
            period_end,
        }
        .publish(&env);
        Ok(id)
    }

    /// Anyone may submit (normally the verifier, so the recipient's wallet stays
    /// out of it). Fails unless the Groth16 proof is valid for this exact request.
    pub fn submit_proof(
        env: Env,
        request_id: u64,
        root: U256,
        nullifier: U256,
        proof: Proof,
    ) -> Result<bool, Error> {
        let rk = DataKey::Request(request_id);
        let mut req: Request = get_p(&env, &rk).ok_or(Error::RequestNotFound)?;
        if req.status != RequestStatus::Pending {
            return Err(Error::RequestNotPending);
        }
        if env.ledger().timestamp() > req.expires_at {
            return Err(Error::RequestExpired);
        }
        if !groth16::is_field_element(&env, &root) || !groth16::is_field_element(&env, &nullifier) {
            return Err(Error::InvalidFieldElement);
        }
        if !merkle::is_known_root(&env, &root) {
            return Err(Error::UnknownRoot);
        }

        // Order MUST match the circuit's public signal order.
        let public_inputs: Vec<U256> = vec![
            &env,
            root,
            U256::from_u128(&env, req.threshold as u128),
            U256::from_u32(&env, req.period_start),
            U256::from_u32(&env, req.period_end),
            U256::from_u32(&env, req.verifier_id),
            req.challenge.clone(),
            nullifier,
        ];
        let vk: VerifyingKey = get_inst(&env, &DataKey::Vk);
        if !groth16::verify(&env, &vk, &proof, &public_inputs) {
            return Err(Error::InvalidProof);
        }

        req.status = RequestStatus::Verified;
        set_p(&env, &rk, &req);
        IncomeVerified {
            request_id,
            verifier: req.verifier,
        }
        .publish(&env);
        Ok(true)
    }

    // --------------------------------------------------------------------- ttl

    /// Keeps the contract alive: extends instance + Wasm code and every receipt
    /// page to live `ledgers` more ledgers (the host clamps to the network max).
    /// Anyone may call it and pays the rent; nothing else extends TTL.
    pub fn extend_ttl(env: Env, ledgers: u32) {
        env.storage().instance().extend_ttl(ledgers, ledgers);
        let total: u32 = get_inst(&env, &DataKey::NextIndex);
        let pages = total.div_ceil(receipts::PAGE_SIZE);
        for page in 0..pages {
            extend_p(&env, &DataKey::ReceiptPage(page), ledgers);
        }
    }

    // ------------------------------------------------------------------- views

    pub fn get_request(env: Env, request_id: u64) -> Result<Request, Error> {
        get_p(&env, &DataKey::Request(request_id)).ok_or(Error::RequestNotFound)
    }

    pub fn root(env: Env) -> U256 {
        merkle::current_root(&env)
    }

    pub fn is_known_root(env: Env, root: U256) -> bool {
        merkle::is_known_root(&env, &root)
    }

    pub fn next_index(env: Env) -> u32 {
        get_inst(&env, &DataKey::NextIndex)
    }

    pub fn current_period(env: Env) -> Result<u32, Error> {
        let secs: u64 = get_inst(&env, &DataKey::PeriodSecs);
        let p = env.ledger().timestamp() / secs;
        u32::try_from(p).map_err(|_| Error::PeriodOverflow)
    }

    /// Stored receipts [from, from + count), at most 32 per call (one page;
    /// keeps the return value well under the network's 16 KB events+return limit). Lets any
    /// client rebuild the Merkle tree without relying on event retention.
    pub fn receipts(env: Env, from: u32, count: u32) -> Vec<Receipt> {
        let total: u32 = get_inst(&env, &DataKey::NextIndex);
        receipts::range(&env, total, from, count)
    }

    /// The key K registered by `recipient`, if any.
    pub fn recipient_key(env: Env, recipient: Address) -> Option<U256> {
        get_p(&env, &DataKey::RecipientKey(recipient))
    }

    pub fn open_payers(env: Env) -> bool {
        get_inst(&env, &DataKey::OpenPayers)
    }

    pub fn period_secs(env: Env) -> u64 {
        get_inst(&env, &DataKey::PeriodSecs)
    }

    pub fn employer_id(env: Env, employer: Address) -> Option<u32> {
        get_p(&env, &DataKey::Employer(employer))
    }
}
