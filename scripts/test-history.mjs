// Privacy History: record format, storage parsing, linkage, pre-proof check
// and timeline — on the deterministic demo dataset.
import assert from "node:assert/strict";
import { generateDemoData, MARIA, UNIT } from "./lib/privacy/demo-data.mjs";
import {
  addRecord, askThreshold, historyTimeline, linkedRecords, makeRecord, parseHistory, preProofCheck, scopeHistory, serializeHistory, validate,
} from "./lib/privacy/history.mjs";

let checks = 0;
const ok = (c, m) => { assert.ok(c, m); checks++; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); checks++; };
const throws = (fn, T, m) => { let e = null; try { fn(); } catch (x) { e = x; } ok(e instanceof T, m); };

const demo = generateDemoData();
const C = "CDEMO", LANDLORD = "GLANDLORD", LENDER = "GLENDER";
const req = (s, verifier) => ({ verifier, verifier_id: 1, threshold: s.threshold, period_start: s.periodStart, period_end: s.periodEnd });
const rec = (i, verifier, extra = {}) => makeRecord({
  contractId: C, wallet: MARIA, requestId: i + 1, request: req(demo.statements[i], verifier),
  root: 1000n + BigInt(i), leafCount: demo.statements[i].leafCount, at: `2026-0${i + 1}-15T10:00:00Z`, ...extra,
});

// ---------------------------------------------------------------- record format
{
  const r = rec(0, LANDLORD);
  eq([r.threshold, r.periodStart, r.periodEnd, r.leafCount, r.root], [String(5100n * UNIT), 1, 3, 216, "1000"]);
  ok(!("secret" in r) && !("amount" in r), "no secret, no amounts in a record");
  eq(validate(r), null);
  throws(() => rec(0, LANDLORD, { leafCount: 0 }), TypeError, "leafCount must be >= 1");
  throws(() => rec(0, LANDLORD, { at: "yesterday" }), TypeError, "timestamp must parse");
  throws(() => makeRecord({ contractId: C, wallet: MARIA, requestId: 1, request: { ...req(demo.statements[0], LANDLORD), threshold: 0n }, root: 1n, leafCount: 5 }), TypeError, "zero threshold");
  throws(() => makeRecord({ contractId: C, wallet: MARIA, requestId: 1, request: { ...req(demo.statements[0], LANDLORD), period_start: 9, period_end: 3 }, root: 1n, leafCount: 5 }), TypeError, "inverted window");
}

// ---------------------------------------------------------------- storage
{
  const all = [rec(2, LANDLORD), rec(0, LANDLORD), rec(1, LANDLORD)];
  const { records, dropped } = parseHistory(serializeHistory(all));
  eq([records.map((r) => r.requestId), dropped], [["1", "2", "3"], 0], "sorted by time on load");
  eq(parseHistory("not json"), { records: [], dropped: 1 });
  eq(parseHistory(JSON.stringify({ a: 1 })), { records: [], dropped: 1 });
  eq(parseHistory(null), { records: [], dropped: 0 });
  const mixed = parseHistory(JSON.stringify([rec(0, LANDLORD), { v: 1, threshold: "x" }, { ...rec(1, LANDLORD), v: 99 }]));
  eq([mixed.records.length, mixed.dropped], [1, 2], "invalid entries dropped and counted");

  const again = addRecord(addRecord([], rec(0, LANDLORD)), rec(0, LANDLORD, { txHash: "abc" }));
  eq([again.length, again[0].txHash], [1, "abc"], "same contract + request replaces");
  throws(() => addRecord([], { v: 1 }), TypeError, "addRecord validates");
  const other = { ...rec(1, LANDLORD), contractId: "COTHER" };
  eq(scopeHistory([rec(0, LANDLORD), other, { ...rec(2, LANDLORD), wallet: "GSOMEONE" }], { contractId: C, wallet: MARIA }).length, 1, "scoped to wallet + contract");
}

// ---------------------------------------------------------------- linkage + pre-proof check
{
  const h3 = [rec(0, LANDLORD), rec(1, LANDLORD), rec(2, LANDLORD)];
  eq(linkedRecords(h3, LENDER, "verifier"), []);
  eq(linkedRecords(h3, LANDLORD, "verifier").length, 3);
  eq(linkedRecords(h3, LENDER, "all").length, 3);
  throws(() => linkedRecords(h3, LENDER, "maybe"), RangeError, "unknown link");

  // Q3 to the same landlord after Q1, Q2: realistic warning, private advice 4850
  const q3 = preProofCheck(demo.receipts, MARIA, h3.slice(0, 2), req(demo.statements[2], LANDLORD));
  ok(q3.warn && !q3.soft, "Q3: warn");
  eq([q3.verifier.linked, q3.verifier.combinedBefore, q3.verifier.combinedAfter, q3.verifier.recommended], [2, 12, 4, 4850n * UNIT]);

  // Q4 to a new lender: fine if it does not collude, identifying if it does
  const q4 = preProofCheck(demo.receipts, MARIA, h3, req(demo.statements[3], LENDER));
  ok(!q4.warn && q4.soft, "Q4 to a lender: only the worst case is dangerous");
  eq([q4.verifier.linked, q4.verifier.combinedAfter, q4.all.linked, q4.all.combinedAfter, q4.all.recommended], [0, 24, 3, 1, null]);

  // no history: plain single-request analysis
  const q1 = preProofCheck(demo.receipts, MARIA, [], req(demo.statements[0], LANDLORD));
  ok(!q1.warn && !q1.soft && q1.verifier.combinedAfter === 30);

  // history from a longer log than we loaded (incomplete log) is an error, not a guess
  throws(() => preProofCheck(demo.receipts.slice(0, 300), MARIA, h3, req(demo.statements[3], LENDER)), RangeError, "incomplete log");
  // history that excludes the prover: no warning, no advice
  const wrong = [{ ...rec(0, LANDLORD), threshold: String(5101n * UNIT) }];
  const x = preProofCheck(demo.receipts, MARIA, wrong, req(demo.statements[1], LANDLORD));
  eq([x.verifier.state, x.verifier.recommended, x.warn], ["inconsistent-history", null, false]);
  throws(() => preProofCheck(demo.receipts, MARIA, [], req(demo.statements[0], LANDLORD), { k: 0 }), RangeError, "k validated");
}

// ---------------------------------------------------------------- what to ask for
{
  eq(askThreshold(4850n * UNIT), 4800n * UNIT);
  eq(askThreshold(3250n * UNIT), 3200n * UNIT);
  eq(askThreshold(99n * UNIT), 99n * UNIT);
  eq(askThreshold(1_234_567n * UNIT), 1_200_000n * UNIT);
  eq(askThreshold(5_000_000n), 5_000_000n, "below one unit: unchanged");
  eq(askThreshold(null), null);
  // asking for the rounded value still keeps >= k linked candidates
  const h2 = [rec(0, LANDLORD), rec(1, LANDLORD)];
  const s3 = demo.statements[2];
  const c = preProofCheck(demo.receipts, MARIA, h2, req(s3, LANDLORD));
  const ask = askThreshold(c.verifier.recommended);
  const asked = preProofCheck(demo.receipts, MARIA, h2, req({ ...s3, threshold: ask }, LANDLORD));
  ok(!asked.warn && asked.verifier.combinedAfter >= 5 && asked.verifier.canProve, `asking for ${ask / UNIT} keeps k and stays provable`);
}

// ---------------------------------------------------------------- timeline
{
  const recs = [rec(0, LANDLORD), rec(1, LANDLORD), rec(2, LANDLORD), rec(3, LENDER)];
  const t = historyTimeline(demo.receipts, recs);
  eq(t.map((r) => r.alone), [30, 26, 22, 24]);
  eq(t.map((r) => r.sameVerifier), [30, 12, 4, 24]);
  eq(t.map((r) => r.allVerifiers), [30, 12, 4, 1]);
  eq(t[3].risk.level, "critical");
  eq(t[3].bits, Math.log2(72));
  eq(historyTimeline(demo.receipts, []), []);
}

console.log(`privacy history OK: ${checks} checks (records, storage, linkage, pre-proof check, timeline)`);
