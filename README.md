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
   Receipts are also kept in an on-chain log (`receipts(from, count)`, 32 per call), so any wallet can rebuild
   the tree from the contract alone — no indexer, and no dependence on RPC event retention.
2. **Verifier request.** A verifier (landlord, lender, a DeFi protocol) opens a single-use request
   on-chain: *"prove ≥ 3,000 USDC earned over periods 100–102"*, bound to a fresh challenge.
3. **Groth16 proof (Circom).** The freelancer proves in zero knowledge that they hold
   **3 receipts in 3 consecutive periods** ("three payslips in a row") inside the window,
   all under their key, summing to ≥ the threshold.
4. **On-chain verification.** The landlord submits the proof. `nomina` verifies it with Stellar's
   native BN254 host functions (Protocol 25 "X-Ray") and marks the request `Verified`.
   **The freelancer's wallet never signs anything in this step**, so the landlord never learns it.

The landlord learns one bit: *the condition holds*. Not the amounts, not the employers,
not the wallet, not which receipts were used.

## Status

| Component | State |
|---|---|
| Circuit `circuits/income.circom` v2-b (3 receipts in 3 consecutive periods, depth-12 tree, 11,021 constraints) | ✅ working, 15 accept/reject cases |
| Pinned Groth16 artifacts (`artifacts/`, SHA-256 manifest) | ✅ |
| Wallet-side client: on-chain receipts (+ events cross-check) → tree → receipt picking → proof (offline test) | ✅ |
| Full testnet scenario `npm run testnet:e2e` | ⏳ written, first network run pending |
| Soroban contract `contracts/nomina` (router, Merkle tree, Groth16 verifier, requests) | ✅ working, 19 tests (incl. auth requirements, receipt log paging, TTL policy) |
| Poseidon compatibility Circom ↔ JS ↔ Soroban (52 vectors, arities 1/2/3/5, edge values) | ✅ passing |
| Real proof generated off-chain and verified by the contract (test) | ✅ passing |
| Web app (employer / freelancer / landlord) | ⏳ planned |
| Privacy Risk Analyzer | ⏳ planned |

### Measured costs (Soroban test env, `cost_estimate`)

| Call | CPU instructions |
|---|---:|
| `submit_proof` (Groth16 verify, 7 public inputs) | **35.5 M** |
| `pay` (token transfer + Poseidon leaf + 12-level tree insert + receipt log) | **17.0 M** |
| Proof generation (snarkjs, Node, 3 receipts) | ~1.9 s |

## Security properties (and how they're enforced)

| Property | Mechanism |
|---|---|
| Receipt = real transfer | Leaf is computed **by the contract** in the same call as `token.transfer` |
| Receipt belongs to the prover | `register` requires the recipient's auth to bind `K = Poseidon(secret)`; proof requires knowing `secret` |
| No borrowing receipts from other wallets | `K` is unique across addresses (`KeyInUse`) |
| No double counting | One receipt per period, periods consecutive; plus strictly increasing `payment_id` |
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
- **Exact statement proven:** three payments from approved payers, one in each of three
  consecutive periods inside the requested window, totaling at least X.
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
  receipts.rs            on-chain receipt log in pages of 32, read 32 per call (~7.6 KB XDR)
  groth16.rs             BN254 Groth16 verifier on Soroban host functions
  storage.rs types.rs errors.rs events.rs
  test/                  e2e tests with a real proof + Poseidon compatibility tests
scripts/
  testnet-e2e.mjs        full scenario on testnet; testnet/ = config, chain, contract client, receipts, events
  test-circuit.mjs       circuit accept/reject cases     test-client.mjs  offline wallet pipeline
  build-circuit.sh       compile + local dev Groth16 setup
  pin-artifacts.mjs      pin a build into artifacts/     fetch-artifacts.mjs  verify / download
  gen-fixture.mjs        replays scenario.json off-chain, real proof with pinned artifacts
  poseidon-vectors.mjs   Poseidon test vectors from circomlibjs
  deploy-testnet.sh      build wasm + deploy to testnet
  lib/                   poseidon, tree (contract mirror), encode (snarkjs -> Soroban bytes),
                         witness (input builder, receipt picker), artifacts (manifest checks)
artifacts/               pinned wasm, zkey, VK, manifest.json
```

## Pinned circuit artifacts

Groth16 keys come from a randomized setup, so two independent `build-circuit.sh` runs produce
incompatible keys (a proof from one fails against the other's VK with `InvalidProof #16`).
Therefore **one canonical set** lives in `artifacts/`: `income.wasm`, `income.zkey`,
`verification_key.json`, the Soroban-encoded `vk.soroban.json` and `manifest.json` with the
SHA-256 of every file and of the circuit sources. Every script verifies them before use;
editing the circuit without re-pinning fails loudly. Re-pinning (`npm run artifacts:pin -- --force`)
changes the deployed VK and is a maintainer decision recorded in `DECISIONS.md`.

## Run it

Linux, macOS or WSL2. Requires Node 20+, Rust (stable), and for deployment the
[Stellar CLI](https://developers.stellar.org/docs/tools/cli) v30+ and `rustup target add wasm32v1-none`.

```bash
npm ci
npm test                   # artifact hashes, 15 circuit cases, client pipeline, 19 contract tests
npm run build:contract     # stellar contract build -> target/wasm32v1-none/release/nomina.wasm
npm run testnet:e2e        # full scenario on testnet (~4 min), tx hashes -> evidence/
```

`npm run testnet:e2e` creates funded accounts (friendbot), a demo token `tUSDC` (not real USDC),
deploys the contract with the pinned VK, pays the freelancer in three consecutive 60-second
"periods", rebuilds the Merkle tree **from the contract's on-chain receipt log** (cross-checked
against RPC events), proves locally and has the verifier
submit the proof. It also shows on-chain rejections (replay, proof for another request).
It resumes from `.testnet/state.json` if interrupted (the state is bound to the Wasm hash, VK and
period length; a mismatch asks for `FRESH=1`). Rejections are asserted by exact contract error
(`#14 RequestNotPending`, `#16 InvalidProof`), never by "some error".

### Storage TTL

The contract never extends TTL implicitly: new entries get the network minimum, reads never write.
An earlier version bumped instance TTL to ~1 year on every call; because extending the instance also
extends the 66 KB Wasm code, the deploy needed ~617 test XLM of rent. Keeping data alive is an explicit,
paid call anyone can make: `extend_ttl(ledgers)` (instance, code and all receipt pages), e.g.
`KEEP_ALIVE_LEDGERS=535680 npm run testnet:e2e` (~31 days). Clients pass `restore: true`, so archived
entries are restored automatically.

Maintainers only: `npm run build:circuit` + `npm run artifacts:pin` (see above).

## Deployments

_Filled in after testnet deployment: contract ID, transaction hashes for pay / create_request / submit_proof._

## AI assistance

Built with AI pair-programming assistance (Claude, ChatGPT); design decisions are logged in `DECISIONS.md`.

## Built with

Stellar Protocol 25 "X-Ray" BN254 + Poseidon host functions, `soroban-sdk` 30, `soroban-poseidon` 30,
Circom 2.2, circomlib, snarkjs.

## License

MIT
