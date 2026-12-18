// Freelancer: connect wallet, create the private key, receive (demo) payroll,
// open a verifier's request.
import { h, link, activityLog, busy, pill, download } from "../ui.js";
import { config, accountUrl } from "../lib/config.js";
import { connect, connectDemo, wallet, disconnect } from "../lib/wallet.js";
import { call, fund, read, xlmBalance } from "../lib/stellar.js";
import { backupBlob, importSecret, keyFor, loadReceipts, loadSecret, newSecret } from "../lib/zk.js";
import { runPayroll } from "../lib/demo.js";
import { fmtAmount, short } from "../lib/format.js";
import { clearHistory, historyBlob, loadHistory, reconcileHistory } from "../lib/history.js";
import { historyTimeline, isPending, verifySnapshots } from "../../../scripts/lib/privacy/history.mjs";

export function freelancerView(rerender) {
  const w = wallet();
  if (!w) return connectCard(rerender, "Connect the wallet you get paid to. It only signs one thing: registering your key.");
  const root = h("div", {});
  root.append(
    h("h2", {}, "Your payslips"),
    h("p", { class: "muted" }, "Everything private stays in this browser. The chain only sees K = Poseidon(secret) and the payments that are public anyway."),
  );
  const keyBox = h("div", { class: "card" }, "Loading…");
  const slipBox = h("div", { class: "card" }, "Loading…");
  const reqBox = requestCard();
  const histBox = h("div", { class: "card" }, h("div", { class: "eyebrow" }, "Privacy history"), h("p", { class: "muted" }, "Loading…"));
  root.append(walletCard(w, rerender), keyBox, slipBox, reqBox, histBox);
  const slips = () => renderSlips(slipBox, w).then((receipts) => receipts && renderHistory(histBox, w, receipts));
  renderKey(keyBox, w, slips);
  slips();
  return root;
}

export function connectCard(rerender, why) {
  const log = activityLog();
  const btn = h("button", {}, "Connect Freighter");
  btn.onclick = () => busy(btn, log, async () => { await connect(); rerender(); });
  const demo = h("button", { class: "ghost" }, "Use a demo account (no wallet)");
  demo.onclick = () => busy(demo, log, async () => {
    log.add("Creating an in-browser testnet account (friendbot)…");
    await connectDemo();
    rerender();
  });
  return h("div", { class: "card" },
    h("h2", {}, "Connect your wallet"),
    h("p", { class: "muted" }, why),
    h("p", { class: "small muted" }, "Use ", link("https://www.freighter.app/", "Freighter"), " set to Testnet — or try instantly with a demo account kept in this browser. No real funds are involved."),
    h("div", { class: "row" }, btn, demo), log.el);
}

function walletCard(w, rerender) {
  const bal = h("span", { class: "mono" }, "…");
  const log = activityLog();
  xlmBalance(w.publicKey).then((b) => (bal.textContent = fmtAmount(b, "XLM"))).catch(() => (bal.textContent = "account not funded"));
  const fundBtn = h("button", { class: "ghost small" }, "Fund with friendbot");
  fundBtn.onclick = () => busy(fundBtn, log, async () => {
    const created = await fund(w.publicKey);
    log.add(created ? "Funded with 10,000 test XLM" : "Account already exists", "done");
    bal.textContent = fmtAmount(await xlmBalance(w.publicKey), "XLM");
  });
  const off = h("button", { class: "ghost small", onclick: () => { disconnect(); rerender(); } }, "Disconnect");
  return h("div", { class: "card" },
    h("div", { class: "row" },
      h("div", {}, h("div", { class: "eyebrow" }, w.demo ? "Demo account (in this browser)" : "Wallet"), link(accountUrl(w.publicKey), short(w.publicKey, 6), { class: "mono" })),
      h("div", {}, h("div", { class: "eyebrow" }, "Balance"), bal),
      h("div", { class: "spacer" }), fundBtn, off),
    log.el);
}

async function renderKey(box, w, onReady) {
  const log = activityLog();
  const onchain = await read("recipient_key", { recipient: w.publicKey }).catch(() => null);
  const secret = loadSecret(w.publicKey);
  const local = secret !== null ? await keyFor(secret) : null;
  box.replaceChildren(h("div", { class: "eyebrow" }, "Step 1 · Your private key"));

  if (onchain && local !== null && BigInt(onchain) === local) {
    const backup = h("button", { class: "ghost small" }, "Download backup");
    backup.onclick = () => download(backupBlob(w.publicKey, secret), `zk-nomina-backup-${short(w.publicKey, 4)}.json`);
    box.append(h("div", { class: "row" }, pill("ok", "✓ Registered"),
      h("span", { class: "small muted mono" }, `K = ${short(BigInt(onchain).toString(16), 8)}`), h("div", { class: "spacer" }), backup));
    box.append(h("p", { class: "small muted", style: "margin-top:10px" }, "Without the backup file you cannot prove payslips from another browser."));
    return;
  }
  if (onchain) {
    const file = h("input", { type: "file", accept: "application/json" });
    file.onchange = async () => {
      try { importSecret(w.publicKey, await file.files[0].text()); renderKey(box, w, onReady); onReady(); }
      catch (e) { log.add(`Error: ${e.message}`, "err"); }
    };
    box.append(pill("wait", "Key registered from another browser"),
      h("p", { class: "muted", style: "margin-top:10px" }, "Import your backup file to prove from here:"), file, log.el);
    return;
  }
  const btn = h("button", {}, "Create key & register");
  btn.onclick = () => busy(btn, log, async () => {
    const s = secret ?? newSecret(w.publicKey);
    const K = await keyFor(s);
    log.add(`Secret created in this browser. Registering K = Poseidon(secret)${w.demo ? "" : " — approve in Freighter"}…`);
    const r = await call(w, "register", { recipient: w.publicKey, key: K });
    log.add(`Registered (tx ${r.hash.slice(0, 10)}…)`, "done");
    await renderKey(box, w, onReady);
    onReady();
  });
  box.append(
    h("p", { class: "muted" }, "A random secret is generated here and never leaves your browser. Only its hash K is stored on-chain, bound to your wallet."),
    btn, log.el);
}

async function renderSlips(box, w) {
  box.replaceChildren(h("div", { class: "eyebrow" }, "Step 2 · Payslips (on-chain receipts)"), h("p", { class: "muted" }, "Loading receipts from the contract…"));
  let receipts;
  try {
    receipts = await loadReceipts();
  } catch (e) {
    box.append(h("p", { class: "muted" }, `Could not load receipts: ${e.message}`));
    return null;
  }
  const mine = receipts.filter((r) => r.recipient === w.publicKey);
  const log = activityLog();
  const registered = loadSecret(w.publicKey) !== null && (await read("recipient_key", { recipient: w.publicKey }).catch(() => null));
  const run = h("button", { disabled: !registered }, "Run demo payroll (≈3 min)");
  run.onclick = () => busy(run, log, async () => {
    await runPayroll(w.publicKey, log);
    await renderSlips(box, w);
  });
  box.replaceChildren(
    h("div", { class: "eyebrow" }, "Step 2 · Payslips (on-chain receipts)"),
    mine.length
      ? h("table", { class: "slip" },
          h("tr", {}, h("th", {}, "Period"), h("th", {}, "Payer #"), h("th", {}, "Receipt #"), h("th", { style: "text-align:right" }, "Amount")),
          mine.map((r) => h("tr", {}, h("td", {}, String(r.period)), h("td", {}, String(r.employerId)), h("td", {}, String(r.paymentId)),
            h("td", { class: "num" }, fmtAmount(r.amount, config().token.symbol)))))
      : h("p", { class: "muted" }, "No payslips yet."),
    h("hr"),
    h("p", { class: "muted small" },
      `Demo: three bot employers pay you in three consecutive “months” (${config().periodSecs} s each), while 5 other demo freelancers get paid too — so the privacy analysis has a crowd to hide in. `,
      `The network now holds ${receipts.length} receipts from ${new Set(receipts.map((r) => r.recipient)).size} wallets.`),
    registered ? run : h("p", { class: "small muted" }, "Register your key first (step 1)."),
    log.el,
  );
  return receipts;
}

// What each verifier learned from you, and what they could learn together.
export async function renderHistory(box, w, receipts, { readRequest = (id) => read("get_request", { request_id: BigInt(id) }) } = {}) {
  const head = h("div", { class: "eyebrow" }, "Privacy history (this browser only)");
  try { await reconcileHistory(w.publicKey, readRequest); } catch { /* keep pending records as they are */ }
  const { records, dropped, storageError } = loadHistory(w.publicKey);
  // Export / Clear exist in every state, including a fully unreadable history:
  // the app never rewrites a damaged history itself, so recovery must be explicit.
  const exp = h("button", { class: "ghost small" }, "Export");
  exp.onclick = () => download(historyBlob(w.publicKey), `zk-nomina-history-${short(w.publicKey, 4)}.json`);
  const clr = h("button", { class: "ghost small" }, "Clear");
  clr.onclick = () => { if (confirm("Delete your privacy history from this browser? Future warnings will not know about these proofs.")) { clearHistory(w.publicKey); renderHistory(box, w, receipts, { readRequest }); } };
  const actions = h("div", { class: "row" }, exp, clr);
  const damaged = storageError
    ? h("div", { class: "notice" }, `Your privacy history could not be read from this browser (${storageError.message ?? storageError}).`)
    : dropped
      ? h("div", { class: "notice" }, `${dropped} saved history entr${dropped === 1 ? "y is" : "ies are"} unreadable. The app will not overwrite them; new proofs ask you to continue without the history check. Export a copy if you need it, then Clear to start over.`)
      : null;
  if (!records.length) {
    box.replaceChildren(...[head, damaged,
      damaged ? null : h("p", { class: "muted" }, "No proofs yet. After each proof this page keeps what the verifier learned (threshold, window, snapshot) — never your secret or amounts — so the next request can be checked against it."),
      damaged ? actions : null].filter(Boolean));
    return;
  }
  let rows;
  let bad = [];
  try {
    bad = await verifySnapshots(records, receipts);
    rows = historyTimeline(receipts, records);
  } catch (e) {
    box.replaceChildren(...[head, damaged, h("div", { class: "notice" }, `Could not analyse your history: ${e.message}`), actions].filter(Boolean));
    return;
  }
  const sym = config().token.symbol;
  box.replaceChildren(...[head, damaged,
    bad.length ? h("div", { class: "notice" }, `The saved snapshot of request ${bad.map((x) => "#" + x).join(", ")} does not match the chain. New proofs will ask you to continue without the history check until you clear it.`) : null,
    h("div", { class: "scroll" }, h("table", { class: "slip" },
      h("tr", {}, h("th", {}, "Request"), h("th", {}, "Verifier"), h("th", { style: "text-align:right" }, "Proved ≥"), h("th", {}, "Periods"),
        h("th", { style: "text-align:right" }, "Alone"), h("th", { style: "text-align:right" }, "Same verifier"), h("th", { style: "text-align:right" }, "All verifiers")),
      rows.map((r) => h("tr", {},
        h("td", {}, h("a", { href: `#/prove/${r.record.requestId}` }, `#${r.record.requestId}`),
          isPending(r.record) ? [" ", pill("wait", "pending")] : null, bad.includes(r.record.requestId) ? [" ", pill("bad", "snapshot mismatch")] : null),
        h("td", { class: "mono small" }, short(r.record.verifier, 4)),
        h("td", { class: "num" }, fmtAmount(r.record.threshold, sym)),
        h("td", {}, `${r.record.periodStart}–${r.record.periodEnd}`),
        h("td", { class: "num" }, String(r.alone)),
        h("td", { class: "num" }, String(r.sameVerifier)),
        h("td", { class: "num" }, h("b", {}, String(r.allVerifiers))))))),
    h("p", { class: "small muted", style: "margin-top:10px" },
      "Wallets that could have produced every proof up to that row: as one proof alone, as seen by that verifier, and if all your verifiers share notes. ",
      "Each proof is evaluated on the receipt log as it was when you proved it. “Pending” = submitted or about to be, not yet confirmed; it counts as disclosed.",
    ),
    actions].filter(Boolean));
}

function requestCard() {
  const input = h("input", { placeholder: "Request # or link", style: "flex:1" });
  const go = h("button", {}, "Open request");
  go.onclick = () => {
    const m = String(input.value).match(/(\d+)\s*$/);
    if (m) location.hash = `#/prove/${m[1]}`;
  };
  return h("div", { class: "card" },
    h("div", { class: "eyebrow" }, "Step 3 · Answer a verifier"),
    h("p", { class: "muted" }, "A landlord or lender sends you a request link. Open it to see exactly what they ask, check your privacy risk, and prove it."),
    h("div", { class: "row" }, input, go));
}
