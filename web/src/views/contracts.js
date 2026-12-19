// For smart contracts: a Verified request is on-chain state any Soroban
// contract (e.g. a lending protocol) can read. The snippet is a sketch, with
// an explicit list of what the current design does and does not guarantee.
import { h, link, pill } from "../ui.js";
import { config, contractUrl } from "../lib/config.js";
import { read } from "../lib/stellar.js";
import { fmtAmount } from "../lib/format.js";

const RUST = `// SKETCH (not deployed): a lender that is itself the verifier.
#[contractclient(name = "NominaClient")]
pub trait Nomina {
    fn create_request(env: Env, verifier: Address, threshold: u64,
        period_start: u32, period_end: u32, challenge: U256, ttl_secs: u64) -> u64;
    fn get_request(env: Env, request_id: u64) -> Request;
    fn current_period(env: Env) -> u32;
}

// Threshold = SUM over 3 consecutive periods (not a monthly minimum).
// Step 1. The borrower applies; WE open the request, so only we can use it.
pub fn apply(env: Env, borrower: Address) -> u64 {
    borrower.require_auth();
    let nomina = NominaClient::new(&env, &nomina_id(&env));
    let end = nomina.current_period() - 1;              // last finished period
    let bytes: [u8; 16] = env.prng().gen();              // soroban-sdk 30: Gen for [u8; N]
    let challenge = U256::from_u128(&env, u128::from_be_bytes(bytes));
    let id = nomina.create_request(&env.current_contract_address(),
        &(MIN_MONTHLY_INCOME * 3), &(end - 2), &end, &challenge, &DAY_SECS);
    set_applicant(&env, id, &borrower);                  // request -> borrower
    id
}

// Step 2. The proof is submitted privately (relayer). Then the borrower claims.
pub fn claim_terms(env: Env, borrower: Address, request_id: u64) {
    borrower.require_auth();
    assert!(applicant(&env, request_id) == Some(borrower.clone())); // opened by them
    assert!(!is_consumed(&env, request_id));             // one request, one claim
    let req = NominaClient::new(&env, &nomina_id(&env)).get_request(&request_id);
    assert!(req.verifier == env.current_contract_address());
    assert!(req.status == RequestStatus::Verified);
    // Verified stays readable after expiry: enforce our own freshness policy.
    assert!(env.ledger().timestamp() <= req.expires_at);
    let nomina = NominaClient::new(&env, &nomina_id(&env));
    assert!(req.period_end + MAX_INCOME_AGE_PERIODS >= nomina.current_period());
    set_consumed(&env, request_id);
    // Better terms inside an over-collateralised position (e.g. LTV 60% -> 70%).
    // Credit risk stays with the lender; size the boost with your own risk model.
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
        row("amounts / payers / wallet", h("span", { class: "muted" }, "not included in the verification result (payments themselves are public receipts)"))));
    } catch (e) {
      out.replaceChildren(h("p", { class: "muted" }, e.message));
    }
  };
  return h("div", {},
    h("h2", {}, "Composable: contracts can read the result"),
    h("p", { class: "muted" }, "A landlord checks a web page. A DeFi protocol checks the chain: a Verified request is plain contract state. The lender opens the request itself (as verifier), the borrower answers it with a proof, and the lender reads the status before granting better terms. The threshold is a total over 3 consecutive periods."),
    h("pre", { class: "code", tabindex: "0", "aria-label": "Rust example" }, RUST),
    h("div", { class: "card" },
      h("div", { class: "eyebrow" }, "What this does and does not prove"),
      h("table", { class: "slip" },
        row("proof reuse / replay", pill("ok", "blocked"), "one-time request + fresh challenge"),
        row("proof made for another app", pill("ok", "blocked"), "verifier is the lender contract"),
        row("terms claimed by someone else", pill("ok", "blocked"), "request is bound to the applicant"),
        row("income is recent", pill("neutral", "lender policy"), "window = last 3 finished periods; claim checks expiry and income age"),
        row("salary wallet", pill("neutral", "not directly disclosed"), "the proof and relayer do not reveal it, but it can be inferred — see the Instant demo"),
        row("someone else's income (proof lending)", pill("wait", "not solved"), "needs identity; binding to the salary wallet would reveal it"),
        row("one income, many loans", pill("wait", "not solved"), "needs an app-scoped nullifier (future circuit) and still not full Sybil resistance"),
        row("monthly minimum", pill("wait", "not proven"), "the threshold is a 3-period total"),
        row("repayment", pill("wait", "not guaranteed"), "no recourse; credit risk remains with the lender"))),
    h("div", { class: "card" },
      h("div", { class: "eyebrow" }, "Live read from the demo contract"),
      h("div", { class: "row" }, id, check), out),
    h("p", { class: "small muted" }, "Contract: ", link(contractUrl(config().contractId), config().contractId)));
}

const row = (k, v, note) => h("tr", {}, h("td", { class: "muted" }, k), h("td", {}, v), ...(note ? [h("td", { class: "small muted" }, note)] : []));
