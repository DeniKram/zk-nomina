// Privacy Firewall core: statement-agnostic anonymity-set math.
//
// Model. An observer (one verifier, or colluding verifiers) knows OFF-CHAIN
// that statements P_1..P_n were proven by the same person. Each statement
// defines a candidate set S_i = { w : P_i(w) = 1 } evaluated on the public
// data as it was when that proof was made. The combined candidate set is
// S = ∩ S_i. The real prover is always in every S_i, so |S| >= 1; an empty
// intersection means the data or the linkage assumption is inconsistent.
//
// Nothing here knows about income: callers pass score maps (wallet -> number
// or null) and thresholds, or ready-made sets.

/** S = { w : score(w) !== null && score(w) >= threshold } */
export function candidates(scores, threshold) {
  const t = BigInt(threshold);
  const out = new Set();
  for (const [w, s] of scores) if (s !== null && s !== undefined && s >= t) out.add(w);
  return out;
}

/** ∩ of sets; the intersection of zero sets is `universe` (if given) or null. */
export function intersect(sets, universe = null) {
  if (!sets.length) return universe ? new Set(universe) : null;
  const sorted = [...sets].sort((a, b) => a.size - b.size);
  const out = new Set(sorted[0]);
  for (const s of sorted.slice(1)) for (const w of out) if (!s.has(w)) out.delete(w);
  return out;
}

/**
 * Anonymity Set Reduction in bits: log2(|before| / |after|).
 * Meaning: information revealed ONLY under a uniform prior over candidates.
 * It is neither a lower nor an upper bound on leakage under other priors,
 * not a re-identification probability, and not a DP guarantee.
 * Returns { bits, inconsistent } — after = 0 is a model/data error, never "infinite".
 */
export function setReduction(beforeSize, afterSize) {
  if (beforeSize <= 0) return { bits: null, inconsistent: true };
  if (afterSize <= 0) return { bits: null, inconsistent: true };
  if (afterSize > beforeSize) return { bits: null, inconsistent: true };
  return { bits: Math.log2(beforeSize / afterSize), inconsistent: false };
}

/** k (minimum anonymity set size) must be a positive safe integer. */
export function checkK(k) {
  if (!Number.isSafeInteger(k) || k < 1) throw new RangeError(`k must be a positive safe integer, got ${String(k)}`);
}

/**
 * Highest threshold t <= cap such that at least k wallets of `within`
 * (default: all) have score >= t. For a monotone ">= t" predicate this is
 * min(cap, k-th largest score). Returns null if impossible.
 */
export function recommendThreshold(scores, { k, cap, within = null }) {
  checkK(k);
  const vals = [];
  for (const [w, s] of scores) {
    if (s === null || s === undefined) continue;
    if (within && !within.has(w)) continue;
    vals.push(s);
  }
  if (vals.length < k || cap === null || cap === undefined) return null;
  vals.sort((a, b) => (a > b ? -1 : a < b ? 1 : 0));
  const kth = vals[k - 1];
  const c = BigInt(cap);
  return c < kth ? c : kth;
}

export function riskLevel(k) {
  if (k <= 0) return { level: "inconsistent", label: "Inconsistent", hint: "No wallet matches all statements — the history or the linkage assumption is wrong." };
  if (k === 1) return { level: "critical", label: "Identifiable", hint: "Only one wallet matches. The verifier can find you." };
  if (k < 5) return { level: "high", label: "High risk", hint: "Very few wallets match. Easy to narrow down." };
  if (k < 20) return { level: "medium", label: "Moderate", hint: "You blend in with a small crowd." };
  return { level: "low", label: "Low risk", hint: "Many wallets match. Hard to single you out." };
}

/**
 * Sequential disclosure analysis.
 * sets: [S_1..S_n] in disclosure order; universe: all wallets the observer considers.
 * Returns one row per step: individual size, combined size, eliminated, bits.
 */
export function analyzeSequence(sets, universe) {
  const rows = [];
  let combined = new Set(universe);
  for (const s of sets) {
    const before = combined.size;
    combined = intersect([combined, s]);
    const red = setReduction(before, combined.size);
    rows.push({
      individual: s.size,
      combined: combined.size,
      eliminated: before - combined.size,
      bits: red.bits,
      inconsistent: red.inconsistent,
      risk: riskLevel(combined.size),
    });
  }
  return { rows, combined };
}
