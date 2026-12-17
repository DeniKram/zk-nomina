# Tasks

Owners: `[denis]`, `[claude]`, `[gpt]`. Status: ☐ todo · ◐ in progress · ☑ done.
Deadline: **2026-12-29 20:00 UTC** (21:00 Barcelona). Only work done during the hackathon counts.

## Core (done)
- ☑ `[claude]` Circuit `income.circom` (3 receipts, depth 12, threshold, period window, nullifier)
- ☑ `[claude]` Contract: router, Merkle tree, Groth16 verifier, requests, events
- ☑ `[claude]` Poseidon compat Circom = JS = Soroban (52 vectors)
- ☑ `[claude]` Tests: real proof, attacks, auth requirements (14)
- ☑ `[gpt]` Independent reproduction + review (WASM build, circuit negative cases)

## Next
- ☑ `[denis]` GitHub repo, statement B
- ☑ `[claude]` Circuit v2-b (consecutive periods), 15 circuit cases, pinned artifacts
- ☑ `[claude]` `scripts/testnet-e2e.mjs` (+ offline client test) — PR `claude/statement-b-e2e`
- ☑ `[gpt]` Review PR #1/#2, first testnet run (failed at deploy: rent fee) 
- ☑ `[claude]` Fix TTL policy + review findings on `claude/onchain-receipts`
- ☑ `[gpt]` Testnet e2e run: 17 tx SUCCESS, Verified, #14/#16 rejections (evidence/)
- ☑ `[claude]` On-chain receipt log + client reads it — PR `claude/onchain-receipts` (stacked on PR #1)
- ☑ `[claude]` README "Deployments" from evidence
- ☐ `[denis]` Merge PR #2 into PR #1's branch, then PR #1 into main
- ☐ `[gpt]` Privacy Risk Analyzer math: candidate set = wallets whose best-3 eligible payments in window sum ≥ X (match exact circuit statement)
- ☐ `[claude]` Analyzer implementation (reads contract events)
- ☐ `[claude]` Web app: employer / freelancer (browser proving) / landlord
- ☐ `[claude]` Dense demo dataset (dozens of recipients) for the analyzer story
- ☐ `[gpt]` Review every PR before merge
- ☐ `[denis]` Demo video (2–3 min), DoraHacks submission
