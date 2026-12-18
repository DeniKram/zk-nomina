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
import { assessDisclosure, checkLeafCount, statementSet, universeOf } from "./nomina.mjs";
import { MerkleTree } from "../tree.mjs";

export const HISTORY_VERSION = 1;
const FIELDS = ["contractId", "wallet", "requestId", "verifier", "threshold", "periodStart", "periodEnd", "root", "leafCount", "at"];

/** Build a record after a successful proof (all bigints stored as decimal strings). */
export function makeRecord({ contractId, wallet, requestId, request, root, leafCount, txHash = null, status = "verified", at = new Date().toISOString() }) {
  const rec = {
    v: HISTORY_VERSION,
    status,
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
  if (r.status !== undefined && r.status !== "verified" && r.status !== "pending") return "bad status";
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

/**
 * A record is written as "pending" BEFORE the proof is submitted and marked
 * "verified" afterwards, so a failure after submission never loses a
 * disclosure. Pending records count as disclosed (fail-safe) until reconciled.
 */
export const isPending = (r) => r.status === "pending";
export const markVerified = (r, txHash = r.txHash) => ({ ...r, status: "verified", txHash });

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
  records.forEach((r, i) => checkLeafCount(r.leafCount, `history[${i}] (request #${r.requestId})`, receipts));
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

/**
 * Check every stored snapshot against the chain: the root saved with a record
 * must equal the Merkle root of the first `leafCount` receipts. Receipts need
 * their `leaf` (as loaded from the contract). Returns request ids that fail.
 */
export async function verifySnapshots(records, receipts, { depth = 12 } = {}) {
  const bad = [];
  const want = new Map();
  for (const r of records) {
    if (!Number.isSafeInteger(r.leafCount) || r.leafCount < 1 || r.leafCount > receipts.length) { bad.push(r.requestId); continue; }
    if (!want.has(r.leafCount)) want.set(r.leafCount, []);
    want.get(r.leafCount).push(r);
  }
  if (want.size) {
    const tree = await MerkleTree.create(depth);
    const max = Math.max(...want.keys());
    for (let i = 0; i < max; i++) {
      if (receipts[i].index !== i || receipts[i].leaf === undefined) throw new RangeError(`receipt ${i} missing or out of order`);
      tree.insert(BigInt(receipts[i].leaf));
      for (const r of want.get(i + 1) ?? []) if (BigInt(r.root) !== tree.root()) bad.push(r.requestId);
    }
  }
  return bad;
}

/**
 * Whether the prove button may be used right away. Every closed gate has an
 * explicit acknowledgement in the UI ("Prove anyway" / "Prove without the
 * history check"); nothing fails open.
 *   clear        no warning
 *   soft         only the worst case (all verifiers share notes) is below k
 *   warn         the realistic case is below k — including a FIRST proof
 *   unavailable  the history could not be checked (error, wrong snapshot,
 *                history inconsistent with the chain)
 */
export function proofGate({ check = null, error = null, badSnapshots = [], dropped = 0, storageError = null } = {}) {
  if (storageError) return { status: "unavailable", open: false, reason: `your history could not be read from this browser (${storageError.message ?? storageError})` };
  if (dropped > 0) return { status: "unavailable", open: false, reason: `${dropped} saved history entr${dropped === 1 ? "y is" : "ies are"} unreadable, so earlier disclosures may be missing` };
  if (error) return { status: "unavailable", open: false, reason: error.message ?? String(error) };
  if (badSnapshots.length) return { status: "unavailable", open: false, reason: `saved snapshot does not match the chain for request ${badSnapshots.map((x) => "#" + x).join(", ")}` };
  if (!check) return { status: "unavailable", open: false, reason: "no analysis" };
  if ([check.verifier, check.all].some((a) => a.state === "inconsistent-history")) {
    return { status: "unavailable", open: false, reason: "your saved history does not match the chain (another wallet, a reset, or edited storage)" };
  }
  if (check.warn) return { status: "warn", open: false };
  return { status: check.soft ? "soft" : "clear", open: true };
}

/**
 * Everything the prove page decides before a proof, in one place:
 * snapshot verification + pre-proof check + gate. Never throws: any failure
 * becomes gate.status "unavailable" (closed, explicit acknowledgement needed).
 */
export async function assessBeforeProof({ receipts, me, records, request, k = 5, dropped = 0, storageError = null }) {
  let check = null;
  let error = null;
  let badSnapshots = [];
  try {
    badSnapshots = await verifySnapshots(records, receipts);
    check = preProofCheck(receipts, me, records, request, { k });
  } catch (e) {
    error = e;
  }
  return { check, badSnapshots, gate: proofGate({ check, error, badSnapshots, dropped, storageError }) };
}

/**
 * Apply reconciliation results to the CURRENT history: only records that are
 * still pending with the same request id change; everything else (records
 * added or verified meanwhile, e.g. by another tab, and their tx hashes) is
 * kept as is. updates: Map(requestId -> "verified" | "drop").
 */
export function applyReconcile(current, updates) {
  const out = [];
  for (const r of current) {
    const u = isPending(r) ? updates.get(r.requestId) : undefined;
    if (u === "drop") continue;
    out.push(u === "verified" ? markVerified(r) : r);
  }
  return out;
}

/**
 * Settle pending records against the chain. Storage-agnostic: `load()` returns
 * { records, dropped, storageError } (or a plain array), `save(records)` writes.
 * The history is RE-READ after the network calls, so concurrent writes are
 * never overwritten. It never writes while either read reported unreadable
 * entries or a storage error: rewriting would silently delete the unreadable
 * entries (and the "history incomplete" signal with them) or wipe everything.
 *   Verified            -> verified
 *   expired, unverified -> dropped (nothing was disclosed)
 *   otherwise / error   -> stays pending (counts as disclosed)
 * Returns { records, written, refused }.
 */
export async function reconcile({ load, save, readRequest, now = Date.now() / 1000 }) {
  const read = () => { const x = load(); return Array.isArray(x) ? { records: x, dropped: 0, storageError: null } : x; };
  const unsafe = (x) => (x.dropped ?? 0) > 0 || !!x.storageError;
  const first = read();
  if (unsafe(first)) return { records: first.records, written: false, refused: true };
  const updates = new Map();
  for (const r of first.records.filter(isPending)) {
    let req;
    try { req = await readRequest(r.requestId); } catch { continue; }
    if ((req?.status?.tag ?? req?.status) === "Verified") updates.set(r.requestId, "verified");
    else if (req && Number(req.expires_at) < now) updates.set(r.requestId, "drop");
  }
  if (!updates.size) return { records: first.records, written: false, refused: false };
  const second = read();
  if (unsafe(second)) return { records: second.records, written: false, refused: true };
  const next = applyReconcile(second.records, updates);
  save(next);
  return { records: next, written: true, refused: false };
}
