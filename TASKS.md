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
- ☑ `[denis]` Merged PR #2 and PR #1
- ☑ `[claude]` Analyzer v1 (`scripts/lib/analyzer.mjs` + tests) — ☐ `[gpt]` review the math
- ☑ `[claude]` Web app `web/` (PR `claude/web-app`): freelancer, prove + analyzer, verifier, for contracts; demo payroll with crowd
- ☑ `[gpt]` demo deployed (`CAUZTSJK…`), fresh e2e evidence
- ☑ `[claude]` Review fixes: analyzer safeThreshold, demo timing, prove root/expiry/Verified; demo account — PR `claude/demo-fixes`
- ☐ `[denis]` Settings → Pages → Source: GitHub Actions; install Freighter (testnet) and click through the site
- ☐ `[claude]` Polish after first real run (UX, errors, copy), video script
- ☐ `[gpt]` Review every PR before merge
- ☐ `[denis]` Demo video (2–3 min), DoraHacks submission

## v2 (approved 2026-12-18)
- ☐ `[gpt]` Live check of PR #5 on the site (demo payroll → request → Verified)
- ◐ `[claude]` PR v2-1: privacy core (`scripts/lib/privacy/`), demo data generator, tests, `docs/privacy-model.md`
- ☐ `[claude]` PR v2-2: instant Interactive Demo (synthetic, no RPC) + Disclosure Simulator
- ☐ `[claude]` PR v2-3: local history (root + leaf count) + pre-proof warning (lower / proceed / cancel)
- ☐ `[gpt]` Review math of each PR; README threat model
- ☐ `[claude]` Polish; `[denis]` video; extend_ttl before submission

- [x] v2-3 Privacy History: local record per proof (root + leafCount), pre-proof check (this verifier / all verifiers), warning with Request lower / Prove anyway / Cancel, history table on Freelancer tab (`scripts/lib/privacy/history.mjs`, `npm run test:history`)
