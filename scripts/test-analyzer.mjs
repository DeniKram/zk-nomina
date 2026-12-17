// Tests for the Privacy Risk Analyzer (exact statement-B semantics).
// Usage: node scripts/test-analyzer.mjs
import assert from "node:assert/strict";
import { analyze, anonymitySet, bestTotals, riskLevel, sweep } from "./lib/analyzer.mjs";

let pid = 0;
const R = (recipient, period, amount) => ({ recipient, period: BigInt(period), amount: BigInt(amount), paymentId: BigInt(++pid) });
const receipts = [
  // A: 1200, 900 (+300 same period), 1500 in 100..102 -> best 3600
  R("A", 100, 1200), R("A", 101, 900), R("A", 101, 300), R("A", 102, 1500),
  // B: big earner but a GAP (100, 102, 103) -> best run 102..104? no 104 -> only if 3 consecutive
  R("B", 100, 9000), R("B", 102, 9000), R("B", 103, 9000),
  // C: 1000 x 3 consecutive -> 3000
  R("C", 101, 1000), R("C", 102, 1000), R("C", 103, 1000),
  // D: lots of receipts in one period only -> not provable (needs 3 periods)
  R("D", 100, 5000), R("D", 100, 5000), R("D", 100, 5000),
  // E: 4 consecutive periods, best window of 3 -> 700+800+900 = 2400
  R("E", 100, 600), R("E", 101, 700), R("E", 102, 800), R("E", 103, 900),
];
const win = { periodStart: 100, periodEnd: 103 };
const totals = bestTotals(receipts, win);
assert.equal(totals.get("A"), 3600n);
assert.equal(totals.get("B"), null, "gap -> no consecutive run");
assert.equal(totals.get("C"), 3000n);
assert.equal(totals.get("D"), null, "one period only -> not provable, even though sum is 15000");
assert.equal(totals.get("E"), 2400n);

assert.equal(anonymitySet(totals, 3000), 2); // A, C
assert.equal(anonymitySet(totals, 3601), 0);
assert.equal(anonymitySet(totals, 1), 3); // A, C, E

// Narrow window excludes C's run (101..103) and E's best (101..103)
const narrow = bestTotals(receipts, { periodStart: 100, periodEnd: 102 });
assert.equal(narrow.get("C"), null);
assert.equal(narrow.get("E"), 2100n);

const a = analyze(receipts, "A", { threshold: 3000, ...win }, { k: 3 });
assert.equal(a.canProve, true);
assert.equal(a.anonymitySet, 2);
assert.equal(a.risk.level, "high");
assert.equal(a.safeThreshold, 2400n, "3rd largest best total -> A hides among 3 wallets");

const c = analyze(receipts, "D", { threshold: 3000, ...win });
assert.equal(c.canProve, false);

assert.deepEqual(sweep(receipts, { threshold: 0, ...win }, [3600, 3000, 2400]).map((x) => x.wallets), [1, 2, 3]);
assert.equal(riskLevel(1).level, "critical");
assert.equal(riskLevel(25).level, "low");

// Reviewer's case: totals 1800..300, I earned 300, k = 5 -> 300 is safe (6 wallets match).
{
  const rs = [];
  [1800, 1500, 1200, 900, 600, 300].forEach((m, i) => [10, 11, 12].forEach((p) => rs.push(R(`W${i}`, p, m / 3))));
  const r = analyze(rs, "W5", { threshold: 3000, periodStart: 10, periodEnd: 12 }, { k: 5 });
  assert.equal(r.myTotal, 300n);
  assert.equal(r.safeThreshold, 300n);
}

// Property check against brute force on random data: safeThreshold is the
// largest t <= myTotal with anonymitySet(t) >= k.
{
  let seed = 7;
  const rnd = (n) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
  for (let trial = 0; trial < 500; trial++) {
    const rs = [];
    const people = 2 + rnd(9);
    for (let w = 0; w < people; w++) for (let k = 0; k < 1 + rnd(6); k++) rs.push(R(`P${w}`, 20 + rnd(6), 1 + rnd(50)));
    const k = 1 + rnd(5);
    const win = { periodStart: 20, periodEnd: 25 };
    const me = `P${rnd(people)}`;
    const got = analyze(rs, me, { threshold: 1, ...win }, { k }).safeThreshold;
    const tot = bestTotals(rs, win);
    const mine = tot.get(me);
    let expect = null;
    if (mine !== null && mine !== undefined) {
      for (let t = mine; t >= 1n; t--) if (anonymitySet(tot, t) >= k) { expect = t; break; }
    }
    assert.equal(got, expect, `trial ${trial}`);
  }
}

console.log("analyzer OK: exact consecutive-period semantics, anonymity sets, k-safe threshold");
