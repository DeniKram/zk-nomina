# zk-Nómina — privacy-aware proof of earnings on Stellar

> Prove you earned enough without revealing how much, who paid you, or which wallet you use.

Built for **Stellar Hacks: Full Orbit** (DoraHacks, December 2026). Testnet only, not audited.

## The problem

Freelancers paid in USDC on Stellar can't show a landlord, bank or visa office a payslip.
The only "proof" they have is their wallet, and sharing a wallet address exposes their whole
financial history: every client, every amount, every balance.

## What zk-Nómina does

1. **Payroll router (Soroban).** An approved payer (a payroll platform or employer) pays through
   the `nomina` contract. In the same call the contract moves the token **and** records a receipt
   `leaf = Poseidon(K, amount, period, employer_id, payment_id)` in an on-chain Merkle tree.
   The receipt is created by the contract from the real transfer: no oracle, no backend signature.
2. **Verifier request.** A landlord opens a single-use request on-chain:
   *"prove ≥ 3,000 USDC earned in periods 100–102"*, bound to a fresh challenge.
3. **Groth16 proof (Circom).** The freelancer proves in zero knowledge that 3 distinct receipts
   under their key are in the tree, fall in the period window, and sum to ≥ the threshold.
4. **On-chain verification.** The landlord submits the proof. `nomina` verifies it with Stellar's
   native BN254 host functions (Protocol 25 "X-Ray") and marks the request `Verified`.
   **The freelancer's wallet never signs anything in this step**, so the landlord never learns it.

The landlord learns one bit: *the condition holds*. Not the amounts, not the employers,
not the wallet, not which receipts were used.

## Status

| Component | State |
|---|---|
| Circuit `circuits/income.circom` (3 receipts, depth-12 tree, 11,021 constraints) | ✅ working |
| Soroban contract `contracts/nomina` (router, Merkle tree, Groth16 verifier, requests) | ✅ working, 14 tests (incl. auth requirements) |
| Poseidon compatibility Circom ↔ JS ↔ Soroban (52 vectors, arities 1/2/3/5, edge values) | ✅ passing |
| Real proof generated off-chain and verified by the contract (test) | ✅ passing |
| Testnet deployment | ⏳ `scripts/deploy-testnet.sh` (see Deployments) |
| Web app (employer / freelancer / landlord) | ⏳ planned |
| Privacy Risk Analyzer | ⏳ planned |

### Measured costs (Soroban test env, `cost_estimate`)

| Call | CPU instructions |
|---|---:|
| `submit_proof` (Groth16 verify, 7 public inputs) | **35.5 M** |
| `pay` (token transfer + Poseidon leaf + 12-level tree insert) | **16.6 M** |
| Proof generation (snarkjs, Node, 3 receipts) | ~1.9 s |

## Security properties (and how they're enforced)

| Property | Mechanism |
|---|---|
| Receipt = real transfer | Leaf is computed **by the contract** in the same call as `token.transfer` |
| Receipt belongs to the prover | `register` requires the recipient's auth to bind `K = Poseidon(secret)`; proof requires knowing `secret` |
| No borrowing receipts from other wallets | `K` is unique across addresses (`KeyInUse`) |
| No double counting | Circuit requires strictly increasing `payment_id` (unique contract counter) |
| Amount/period soundness | 64-bit amount and 32-bit period range checks; window check in circuit |
| Proof is bound to one request, single use | Public `nullifier = Poseidon(secret, verifier_id, challenge)`; requests are single-use and expire |
| Recipient wallet stays out of verification | `submit_proof` requires no signature (tested); the verifier submits |
| Stale/forged tree | Only the last 30 on-chain roots are accepted |
| Malleable field inputs | All public inputs checked `< r` |

### Honest limitations

- **Transfers are public.** Hiding is from the *verifier*, not from chain observers. If very few
  wallets satisfy a condition, a verifier who scans the chain could guess. This is exactly what the
  planned **Privacy Risk Analyzer** measures (anonymity set per threshold) before you share a proof.
- **Trusted setup is local / dev only.** Production needs a public Powers of Tau + multi-party phase 2.
- **"Approved payer" is a trust assumption.** A payer paying itself in circles could inflate receipts,
  so the product claim is *verified payroll receipts from approved payers*, not "income".
- **Identity binding is out of scope.** A proof shows *someone holding the secret* meets the condition;
  it does not prove that this someone is the person standing in front of the verifier.
- **Exact statement proven:** three distinct payments from approved payers, totaling at least X,
  within the selected period window.
- `deploy-testnet.sh` defaults to native XLM for smoke tests; the demo uses a clearly labelled test token, never real USDC.
- Fixed at exactly 3 receipts per proof in this version.

## Repository layout

```
circuits/
  income.circom          main circuit (IncomeProof(3, 12))
  lib/merkle.circom      Poseidon Merkle root gadget
contracts/nomina/src/
  lib.rs                 contract: register / add_employer / pay / create_request / submit_proof
  merkle.rs              incremental Poseidon Merkle tree (depth 12, root history 30)
  groth16.rs             BN254 Groth16 verifier on Soroban host functions
  storage.rs types.rs errors.rs events.rs
  test/                  e2e tests with a real proof + Poseidon compatibility tests
scripts/
  build-circuit.sh       compile + local dev Groth16 setup
  gen-fixture.mjs        replays scenario.json off-chain, generates a real proof, writes fixtures
  poseidon-vectors.mjs   Poseidon test vectors from circomlibjs
  deploy-testnet.sh      build wasm + deploy to testnet
  lib/                   poseidon.mjs, tree.mjs (contract mirror), encode.mjs (snarkjs -> Soroban bytes)
```

## Run it

Linux, macOS or WSL2. Requires Node 20+, Rust (stable), and for deployment the
[Stellar CLI](https://developers.stellar.org/docs/tools/cli) v30+ and `rustup target add wasm32v1-none`.

```bash
npm install
npm run build:circuit      # compile + dev trusted setup (~5-7 min the first time, cached ptau after)
npm test                   # Poseidon vectors -> real proof -> contract tests
npm run deploy:testnet     # deploys to testnet, writes deployments/testnet.json
```

`npm test` prints the measured CPU cost of `pay` and `submit_proof`.

## Deployments

_Filled in after testnet deployment: contract ID, transaction hashes for pay / create_request / submit_proof._

## Built with

Stellar Protocol 25 "X-Ray" BN254 + Poseidon host functions, `soroban-sdk` 30, `soroban-poseidon` 30,
Circom 2.2, circomlib, snarkjs.

## License

MIT
