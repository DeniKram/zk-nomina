// Builds circuit inputs. Shared by gen-fixture, test-circuit and testnet-e2e,
// so the off-chain statement is constructed in exactly one place.
import { poseidonSync } from "./poseidon.mjs";

export const N_RECEIPTS = 3; // must match IncomeProof(N, ...) in circuits/income.circom

/** Leaf exactly as contracts/nomina/src/lib.rs `pay` computes it. */
export function leafOf(p, { key, amount, period, employerId, paymentId }) {
  return poseidonSync(p, [key, amount, period, employerId, paymentId]);
}

export function keyOf(p, secret) {
  return poseidonSync(p, [secret]);
}

export function nullifierOf(p, { secret, verifierId, challenge }) {
  return poseidonSync(p, [secret, verifierId, challenge]);
}

/**
 * Picks N receipts in N consecutive periods inside [periodStart, periodEnd]
 * (one per period: the largest), maximizing the total. Returns null if none.
 * receipts: [{ index, amount, period, employerId, paymentId }] (bigints/numbers)
 */
export function pickReceipts(receipts, { periodStart, periodEnd }) {
  const best = new Map(); // period -> receipt with max amount
  for (const r of receipts) {
    const per = Number(r.period);
    if (per < periodStart || per > periodEnd) continue;
    const cur = best.get(per);
    if (!cur || BigInt(r.amount) > BigInt(cur.amount)) best.set(per, r);
  }
  let pick = null;
  let pickSum = -1n;
  for (let start = periodStart; start + N_RECEIPTS - 1 <= periodEnd; start++) {
    const run = [];
    for (let k = 0; k < N_RECEIPTS; k++) run.push(best.get(start + k));
    if (run.some((x) => !x)) continue;
    const sum = run.reduce((a, x) => a + BigInt(x.amount), 0n);
    if (sum > pickSum) {
      pick = run;
      pickSum = sum;
    }
  }
  return pick && { receipts: pick, total: pickSum };
}

/**
 * Circuit input object (all values as decimal strings).
 * receipts must be ordered by period (consecutive) — paymentIds are then
 * increasing too, because the contract assigns them in time order.
 */
export function buildInput(p, { tree, secret, receipts, request }) {
  const nullifier = nullifierOf(p, {
    secret,
    verifierId: BigInt(request.verifierId),
    challenge: BigInt(request.challenge),
  });
  const paths = receipts.map((r) => tree.proof(Number(r.index)));
  return {
    root: tree.root().toString(),
    threshold: String(request.threshold),
    periodStart: String(request.periodStart),
    periodEnd: String(request.periodEnd),
    verifierId: String(request.verifierId),
    challenge: String(request.challenge),
    nullifier: nullifier.toString(),
    secret: String(secret),
    amount: receipts.map((r) => String(r.amount)),
    period: receipts.map((r) => String(r.period)),
    employerId: receipts.map((r) => String(r.employerId)),
    paymentId: receipts.map((r) => String(r.paymentId)),
    pathElements: paths.map((pp) => pp.pathElements.map(String)),
    pathIndices: paths.map((pp) => pp.pathIndices.map(String)),
  };
}
