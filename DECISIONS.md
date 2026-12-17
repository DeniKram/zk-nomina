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

## Open

- **Statement A vs B**: A = "3 distinct payments, total ≥ X in window" (current). B = additionally "in 3 distinct periods" (periods strictly increasing). — awaiting Denis
