// Privacy Risk Analyzer.
//
// Zero knowledge hides WHICH wallet produced a proof, but a verifier who reads
// the public receipt log can still ask: "which wallets could have produced a
// proof for exactly this statement?" That set is the prover's anonymity set.
//
// It must use the EXACT circuit statement (statement B): a wallet qualifies
// iff it has receipts in N consecutive periods inside [periodStart, periodEnd]
// whose best total (one receipt per period, the largest) is >= threshold.
// Summing all of a wallet's receipts would overstate the set.
import { pickReceipts } from "./witness.mjs";

/** Best provable total per recipient for a window (null if no consecutive run). */
export function bestTotals(receipts, { periodStart, periodEnd }) {
  const byRecipient = new Map();
  for (const r of receipts) {
    if (!byRecipient.has(r.recipient)) byRecipient.set(r.recipient, []);
    byRecipient.get(r.recipient).push(r);
  }
  const out = new Map();
  for (const [recipient, rs] of byRecipient) {
    const picked = pickReceipts(rs, { periodStart, periodEnd });
    out.set(recipient, picked ? picked.total : null);
  }
  return out;
}

/** Number of wallets that could satisfy (threshold, window). */
export function anonymitySet(totals, threshold) {
  let n = 0;
  for (const t of totals.values()) if (t !== null && t >= BigInt(threshold)) n++;
  return n;
}

export function riskLevel(k) {
  if (k <= 1) return { level: "critical", label: "Identifiable", hint: "Only one wallet on-chain matches. The verifier can find you." };
  if (k < 5) return { level: "high", label: "High risk", hint: "Very few wallets match. Easy to narrow down." };
  if (k < 20) return { level: "medium", label: "Moderate", hint: "You blend in with a small crowd." };
  return { level: "low", label: "Low risk", hint: "Many wallets match. Hard to single you out." };
}

/**
 * Analysis for one prover and one request.
 * Returns the anonymity set for the requested threshold, the prover's own best
 * total, and the highest threshold the prover could answer while hiding among
 * at least `k` wallets (null if impossible).
 */
export function analyze(receipts, me, request, { k = 5 } = {}) {
  const window = { periodStart: Number(request.periodStart), periodEnd: Number(request.periodEnd) };
  const totals = bestTotals(receipts, window);
  const mine = totals.get(me) ?? null;
  const threshold = BigInt(request.threshold);
  const set = anonymitySet(totals, threshold);
  const qualifying = [...totals.values()].filter((t) => t !== null).sort((a, b) => (a > b ? -1 : a < b ? 1 : 0));
  // k-th largest best total: proving ">= that value" is satisfied by >= k wallets.
  const kThreshold = qualifying.length >= k ? qualifying[k - 1] : null;
  return {
    recipients: totals.size,
    eligible: qualifying.length,
    myTotal: mine,
    canProve: mine !== null && mine >= threshold,
    anonymitySet: set,
    risk: riskLevel(set),
    k,
    // Highest threshold the prover can still satisfy while >= k wallets satisfy it:
    // min(myTotal, k-th largest total). If mine < kThreshold, proving ">= mine" is
    // satisfied by at least k wallets (all k of them exceed mine) plus me.
    safeThreshold: kThreshold !== null && mine !== null ? (mine < kThreshold ? mine : kThreshold) : null,
  };
}

/** Anonymity set for a list of thresholds (for the "what if" table). */
export function sweep(receipts, request, thresholds) {
  const totals = bestTotals(receipts, {
    periodStart: Number(request.periodStart),
    periodEnd: Number(request.periodEnd),
  });
  return thresholds.map((t) => ({ threshold: BigInt(t), wallets: anonymitySet(totals, t) }));
}
