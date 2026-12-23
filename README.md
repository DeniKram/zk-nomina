# zk-Nómina — Prove your income. Know what you reveal.

[![CI](https://github.com/DeniKram/zk-nomina/actions/workflows/ci.yml/badge.svg)](https://github.com/DeniKram/zk-nomina/actions/workflows/ci.yml)

> A freelancer paid on Stellar proves *"I earned ≥ X over 3 consecutive months"* in zero knowledge —
> no amounts, no payers, no wallet — and sees, **before** answering, how much the proof narrows them down.

Proofs are verified on-chain by a Soroban contract, using the BN254 and Poseidon host functions that Stellar
shipped in 2026 with the **X-Ray upgrade (Protocol 25)**. No off-chain verifier, no oracle, no backend.

Built for **Stellar Hacks: Full Orbit** (DoraHacks, December 2026). Testnet only, not audited.

![Four private proofs shrink the crowd of possible wallets from 72 to one](docs/crowd.gif)

*Each proof hides the amounts. Linked together, four of them leave one wallet. zk-Nómina shows this before you prove.*

| | |
|---|---|
| **Demo video** (2 min, real testnet flow) | https://youtu.be/sv0wh6vTnzY |
| **Instant demo** (30 s, no wallet) | https://denikram.github.io/zk-nomina/#/demo |
| **Live app on testnet** (Freighter or in-browser demo account) | https://denikram.github.io/zk-nomina/ |
| **Groth16 proof verified on-chain** (testnet transaction) | [`57d025af64…`](https://stellar.expert/explorer/testnet/tx/57d025af6404c89e64b3bdac698034de6d0efd9cdbd8ea766913af789afdf49e) |
| **Check every claim yourself** | `npm ci && npm run judge` — [what it checks](#check-every-claim-yourself) |

**Try it in 30 seconds**

1. Open the [instant demo](https://denikram.github.io/zk-nomina/#/demo). Keep **Colluding** selected.
2. Prove all four requests, ignoring the warnings (*Prove anyway*).
3. Watch 30 possible wallets shrink to **one**.
4. Restart and accept the suggested lower thresholds.
5. **Five** wallets remain. Same person, same earnings, less disclosure.

## The problem

Freelancers paid in stablecoins on Stellar can't show a landlord or a lender a payslip. Sharing a
wallet address exposes their whole financial history. Zero-knowledge proofs fix the first part, but
create a second problem that is easy to miss:

**Zero knowledge is not anonymity.** Payments are public. Every proof — "≥ 5,100 in Q1", "≥ 5,100 in Q2" —
is satisfied by some set of wallets on-chain. Each proof alone hides you in a crowd; a verifier who links
several of them intersects the crowds. Linking needs no cryptography: your landlord already knows that
both applications came from you, even though neither proof contains your wallet address. In our demo
dataset four valid proofs, none revealing an amount, shrink the crowd **30 → 12 → 4 → 1**.

## What zk-Nómina does

1. **Payslips that are real transfers.** Approved payers pay through the `nomina` Soroban contract. In the
   same call the contract moves the token and appends `Poseidon(K, amount, period, payer, id)` to an
   on-chain Merkle tree. No oracle, no backend.
2. **A verifier asks one question.** A landlord, lender or another contract opens a single-use request:
   *"≥ X over 3 consecutive periods in this window"*, bound to a fresh challenge.
3. **The freelancer proves it in the browser.** Groth16 (Circom, 11,021 constraints, ~1.5 s); a one-time
   relayer submits it, so the freelancer's wallet never appears. Stellar verifies it on-chain with the
   Protocol 25 BN254 host functions (37.9 M CPU, 9.5 % of the 400 M limit) and marks the request `Verified`.
4. **…but first, the privacy check.** The app rebuilds the public receipt log, counts the wallets that
   could produce the same proof, intersects them with the proofs you already gave (kept only in your
   browser), and if fewer than 5 wallets would remain for the **same verifier** it stops you: *Request a
   lower threshold* (a rounded number to ask for), *Prove anyway*, or *Cancel*. If only the worst case
   (several verifiers sharing notes) drops below 5, it shows a softer warning. It never changes the
   verifier's request. A lower threshold lets more wallets satisfy the statement, but only wallets that
   also match your earlier answers actually improve your privacy — that is what the check computes.
   `k = 5` is an illustrative warning threshold for this demo, configurable in the analysis library
   (`scripts/lib/privacy`); it is not a guarantee of anonymity.

## Who it's for

- **Freelancers and remote workers paid on Stellar** who need to show a landlord or a lender that they earn
  enough, without handing over their wallet and every payment in it.
- **Payroll and payout platforms on Stellar.** Paying through the `nomina` contract turns each payout into a
  provable payslip. Users get proof of income; the platform shares no data with anyone.
- **Lenders, landlords and Soroban protocols.** One cross-contract call reads `Verified` for a request
  (see *For contracts* on the site). Nothing to collect, store or leak.
- **Privacy builders.** The disclosure analyzer below works for any proof over a public log, not only income.

## Integration path

zk-Nómina is not integrated with any platform yet. This is how a payout platform that already pays people on
Stellar (payroll, freelance marketplaces, or a disbursement tool such as the Stellar Disbursement Platform)
would add proof of income. Recipients receive the same tokens as before.

1. **Become an approved payer.** The contract admin calls `add_employer(platform)` once.
2. **Recipients opt in.** A recipient calls `register(recipient, key)` once from their wallet. The key is
   `K = Poseidon(secret)`; the secret never leaves the recipient's device.
3. **Pay through the contract.** The platform replaces a plain token transfer with
   `pay(platform, recipient, amount)`. Same token, same amount, one call. The payslip leaf is appended in
   the same transaction (~20.9 M CPU on testnet).
4. **Verifiers ask, recipients prove.** A lender, landlord or protocol calls `create_request` and later reads
   `get_request(id)` until it is `Verified`. Recipients prove in the browser at
   [denikram.github.io/zk-nomina](https://denikram.github.io/zk-nomina/), or in the platform's own app with
   the same client library the site uses (`scripts/lib`: tree, witness, disclosure analyzer).

The platform shares no data with anyone: verifiers learn only that the statement holds, and the disclosure
analyzer warns recipients before a proof would narrow them down.

## Use the analyzer in your protocol

The analysis is plain ES modules in `scripts/lib/privacy` (covered by `npm run test:privacy`). Give it the public
receipt log, the prover's wallet, what an observer can already link to them, and the next statement:

```js
import { assessDisclosure } from "./scripts/lib/privacy/nomina.mjs";

// receipts: the public log [{ index, recipient, amount, period, employerId, paymentId }],
//           e.g. rebuilt from the contract's receipt pages
// past:     earlier proofs this observer can link: [{ threshold, periodStart, periodEnd, leafCount }]
const a = assessDisclosure(receipts, myWallet, past, { threshold, periodStart, periodEnd }, { k: 5 });

a.combinedBefore; // wallets matching everything proved so far      (demo, before Q3: 12)
a.combinedAfter;  // ...and also this statement                     (demo: 4)
a.dangerous;      // fewer than k would remain                      (demo: true)
a.recommended;    // a lower threshold keeping >= k — show it to the prover only (demo: 4,850)
```

`recommended` can be close to the prover's exact income, so it must never be sent to the verifier.
For the full pre-proof decision with history snapshots and the warning gate, see `assessBeforeProof` in
`scripts/lib/privacy/history.mjs`.

## The finding, on real testnet transactions

The payroll here is synthetic (demo accounts and made-up amounts), but every payment, request and proof is
a real Stellar testnet transaction on the public demo contract. Two proofs to the same verifier (requests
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
`--quick` skips the slow suites). Requirements: **Node.js 22.12+** (required by `@stellar/stellar-sdk` 17.5; tested
on Node 22 and 24), Rust for the contract tests, Chrome/Chromium for the UI tests (set `CHROME_PATH` if it isn't
found). Last full online run by the independent reviewer: 17 PASS, 0 FAIL, 0 SKIP.

| Claim | How it is checked |
|---|---|
| The circuit, proving key and verification key are exactly the pinned ones | SHA-256 manifest of every artifact and of the circuit sources (`artifacts/manifest.json`) |
| The circuit rejects cheating: someone else's receipts, wrong secret, two receipts in one period, non-consecutive or reversed periods, a receipt counted twice, out-of-window, below threshold, forged amount, amount ≥ 2^64, a nullifier for another verifier or challenge, a non-binary Merkle path | 2 accept + 13 reject cases with real witnesses (`scripts/test-circuit.mjs`) |
| A receipt is created only by a real transfer; proofs verify on-chain; replay and cross-request use are rejected | 21 Soroban tests incl. a real Groth16 proof (`contracts/nomina/src/test`) |
| A wallet can rebuild the tree from the contract alone | Offline pipeline test; online: judge rebuilds the live receipt log and compares with `root()` |
| The deployed contract matches the pinned Wasm hash | judge hashes the on-chain Wasm and compares it with the SHA-256 recorded in `web/public/deployment.json` (it does not rebuild the Rust source) |
| Proofs from the live site were verified on-chain | judge reads the `Verified` status of requests #2–#5 from the contract (`evidence/live-demo.json`). It does not decode the transactions themselves; the explorer links above show them, and the reviewer checked their XDR and historical roots independently |
| The intersection math is right (states, snapshots, recommendations) | 513 checks incl. brute-force comparisons and a real proof on the demo data (`scripts/test-privacy.mjs`) |
| The warning does not deadlock or open on errors in the tested cases (empty history, errors, corrupt storage, two tabs) | 78 history checks + 80 browser checks at 1100 / 390 px (`scripts/test-history.mjs`, `scripts/test-ui.mjs`) |
| The demo story is what the page shows | judge recomputes 30→12→4→1 and, with the analyzer's thresholds, 30→12→5→5 |
| The real-chain experiment above | judge recomputes the candidate sets from the live receipt log at the recorded snapshots (79 and 98 receipts) |

## Status

| Component | State |
|---|---|
| Circuit `circuits/income.circom` v2-b (3 receipts in 3 consecutive periods, depth-12 tree, 11,021 constraints) | ✅ working, 15 accept/reject cases |
| Pinned Groth16 artifacts (`artifacts/`, SHA-256 manifest) | ✅ |
| Wallet-side client: on-chain receipts (+ events cross-check) → tree → receipt picking → proof (offline test) | ✅ |
| Full testnet scenario `npm run testnet:e2e` | ✅ 17 tx on testnet (see Deployments) |
| Soroban contract `contracts/nomina` (router, Merkle tree, Groth16 verifier, requests) | ✅ working, 21 tests (incl. auth, receipt log paging, TTL policy, open-payers demo mode, storage-key encoding) |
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
| One key per wallet: a wallet cannot register another wallet's key `K` | `K` is unique across addresses (`KeyInUse`); this does not stop someone from proving with income that is not theirs (see limitations) |
| No double counting | One receipt per period, periods consecutive; plus strictly increasing `payment_id` |
| Amount/period soundness | 64-bit amount and 32-bit period range checks; window check in circuit |
| Proof is bound to one request, single use | Public `nullifier = Poseidon(secret, verifier_id, challenge)`; requests are single-use and expire |
| Recipient wallet stays out of the verification transaction | `submit_proof` requires no signature (tested): anyone can submit a valid proof. The web app uses a fresh one-time relayer; the e2e script lets the verifier submit |
| Stale/forged tree | Only the last 30 on-chain roots are accepted |
| Malleable field inputs | All public inputs checked `< r` |

### Honest limitations

- **Transfers are public.** Hiding is from the *verifier*, not from chain observers. If very few
  wallets satisfy a condition — or the intersection of several proofs — a verifier who scans the chain
  can narrow you down. The analyzer **measures and warns**; it does not hide the payments. The real fix is
  confidential amounts (future work). Candidate counts are exact for the modelled public receipt log and linkage
  assumptions; reading the set reduction as information leakage in bits assumes a uniform prior over candidates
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
SHA-256 of every file and of the circuit sources. `npm test`, `npm run judge` and the proving scripts verify them;
editing the circuit without re-pinning fails loudly. Re-pinning (`npm run artifacts:pin -- --force`)
changes the deployed VK and is a maintainer decision recorded in `DECISIONS.md`.

## How to run

**Fastest:** the live site needs nothing installed: https://denikram.github.io/zk-nomina/ (instant demo at `#/demo`).

**Run the demo locally (one command after install):**

```bash
git clone https://github.com/DeniKram/zk-nomina && cd zk-nomina
npm ci
npm run web:dev            # http://localhost:5173 — the same site, talking to the public testnet contract
```

No environment variables and no secrets are needed: the site reads the deployed contract from
`web/public/deployment.json` and uses an in-browser demo account (friendbot) if you have no wallet.
Optional variables, only for the maintenance scripts: `RPC_URL` (testnet RPC, has a default),
`SECRET` (testnet account to pay for `testnet:keep-alive`; friendbot otherwise), `FRESH=1`
(restart `testnet:e2e` from scratch), `CHROME_PATH` (browser for UI tests).

**Everything else.** Linux, macOS or WSL2. Requires Node.js 22.12+, Rust (stable), and for deployment the
[Stellar CLI](https://developers.stellar.org/docs/tools/cli) v30+ and `rustup target add wasm32v1-none`.

```bash
npm ci
npm run judge              # every claim, offline + live testnet (see above)
npm test                   # artifact hashes, circuit, client, analyzer, privacy, history, 21 contract tests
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
paid call anyone can make: `extend_ttl(ledgers)` (instance, code and all receipt pages, not requests), e.g.
`KEEP_ALIVE_LEDGERS=535680 npm run testnet:e2e` for the e2e deployment. The **public demo contract**, including
every `Request` entry that the site and `npm run judge` read, is kept alive with
`npm run testnet:keep-alive -- --days 45` (`--dry-run` shows each entry's TTL; standard ExtendFootprintTTL /
RestoreFootprint operations, no contract change; the storage-key encoding is locked by tests on both sides).
Signing clients pass `restore: true`; read-only checks such as `judge` cannot restore archived entries.

Maintainers only: `npm run build:circuit` + `npm run artifacts:pin` (see above).

## Deployments

**Live web app:** https://denikram.github.io/zk-nomina/ — public demo contract
[`CAUZTSJKJX45TT4NG6UXLW7YNM3J3VIKRK5SG2O6AEGJCAH5VYQB3EEA`](https://stellar.expert/explorer/testnet/contract/CAUZTSJKJX45TT4NG6UXLW7YNM3J3VIKRK5SG2O6AEGJCAH5VYQB3EEA)
(`open_payers = true`, testnet XLM as demo currency, 60-second months). Works with Freighter (Testnet)
or with an in-browser demo account.

**Stellar testnet** — full end-to-end run with the same Wasm as the public demo contract, 17 transactions,
all `SUCCESS` ([evidence JSON](evidence/testnet-2026-12-17T20-51-26-813Z.json); an earlier run with a previous
build is in [evidence/testnet-2026-12-17T19-54-31-389Z.json](evidence/testnet-2026-12-17T19-54-31-389Z.json)).

- Contract: [`CBRXZDFKMHOKHEKFDEFTXRHGBURCMLK2MDDIOXWDPQQL75KJAIMWZBEU`](https://stellar.expert/explorer/testnet/contract/CBRXZDFKMHOKHEKFDEFTXRHGBURCMLK2MDDIOXWDPQQL75KJAIMWZBEU)
- Wasm SHA-256 `e01302c1cfa6e79da353a6649ca958692562ea4687c3abf6488f5d152e662855` (same as the public demo contract), circuit `income-v2-b`,
  demo period 60 s, token `tUSDC` (demo, not real USDC)
- Tree rebuilt from **5 on-chain receipts** (incl. a decoy recipient and an extra same-period
  payment that the picker skips), cross-checked against RPC events

| Step | Transaction | CPU (network simulation) |
|---|---|---:|
| Deploy (constructor, pinned VK) | [`72ae0afb32…`](https://stellar.expert/explorer/testnet/tx/72ae0afb32fd58fe589b2f5577325e198592b4aec8aca100825b4bfa0d4fbfbc) | 16.1 M |
| Approve employer | [`f5aac60939…`](https://stellar.expert/explorer/testnet/tx/f5aac609391747d8c49239073ffce0f77983abe9645bf73cefeceb6de331f4fa) | 1.1 M |
| Register recipient key K | [`fe04ba5dca…`](https://stellar.expert/explorer/testnet/tx/fe04ba5dca0268dd7d189e1706465311dfaec3edafd085bbfa6e9e93b903d7f2) | 0.9 M |
| Pay — period 1 | [`8b7f0a9dde…`](https://stellar.expert/explorer/testnet/tx/8b7f0a9dde604cf18f6d85ac8389bff4247d6dbd978a22625ea99b1e041310f2) | 20.9 M |
| Pay — period 2 | [`e3d94186e1…`](https://stellar.expert/explorer/testnet/tx/e3d94186e1934ae48b7e6b7a5dd282d7da352653a2272a65d75bcd17ddd86d02) | 20.9 M |
| Pay — period 3 | [`6e9bef6d1a…`](https://stellar.expert/explorer/testnet/tx/6e9bef6d1ae471b5bc7b00e0889dd17f6f9573f6b5dbb2168cb82fae71d92075) | 21.0 M |
| Verifier request (≥ 3,000 tUSDC, 3 periods) | [`a750496839…`](https://stellar.expert/explorer/testnet/tx/a750496839e344018fc1170a55a2c0560851d47f1ec2e3157f663aa01e59223f) | 1.4 M |
| **Groth16 proof verified on-chain → `Verified`** | [`57d025af64…`](https://stellar.expert/explorer/testnet/tx/57d025af6404c89e64b3bdac698034de6d0efd9cdbd8ea766913af789afdf49e) | 37.9 M |

Rejected on-chain (simulation): replaying the proof → `Error(Contract, #14)` RequestNotPending;
the same proof for another request → `Error(Contract, #16)` InvalidProof.

## AI assistance

Built with AI pair-programming assistance (Claude, ChatGPT); design decisions are logged in `DECISIONS.md`.

## Built with

Stellar Protocol 25 "X-Ray" BN254 + Poseidon host functions, `soroban-sdk` 30, `soroban-poseidon` 30,
Circom 2.2, circomlib, snarkjs.

## License

MIT
