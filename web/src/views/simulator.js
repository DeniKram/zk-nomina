// Instant interactive demo: the Disclosure Simulator on synthetic data.
// No wallet, no RPC, no proving — runs in the browser in milliseconds.
// The logic lives in scripts/lib/privacy (covered by scripts/test-privacy.mjs).
import { h, pill } from "../ui.js";
import { MONTHS, UNIT } from "../../../scripts/lib/privacy/demo-data.mjs";
import { data, MARIA, ORDER } from "../lib/crowd.js";
import { MODES, STORY, simulate } from "../../../scripts/lib/privacy/simulator.mjs";
import { statementSet } from "../../../scripts/lib/privacy/nomina.mjs";
import { intersect, riskLevel } from "../../../scripts/lib/privacy/sets.mjs";

const K = 5;

const state = { mode: "colluding", choices: [] };

const units = (t) => Number(BigInt(t) / UNIT).toLocaleString("en-US");
const quarter = (s) => `${MONTHS[s.periodStart - 1]}–${MONTHS[s.periodEnd - 1]}`;
const bits = (b) => (b === null || b === undefined ? "—" : `${b.toFixed(2)} bits`);

export function simulatorView() {
  const root = h("div", {});
  // after a re-render, focus goes back to the same control (mode buttons) or to
  // the new step / result heading, never to <body>
  const render = (focus = null) => {
    root.replaceChildren(...page(render).filter(Boolean));
    if (focus) (root.querySelector(focus) ?? root.querySelector("[data-focus-step]"))?.focus();
  };
  render();
  return root;
}

function page(render) {
  const sim = simulate(data, state.mode, state.choices, { k: K });
  const row = sim.rows.at(-1);
  const pending = row.choice === null;
  const set = (c) => { state.choices = c; render("[data-focus-step]"); };

  return [
    h("p", { class: "notice" }, "Synthetic payroll of 72 wallets, generated in your browser. No real people, no network requests."),
    h("h2", {}, "Zero knowledge is not anonymity"),
    h("p", { class: "muted", style: "max-width:720px" },
      "Maria proves her quarterly income four times: Q1–Q3 to her landlord, Q4 to a lender. Each proof hides her salary, payers and wallet. ",
      "But every answer narrows down which of the ", h("b", {}, `${sim.universe} wallets`), " on the payroll could be hers. You are Maria — decide before each proof."),

    modeSwitch(render),

    h("div", { class: "grid two", style: "margin-top:18px; align-items:start" },
      pending ? stepCard(row, set) : summaryCard(sim, set),
      dotsCard(row, pending)),

    timeline(sim),

    h("p", { class: "small muted" },
      "Numbers are computed live by the same code the tests check (scripts/lib/privacy). ",
      "Bits = log2(72 / candidates), meaningful only under a uniform prior. ",
      "Recommendations are calculated locally and never sent automatically. Sharing a suggested threshold may itself reveal information (it can equal your exact income); this simulation assumes the verifier accepts the revised request and does not model what the negotiation leaks. ",
      h("a", { href: "#/freelancer" }, "Real testnet proof →")),
  ];
}

function modeSwitch(render) {
  const m = MODES[state.mode];
  return h("div", { class: "card", style: "margin-top:18px" },
    h("div", { class: "eyebrow" }, "Who can link Maria's proofs?"),
    h("div", { class: "row" }, Object.entries(MODES).map(([key, v]) =>
      h("button", { class: `small ${key === state.mode ? "" : "ghost"}`, "data-mode": key, "aria-pressed": String(key === state.mode), onclick: () => { state.mode = key; state.choices = []; render(`[data-mode="${key}"]`); } },
        v.short, v.hypothetical ? " ⚗" : ""))),
    h("p", { class: "small", style: "margin:12px 0 0" },
      h("b", {}, m.label), m.hypothetical ? [" ", pill("wait", "hypothetical — not in the current circuit")] : null, h("br"),
      h("span", { class: "muted" }, m.text)));
}

function stepCard(row, set) {
  const a = row.assessment;
  const q = row.request;
  const linkedTxt = row.linkedSteps.length ? row.linkedSteps.map((i) => `Q${i + 1}`).join(", ") : "nothing";
  const answer = (c) => set([...state.choices, c]);
  const risk = a.risk ?? riskLevel(a.combinedBefore);

  return h("div", { class: "card" },
    h("div", { class: "eyebrow", tabindex: "-1", "data-focus-step": "1" }, `Step ${row.step + 1} of ${STORY.length}: the ${row.verifier.toLowerCase()} asks`),
    h("p", { class: "statement" }, `“Prove you earned ≥ ${units(q.threshold)} in ${quarter(q)}.”`),
    h("table", { class: "slip" },
      tr("This proof alone", `${a.individual} wallets`),
      tr(`${row.verifier} can link`, linkedTxt),
      tr("Candidates now → after", h("span", {}, `${a.combinedBefore} → `, h("b", {}, String(a.combinedAfter))))),
    h("div", { class: `risk ${risk.level}`, style: "margin-top:14px" },
      h("div", { class: "row" }, h("span", { class: "k" }, String(a.combinedAfter)),
        h("span", {}, h("b", {}, risk.label), h("br"), h("span", { class: "small" }, risk.hint)))),
    a.dangerous
      ? h("div", { style: "margin-top:14px" },
          h("p", {}, h("b", {}, `Fewer than ${K} wallets would remain. `),
            a.recommended !== null
              ? `Asking for ≥ ${units(a.recommended)} instead keeps ${a.combinedAtRecommended} candidates.`
              : `No threshold can keep ${K} candidates any more — the earlier answers already gave too much away.`),
          h("div", { class: "row" },
            a.recommended !== null ? h("button", { onclick: () => answer("lower") }, `Ask for ≥ ${units(a.recommended)}`) : null,
            h("button", { class: "ghost", onclick: () => answer("proceed") }, "Prove anyway"),
            h("button", { class: "ghost", onclick: () => answer("cancel") }, "Cancel")))
      : h("div", { class: "row", style: "margin-top:14px" },
          h("button", { onclick: () => answer("proceed") }, `Prove ≥ ${units(q.threshold)}`),
          h("button", { class: "ghost", onclick: () => answer("cancel") }, "Cancel")),
    h("p", { class: "small muted", style: "margin:12px 0 0" }, "The app never changes the verifier's request: a lower threshold is something you ask the verifier for, and asking reveals that number."));
}

function summaryCard(sim, set) {
  const last = sim.rows.at(-1);
  const n = last.after.size;
  const r = riskLevel(n);
  const asAsked = simulate(data, state.mode, STORY.map(() => "proceed"), { k: K }).rows.at(-1).after.size;
  const count = (c) => sim.rows.filter((x) => x.choice === c).length;
  const [nProve, nLower, nCancel] = [count("proceed"), count("lower"), count("cancel")];
  const story =
    nCancel === STORY.length ? "Maria proved nothing, so the verifiers learned nothing beyond the public log."
    : n === 1 ? "Every proof was valid and revealed no amount — yet together they point to one wallet, and with it her whole payment history."
    : (() => {
        const times = (x) => (x === 1 ? "once" : x === 2 ? "twice" : `${x} times`);
        const parts = [nProve ? `proved ${nProve} request${nProve > 1 ? "s" : ""} as asked` : null,
          nLower ? `asked for a lower threshold ${times(nLower)}` : null,
          nCancel ? `cancelled ${nCancel}` : null].filter(Boolean);
        const text = parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0];
        return `She ${text}.`;
      })();
  return h("div", { class: "card" },
    h("div", { class: "eyebrow", tabindex: "-1", "data-focus-step": "1" }, "Result"),
    h("div", { class: `risk ${r.level}` },
      h("div", { class: "row" }, h("span", { class: "k" }, String(n)),
        h("span", {}, h("b", {}, n === 1 ? "Maria is identified" : `Maria hides among ${n} wallets`), h("br"),
          h("span", { class: "small" }, `${last.verifier}'s view after the last step · ${MODES[state.mode].label}`)))),
    h("p", { class: "muted", style: "margin-top:14px" }, story,
      asAsked !== n ? h("b", {}, ` Proving every request as asked would have left ${asAsked}.`) : null),
    h("div", { class: "row" },
      h("button", { onclick: () => set([]) }, "Restart"),
      state.mode !== "colluding" ? h("button", { class: "ghost", onclick: () => { state.mode = "colluding"; set([]); } }, "Try: colluding verifiers") : null));
}

function dotsCard(row, pending) {
  const known = pending ? row.before : row.after;
  // pending: wallets the verifier would rule out if Maria proves the request as asked
  const next = pending ? intersect([row.before, statementSet(data.receipts, row.request)]) : known;
  return h("div", { class: "card" },
    h("div", { class: "eyebrow" }, `${row.verifier}'s view of the ${ORDER.length} wallets`),
    h("div", { class: "dots" }, ORDER.map((w) => {
      const cls = !known.has(w) ? "off" : next.has(w) ? "on" : "gone";
      return h("i", { class: `${cls}${w === MARIA ? " me" : ""}`, title: w === MARIA ? "Maria (only you know this)" : w });
    })),
    h("div", { class: "row small muted", style: "margin-top:12px" },
      legend("on", "still possible"), pending ? legend("gone", "ruled out by this proof") : null, legend("off", "ruled out"), legend("on me", "Maria")));
}

function timeline(sim) {
  const done = sim.rows.filter((r) => r.choice !== null);
  if (!done.length) return null;
  const label = { proceed: () => pill("neutral", "proved"), lower: () => pill("ok", "asked lower"), cancel: () => pill("wait", "cancelled") };
  return h("div", { class: "card" },
    h("div", { class: "eyebrow" }, "What has been disclosed"),
    h("div", { class: "scroll" }, h("table", { class: "slip" },
      h("tr", {}, h("th", {}, "Step"), h("th", {}, "Verifier"), h("th", {}, "Answer"), h("th", { style: "text-align:right" }, "Proven"),
        h("th", { style: "text-align:right" }, "Alone"), h("th", { style: "text-align:right" }, "Candidates"), h("th", { style: "text-align:right" }, "Cumulative ASR")),
      done.map((r) => h("tr", {},
        h("td", {}, `Q${r.step + 1} (${quarter(r.request)})`), h("td", {}, r.verifier), h("td", {}, label[r.choice]()),
        h("td", { class: "num" }, r.proven ? `≥ ${units(r.proven.threshold)}` : "—"),
        h("td", { class: "num" }, r.proven ? String(statementSet(data.receipts, r.proven).size) : "—"),
        h("td", { class: "num" }, h("b", {}, String(r.after.size))),
        h("td", { class: "num" }, bits(r.bits)))))),
    h("p", { class: "small muted", style: "margin:10px 0 0" },
      "Candidates and cumulative ASR describe the current verifier's view after each step, against all 72 wallets (uniform prior). A cancelled step adds nothing; what was disclosed before stays known."));
}

const tr = (k, v) => h("tr", {}, h("td", { class: "muted" }, k), h("td", { class: "num" }, v));
const legend = (cls, text) => h("span", { class: "row", style: "gap:8px" }, h("span", { class: "dots legend" }, h("i", { class: cls })), text);
