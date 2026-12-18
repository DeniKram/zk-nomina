// Deterministic SYNTHETIC demo dataset for the Intersection Analyzer.
//
// Story: Maria earns steadily; 71 other freelancers have volatile incomes.
// Her landlord checks her income every QUARTER (Q1..Q4). Each proof alone is
// satisfied by 22-30 wallets; linked together the four proofs leave only
// Maria (30 -> 12 -> 4 -> 1).
//
// Why quarters: windows must differ — for one window and one snapshot,
// ">= 5000" ⊆ ">= 4000", so stacking thresholds over the same window reveals
// nothing new. Overlapping windows (Jan–Mar, Feb–Apr, ...) are strongly
// correlated and barely shrink the intersection; disjoint quarters do.
//
// Fully reproducible from the seed. Labelled synthetic wherever shown.

export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const UNIT = 10_000_000n; // 7 decimals, like Stellar amounts
export const MARIA = "MARIA";

/** mulberry32 — tiny deterministic PRNG */
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const DEFAULTS = {
  seed: 7, // chosen by search: individual sets 30/26/22/24, combined 30 -> 12 -> 4 -> 1
  wallets: 72, // including Maria
  months: 12,
  maria: [1700, 1650, 1750, 1650, 1800, 1700, 1750, 1700, 1650, 1800, 1750, 1700],
  others: { lo: 500, hi: 2500, step: 50 },
  // quarterly checks, all >= 5100 (Q3 for k=5 recommends 4850; by Q4 k=5 is impossible)
  statements: [
    { label: "Q1 (Jan–Mar)", periodStart: 1, periodEnd: 3, threshold: 5100 },
    { label: "Q2 (Apr–Jun)", periodStart: 4, periodEnd: 6, threshold: 5100 },
    { label: "Q3 (Jul–Sep)", periodStart: 7, periodEnd: 9, threshold: 5100 },
    { label: "Q4 (Oct–Dec)", periodStart: 10, periodEnd: 12, threshold: 5100 },
  ],
};

const wid = (i) => `W${String(i).padStart(2, "0")}`;

/**
 * Returns { receipts, statements, wallets } where receipts have the same shape
 * as on-chain receipts (recipient, period, amount, paymentId, index, employerId)
 * and statements carry thresholds in base units.
 */
export function generateDemoData(opts = {}) {
  const o = { ...DEFAULTS, ...opts, others: { ...DEFAULTS.others, ...(opts.others || {}) } };
  const rnd = prng(o.seed);
  const steps = Math.floor((o.others.hi - o.others.lo) / o.others.step);
  const income = () => o.others.lo + Math.floor(rnd() * (steps + 1)) * o.others.step;

  const wallets = [MARIA, ...Array.from({ length: o.wallets - 1 }, (_, i) => wid(i + 1))];
  const receipts = [];
  for (let m = 1; m <= o.months; m++) {
    for (const w of wallets) {
      const units = w === MARIA ? o.maria[m - 1] : income();
      receipts.push({
        recipient: w,
        period: BigInt(m),
        amount: BigInt(units) * UNIT,
        employerId: BigInt(1 + (receipts.length % 7)),
        paymentId: BigInt(receipts.length + 1),
        index: receipts.length,
      });
    }
  }
  // each proof is made right after its window closes: snapshot = receipts up to periodEnd
  const leafCountAt = (end) => receipts.filter((r) => r.period <= BigInt(end)).length;
  const statements = o.statements.map((s) => ({ ...s, threshold: BigInt(s.threshold) * UNIT, leafCount: leafCountAt(s.periodEnd) }));
  return { receipts, statements, wallets, months: MONTHS.slice(0, o.months), seed: o.seed };
}
