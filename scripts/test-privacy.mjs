// Tests for the Privacy Firewall core (scripts/lib/privacy/).
// Usage: node scripts/test-privacy.mjs
import assert from "node:assert/strict";
import crypto from "node:crypto";
import * as snarkjs from "snarkjs";
import { analyzeSequence, candidates, intersect, recommendThreshold, riskLevel, setReduction } from "./lib/privacy/sets.mjs";
import { MODES, simulate, linked } from "./lib/privacy/simulator.mjs";
import { STATES, assessDisclosure, disclosureTable, scoresFor, snapshot, statementSet, universeOf } from "./lib/privacy/nomina.mjs";
import { DEFAULTS, MARIA, UNIT, generateDemoData } from "./lib/privacy/demo-data.mjs";
import { getPoseidon } from "./lib/poseidon.mjs";
import { MerkleTree } from "./lib/tree.mjs";
import { buildInput, keyOf, leafOf, pickReceipts } from "./lib/witness.mjs";
import { artifactPath, verifyArtifacts } from "./lib/artifacts.mjs";

let checks = 0;
const ok = (cond, msg) => (assert.ok(cond, msg), checks++);
const eq = (a, b, msg) => (assert.deepEqual(a, b, msg), checks++);

// ------------------------------------------------------------- sets.mjs
{
  const A = new Set([1, 2, 3, 4]), B = new Set([3, 4, 5]), C = new Set([4, 9]);
  eq([...intersect([A, B, C])], [4]);
  eq(intersect([], new Set([7])), new Set([7]), "empty intersection = universe");
  eq(intersect([]), null);

  eq(setReduction(64, 1).bits, 6);
  eq(setReduction(10, 10).bits, 0);
  ok(setReduction(10, 0).inconsistent, "after = 0 is inconsistent, never infinite");
  ok(setReduction(3, 5).inconsistent, "after > before is inconsistent");
  eq(riskLevel(0).level, "inconsistent");
  eq(riskLevel(1).level, "critical");

  const scores = new Map([["a", 10n], ["b", 30n], ["c", null], ["d", 20n]]);
  eq(candidates(scores, 20), new Set(["b", "d"]));
  eq(recommendThreshold(scores, { k: 2, cap: 30n }), 20n);
  eq(recommendThreshold(scores, { k: 2, cap: 15n }), 15n);
  eq(recommendThreshold(scores, { k: 4, cap: 30n }), null, "only 3 wallets have a score");
  eq(recommendThreshold(scores, { k: 1, cap: 30n, within: new Set(["a"]) }), 10n);

  const seq = analyzeSequence([new Set([1, 2, 3]), new Set([2, 3, 9]), new Set([3])], new Set([1, 2, 3, 4, 9]));
  eq(seq.rows.map((r) => r.combined), [3, 2, 1]);
  eq(seq.rows.map((r) => r.eliminated), [2, 1, 1]);
}

// recommendThreshold == brute force on random data, with and without `within`
{
  let seed = 11;
  const rnd = (n) => ((seed = (seed * 1103515245 + 12345) % 2 ** 31), seed % n);
  for (let trial = 0; trial < 400; trial++) {
    const scores = new Map();
    for (let w = 0; w < 2 + rnd(15); w++) scores.set(`w${w}`, rnd(4) === 0 ? null : BigInt(1 + rnd(60)));
    const within = rnd(2) ? new Set([...scores.keys()].filter(() => rnd(2))) : null;
    const k = 1 + rnd(5);
    const cap = BigInt(1 + rnd(60));
    let expect = null;
    for (let t = cap; t >= 1n; t--) {
      const n = [...candidates(scores, t)].filter((w) => !within || within.has(w)).length;
      if (n >= k) { expect = t; break; }
    }
    eq(recommendThreshold(scores, { k, cap, within }), expect, `trial ${trial}`);
  }
}

// ------------------------------------------------------------- nomina.mjs
let pid = 0;
const R = (recipient, period, amount, index) => ({ recipient, period: BigInt(period), amount: BigInt(amount), paymentId: BigInt(++pid), index });
{
  // snapshots: a statement proven under an old root ignores later receipts
  const rs = [R("A", 1, 100, 0), R("A", 2, 100, 1), R("A", 3, 100, 2), R("B", 1, 100, 3), R("B", 2, 100, 4), R("B", 3, 100, 5)];
  const st = { threshold: 300, periodStart: 1, periodEnd: 3 };
  eq(statementSet(rs, { ...st, leafCount: 3 }), new Set(["A"]), "B's receipts did not exist yet");
  eq(statementSet(rs, st), new Set(["A", "B"]));
  eq(snapshot(rs, 3).length, 3);
  eq(universeOf(rs, 3), new Set(["A"]));
  // append-only => a statement's set can only grow over time
  for (let n = 1; n < rs.length; n++) {
    const a = statementSet(rs, { ...st, leafCount: n }), b = statementSet(rs, { ...st, leafCount: n + 1 });
    ok([...a].every((w) => b.has(w)), "monotone in time");
  }
}
{
  // nested thresholds over the SAME window reveal nothing beyond the strictest
  const d = generateDemoData();
  const win = { periodStart: 1, periodEnd: 3 };
  const sets = [3000, 4000, 5000].map((t) => statementSet(d.receipts, { ...win, threshold: BigInt(t) * UNIT }));
  ok(sets[2].size < sets[0].size);
  eq(intersect(sets), sets[2], "same window: intersection == strictest statement");
  const seq = analyzeSequence([sets[2], sets[1], sets[0]], universeOf(d.receipts));
  eq(seq.rows.slice(1).map((r) => r.bits), [0, 0], "looser statements after the strict one add 0 bits");
}

// ------------------------------------------------------------- demo data: the story
const demo = generateDemoData();
{
  const again = generateDemoData();
  const h = (x) => crypto.createHash("sha256").update(JSON.stringify(x.receipts, (_, v) => (typeof v === "bigint" ? v.toString() : v))).digest("hex");
  eq(h(again), h(demo), "deterministic");
  eq(demo.receipts.length, DEFAULTS.wallets * DEFAULTS.months);

  const t = disclosureTable(demo.receipts, demo.statements);
  eq(t.universe, 72);
  ok(t.rows.every((r) => r.individual >= 20), "each quarter alone: >= 20 candidates");
  eq(t.rows.map((r) => r.individual), [30, 26, 22, 24]);
  eq(t.rows.map((r) => r.combined), [30, 12, 4, 1]);
  eq([...t.combined], [MARIA], "the survivor is Maria");
  // Maria can actually prove every statement
  for (const s of demo.statements) {
    const sc = scoresFor(demo.receipts, s).get(MARIA);
    ok(sc !== null && sc >= s.threshold, `Maria can prove ${s.label}`);
  }
}

// ------------------------------------------------------------- assessDisclosure
{
  const [q1, q2, q3, q4] = demo.statements;
  const a1 = assessDisclosure(demo.receipts, MARIA, [], q1);
  eq([a1.individual, a1.combinedBefore, a1.combinedAfter], [30, 72, 30]);
  ok(a1.canProve && a1.consistent && !a1.dangerous);

  const a4 = assessDisclosure(demo.receipts, MARIA, [q1, q2, q3], q4);
  eq([a4.individual, a4.combinedBefore, a4.combinedAfter], [24, 4, 1]);
  ok(a4.dangerous && a4.risk.level === "critical", "Q4 after Q1-Q3 identifies Maria");
  eq(a4.combinedReduction.bits, 2);
  // with only 4 candidates left, k = 5 is impossible
  eq(a4.recommended, null);
  const a4k3 = assessDisclosure(demo.receipts, MARIA, [q1, q2, q3], q4, { k: 3 });
  ok(a4k3.recommended !== null && a4k3.combinedAtRecommended >= 3, "recommended threshold keeps k");
  ok(a4k3.recommended <= a4k3.myScore, "and Maria can still prove it");

  // a history entry Maria never could have proven => inconsistent model
  const fake = { ...q1, threshold: 99_999n * UNIT };
  const bad = assessDisclosure(demo.receipts, MARIA, [fake], q2);
  ok(!bad.consistent && bad.risk.level === "inconsistent");
}

// ------------------------------------------------------------- PR #6 review regressions
{
  const [q1, q2, q3, q4] = demo.statements;
  const throwsT = (fn, T, msg) => { let e = null; try { fn(); } catch (x) { e = x; } ok(e instanceof T, msg); };

  // 1. history excludes the prover (Maria's Q1 total is exactly 5100) -> no advice at all
  const q1Hi = { ...q1, threshold: 5101n * UNIT };
  const x = assessDisclosure(demo.receipts, MARIA, [q1Hi], q2);
  eq(x.state, STATES.INCONSISTENT_HISTORY);
  ok(!x.consistent && x.combinedBefore > 0, "nonempty intersection, but without Maria");
  eq([x.recommended, x.combinedAtRecommended, x.dangerous, x.combinedReduction], [null, null, null, null]);
  eq(x.risk.level, "inconsistent");

  // 2. valid history, unprovable request -> cannot-prove, but a lower threshold is still offered
  const y = assessDisclosure(demo.receipts, MARIA, [q1], { ...q2, threshold: 99_999n * UNIT });
  eq(y.state, STATES.CANNOT_PROVE);
  ok(y.consistent && !y.canProve && y.risk === null && y.dangerous === null, "no risk verdict for a proof that cannot exist");
  ok(y.recommended !== null && y.recommended <= y.myScore && y.combinedAtRecommended >= 5, "lower-threshold advice preserved");

  // 3. k must be a positive safe integer
  for (const k of [0, -1, 1.5, NaN, Infinity, "5", 5n, 2 ** 53]) throwsT(() => assessDisclosure(demo.receipts, MARIA, [], q1, { k }), RangeError, `k=${String(k)} rejected`);

  // 4. past disclosures need their snapshot
  const { leafCount: _drop, ...q1NoSnap } = q1;
  throwsT(() => assessDisclosure(demo.receipts, MARIA, [q1NoSnap], q2), TypeError, "missing leafCount rejected");
  throwsT(() => assessDisclosure(demo.receipts, MARIA, [{ ...q1, leafCount: null }], q2), TypeError, "null leafCount rejected");
  throwsT(() => assessDisclosure(demo.receipts, MARIA, [{ ...q1, leafCount: -1 }], q2), TypeError, "negative leafCount rejected");
  eq(assessDisclosure(demo.receipts, MARIA, [{ ...q1, leafCount: BigInt(q1.leafCount) }], q2).state, STATES.OK, "bigint leafCount ok");
  ok(demo.statements.every((s, i) => s.leafCount === 72 * 3 * (i + 1)), "demo snapshots: proof right after each quarter");

  // 9. the educational moment: Q3 can still keep k=5 at 4850, Q4 cannot
  const a3 = assessDisclosure(demo.receipts, MARIA, [q1, q2], q3, { k: 5 });
  eq([a3.state, a3.combinedBefore, a3.combinedAfter], [STATES.OK, 12, 4]);
  ok(a3.dangerous, "Q3 >= 5100 leaves 4 < k");
  eq(a3.recommended, 4850n * UNIT, "recommended 4850 for k=5");
  ok(a3.combinedAtRecommended >= 5, "and it keeps >= 5 candidates");
  eq(assessDisclosure(demo.receipts, MARIA, [q1, q2, q3], q4, { k: 5 }).recommended, null, "by Q4 k=5 is impossible");
}

// ------------------------------------------------------------- Disclosure Simulator (instant demo)
{
  const P = ["proceed", "proceed", "proceed", "proceed"];
  const sizes = (m, c = P) => simulate(demo, m, c).rows.map((r) => r.after.size);
  eq(sizes("independent"), [30, 26, 22, 24], "independent: each proof alone");
  eq(sizes("same"), [30, 12, 4, 24], "same verifier: the lender starts fresh");
  eq(sizes("colluding"), [30, 12, 4, 1], "colluding: Maria identified");
  eq(sizes("scoped"), sizes("same"), "v3 scoped nullifier links like one verifier per app");
  ok(MODES.scoped.hypothetical && !MODES.same.hypothetical, "v3 is labelled hypothetical");

  const c = simulate(demo, "colluding", P);
  ok(c.done && c.rows[2].assessment.dangerous && c.rows[3].assessment.recommended === null, "Q3 warns, Q4 has no safe option");
  eq(c.rows[2].assessment.recommended, 4850n * UNIT);
  eq(c.rows[3].bits, Math.log2(72), "Q4 total: log2(72) bits vs the whole log");

  // protecting yourself: lower at Q3, then at Q4 -> never below k
  const safe = simulate(demo, "colluding", ["proceed", "proceed", "lower", "lower"]);
  eq(safe.rows.map((r) => r.after.size), [30, 12, 5, 5]);
  eq(safe.rows.map((r) => r.proven.threshold / UNIT), [5100n, 5100n, 4850n, 3250n]);
  ok(safe.rows.every((r) => r.after.has(MARIA)), "Maria is always among the candidates");
  eq(simulate(demo, "colluding", ["proceed", "proceed", "lower", "proceed"]).rows[3].after.size, 2);

  // cancel discloses nothing; partial runs stop at the first unanswered step
  const cancelled = simulate(demo, "colluding", ["proceed", "proceed", "proceed", "cancel"]);
  eq([cancelled.rows[3].after.size, cancelled.rows[3].proven], [4, null]);
  const partial = simulate(demo, "same", ["proceed"]);
  ok(partial.rows.length === 2 && partial.rows[1].choice === null && !partial.done, "stops at step 2");

  // bad input
  const throwsR = (fn, msg) => { let e = null; try { fn(); } catch (x) { e = x; } ok(e instanceof RangeError, msg); };
  throwsR(() => simulate(demo, "nope", P), "unknown mode");
  throwsR(() => simulate(demo, "same", ["maybe"]), "unknown choice");
  throwsR(() => simulate(demo, "colluding", ["proceed", "proceed", "proceed", "lower"]), "lower without a safe threshold");
  eq(linked("independent", { verifier: "Landlord" }, [{ verifier: "Landlord" }]), []);
  // scoped groups by app, not by verifier: two verifiers on one platform are linked
  eq(linked("scoped", { verifier: "B", app: "x" }, [{ verifier: "A", app: "x" }, { verifier: "B", app: "y" }]).map((d) => d.verifier), ["A"]);

  // a wallet that cannot prove Q1 must not record a successful proof
  const weak = demo.wallets.find((w) => { const v = scoresFor(demo.receipts, demo.statements[0]).get(w); return v !== null && v < demo.statements[0].threshold; });
  ok(!!weak, "found a wallet below Q1");
  const w0 = simulate(demo, "colluding", [], { me: weak }).rows[0].assessment;
  eq(w0.state, STATES.CANNOT_PROVE);
  throwsR(() => simulate(demo, "colluding", ["proceed"], { me: weak }), "proceed on cannot-prove rejected");
  const wl = simulate(demo, "colluding", ["lower"], { me: weak }).rows[0];
  ok(wl.proven.threshold <= w0.myScore && wl.after.has(weak), "lower threshold is provable by that wallet");
  eq(simulate(demo, "colluding", ["cancel"], { me: weak }).rows[0].proven, null);
}

// ------------------------------------------------------------- PR #6 second review
{
  const [q1, q2] = demo.statements;
  const throwsT = (fn, T, msg) => { let e = null; try { fn(); } catch (x) { e = x; } ok(e instanceof T, msg); };
  const sc = scoresFor(demo.receipts, q1);
  for (const k of [0, -1, 1.5, NaN, undefined, "5"]) throwsT(() => recommendThreshold(sc, { k, cap: 1n }), RangeError, `recommendThreshold k=${String(k)}`);
  throwsT(() => assessDisclosure(demo.receipts, MARIA, [{ ...q1, leafCount: 90000 }], q2), RangeError, "snapshot beyond the loaded log");
  throwsT(() => assessDisclosure(demo.receipts, MARIA, [], { ...q2, leafCount: 865 }), RangeError, "request snapshot beyond the log");
  eq(assessDisclosure(demo.receipts, MARIA, [{ ...q1, leafCount: 864 }], q2).state, STATES.OK, "leafCount == log size is fine");
  const { leafCount: _d, ...noSnap } = q1;
  throwsT(() => disclosureTable(demo.receipts, [noSnap]), TypeError, "disclosureTable requires snapshots");
  const { leafCount: _l, ...q1Now } = q1;
  const fresh = assessDisclosure([], MARIA, [], q1Now);
  eq([fresh.state, fresh.canProve, fresh.recommended], [STATES.CANNOT_PROVE, false, null], "new user, empty log");
}

// assessDisclosure recommendation == brute force on the combined set
{
  const [q1, q2, q3, q4] = demo.statements;
  for (const k of [1, 2, 3, 4]) {
    const a = assessDisclosure(demo.receipts, MARIA, [q1, q2], q3, { k });
    const before = intersect([statementSet(demo.receipts, q1), statementSet(demo.receipts, q2)]);
    const sc = scoresFor(demo.receipts, q3);
    let expect = null;
    for (let t = a.myScore; t >= 0n; t -= UNIT / 2n) {
      const n = [...candidates(sc, t)].filter((w) => before.has(w)).length;
      if (n >= k) { expect = t; break; }
    }
    // brute force steps by 0.5 units; the exact answer is a real score, so compare sets
    const got = a.recommended === null ? 0 : [...candidates(sc, a.recommended)].filter((w) => before.has(w)).length;
    ok(expect === null ? a.recommended === null : got >= k && a.recommended >= expect, `k=${k}`);
  }
}

// ------------------------------------------------------------- the demo data is circuit-compatible
{
  verifyArtifacts();
  const p = await getPoseidon();
  const secret = 424242n;
  const keys = new Map(demo.wallets.map((w, i) => [w, keyOf(p, w === MARIA ? secret : BigInt(1000 + i))]));
  const tree = await MerkleTree.create(12);
  for (const r of demo.receipts) tree.insert(leafOf(p, { key: keys.get(r.recipient), ...r }));
  const q4 = demo.statements[3];
  const picked = pickReceipts(demo.receipts.filter((r) => r.recipient === MARIA), q4);
  const input = buildInput(p, { tree, secret, receipts: picked.receipts, request: { ...q4, verifierId: 1, challenge: 5n } });
  const { proof, publicSignals } = await snarkjs.groth16.fullProve(input, artifactPath("income.wasm"), artifactPath("income.zkey"));
  const vk = JSON.parse((await import("node:fs")).readFileSync(artifactPath("verification_key.json"), "utf8"));
  ok(await snarkjs.groth16.verify(vk, publicSignals, proof), "real Groth16 proof of Maria's Q4 on the demo dataset");
}

console.log(`privacy core OK: ${checks} checks (sets, snapshots, nesting, demo story 30→12→4→1, assessDisclosure, simulator, real proof)`);
process.exit(0);
