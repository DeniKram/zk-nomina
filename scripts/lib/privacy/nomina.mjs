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
import { analyzeSequence, candidates, checkK, intersect, recommendThreshold, riskLevel, setReduction } from "./sets.mjs";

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

/** Assessment states (see assessDisclosure). */
export const STATES = Object.freeze({
  OK: "ok", //                       history consistent, request provable
  CANNOT_PROVE: "cannot-prove", //   history consistent, prover is below the request
  INCONSISTENT_HISTORY: "inconsistent-history", // past disclosures exclude the prover
});

/**
 * A snapshot must exist and lie inside the loaded log: a leafCount beyond the
 * receipts we have means the log is incomplete, and evaluating against it
 * would silently understate the candidate set.
 */
export function checkLeafCount(lc, what, receipts) {
  const ok = (typeof lc === "bigint" && lc >= 0n) || (Number.isSafeInteger(lc) && lc >= 0);
  if (!ok) throw new TypeError(`${what}: leafCount (root snapshot) is required for a past disclosure`);
  if (BigInt(lc) > BigInt(receipts.length)) {
    throw new RangeError(`${what}: leafCount ${lc} exceeds the ${receipts.length} receipts loaded — the receipt log is incomplete`);
  }
}

/**
 * Assess a NEW request given the prover's past disclosures that the same
 * observer can link to them (same underlying wallet, linked off-chain).
 *
 * history: [{ threshold, periodStart, periodEnd, leafCount }] — successful
 *          proofs; leafCount (the root's snapshot) is REQUIRED.
 * request: { threshold, periodStart, periodEnd, leafCount? } — evaluated on
 *          `leafCount` if given, else on the current log.
 *
 * state:
 *   ok                    risk/dangerous describe the combined set after proving
 *   cannot-prove          prover is below the requested threshold; risk is null,
 *                         a lower `recommended` threshold may still be offered
 *   inconsistent-history  the history excludes the prover: no risk, no advice
 *
 * PRIVATE: `recommended` can equal the prover's exact income (min(myScore,
 * k-th score)). Show it to the prover only; never send it to the verifier.
 */
export function assessDisclosure(receipts, me, history, request, { k = 5 } = {}) {
  checkK(k);
  history.forEach((h, i) => checkLeafCount(h.leafCount, `history[${i}]`, receipts));
  if (request.leafCount !== undefined && request.leafCount !== null) checkLeafCount(request.leafCount, "request", receipts);

  const universe = universeOf(receipts, request.leafCount);
  const pastSets = history.map((h) => statementSet(receipts, h));
  const before = intersect(pastSets, universe);
  const scores = scoresFor(receipts, request);
  const myScore = scores.get(me) ?? null;
  const individual = candidates(scores, request.threshold);
  const after = intersect([before, individual]);
  const canProve = myScore !== null && myScore >= BigInt(request.threshold);

  // no history => nothing to contradict (a new user with no receipts simply cannot prove)
  const state = history.length > 0 && !before.has(me) ? STATES.INCONSISTENT_HISTORY : canProve ? STATES.OK : STATES.CANNOT_PROVE;
  const advise = state !== STATES.INCONSISTENT_HISTORY;
  const recommended = advise ? recommendThreshold(scores, { k, cap: myScore, within: before }) : null;
  const combinedAtRecommended = recommended === null ? null : intersect([before, candidates(scores, recommended)]).size;

  return {
    state,
    consistent: state !== STATES.INCONSISTENT_HISTORY,
    canProve,
    universe: universe.size,
    myScore,
    individual: individual.size,
    combinedBefore: before.size,
    combinedAfter: after.size,
    individualReduction: setReduction(universe.size, individual.size),
    combinedReduction: state === STATES.OK ? setReduction(before.size, after.size) : null,
    risk: state === STATES.OK ? riskLevel(after.size) : state === STATES.INCONSISTENT_HISTORY ? riskLevel(0) : null,
    dangerous: state === STATES.OK ? after.size < k : null,
    k,
    recommended,
    combinedAtRecommended,
  };
}

/**
 * Step-by-step table for a list of linked past disclosures. Each statement
 * needs its snapshot (leafCount), as in assessDisclosure.
 */
export function disclosureTable(receipts, statements) {
  statements.forEach((s, i) => checkLeafCount(s.leafCount, `statements[${i}]`, receipts));
  const universe = universeOf(receipts);
  const sets = statements.map((s) => statementSet(receipts, s));
  return { universe: universe.size, ...analyzeSequence(sets, universe) };
}
