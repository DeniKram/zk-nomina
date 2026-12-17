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
- ☐ `[denis]` Create GitHub repo, decide statement A/B (DECISIONS.md → Open)
- ☐ `[claude]` Apply A/B decision to circuit + regenerate fixtures
- ☐ `[claude]` `scripts/testnet-e2e.mjs`: deploy (JS SDK), demo token + trustlines, employers, register, 3 payments, request, rebuild tree from RPC events, prove, submit; save tx hashes to `evidence/`
- ☐ `[gpt]` Run testnet-e2e from a network-enabled sandbox, report hashes / errors
- ☐ `[gpt]` Privacy Risk Analyzer math: candidate set = wallets whose best-3 eligible payments in window sum ≥ X (match exact circuit statement)
- ☐ `[claude]` Analyzer implementation (reads contract events)
- ☐ `[claude]` Web app: employer / freelancer (browser proving) / landlord
- ☐ `[claude]` Dense demo dataset (dozens of recipients) for the analyzer story
- ☐ `[gpt]` Review every PR before merge
- ☐ `[denis]` Demo video (2–3 min), DoraHacks submission
