// Privacy History: the prover's own record of what they disclosed.
//
// Kept only on the prover's device (the web app stores it in localStorage).
// Each record stores what a verifier learned — threshold and window — plus
// the SNAPSHOT the proof was made against (root + leafCount), so a later
// analysis evaluates every past statement on exactly the data that existed
// then. Nothing here contains the secret or the amounts.
//
// Linkage assumptions used by the app:
//   verifier  the verifier of the new request links its own earlier requests
//             (it knows who applied) — the realistic default
//   all       every verifier you answered shares notes — the worst case
import { checkK, intersect, riskLevel, setReduction } from "./sets.mjs";
import { assessDisclosure, statementSet, universeOf } from "./nomina.mjs";

export const HISTORY_VERSION = 1;
const FIELDS = ["contractId", "wallet", "requestId", "verifier", "threshold", "periodStart", "periodEnd", "root", "leafCount", "at"];

/** Build a record after a successful proof (all bigints stored as decimal strings). */
export function makeRecord({ contractId, wallet, requestId, request, root, leafCount, txHash = null, at = new Date().toISOString() }) {
  const rec = {
    v: HISTORY_VERSION,
    contractId: String(contractId),
    wallet: String(wallet),
    requestId: String(requestId),
    verifier: String(request.verifier),
    verifierId: request.verifier_id === undefined ? null : Number(request.verifier_id),
    threshold: BigInt(request.threshold).toString(),
    periodStart: Number(request.period_start ?? request.periodStart),
    periodEnd: Number(request.period_end ?? request.periodEnd),
    root: BigInt(root).toString(),
    leafCount: Number(leafCount),
    txHash,
    at,
  };
  const bad = validate(rec);
  if (bad) throw new TypeError(`invalid history record: ${bad}`);
  return rec;
}

/** Returns null if valid, else a reason. */
export function validate(r) {
  if (!r || typeof r !== "object") return "not an object";
  if (r.v !== HISTORY_VERSION) return `unsupported version ${r.v}`;
  for (const f of FIELDS) if (r[f] === undefined || r[f] === null || r[f] === "") return `missing ${f}`;
  if (!/^\d+$/.test(r.threshold) || BigInt(r.threshold) === 0n) return "bad threshold";
  if (!/^\d+$/.test(r.root)) return "bad root";
  if (!Number.isSafeInteger(r.periodStart) || !Number.isSafeInteger(r.periodEnd) || r.periodStart > r.periodEnd) return "bad window";
  if (!Number.isSafeInteger(r.leafCount) || r.leafCount < 1) return "bad leafCount";
  if (Number.isNaN(Date.parse(r.at))) return "bad timestamp";
  return null;
}

/** Parse stored JSON; invalid entries are dropped and counted, never guessed. */
export function parseHistory(text) {
  if (!text) return { records: [], dropped: 0 };
  let raw;
  try { raw = JSON.parse(text); } catch { return { records: [], dropped: 1 }; }
  if (!Array.isArray(raw)) return { records: [], dropped: 1 };
  const records = raw.filter((r) => validate(r) === null);
  return { records: sortRecords(records), dropped: raw.length - records.length };
}

export const serializeHistory = (records) => JSON.stringify(records);

const sortRecords = (rs) => [...rs].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || Number(a.requestId) - Number(b.requestId));

/** Add (or replace, same contract + request) a record. */
export function addRecord(records, rec) {
  const bad = validate(rec);
  if (bad) throw new TypeError(`invalid history record: ${bad}`);
  return sortRecords([...records.filter((r) => !(r.contractId === rec.contractId && r.requestId === rec.requestId)), rec]);
}

/** Records of one wallet on one contract (other deployments are other logs). */
export const scopeHistory = (records, { contractId, wallet }) =>
  records.filter((r) => r.contractId === contractId && r.wallet === wallet);

export const toStatement = (r) => ({ threshold: BigInt(r.threshold), periodStart: r.periodStart, periodEnd: r.periodEnd, leafCount: r.leafCount });

/** Earlier records the observer can link to a request by `verifier` under `link`. */
export function linkedRecords(records, verifier, link) {
  if (link === "all") return records;
  if (link === "verifier") return records.filter((r) => r.verifier === String(verifier));
  throw new RangeError(`unknown link assumption ${link}`);
}

/**
 * Pre-proof assessment of a new request under both linkage assumptions.
 * request: { verifier, threshold, period_start, period_end } (contract Request)
 * Returns { verifier: assessment, all: assessment, warn, soft } where
 *   warn  the realistic case (this verifier) leaves fewer than k candidates
 *   soft  only the worst case (all verifiers) does
 */
export function preProofCheck(receipts, me, records, request, { k = 5 } = {}) {
  checkK(k);
  const req = { threshold: BigInt(request.threshold), periodStart: Number(request.period_start), periodEnd: Number(request.period_end) };
  const run = (link) => {
    const linked = linkedRecords(records, request.verifier, link);
    return { linked: linked.length, ...assessDisclosure(receipts, me, linked.map(toStatement), req, { k }) };
  };
  const verifier = run("verifier");
  const all = run("all");
  const danger = (a) => a.state === "ok" && a.dangerous;
  return { verifier, all, warn: danger(verifier), soft: !danger(verifier) && danger(all) };
}

/**
 * What each past proof gave away, in order. For row i: candidates for that
 * proof alone, linked by the same verifier up to i, and linked across all
 * verifiers up to i (worst case). Empty set = inconsistent history.
 */
export function historyTimeline(receipts, records) {
  const universe = universeOf(receipts);
  const sets = records.map((r) => statementSet(receipts, toStatement(r)));
  return records.map((r, i) => {
    const same = intersect(sets.slice(0, i + 1).filter((_, j) => records[j].verifier === r.verifier));
    const all = intersect(sets.slice(0, i + 1));
    return {
      record: r,
      alone: sets[i].size,
      sameVerifier: same.size,
      allVerifiers: all.size,
      bits: setReduction(universe.size, all.size).bits,
      risk: riskLevel(all.size),
    };
  });
}

/**
 * A threshold to ASK the verifier for, derived from the private recommendation:
 * rounded DOWN to two significant whole units (4,850 -> 4,800), so the number
 * you say out loud is not your exact income. A lower threshold only adds
 * candidates, so it keeps at least k. Below 1 unit, returns the input.
 */
export function askThreshold(recommended, unit = 10_000_000n) {
  if (recommended === null || recommended === undefined) return null;
  const r = BigInt(recommended);
  const whole = r / unit;
  if (whole === 0n) return r;
  const digits = whole.toString().length;
  const step = 10n ** BigInt(Math.max(0, digits - 2));
  return (whole / step) * step * unit;
}
