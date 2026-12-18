// Disclosure Simulator: the instant demo's logic (synthetic data, no chain).
//
// Story: Maria proves her quarterly income four times. Q1–Q3 go to her
// landlord, Q4 goes to a lender. Before each proof the app assesses the
// request; if it is dangerous she can ask for a lower threshold, proceed
// anyway or cancel. The observer model decides which past disclosures the
// current verifier can link to this one:
//
//   independent  counterfactual baseline: nobody links anything
//   same         one verifier links its own requests (it knows the applicant)
//   colluding    all verifiers share what they learned
//   scoped       HYPOTHETICAL circuit v3 with an app-scoped nullifier
//                Poseidon(secret, app_id): proofs to one APP are linked
//                cryptographically, even with fresh names/wallets. Grouped by
//                `app` (here one app per verifier). The nullifier lets a
//                contract DETECT reuse of one secret; its policy decides what
//                to block. Not full Sybil resistance. Not implemented.
//
// In the current circuit the nullifier is per request, so every link here
// comes from outside the protocol except in the hypothetical `scoped` mode.
import { assessDisclosure, statementSet, universeOf } from "./nomina.mjs";
import { intersect, setReduction } from "./sets.mjs";

export const MODES = Object.freeze({
  independent: { label: "Unlinked baseline", short: "Unlinked", hypothetical: false,
    text: "Counterfactual baseline: as if no verifier could tell that two proofs came from the same person. Proofs are cryptographically unlinkable, but a landlord who receives three of them from Maria knows they are hers." },
  same: { label: "Same verifier", short: "Same verifier", hypothetical: false,
    text: "A verifier links its own requests because it knows who applied (off-chain identity)." },
  colluding: { label: "Colluding verifiers", short: "Colluding", hypothetical: false,
    text: "The landlord and the lender share notes: every proof is linked to every other." },
  scoped: { label: "App-scoped nullifier (hypothetical v3)", short: "v3 nullifier", hypothetical: true,
    text: "Hypothetical circuit v3: proofs to one app share a nullifier, so they are linked even without identity (here each verifier is its own app). This lets a contract detect reuse of one secret; its policy decides what to block. Not full Sybil resistance. Not implemented." },
});

export const STORY = Object.freeze([
  { statement: 0, verifier: "Landlord", app: "rentals" },
  { statement: 1, verifier: "Landlord", app: "rentals" },
  { statement: 2, verifier: "Landlord", app: "rentals" },
  { statement: 3, verifier: "Lender", app: "lending" },
]);

export const CHOICES = Object.freeze(["proceed", "lower", "cancel"]);

/** Past disclosures the verifier of `current` can link to it under `mode`. */
export function linked(mode, current, disclosed) {
  if (!MODES[mode]) throw new RangeError(`unknown mode ${mode}`);
  if (mode === "independent") return [];
  if (mode === "colluding") return disclosed;
  if (mode === "scoped") return disclosed.filter((d) => d.app === current.app);
  return disclosed.filter((d) => d.verifier === current.verifier); // same
}

/**
 * Run the story. `choices[i]` is the user's answer at step i ("proceed",
 * "lower" or "cancel"); steps without a choice are not run yet.
 * Returns one row per step that has been reached.
 */
export function simulate(data, mode, choices = [], { k = 5, me = "MARIA", story = STORY } = {}) {
  const universe = universeOf(data.receipts);
  const disclosed = []; // { step, verifier, statement } actually proven
  const rows = [];
  for (let i = 0; i < story.length; i++) {
    const s = story[i];
    const request = data.statements[s.statement];
    const history = linked(mode, s, disclosed);
    const a = assessDisclosure(data.receipts, me, history.map((d) => d.statement), request, { k });
    const before = intersect(history.map((d) => statementSet(data.receipts, d.statement)), universe);
    const row = { step: i, verifier: s.verifier, request, linkedSteps: history.map((d) => d.step), assessment: a, before, choice: null, proven: null, after: before };
    rows.push(row);
    const choice = choices[i];
    if (!choice) break;
    if (!CHOICES.includes(choice)) throw new RangeError(`unknown choice ${choice}`);
    if (choice === "proceed" && a.state !== "ok") throw new RangeError(`step ${i}: cannot prove the request (state ${a.state})`);
    if (choice === "lower" && a.recommended === null) throw new RangeError(`step ${i}: no lower threshold keeps k=${k}`);
    row.choice = choice;
    if (choice !== "cancel") {
      // "lower": the verifier is asked for, and (in the simulation) accepts, the
      // recommended threshold. Leakage from the negotiation itself is NOT modelled.
      const threshold = choice === "lower" ? a.recommended : request.threshold;
      const statement = { ...request, threshold };
      row.proven = statement;
      row.after = intersect([before, statementSet(data.receipts, statement)]);
      disclosed.push({ step: i, verifier: s.verifier, app: s.app, statement });
    }
    // cumulative ASR of this verifier's view vs the whole log (uniform prior)
    row.bits = setReduction(universe.size, row.after.size).bits;
  }
  return { universe: universe.size, rows, done: rows.length === story.length && rows.at(-1).choice !== null };
}
