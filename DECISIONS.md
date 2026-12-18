# Decisions

Append-only log. Read this before changing anything; don't redo a settled decision without
a new entry that explains why. Format: date — decision — reason — who.

- 2026-12-17 — Project: zk-Nómina (privacy-aware proof of earnings) for Stellar Hacks: Full Orbit — differentiated from Opal (single-payment disclosure) by multi-payment aggregation, threshold proofs, on-chain verification and a Privacy Risk Analyzer — Denis
- 2026-12-17 — Proof system: Circom + Groth16 (snarkjs), verified on Soroban via BN254 host functions — cheapest verification (~36M CPU), mature tooling; Noir/UltraHonk on Soroban lacks a released ZK-flavour verifier — Denis/Claude/GPT
- 2026-12-17 — Hash: Poseidon (circomlib params, `soroban-poseidon` T=2..6), NOT Poseidon2 — must match circuit, JS and contract; 52 test vectors — Claude
- 2026-12-17 — Leaf = Poseidon(K, amount, period, employer_id, payment_id) computed by the contract in the same call as the token transfer; K = Poseidon(secret) — secret never on-chain, receipt provably tied to a real transfer — Claude (fix from GPT review)
- 2026-12-17 — Anti double-counting: payment_id strictly increasing in circuit — Claude
- 2026-12-17 — K unique across addresses (`KeyInUse`) — prevents a second wallet lending receipts — Claude (from GPT review #3)
- 2026-12-17 — Proof binding: per-request challenge chosen by the verifier, single-use, expiring; `submit_proof` needs no signature — recipient wallet never appears in verification — Claude
- 2026-12-17 — Claim wording: "bound to one request, single use" (not "non-transferable"); identity binding out of scope — GPT review #2
- 2026-12-17 — Tree depth 12 (4096 receipts), root history 30 — Claude
- 2026-12-17 — Trusted setup: local dev only, disclosed in README — GPT review
- 2026-12-17 — Demo token: clearly labelled test token, never shown as real USDC — GPT review #6
- 2026-12-17 — Collaboration: one GitHub repo, branches `claude/*`, `gpt/*`, PRs into `main` merged by Denis — Denis

- 2026-12-17 — **Statement B**: 3 receipts in 3 CONSECUTIVE periods inside the window, sum ≥ X ("three payslips in a row"); circuit income-v2-b — Denis
- 2026-12-17 — Demo periods: 60 s (`PERIOD_SECS`), production would be ~30 days — Denis
- 2026-12-17 — **Pinned Groth16 artifacts** in `artifacts/` with SHA-256 `manifest.json` (wasm, zkey, VK, circuit source hash). Tests and scripts never rewrite the VK. Independent setups are incompatible (InvalidProof #16 reproduced by GPT) — GPT/Claude
- 2026-12-17 — Artifacts committed to the repo (10 MB) instead of only a Release: this session cannot create releases, and a self-contained repo is simpler for judges. A Release mirror may be added by Denis; `fetch-artifacts.mjs` supports it — Claude
- 2026-12-17 — Testnet e2e via JS stellar-sdk (`contract.Client`, spec-based encoding), resumable state in `.testnet/`, evidence in `evidence/` — GPT proposal, Claude implementation
- 2026-12-17 — Receipt picking: per period take the largest receipt, choose the consecutive run with the best total — Claude
- 2026-12-17 — **On-chain receipt log** (`receipts(from, count)`, pages of 32, max 32 per call after review — 256 receipts are ~61 KB XDR vs the 16 KB events+return limit): wallets and the analyzer read receipts from the contract, not from RPC events, which expire (~days) before judging; events stay as a cross-check. Cost: pay 16.6M → 17.0M CPU — Denis/Claude
- 2026-12-17 — Web app: static site (GitHub Pages/Vercel), no own backend; Freighter for signing, browser proving, Stellar public RPC — Denis/Claude
- 2026-12-17 — **TTL policy**: no implicit TTL extension anywhere (reads never write); explicit `extend_ttl(ledgers)` for instance + code + receipt pages; clients use `restore: true`. Reason: deploy failed on testnet with ~617 XLM resource fee (> uint32 tx fee) because the constructor extended instance+code (66 KB) to ~1 year. Fee bump rejected as a fix: it hides a real cost that would be paid on mainnet — GPT found, Claude fixed
- 2026-12-17 — e2e asserts exact contract errors (#14, #16) and `Verified` status; event cross-check fails on data mismatch, tolerates expiry; resumed state bound to Wasm hash, VK, circuit, period — GPT review
- 2026-12-17 — Demo verifier persona: landlord as the main story + "For contracts" page (a lender contract reads `Verified`); UI in English — Denis ("do what's best")
- 2026-12-17 — `open_payers` constructor flag: demo instance lets payers self-register (true); production/e2e use admin approval (false). Honest trust model stated in README — Claude
- 2026-12-17 — Public demo currency: native testnet XLM (friendbot, no trustlines); e2e keeps the tUSDC demo token — Claude
- 2026-12-17 — Proof submission through a one-time in-browser relayer account (friendbot-funded): the freelancer's wallet never appears in the verification tx — Claude
- 2026-12-17 — Privacy Risk Analyzer v1: anonymity set = wallets whose best 3-consecutive-period total in the window ≥ threshold (exact circuit statement); suggests the highest threshold keeping k ≥ 5 — Claude (GPT to review the math)
- 2026-12-17 — Web app: Vite + plain DOM (no framework), shares scripts/lib with the tests; GitHub Pages via Actions — Claude
- 2026-12-17 — Analyzer safeThreshold = min(myTotal, k-th largest total) (GPT found the bug; brute-force property test, 500 random sets) — GPT/Claude
- 2026-12-17 — Demo payroll builds the 3-month run from the periods the contract actually recorded and reports success only if pickReceipts finds the run — GPT review
- 2026-12-17 — Prove flow: expiry check before proving, is_known_root right before submit (rebuild + re-prove once), explicit Verified check — GPT review
- 2026-12-17 — Freelancer can use an in-browser demo account (no Freighter needed for judges) — Claude
- 2026-12-18 — **zk-Nómina v2 approved**: keep contract + circuit; add Privacy Firewall core (off-chain), Intersection Analyzer, instant demo, minimal local history; SDK packaging and confidential-token leakage go to the SCF application — Denis/Claude/GPT
- 2026-12-18 — Metric named **Anonymity Set Reduction** = log2(|before|/|after|), valid under a uniform prior only — NOT a lower bound on leakage (GPT correction of Claude) — GPT
- 2026-12-18 — Statements evaluated on the snapshot of their root (leaf count); history stores the root/leaf count actually used; |S| = 0 reported as inconsistency — Claude/GPT
- 2026-12-18 — Demo story uses **quarterly** windows: same-window thresholds are nested (0 bits), overlapping sliding windows are too correlated; disjoint quarters give 30→12→4→1 on a deterministic synthetic set (seed 7, 72 wallets) — Claude
- 2026-12-18 — Slogan: "Prove your income. Know what you reveal." — GPT/Denis
