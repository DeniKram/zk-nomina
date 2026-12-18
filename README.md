# zk-Nómina — Prove your income. Know what you reveal.

> A freelancer paid on Stellar proves *"I earned ≥ X over 3 consecutive months"* in zero knowledge —
> no amounts, no payers, no wallet — and sees, **before** answering, how much the proof narrows them down.

Built for **Stellar Hacks: Full Orbit** (DoraHacks, December 2026). Testnet only, not audited.

| | |
|---|---|
| **Instant demo** (30 s, no wallet) | https://denikram.github.io/zk-nomina/#/demo |
| **Live app on testnet** (Freighter or in-browser demo account) | https://denikram.github.io/zk-nomina/ |
| **Check every claim yourself** | `npm ci && npm run judge` — [what it checks](#check-every-claim-yourself) |

## The problem

Freelancers paid in stablecoins on Stellar can't show a landlord or a lender a payslip. Sharing a
wallet address exposes their whole financial history. Zero-knowledge proofs fix the first part, but
create a second problem nobody warns about:

**Zero knowledge is not anonymity.** Payments are public. Every proof — "≥ 5,100 in Q1", "≥ 5,100 in Q2" —
is satisfied by some set of wallets on-chain. Each proof alone hides you in a crowd; a verifier who links
several of them (same applicant, or two verifiers sharing notes) intersects the crowds. In our demo
dataset four valid proofs, none revealing an amount, shrink the crowd **30 → 12 → 4 → 1**.

## What zk-Nómina does

1. **Payslips that are real transfers.** Approved payers pay through the `nomina` Soroban contract. In the
   same call the contract moves the token and appends `Poseidon(K, amount, period, payer, id)` to an
   on-chain Merkle tree. No oracle, no backend.
2. **A verifier asks one question.** A landlord, lender or another contract opens a single-use request:
   *"≥ X over 3 consecutive periods in this window"*, bound to a fresh challenge.
3. **The freelancer proves it in the browser.** Groth16 (Circom, 11,021 constraints, ~1.5 s); a one-time
   relayer submits it, so the freelancer's wallet never appears. Stellar verifies it on-chain with the
   Protocol 25 BN254 host functions (37.9 M CPU, 9.5 % of the limit) and marks the request `Verified`.
4. **…but first, the privacy check.** The app rebuilds the public receipt log, counts the wallets that
   could produce the same proof, intersects them with the proofs you already gave (kept only in your
   browser), and if fewer than 5 wallets remain it stops you: *Request a lower threshold* (a rounded number
   to ask for), *Prove anyway*, or *Cancel*. It never changes the verifier's request.

## The finding, on real testnet data

Two proofs to the same verifier on the public demo contract (requests
[#3](https://stellar.expert/explorer/testnet/tx/baa872ce880867772e44962312a0fd90c6752882daef356426260956242a6bbf) and
[#4](https://stellar.expert/explorer/testnet/tx/22df19acc3877079dfc749d7fa2ce7b5309498b822f3d61b220c8dcef393c8de)).
Before #4, a per-request analyzer said *"ask for ≤ 2,900 XLM to hide among ≥ 5 wallets"*.

| Threshold for #4 | Wallets that could prove #4 alone | …and also #3 (what this verifier can link) |
|---:|---:|---:|
| 3,600 XLM (asked) | 3 | 3 |
| 2,900 XLM (per-request advice) | 5 | **4 — false safety** |
| 1,900 XLM (intersection-aware advice) | 6 | **5** |

The per-request advice looks safe and isn't. zk-Nómina's analyzer accounts for what the verifier already
knows and recommends 1,900. `npm run judge` recomputes this table from the contract's own receipt log.

## Check every claim yourself

`npm run judge` runs everything below and prints PASS / FAIL / SKIP per line (`--offline` skips the testnet part,
`--quick` skips the slow suites). Requirements: Node 20+, Rust for the contract tests, Chrome/Chromium for the UI
tests (set `CHROME_PATH` if it isn't found).

| Claim | How it is checked |
|---|---|
| The circuit, proving key and verification key are exactly the pinned ones | SHA-256 manifest of every artifact and of the circuit sources (`artifacts/manifest.json`) |
| The circuit rejects cheating: someone else's receipts, wrong secret, two receipts in one period, non-consecutive or reversed periods, a receipt counted twice, out-of-window, below threshold, forged amount, amount ≥ 2^64, a nullifier for another verifier or challenge, a non-binary Merkle path | 2 accept + 13 reject cases with real witnesses (`scripts/test-circuit.mjs`) |
| A receipt is created only by a real transfer; proofs verify on-chain; replay and cross-request use are rejected | 20 Soroban tests incl. a real Groth16 proof (`contracts/nomina/src/test`) |
| A wallet can rebuild the tree from the contract alone | Offline pipeline test; online: judge rebuilds the live receipt log and compares with `root()` |
| The deployed contract is this code | judge hashes the on-chain Wasm and compares with `web/public/deployment.json` |
| Proofs from the live site were verified on-chain | judge reads `get_request` for requests #2–#5 (`evidence/live-demo.json`); explorer links above |
| The intersection math is right (states, snapshots, recommendations) | 513 checks incl. brute-force comparisons and a real proof on the demo data (`scripts/test-privacy.mjs`) |
| The warning never deadlocks and never fails open; history survives two tabs and corrupt storage | 78 history checks + 80 browser checks at 1100 / 390 px (`scripts/test-history.mjs`, `scripts/test-ui.mjs`) |
| The demo story is what the page shows | judge recomputes 30→12→4→1 and, with the analyzer's thresholds, 30→12→5→5 |
| The real-chain experiment above | judge recomputes it from the live receipt log at the recorded snapshots (79 and 98 receipts) |

## Status

| Component | State |
|---|---|
| Circuit `circuits/income.circom` v2-b (3 receipts in 3 consecutive periods, depth-12 tree, 11,021 constraints) | ✅ working, 15 accept/reject cases |
| Pinned Groth16 artifacts (`artifacts/`, SHA-256 manifest) | ✅ |
| Wallet-side client: on-chain receipts (+ events cross-check) → tree → receipt picking → proof (offline test) | ✅ |
| Full testnet scenario `npm run testnet:e2e` | ✅ 17 tx on testnet (see Deployments) |
| Soroban contract `contracts/nomina` (router, Merkle tree, Groth16 verifier, requests) | ✅ working, 20 tests (incl. auth, receipt log paging, TTL policy, open-payers demo mode) |
| Poseidon compatibility Circom ↔ JS ↔ Soroban (52 vectors, arities 1/2/3/5, edge values) | ✅ passing |
| Real proof generated off-chain and verified by the contract (test) | ✅ passing |
| Web app `web/` (freelancer / verifier / for contracts), Freighter or demo account, browser proving | ✅ live on GitHub Pages, proving tested in Chrome (1.3 s) |
| Privacy Risk Analyzer (exact statement-B anonymity sets) | ✅ `scripts/lib/analyzer.mjs`, tested |
| Intersection analyzer + instant Disclosure Simulator (4 observer models, synthetic data) | ✅ `scripts/lib/privacy/`, `#/demo`, 513 checks |
| Privacy History + pre-proof warning on real proofs (snapshots, fail-closed, recovery) | ✅ `scripts/lib/privacy/history.mjs`, 78 + 80 browser checks, live on testnet |
| One-command verification | ✅ `npm run judge` |

### Measured costs (Soroban test env, `cost_estimate`)

| Call | CPU instructions |
|---|---:|
| `submit_proof` (Groth16 verify, 7 public inputs) | **35.5 M** (testnet: 37.9 M) |
| `pay` (token transfer + Poseidon leaf + 12-level tree insert + receipt log) | **17.0 M** (testnet: ~20.9 M) |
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
  wallets satisfy a condition — or the intersection of several proofs — a verifier who scans the chain
  can narrow you down. The analyzer **measures and warns**; it does not hide the payments. The real fix is
  confidential amounts (future work). Its anonymity-set numbers assume a uniform prior
  ([docs/privacy-model.md](docs/privacy-model.md)); it cannot see proofs made from another device.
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
  lib.rs                 contract: register / add_employer / pay / create_request / submit_proof / extend_ttl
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
web/                     static web app (src/lib: config, stellar, wallet, zk, demo; src/views)
```

## Web app

`web/` is a static site (Vite, no framework, no backend) published to GitHub Pages by
`.github/workflows/pages.yml`. It talks only to Stellar's public RPC, friendbot and the user's
Freighter wallet, and imports the same `scripts/lib` modules the tests cover.

- **Instant demo** (`#/demo`) — the Disclosure Simulator on synthetic data: four quarterly proofs to a
  landlord and a lender, four observer models (unlinked baseline, same verifier, colluding, hypothetical
  app-scoped nullifier), a pre-proof warning at every step and a live 72-wallet grid. No wallet, no network.
- **Freelancer** — create the secret in the browser, register `K`, run a demo payroll (three bot
  payers pay you in three consecutive 60-second "months", plus a crowd of other demo freelancers).
- **Prove** (`#/prove/<id>`) — see the request, the receipts that would be used, the **Privacy Risk
  Analyzer** (how many wallets on-chain could satisfy exactly this statement) and the **privacy check with
  your earlier proofs** (same verifier / all verifiers; below 5 wallets the prove button waits for *Request
  lower*, *Prove anyway* or *Cancel*), then prove in the browser and submit through a **one-time relayer
  account**, so the freelancer's wallet never appears in the verification transaction.
- **Verifier** — open a request with Freighter or an in-browser demo account, share the link, watch
  it turn `Verified`.
- **For contracts** — a Verified request is plain contract state another Soroban contract can read; the
  page shows a lender sketch and a table of what it does and does not guarantee.
- **Privacy history** (on the Freelancer page) — what each verifier learned from you, alone / same verifier /
  all verifiers, with Export and Clear. Stored only in this browser.

The public demo instance is deployed with `open_payers = true` (payers self-register, native testnet
XLM as demo currency) by `npm run demo:deploy`; production deployments use `open_payers = false`
(admin approves payers), as in `testnet:e2e`.

```bash
npm run web:dev       # local dev server (needs web/public/deployment.json from demo:deploy)
npm run web:build     # -> web/dist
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
npm run judge              # every claim, offline + live testnet (see above)
npm test                   # artifact hashes, circuit, client, analyzer, privacy, history, 20 contract tests
npm run test:ui            # browser regressions (needs Chrome)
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

**Live web app:** https://denikram.github.io/zk-nomina/ — public demo contract
[`CAUZTSJKJX45TT4NG6UXLW7YNM3J3VIKRK5SG2O6AEGJCAH5VYQB3EEA`](https://stellar.expert/explorer/testnet/contract/CAUZTSJKJX45TT4NG6UXLW7YNM3J3VIKRK5SG2O6AEGJCAH5VYQB3EEA)
(`open_payers = true`, testnet XLM as demo currency, 60-second months). Works with Freighter (Testnet)
or with an in-browser demo account.

**Stellar testnet** — full end-to-end run, 17 transactions, all `SUCCESS`
([evidence JSON](evidence/testnet-2026-12-17T19-54-31-389Z.json)).

- Contract: [`CCKZKCU3U56UH4PDULOM43DHAJCMQZ6X2HM5KIZ5L3QODW6SEY3LAGGI`](https://stellar.expert/explorer/testnet/contract/CCKZKCU3U56UH4PDULOM43DHAJCMQZ6X2HM5KIZ5L3QODW6SEY3LAGGI)
- Wasm SHA-256 `c350f3f2561c04e1b49844f273afd3672cd6c32a8d2db6bdc508e2925cdec2d6`, circuit `income-v2-b`, demo period 60 s, token `tUSDC` (demo, not real USDC)
- Tree rebuilt from **5 on-chain receipts** (incl. a decoy recipient and a smaller same-period payment
  that the picker skips), cross-checked against RPC events; proof generated in ~1.7 s

| Step | Transaction | CPU (network simulation) |
|---|---|---:|
| Deploy (constructor, pinned VK) | [`0a1b20e82a…`](https://stellar.expert/explorer/testnet/tx/0a1b20e82a56f6db3a1ae3857ae0228000c4d6d77863a167e0e33ae505802637) | 16.0 M |
| Approve employer | [`8d23d31e3e…`](https://stellar.expert/explorer/testnet/tx/8d23d31e3e6fa9cf9e04ccd92b07f39676682d5fb53a746306de70cbf1fa755c) | 1.1 M |
| Register recipient key K | [`4c0c16364c…`](https://stellar.expert/explorer/testnet/tx/4c0c16364c79dd85c304d6201acac9f05011ff8b5896070b86ab6bbdbc7e53de) | 0.9 M |
| Pay — period 1 (1,200 tUSDC) | [`6f141a127d…`](https://stellar.expert/explorer/testnet/tx/6f141a127de771c2c3fd46f2a4ae3df04fa00d047f22c357961eae0d43e8fe31) | 20.8 M |
| Pay — period 2 (900 tUSDC) | [`a17368645d…`](https://stellar.expert/explorer/testnet/tx/a17368645dd7301a6b83d1b0ccee4caa8d7ba49ff6c73f443f09b32778d9224a) | 20.9 M |
| Pay — period 3 (1,500 tUSDC) | [`f7facc47ae…`](https://stellar.expert/explorer/testnet/tx/f7facc47ae5aa18c9c0c48627b4ffce37b7e21e3993d547774ca7784f35cccb5) | 21.0 M |
| Verifier request (≥ 3,000 tUSDC, 3 periods) | [`dc4371fa58…`](https://stellar.expert/explorer/testnet/tx/dc4371fa58608a3cf43461f9f1b105ed5be2020342190b92ec3e831b3c03ebb3) | 1.3 M |
| **Groth16 proof verified on-chain → `Verified`** | [`8da2d87451…`](https://stellar.expert/explorer/testnet/tx/8da2d87451f1ab9aa7af836e0215c1fc20f5cd30bbc3291e858838587d4089a0) | 37.9 M |

Rejected on-chain (simulation): replaying the proof → `Error(Contract, #14)` RequestNotPending;
the same proof for another request → `Error(Contract, #16)` InvalidProof.

## AI assistance

Built with AI pair-programming assistance (Claude, ChatGPT); design decisions are logged in `DECISIONS.md`.

## Built with

Stellar Protocol 25 "X-Ray" BN254 + Poseidon host functions, `soroban-sdk` 30, `soroban-poseidon` 30,
Circom 2.2, circomlib, snarkjs.

## License

MIT
