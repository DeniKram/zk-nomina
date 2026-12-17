// For smart contracts: a Verified request is on-chain state any Soroban
// contract (e.g. a lending protocol) can read before granting better terms.
import { h, link, pill } from "../ui.js";
import { config, contractUrl } from "../lib/config.js";
import { read } from "../lib/stellar.js";
import { fmtAmount } from "../lib/format.js";

const RUST = `// In your Soroban contract (e.g. an under-collateralized credit line)
#[contractclient(name = "NominaClient")]
pub trait Nomina {
    fn get_request(env: Env, request_id: u64) -> Request;
}

pub fn open_credit_line(env: Env, borrower: Address, request_id: u64) {
    borrower.require_auth();
    let req = NominaClient::new(&env, &nomina_id(&env)).get_request(&request_id);

    // the request must be OURS, VERIFIED, and strict enough
    assert!(req.verifier == env.current_contract_address());
    assert!(req.status == RequestStatus::Verified);
    assert!(req.threshold >= MIN_MONTHLY_INCOME * 3);

    // ...grant a lower collateral ratio. We never learn salary, payers or wallet.
}`;

export function contractsView() {
  const id = h("input", { type: "number", min: "1", placeholder: "Request #" });
  const out = h("div", {});
  const check = h("button", {}, "Read status");
  check.onclick = async () => {
    out.replaceChildren(h("p", { class: "muted" }, "Reading…"));
    try {
      const req = await read("get_request", { request_id: BigInt(id.value) });
      const ok = req.status?.tag === "Verified";
      out.replaceChildren(h("table", { class: "slip" },
        row("status", ok ? pill("ok", "Verified") : pill("wait", req.status?.tag)),
        row("threshold", fmtAmount(req.threshold, config().token.symbol)),
        row("periods", `${req.period_start}–${req.period_end}`),
        row("verifier", h("span", { class: "mono small" }, req.verifier)),
        row("amounts / payers / wallet", h("span", { class: "muted" }, "not stored anywhere"))));
    } catch (e) {
      out.replaceChildren(h("p", { class: "muted" }, e.message));
    }
  };
  return h("div", {},
    h("h2", {}, "Composable: contracts can read the result"),
    h("p", { class: "muted" }, "A landlord checks a web page. A DeFi protocol checks the chain: a Verified request is plain contract state. A lender can open the request itself (as verifier), let the borrower answer it privately, and then read the status in the same transaction that grants better terms."),
    h("pre", { class: "code" }, RUST),
    h("div", { class: "card" },
      h("div", { class: "eyebrow" }, "Live read from the demo contract"),
      h("div", { class: "row" }, id, check), out),
    h("p", { class: "small muted" }, "Contract: ", link(contractUrl(config().contractId), config().contractId)));
}

const row = (k, v) => h("tr", {}, h("td", { class: "muted" }, k), h("td", {}, v));
