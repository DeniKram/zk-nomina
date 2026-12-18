# Privacy model: what a zk-Nómina proof reveals

> Zero-knowledge proofs hide your private inputs. The statements you prove can still reveal who you are.

## Observer

The observer sees everything public:

- the on-chain receipt log `R` (recipient, amount, period, payer id, payment id, leaf index) — the same
  data the token transfers already expose;
- for each verified proof: its public inputs (root, threshold, window, verifier id, challenge, nullifier).

Proofs are **cryptographically unlinkable**: the nullifier `Poseidon(secret, verifier_id, challenge)` differs
for every request. Linking proofs requires **off-chain** knowledge that they came from the same person —
e.g. one landlord asking the same tenant every quarter, or several verifiers who share the applicant's identity.
The analyzer assumes such linkage for the disclosures in the prover's local history.

## Candidate sets

A statement `P = (threshold, [periodStart, periodEnd])` is satisfied by wallet `w` iff `w` has receipts in
3 consecutive periods inside the window whose best total (largest receipt per period) is ≥ threshold —
exactly what circuit `income-v2-b` proves.

A proof made under a root with `n` leaves is evaluated on the snapshot `R[0..n)`:

S_i = { w : P_i(w) = 1 on R[0..n_i) }

The log is append-only, so `S_i` can only grow over time; evaluating on the snapshot is what the observer can
do and what the analyzer does. The history therefore stores the root and leaf count actually used.

Linked disclosures: `S = S_1 ∩ … ∩ S_m`. The real prover is in every `S_i`, so `|S| ≥ 1`.
**`|S| = 0` is reported as an inconsistency** (incomplete history, wrong snapshot or wrong linkage assumption),
never as "infinitely identifying".

**Linkage** here means the observer knows the statements were proven from the **same underlying wallet**
(e.g. the same applicant, or verifiers who share notes). In the current circuit the nullifier is per request,
so proofs are not linkable cryptographically; the link always comes from outside the protocol.

## Metric: Anonymity Set Reduction

ASR = log2(|S_before| / |S_after|)

It equals the information revealed **only under a uniform prior over the candidates**. With a non-uniform
prior it is neither a lower nor an upper bound: if the 10 remaining wallets out of 100 already held 99% of
the prior mass, the surprisal is ≈ 0.015 bits, not 3.32. It is not a re-identification probability and not a
differential-privacy guarantee.

## Recommendation

For a new statement with window `W`, given the linked set `B = ∩ past S_i`, the highest threshold the prover
can still satisfy while at least `k` wallets of `B` satisfy it is

t* = min(myScore, k-th largest score_W(w) for w ∈ B)

(`null` if fewer than `k` wallets of `B` have any score). The verifier sets the threshold, so the prover's
options are: ask for a lower threshold, proceed anyway, or decline. The app never changes a request.

`t*` is **private**: it can equal the prover's exact income (when `myScore` is the minimum). It is shown to
the prover only and never sent to the verifier automatically.

`assessDisclosure` returns an explicit `state`:

| state | meaning | risk / advice |
|---|---|---|
| `ok` | history consistent, request provable | risk of the combined set after proving; `t*` |
| `cannot-prove` | history consistent, prover is below the request | no risk verdict; `t*` still offered |
| `inconsistent-history` | past disclosures exclude the prover | no risk, no `t*` (the history is wrong) |

Every past disclosure must carry its snapshot (`leafCount` of the root it was proven against); a missing
snapshot is an error, never silently replaced by the current log, and so is a snapshot larger than the loaded
log (the log is incomplete). With no history the state is never `inconsistent-history`: a new user with no
receipts gets `cannot-prove`. `k` must be a positive integer (checked in `recommendThreshold` too).

## Same window, different thresholds

For one window and one snapshot, `S(≥5000) ⊆ S(≥4000)`: the intersection equals the strictest statement and
looser ones add 0 bits. Leakage through intersection needs **non-nested** candidate sets. Different windows
can produce non-nested candidate sets, but do not guarantee them; different snapshots (new receipts between
proofs) can produce them too. The demo uses disjoint quarters. Independent check by ChatGPT, at threshold
**5,000** (not the demo's 5,100): over 200 seeds, 107 datasets had ≥20 candidates per statement under both
designs; quarterly windows reached a single candidate in 41 of them, sliding windows in 2.

## Limits

- A wallet is not a person; but a verifier who already knows the person learns the wallet, and with it the
  whole public payment history.
- Side channels are out of scope: transaction timing, relayer funding, network metadata.
- Receipts are public because the token transfers are public. The real fix is confidential amounts
  (out of scope for the hackathon); the analyzer informs, it does not protect.
- The local history is incomplete if the user proved from another device.

## Demo dataset (synthetic, labelled)

`scripts/lib/privacy/demo-data.mjs`, seed 7: 72 wallets, 12 months. Maria earns steadily, the others are
volatile. She proves her quarterly income four times: Q1–Q3 to her **landlord**, Q4 to a **lender**. The table
below is the colluding view (both verifiers share what they learned, so all four proofs are linked):

| Disclosure | Candidates alone | Linked candidates | ASR (bits) |
|---|---:|---:|---:|
| Q1 ≥ 5,100 | 30 | 30 | 1.26 |
| Q2 ≥ 5,100 | 26 | 12 | 1.32 |
| Q3 ≥ 5,100 | 22 | 4 | 1.58 |
| Q4 ≥ 5,100 | 24 | **1 (Maria)** | 2.00 |

Every proof alone hides Maria among 22–30 wallets; together they identify her (6.17 bits in total).
The teaching moment is Q3: with k = 5 the analyzer recommends **≥ 4,850** (keeps ≥ 5 linked candidates)
instead of 5,100 (leaves 4). By Q4, k = 5 is already impossible under that history.

The instant demo (`#/demo`, `scripts/lib/privacy/simulator.mjs`) lets you switch the observer model:

| Observer model | Q1 | Q2 | Q3 | Q4 |
|---|---:|---:|---:|---:|
| Unlinked baseline (counterfactual) | 30 | 26 | 22 | 24 |
| Same verifier (landlord links Q1–Q3; lender starts fresh) | 30 | 12 | 4 | 24 |
| Colluding verifiers | 30 | 12 | 4 | **1** |
| App-scoped nullifier, hypothetical v3 (one app per verifier) | 30 | 12 | 4 | 24 |

Colluding, if Maria asks for the recommended thresholds at Q3 (4,850) and Q4 (3,250): 30 → 12 → 5 → 5.
The simulation assumes the verifier accepts the lower threshold and does not model what the negotiation leaks.
`scripts/test-privacy.mjs` asserts these numbers and generates a real Groth16 proof on this dataset.

## Privacy History (real proofs)

After every successful proof the web app stores, **in this browser only**, what the verifier learned:
contract, wallet, request id, verifier address, threshold, window, and the snapshot the proof was made on
(root + `leafCount`). Never the secret, the amounts or the payers (`scripts/lib/privacy/history.mjs`).

Before the next proof, `preProofCheck` evaluates the request under two linkage assumptions:

| Assumption | Linked history | Effect |
|---|---|---|
| this verifier links its own requests (realistic) | records with the same verifier address | below `k`: warning; the prove button stays disabled until the user picks *Prove anyway* |
| all verifiers involved share notes (worst case) | all records | below `k`: informational notice only |

The warning offers **Request a lower threshold** (a message to copy; the app never changes or sends a request),
**Prove anyway** and **Cancel**. The number to ask for is the private recommendation rounded down to two
significant digits (4,850 → 4,800), because the number you say out loud is disclosed too; a lower threshold only
adds candidates, so it still keeps `k`.

Limits: proofs made from another device are invisible; storage can be cleared or edited (an inconsistent
history disables the advice instead of guessing); a history snapshot larger than the loaded log is an error.
