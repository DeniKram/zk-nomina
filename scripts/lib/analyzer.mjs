// Single-request Privacy Risk Analyzer — thin wrapper over the Privacy
// Firewall core (scripts/lib/privacy/), kept for the web app and tests.
// See privacy/nomina.mjs for the exact statement-B semantics and
// assessDisclosure() for analysis that includes past disclosures.
import { candidates, recommendThreshold, riskLevel as risk } from "./privacy/sets.mjs";
import { scoresFor } from "./privacy/nomina.mjs";

/** Best provable total per recipient for a window (null if no consecutive run). */
export function bestTotals(receipts, { periodStart, periodEnd }) {
  return scoresFor(receipts, { periodStart, periodEnd });
}

/** Number of wallets that could satisfy (threshold, window). */
export function anonymitySet(totals, threshold) {
  return candidates(totals, threshold).size;
}

export const riskLevel = risk;

/** Analysis of one request without history (see privacy/nomina.mjs assessDisclosure). */
export function analyze(receipts, me, request, { k = 5 } = {}) {
  const totals = bestTotals(receipts, request);
  const mine = totals.get(me) ?? null;
  const threshold = BigInt(request.threshold);
  const set = anonymitySet(totals, threshold);
  return {
    recipients: totals.size,
    eligible: [...totals.values()].filter((t) => t !== null).length,
    myTotal: mine,
    canProve: mine !== null && mine >= threshold,
    anonymitySet: set,
    risk: riskLevel(set),
    k,
    safeThreshold: recommendThreshold(totals, { k, cap: mine }),
  };
}

/** Anonymity set for a list of thresholds (for the "what if" table). */
export function sweep(receipts, request, thresholds) {
  const totals = bestTotals(receipts, request);
  return thresholds.map((t) => ({ threshold: BigInt(t), wallets: anonymitySet(totals, t) }));
}
