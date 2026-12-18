// zk-Nómina adapter for the Privacy Firewall core.
//
// Statement (circuit income-v2-b): a wallet satisfies (threshold, window) iff
// it has receipts in 3 CONSECUTIVE periods inside [periodStart, periodEnd]
// whose best total (largest receipt per period) is >= threshold.
//
// Snapshots: a proof is made against a Merkle root, i.e. against the first
// `leafCount` receipts. The receipt log is append-only, so the observer can
// evaluate every past statement on exactly the data that existed then.
import { pickReceipts } from "../witness.mjs";
import { analyzeSequence, candidates, intersect, recommendThreshold, riskLevel, setReduction } from "./sets.mjs";

/** Receipts visible under a root with `leafCount` leaves (all if undefined). */
export function snapshot(receipts, leafCount) {
  return leafCount === undefined || leafCount === null ? receipts : receipts.filter((r) => r.index < Number(leafCount));
}

/** wallet -> best provable total for the window (null if no consecutive run). */
export function scoresFor(receipts, { periodStart, periodEnd, leafCount }) {
  const byWallet = new Map();
  for (const r of snapshot(receipts, leafCount)) {
    if (!byWallet.has(r.recipient)) byWallet.set(r.recipient, []);
    byWallet.get(r.recipient).push(r);
  }
  const out = new Map();
  const window = { periodStart: Number(periodStart), periodEnd: Number(periodEnd) };
  for (const [w, rs] of byWallet) {
    const p = pickReceipts(rs, window);
    out.set(w, p ? p.total : null);
  }
  return out;
}

/** Candidate set of one statement, evaluated on its own snapshot. */
export function statementSet(receipts, statement) {
  return candidates(scoresFor(receipts, statement), statement.threshold);
}

/** Every wallet that appears in the log (the observer's universe). */
export function universeOf(receipts, leafCount) {
  return new Set(snapshot(receipts, leafCount).map((r) => r.recipient));
}

/**
 * Assess a NEW request given the prover's past disclosures that the same
 * observer can link to them.
 *
 * history: [{ threshold, periodStart, periodEnd, leafCount }] (successful proofs)
 * request: { threshold, periodStart, periodEnd } (evaluated on the current log)
 * Returns sizes, Anonymity Set Reduction (uniform prior), a recommended
 * threshold that keeps the COMBINED set >= k, and a consistency flag.
 */
export function assessDisclosure(receipts, me, history, request, { k = 5 } = {}) {
  const universe = universeOf(receipts);
  const pastSets = history.map((h) => statementSet(receipts, h));
  const before = intersect(pastSets, universe);
  const scores = scoresFor(receipts, request);
  const myScore = scores.get(me) ?? null;
  const individual = candidates(scores, request.threshold);
  const after = intersect([before, individual]);

  const consistent = before.has(me) && (myScore === null || myScore < BigInt(request.threshold) || after.has(me));
  const recommended = recommendThreshold(scores, { k, cap: myScore, within: before });
  const combinedAtRecommended = recommended === null ? null : intersect([before, candidates(scores, recommended)]).size;

  return {
    universe: universe.size,
    canProve: myScore !== null && myScore >= BigInt(request.threshold),
    myScore,
    individual: individual.size,
    combinedBefore: before.size,
    combinedAfter: after.size,
    individualReduction: setReduction(universe.size, individual.size),
    combinedReduction: setReduction(before.size, after.size),
    risk: riskLevel(consistent ? after.size : 0),
    dangerous: after.size < k,
    k,
    recommended,
    combinedAtRecommended,
    consistent,
  };
}

/** Step-by-step table for a list of linked statements (simulator / demo). */
export function disclosureTable(receipts, statements) {
  const universe = universeOf(receipts);
  const sets = statements.map((s) => statementSet(receipts, s));
  return { universe: universe.size, ...analyzeSequence(sets, universe) };
}
