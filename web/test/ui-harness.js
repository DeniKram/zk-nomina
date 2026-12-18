// Test-only page (not part of the site build): renders the real prove-page
// privacy components on the synthetic demo dataset, no RPC. Driven by
// scripts/test-ui.mjs. Cases: first-tiny, first-big, linked, broken.
import "../src/styles.css";
import { h } from "../src/ui.js";
import { privacyCheckCard, riskCard } from "../src/views/prove.js";
import { generateDemoData, MARIA } from "../../scripts/lib/privacy/demo-data.mjs";
import { scoresFor } from "../../scripts/lib/privacy/nomina.mjs";
import { assessBeforeProof, makeRecord } from "../../scripts/lib/privacy/history.mjs";
import { analyze } from "../../scripts/lib/analyzer.mjs";
import { getPoseidon } from "../../scripts/lib/poseidon.mjs";
import { MerkleTree } from "../../scripts/lib/tree.mjs";
import { keyOf, leafOf } from "../../scripts/lib/witness.mjs";

const d = generateDemoData();
const pz = await getPoseidon();
const keys = new Map(d.wallets.map((w, i) => [w, keyOf(pz, BigInt(1000 + i))]));
const receipts = d.receipts.map((r) => ({ ...r, leaf: leafOf(pz, { key: keys.get(r.recipient), ...r }) }));
const tree = await MerkleTree.create(12);
const roots = new Map();
receipts.forEach((r, i) => { tree.insert(r.leaf); roots.set(i + 1, tree.root()); });

const L = "GLANDLORD", B = "GLENDER";
const req = (s, verifier, threshold = s.threshold) => ({ verifier, verifier_id: 1, threshold, period_start: s.periodStart, period_end: s.periodEnd });
const rec = (i, verifier, extra = {}) => makeRecord({ contractId: "C", wallet: MARIA, requestId: i + 1, request: req(d.statements[i], verifier),
  root: roots.get(d.statements[i].leafCount), leafCount: d.statements[i].leafCount, at: `2026-0${i + 1}-15T00:00:00Z`, ...extra });

const c = new URLSearchParams(location.search).get("case");
let me = MARIA, records = [], request;
if (c === "first-tiny") {
  const [top, score] = [...scoresFor(d.receipts, d.statements[3])].filter(([, v]) => v !== null).sort((a, b) => (a[1] > b[1] ? -1 : 1))[0];
  me = top; request = req(d.statements[3], B, score);
} else if (c === "first-big") request = req(d.statements[0], L);
else if (c === "linked") { records = [rec(0, L), rec(1, L)]; request = req(d.statements[2], L); }
else if (c === "broken") { records = [rec(0, L, { leafCount: 90000 })]; request = req(d.statements[1], L); }
else throw new Error(`unknown case ${c}`);

const a = analyze(d.receipts, me, { threshold: request.threshold, periodStart: request.period_start, periodEnd: request.period_end });
const { check, gate } = await assessBeforeProof({ receipts, me, records, request });
// same wiring as views/prove.js
const proveBtn = h("button", { id: "prove", disabled: !a.canProve || !gate.open }, "Generate proof & submit");
const card = privacyCheckCard({ gate, check, records, dropped: 0, req: request, sym: "XLM", canProve: a.canProve,
  onProceed: () => { gate.open = true; proveBtn.disabled = !a.canProve; } });
document.getElementById("app").append(riskCard(a, d.receipts, request, "XLM"), card, h("div", { class: "card" }, proveBtn));
window.harness = { status: gate.status, canProve: a.canProve };
