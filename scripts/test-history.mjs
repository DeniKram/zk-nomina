// Privacy History: record format, storage parsing, linkage, pre-proof check
// and timeline — on the deterministic demo dataset.
import assert from "node:assert/strict";
import { generateDemoData, MARIA, UNIT } from "./lib/privacy/demo-data.mjs";
import { scoresFor } from "./lib/privacy/nomina.mjs";
import {
  addRecord, applyReconcile, askThreshold, assessBeforeProof, reconcile, historyTimeline, isPending, linkedRecords, makeRecord, markVerified, parseHistory, preProofCheck, proofGate,
  scopeHistory, serializeHistory, validate, verifySnapshots,
} from "./lib/privacy/history.mjs";
import { getPoseidon } from "./lib/poseidon.mjs";
import { MerkleTree } from "./lib/tree.mjs";
import { keyOf, leafOf } from "./lib/witness.mjs";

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

// ---------------------------------------------------------------- PR #9 review: gate never deadlocks, never fails open
{
  const h3 = [rec(0, LANDLORD), rec(1, LANDLORD), rec(2, LANDLORD)];
  const s4 = demo.statements[3];
  // the top Q4 earner: proving its exact Q4 total leaves a tiny crowd
  const q4scores = [...scoresFor(demo.receipts, s4)].filter(([, v]) => v !== null).sort((a, b) => (a[1] > b[1] ? -1 : 1));
  const [top, topScore] = q4scores[0];

  // FIRST proof (empty history) with a tiny crowd -> warn, closed, and the UI must offer "Prove anyway"
  const tiny = preProofCheck(demo.receipts, top, [], req({ ...s4, threshold: topScore }, LENDER));
  ok(tiny.verifier.combinedAfter < 5 && tiny.verifier.linked === 0, `first proof, ${tiny.verifier.combinedAfter} candidates`);
  eq(proofGate({ check: tiny }), { status: "warn", open: false }, "first proof with k<5 warns");
  ok(tiny.verifier.recommended !== null, "and a single recommendation exists for it");
  // FIRST proof, big crowd -> clear
  eq(proofGate({ check: preProofCheck(demo.receipts, MARIA, [], req(demo.statements[0], LANDLORD)) }).status, "clear");
  // worst case only -> soft, open
  eq(proofGate({ check: preProofCheck(demo.receipts, MARIA, h3, req(s4, LENDER)) }), { status: "soft", open: true });
  // errors and inconsistent history -> unavailable, closed (explicit acknowledgement required)
  let err = null; try { preProofCheck(demo.receipts, MARIA, [{ ...h3[0], leafCount: 90000 }], req(s4, LENDER)); } catch (e) { err = e; }
  ok(err instanceof RangeError);
  eq(proofGate({ error: err }).status, "unavailable");
  eq(proofGate({ error: err }).open, false);
  const wrong = [{ ...rec(0, LANDLORD), threshold: String(5101n * UNIT) }];
  eq(proofGate({ check: preProofCheck(demo.receipts, MARIA, wrong, req(demo.statements[1], LANDLORD)) }).status, "unavailable");
  eq(proofGate({ check: preProofCheck(demo.receipts, MARIA, [], req(demo.statements[0], LANDLORD)), badSnapshots: ["7"] }).status, "unavailable");
  eq(proofGate().open, false, "no analysis never opens the gate");

  // ONE recommendation: the linked one. The standalone threshold is unsafe once history exists.
  const q3 = preProofCheck(demo.receipts, MARIA, h3.slice(0, 2), req(demo.statements[2], LANDLORD));
  const standalone = preProofCheck(demo.receipts, MARIA, [], req(demo.statements[2], LANDLORD));
  ok(q3.verifier.recommended < standalone.verifier.recommended, "linked advice is stricter than standalone");
  const atStandalone = preProofCheck(demo.receipts, MARIA, h3.slice(0, 2), req({ ...demo.statements[2], threshold: standalone.verifier.recommended }, LANDLORD));
  ok(atStandalone.warn, "following the standalone tip would still leave < k linked candidates");

  // timeline applies the same snapshot bounds
  let terr = null; try { historyTimeline(demo.receipts, [{ ...h3[0], leafCount: 90000 }]); } catch (e) { terr = e; }
  ok(terr instanceof RangeError, "historyTimeline rejects snapshots beyond the log");

  // pending records: valid, counted as disclosed, then marked verified
  const p = rec(0, LANDLORD, { status: "pending" });
  ok(isPending(p) && validate(p) === null);
  eq(markVerified(p, "tx1").status, "verified");
  eq(validate({ ...p, status: "maybe" }), "bad status");
  eq(preProofCheck(demo.receipts, MARIA, [p, rec(1, LANDLORD)], req(demo.statements[2], LANDLORD)).verifier.linked, 2, "pending counts as disclosed");
}

// ---------------------------------------------------------------- stored roots are checked against the chain
{
  const pz = await getPoseidon();
  const keys = new Map(demo.wallets.map((w, i) => [w, keyOf(pz, BigInt(1000 + i))]));
  const withLeaves = demo.receipts.map((r) => ({ ...r, leaf: leafOf(pz, { key: keys.get(r.recipient), ...r }) }));
  const tree = await MerkleTree.create(12);
  const roots = new Map();
  const need = new Set(demo.statements.map((x) => x.leafCount));
  withLeaves.forEach((r, i) => { tree.insert(r.leaf); if (need.has(i + 1)) roots.set(i + 1, tree.root()); });
  const good = demo.statements.map((s, i) => rec(i, LANDLORD, { root: roots.get(s.leafCount) }));
  eq(await verifySnapshots(good, withLeaves), [], "real prefix roots verify");
  const tampered = [good[0], { ...good[1], root: String(roots.get(good[1].leafCount) + 1n) }, { ...good[2], leafCount: 90000 }];
  eq(await verifySnapshots(tampered, withLeaves), ["3", "2"], "wrong root and impossible snapshot detected");
  eq(await verifySnapshots([], withLeaves), []);
}

// ---------------------------------------------------------------- PR #9 re-review: dropped entries, concurrent reconcile
{
  // dropped / unreadable storage -> closed, even when the remaining history says "clear"
  const ok1 = preProofCheck(demo.receipts, MARIA, [], req(demo.statements[0], LANDLORD));
  eq(proofGate({ check: ok1 }).status, "clear");
  eq(proofGate({ check: ok1, dropped: 1 }), { status: "unavailable", open: false, reason: "1 saved history entry is unreadable, so earlier disclosures may be missing" });
  eq(proofGate({ check: ok1, storageError: new Error("SecurityError") }).status, "unavailable");
  // the reviewer's case: valid history warns; the same history lost to corrupt JSON must not open the gate
  const h2 = [rec(0, LANDLORD), rec(1, LANDLORD)];
  const s3 = req(demo.statements[2], LANDLORD);
  eq((await assessBeforeProof({ receipts: demo.receipts.map((r) => ({ ...r })), me: MARIA, records: h2, request: s3 })).gate.status, "unavailable",
    "(no leaves on plain demo receipts -> snapshot check fails closed)");
  const corrupt = parseHistory("{not json");
  const g = (await assessBeforeProof({ receipts: demo.receipts, me: MARIA, records: corrupt.records, request: s3, dropped: corrupt.dropped })).gate;
  eq([g.status, g.open], ["unavailable", false], "corrupt JSON fails closed");

  // applyReconcile only touches records that are still pending
  const p3 = rec(2, LANDLORD, { status: "pending" });
  const cur = [rec(0, LANDLORD), { ...rec(2, LANDLORD), txHash: "hash3" }, rec(3, LENDER, { txHash: "hash4" })];
  eq(applyReconcile(cur, new Map([["3", "drop"]])), cur, "verified-meanwhile record is not dropped");
  eq(applyReconcile([p3], new Map([["3", "verified"]]))[0].status, "verified");
  eq(applyReconcile([p3], new Map([["3", "drop"]])), []);

  // concurrent tab: while the RPC is pending, another tab verifies #3 (with its hash) and adds #4
  let store = [rec(0, LANDLORD), p3];
  const readRequest = async (id) => {
    await new Promise((r) => setTimeout(r, 20));
    store = [rec(0, LANDLORD), { ...rec(2, LANDLORD), txHash: "hash3" }, rec(3, LENDER, { txHash: "hash4" })];
    return { status: { tag: "Verified" }, expires_at: 9e9 };
  };
  const out = (await reconcile({ load: () => store, save: (rs) => { store = rs; }, readRequest })).records;
  eq(out.map((r) => [r.requestId, r.status, r.txHash]), [["1", "verified", null], ["3", "verified", "hash3"], ["4", "verified", "hash4"]], "no lost record, no lost hash");
  eq(store, out);

  // expired + never verified -> dropped; RPC error -> stays pending
  store = [p3];
  await reconcile({ load: () => store, save: (rs) => { store = rs; }, readRequest: async () => ({ status: { tag: "Pending" }, expires_at: 1 }) });
  eq(store, []);
  store = [p3];
  await reconcile({ load: () => store, save: (rs) => { store = rs; }, readRequest: async () => { throw new Error("rpc down"); } });
  eq(store, [p3]);
}

// ---------------------------------------------------------------- final review: never rewrite an unreadable history
{
  const p3 = rec(2, LANDLORD, { status: "pending" });
  const verified = async () => ({ status: { tag: "Verified" }, expires_at: 9e9 });
  // pending + an unreadable entry: no write, the unreadable signal survives, the gate stays closed
  let raw = JSON.stringify([rec(0, LANDLORD), { v: 1, junk: true }, p3]);
  let writes = 0;
  const loadRaw = () => parseHistory(raw);
  const r1 = await reconcile({ load: loadRaw, save: (rs) => { writes++; raw = serializeHistory(rs); }, readRequest: verified });
  eq([r1.written, r1.refused, writes], [false, true, 0], "mixed pending + corrupt: reconciliation refuses to write");
  eq(parseHistory(raw).dropped, 1, "the unreadable entry is still there");
  const s3 = req(demo.statements[2], LANDLORD);
  const { records, dropped } = parseHistory(raw);
  eq((await assessBeforeProof({ receipts: demo.receipts, me: MARIA, records, request: s3, dropped })).gate.status, "unavailable", "gate stays closed after reconciliation");

  // second read fails (transient storage error): nothing is written, nothing is lost
  let store = [rec(0, LANDLORD), p3];
  let reads = 0;
  writes = 0;
  const r2 = await reconcile({
    load: () => (++reads === 1 ? { records: store, dropped: 0, storageError: null } : { records: [], dropped: 0, storageError: new Error("SecurityError") }),
    save: (rs) => { writes++; store = rs; }, readRequest: verified,
  });
  eq([r2.written, r2.refused, writes, store.length], [false, true, 0, 2], "second-read storage failure: history kept");

  // clean history still reconciles
  store = [p3];
  const r3 = await reconcile({ load: () => store, save: (rs) => { store = rs; }, readRequest: verified });
  eq([r3.written, store[0].status], [true, "verified"]);
}

console.log(`privacy history OK: ${checks} checks (records, storage, linkage, pre-proof check, timeline)`);
