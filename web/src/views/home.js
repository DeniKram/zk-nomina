import { h, link, redact } from "../ui.js";
import { config, contractUrl } from "../lib/config.js";

export function homeView() {
  const c = config();
  return h("div", {},
    h("section", { class: "hero" },
      h("div", { class: "eyebrow" }, "Zero-knowledge proof of earnings · Stellar testnet"),
      h("h1", {}, "Prove your income.", h("br"), "Reveal nothing else."),
      h("p", { class: "lead" },
        "Paid in stablecoins on Stellar? Show a landlord, a lender or a smart contract that you earned enough for three months in a row — without revealing your salary, your employers or your wallet."),
      h("div", { class: "row" },
        h("a", { class: "btn", href: "#/demo" }, "Instant demo (30 s) →"),
        h("a", { class: "btn ghost", href: "#/freelancer" }, "Real testnet proof"),
        h("a", { class: "btn ghost", href: "#/verifier" }, "I'm a verifier"),
      ),
    ),

    h("div", { class: "grid two" },
      h("div", { class: "card" },
        h("div", { class: "eyebrow" }, "What the freelancer has"),
        payslip(true),
      ),
      h("div", { class: "card" },
        h("div", { class: "eyebrow" }, "What the verifier learns"),
        payslip(false),
        h("p", { class: "statement", style: "margin-top:14px" },
          "“Earned ≥ 3,000 over 3 consecutive months, from approved payers.” ",
          h("span", { class: "pill ok" }, "✓ Verified on-chain")),
      ),
    ),

    h("h2", { style: "margin-top:36px" }, "How it works"),
    h("div", { class: "card steps" },
      h("div", {}, h("h3", {}, "Payroll leaves a sealed receipt"),
        h("p", { class: "muted" }, "Approved payers pay through the zk-Nómina contract. In the same transaction the contract records Poseidon(K, amount, month, payer, id) in an on-chain Merkle tree. No oracle, no backend — the receipt is the transfer.")),
      h("div", {}, h("h3", {}, "A verifier asks one question"),
        h("p", { class: "muted" }, "“Prove ≥ X over 3 consecutive months.” The request is single-use, expires, and carries a fresh challenge.")),
      h("div", {}, h("h3", {}, "You prove it in your browser"),
        h("p", { class: "muted" }, "A Groth16 proof (11,021 constraints, ~2 s) shows your receipts satisfy the statement. Your secret never leaves this page.")),
      h("div", {}, h("h3", {}, "Stellar verifies it"),
        h("p", { class: "muted" }, "The contract checks the proof with Stellar's native BN254 host functions (Protocol 25 “X-Ray”). A one-time relayer submits it, so your wallet never appears in the verification.")),
      h("div", {}, h("h3", {}, "You see your privacy risk first"),
        h("p", { class: "muted" }, "Zero knowledge is not anonymity: if only one wallet on-chain could satisfy the statement, the verifier can still find you. The Privacy Risk Analyzer counts how many wallets you hide among before you answer.")),
    ),

    h("div", { class: "grid three", style: "margin-top:18px" },
      fact("37.9M", "CPU instructions to verify a proof on testnet (9.5% of the limit)"),
      fact("~2 s", "to generate the proof in the browser"),
      fact("0", "servers — static site, Stellar RPC and your wallet"),
    ),
    h("p", { class: "small muted", style: "margin-top:18px" },
      "Demo contract: ", link(contractUrl(c.contractId), c.contractId),
      ` · circuit ${c.circuit} · a “month” lasts ${c.periodSecs} s here · demo currency is testnet XLM, not real money.`),
  );
}

function payslip(visible) {
  const rows = [["Month 1", "Acme Studio", "1,200"], ["Month 2", "Nordic Apps", "900"], ["Month 3", "Lumen Labs", "1,500"]];
  return h("table", { class: "slip" },
    h("tr", {}, h("th", {}, "Period"), h("th", {}, "Payer"), h("th", { style: "text-align:right" }, "Amount")),
    rows.map(([p, who, amt]) => h("tr", {},
      h("td", {}, p),
      h("td", {}, visible ? who : redact()),
      h("td", { class: "num" }, visible ? amt : redact()))),
    h("tr", {}, h("td", {}, h("b", {}, "Wallet")), h("td", { colspan: 2, class: "num" }, visible ? "GDX4…7QPA" : redact())),
  );
}

const fact = (big, text) => h("div", { class: "card" }, h("div", { style: "font:700 2rem var(--serif)" }, big), h("div", { class: "muted small" }, text));
