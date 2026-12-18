// Answer a verifier's request: see the statement, the receipts that would be
// used, the PRIVACY RISK, then prove in the browser and submit through a
// one-time relayer account (the freelancer's wallet never touches this tx).
import { h, link, activityLog, busy, pill, redact } from "../ui.js";
import { config, txUrl } from "../lib/config.js";
import { wallet } from "../lib/wallet.js";
import { call, ephemeralKey, fund, keypairSigner, read } from "../lib/stellar.js";
import { buildTree, loadReceipts, loadSecret, pickReceipts, prove } from "../lib/zk.js";
import { analyze, sweep } from "../../../scripts/lib/analyzer.mjs";
import { fmtAmount, short } from "../lib/format.js";
import { loadHistory, reconcileHistory, saveRecord } from "../lib/history.js";
import { askThreshold, assessBeforeProof, makeRecord, markVerified } from "../../../scripts/lib/privacy/history.mjs";
import { connectCard } from "./freelancer.js";

export function proveView(requestId, rerender) {
  const root = h("div", {}, h("p", { class: "muted" }, `Loading request #${requestId}…`));
  render(root, requestId, rerender).catch((e) => root.replaceChildren(h("div", { class: "card" }, h("h2", {}, `Request #${requestId}`), h("p", { class: "muted" }, e.message))));
  return root;
}

export function statementCard(id, req) {
  const sym = config().token.symbol;
  const status = req.status?.tag ?? String(req.status);
  return h("div", { class: "card" },
    h("div", { class: "row" }, h("div", { class: "eyebrow" }, `Request #${id} · verifier #${req.verifier_id}`), h("div", { class: "spacer" }),
      status === "Verified" ? pill("ok", "✓ Verified") : pill("wait", "Pending")),
    h("p", { class: "statement" },
      `Prove you earned at least `, h("b", {}, fmtAmount(req.threshold, sym)),
      ` over 3 consecutive months within periods ${req.period_start}–${req.period_end}, from approved payers.`),
    h("p", { class: "small muted" }, `Expires ${new Date(Number(req.expires_at) * 1000).toLocaleString()} · single use · bound to a fresh challenge`));
}

async function render(root, requestId, rerender) {
  const req = await read("get_request", { request_id: BigInt(requestId) });
  const header = statementCard(requestId, req);
  const w = wallet();
  if (req.status?.tag === "Verified") {
    root.replaceChildren(header, h("div", { class: "card" }, h("div", { class: "verified-big" }, "✓ Already verified"),
      h("p", { class: "muted" }, "This request has been answered. Requests are single-use.")));
    return;
  }
  if (!w) {
    root.replaceChildren(header, connectCard(rerender, "Connect the wallet you get paid to, so this page can find your receipts. It will not sign anything here."));
    return;
  }
  const secret = loadSecret(w.publicKey);
  if (secret === null) {
    root.replaceChildren(header, h("div", { class: "card" }, h("p", {}, "No private key for this wallet in this browser."),
      h("a", { class: "btn", href: "#/freelancer" }, "Create or import your key →")));
    return;
  }

  root.replaceChildren(header, h("p", { class: "muted" }, "Reading the on-chain receipt log and rebuilding the Merkle tree…"));
  const receipts = await loadReceipts();
  const tree = await buildTree(receipts);
  const onchainRoot = BigInt(await read("root"));
  if (tree.root() !== onchainRoot) throw new Error("rebuilt tree does not match the contract root");

  const window = { periodStart: Number(req.period_start), periodEnd: Number(req.period_end) };
  const mine = receipts.filter((r) => r.recipient === w.publicKey);
  const picked = pickReceipts(mine, window);
  const sym = config().token.symbol;

  // ---- receipts that would be used
  const pickedIds = new Set(picked?.receipts.map((r) => String(r.paymentId)) ?? []);
  const slips = h("div", { class: "card" },
    h("div", { class: "eyebrow" }, "Your receipts in this window"),
    mine.length
      ? h("table", { class: "slip" },
          h("tr", {}, h("th", {}, "Period"), h("th", {}, "Payer #"), h("th", { style: "text-align:right" }, "Amount"), h("th", {}, "Verifier sees")),
          mine.filter((r) => Number(r.period) >= window.periodStart && Number(r.period) <= window.periodEnd)
            .map((r) => h("tr", { class: pickedIds.has(String(r.paymentId)) ? "picked" : "" },
              h("td", {}, String(r.period)), h("td", {}, String(r.employerId)), h("td", { class: "num" }, fmtAmount(r.amount, sym)),
              h("td", {}, pickedIds.has(String(r.paymentId)) ? redact() : h("span", { class: "small muted" }, "not used")))))
      : h("p", { class: "muted" }, "No receipts for this wallet."),
    picked
      ? h("p", { class: "small", style: "margin-top:10px" }, `Using the highlighted receipts (largest per month, best 3-month run): total `,
          h("b", {}, fmtAmount(picked.total, sym)), ". The verifier learns only that it is ≥ ", fmtAmount(req.threshold, sym), ".")
      : h("p", { class: "small", style: "margin-top:10px" }, "No 3 consecutive months with receipts in this window."));

  // ---- privacy risk
  const a = analyze(receipts, w.publicKey, { threshold: req.threshold, ...window });
  const risk = riskCard(a, receipts, req, sym);

  // ---- linked with your earlier proofs (Privacy History, this browser)
  // One decision for the prove button. Every closed gate has an explicit
  // acknowledgement below; an analysis error never silently opens it.
  try { await reconcileHistory(w.publicKey, (id) => read("get_request", { request_id: BigInt(id) })); } catch { /* pending stays pending */ }
  const { records, dropped, storageError } = loadHistory(w.publicKey);
  const { check, gate } = await assessBeforeProof({ receipts, me: w.publicKey, records, request: req, dropped, storageError });
  const history = privacyCheckCard({ gate, check, records, dropped, req, sym, canProve: a.canProve, onProceed: () => { gate.open = true; proveBtn.disabled = !a.canProve; gateNote.remove(); } });

  // ---- prove
  const log = activityLog();
  const proveBtn = h("button", { disabled: !a.canProve || !gate.open }, "Generate proof & submit");
  proveBtn.onclick = () => busy(proveBtn, log, async () => {
    const expiresAt = Number(req.expires_at);
    if (Date.now() / 1000 > expiresAt - 30) throw new Error("this request has expired (or is about to) — ask the verifier for a new one");

    let tr = tree;
    let rs = receipts;
    let args;
    for (let attempt = 1; ; attempt++) {
      log.add(attempt === 1 ? "Generating the Groth16 proof in your browser (secret stays here)…" : "Re-generating the proof against the fresh tree…");
      const out = await prove({ secret, receipts: rs, tree: tr, picked: picked.receipts, request: req, requestId });
      log.add(`Proof generated and checked locally in ${(out.ms / 1000).toFixed(1)} s`, "done");
      args = out.args;
      // The contract accepts only its last 30 roots. Other payments may have
      // landed while you read the analysis — check right before submitting.
      if (await read("is_known_root", { root: args.root })) break;
      if (attempt >= 2) throw new Error("the receipt tree keeps changing too fast — please try again in a moment");
      log.add("The receipt tree moved on since this page loaded — rebuilding it from the contract…");
      rs = await loadReceipts();
      tr = await buildTree(rs);
    }

    // Record the disclosure as PENDING before it can happen, so a failure after
    // submission never loses it; marked verified right after the tx succeeds.
    const pending = makeRecord({
      contractId: config().contractId, wallet: w.publicKey, requestId, request: req, root: args.root, leafCount: rs.length, status: "pending",
    });
    if (!saveRecord(w.publicKey, pending)) log.add("Your privacy history is unreadable or unavailable, so this proof will not be added to it (clear it on the Freelancer page to start over).", "err");

    const relayer = ephemeralKey();
    log.add(`Creating a one-time relayer account ${relayer.publicKey().slice(0, 6)}… so your wallet never appears in this transaction`);
    await fund(relayer.publicKey());
    log.add("Submitting the proof to the contract…");
    const r = await call(keypairSigner(relayer), "submit_proof", args);
    const saved = saveRecord(w.publicKey, markVerified(pending, r.hash));
    log.add(saved ? "Saved to your privacy history (this browser only)." : "Not saved to your privacy history (it is unreadable or unavailable).", saved ? "done" : "err");
    const after = await read("get_request", { request_id: BigInt(requestId) });
    if (after.status?.tag !== "Verified") throw new Error(`submitted, but the request status is ${after.status?.tag ?? after.status}`);
    const li = log.add("Verified on-chain. ", "done");
    li.lastChild.append(link(txUrl(r.hash), "View transaction"));
    header.replaceWith(statementCard(requestId, after));
    proveBtn.replaceWith(h("div", { class: "verified-big" }, "✓ Income verified"));
  });
  const gateNote = h("p", { class: "small", style: "color:var(--bad)" },
    gate.status === "unavailable" ? "The privacy check above could not run: choose “Prove without the history check” to enable this button." : "Read the privacy warning above first: choose “Prove anyway” to enable this button.");
  const proveCard = h("div", { class: "card" },
    h("div", { class: "eyebrow" }, "Prove"),
    !gate.open && a.canProve ? gateNote : null,
    a.canProve
      ? h("p", { class: "muted" }, "Your browser builds the proof (~2 s), a throwaway account submits it, and the contract verifies it with Stellar's BN254 host functions.")
      : h("p", { class: "muted" }, "Your receipts don't satisfy this request, so no valid proof exists. (That's the point.)"),
    proveBtn, log.el);

  root.replaceChildren(header, slips, risk, history, proveCard);
}

export function privacyCheckCard({ gate, check, records, dropped, req, sym, canProve, onProceed }) {
  const card = h("div", { class: "card" }, h("div", { class: "eyebrow" }, "Privacy check · with your earlier proofs"));
  const note = h("p", { class: "small muted", style: "margin:10px 0 0" },
    "Your privacy history lives only in this browser. Proofs made from another device are not included.",
    dropped ? ` ${dropped} unreadable entr${dropped === 1 ? "y was" : "ies were"} ignored.` : "");
  const proceed = (label) => h("button", { class: "ghost", onclick: (e) => { onProceed(); e.target.closest(".row").replaceWith(h("p", { class: "small" }, "You chose to continue.")); } }, label);
  const cancel = () => h("a", { class: "btn ghost", href: "#/freelancer" }, "Cancel");

  if (gate.status === "unavailable") {
    card.append(h("div", { class: "risk high" }, h("b", {}, "Your history could not be checked. "), h("span", { class: "small" }, gate.reason)),
      h("p", { class: "small", style: "margin-top:10px" }, "Without it, this page cannot tell how much this proof adds to what you already disclosed."),
      canProve ? h("div", { class: "row", style: "margin-top:12px" }, proceed("Prove without the history check"), cancel()) : null, note);
    return card;
  }

  const v = check.verifier;
  const all = check.all;
  if (records.length) {
    const nVerifiers = new Set([...records.map((r) => r.verifier), String(req.verifier)]).size;
    const line = (label, x) => h("tr", {}, h("td", {}, label), h("td", { class: "num" }, String(x.linked)),
      h("td", { class: "num" }, h("b", {}, x.state === "ok" ? `${x.combinedBefore} → ${x.combinedAfter}` : "—")));
    card.append(h("div", { class: "scroll" }, h("table", { class: "slip" },
      h("tr", {}, h("th", {}, "If…"), h("th", { style: "text-align:right" }, "Earlier proofs linked"), h("th", { style: "text-align:right" }, "Wallets left")),
      line(`this verifier (${short(String(req.verifier), 4)}) links its own requests`, v),
      nVerifiers > 1 ? line(`all ${nVerifiers} verifiers involved share notes`, all) : null)));
  } else {
    card.append(h("p", { class: "muted" }, "No earlier proofs from this browser, so this check covers this request alone."));
  }

  if (gate.status === "warn") {
    // the ONE recommendation: computed on the linked set (= standalone when there is no history)
    const ask = askThreshold(v.recommended);
    const msg = ask === null ? null : `Could you send me a new zk-Nómina request for ≥ ${fmtAmount(ask, sym)} over periods ${req.period_start}–${req.period_end}?`;
    const askBox = h("div", {});
    const headline = v.linked
      ? `Together with the ${v.linked} proof${v.linked === 1 ? "" : "s"} you already gave this verifier, only ${v.combinedAfter} wallet${v.combinedAfter === 1 ? "" : "s"} would match all of them (fewer than ${v.k}).`
      : `Only ${v.combinedAfter} wallet${v.combinedAfter === 1 ? "" : "s"} on-chain could produce this proof (fewer than ${v.k}).`;
    card.append(...[
      h("div", { class: `risk ${v.risk.level}`, style: "margin-top:14px" },
        h("div", { class: "row" }, h("div", { class: "k" }, String(v.combinedAfter)),
          h("div", {}, h("b", {}, "This verifier can narrow you down"), h("div", { class: "small" }, headline)))),
      ask === null ? h("p", { class: "small", style: "margin-top:10px" }, `No lower threshold keeps ${v.k} wallets: ${v.linked ? "your earlier answers already narrowed you down" : "too few wallets have income in this window"}.`) : null,
      h("div", { class: "row", style: "margin-top:12px" },
        ask !== null ? h("button", { onclick: () => {
          const copy = h("button", { class: "ghost small" }, "Copy message");
          copy.onclick = () => navigator.clipboard?.writeText(msg).then(() => (copy.textContent = "Copied"), () => (copy.textContent = "Copy failed"));
          askBox.replaceChildren(h("div", { class: "notice", style: "margin-top:12px" },
            h("p", {}, h("b", {}, "Send this to the verifier: "), msg),
            h("p", { class: "small" }, `Keeps at least ${v.k} wallets${v.linked ? " even with your earlier proofs" : ""}. The app does not change or send requests. Asking reveals the number you name, so it is rounded down from the private recommendation.`),
            copy));
        } }, `Request ≥ ${fmtAmount(ask, sym)} instead`) : null,
        proceed("Prove anyway"), cancel()),
      askBox].filter(Boolean));
  } else if (gate.status === "soft") {
    card.append(h("div", { class: "notice", style: "margin-top:12px" },
      `If this verifier shares notes with the others you answered, only ${all.combinedAfter} wallet${all.combinedAfter === 1 ? "" : "s"} would match everything you proved.`));
  }
  card.append(note);
  return card;
}

export function riskCard(a, receipts, req, sym) {
  const t = BigInt(req.threshold);
  const candidates = [t, (t * 3n) / 4n, t / 2n, t / 4n].filter((x, i, arr) => x > 0n && arr.indexOf(x) === i);
  const rows = sweep(receipts, { threshold: t, periodStart: req.period_start, periodEnd: req.period_end }, candidates);
  return h("div", { class: `card` },
    h("div", { class: "eyebrow" }, "Privacy Risk Analyzer · this request alone"),
    h("div", { class: `risk ${a.risk.level}` },
      h("div", { class: "row" },
        h("div", { class: "k" }, String(a.anonymitySet)),
        h("div", {}, h("b", {}, a.risk.label), h("div", { class: "small" },
          `wallet${a.anonymitySet === 1 ? "" : "s"} on-chain could produce a proof for exactly this request. ${a.risk.hint}`)))),
    h("p", { class: "small muted", style: "margin-top:12px" },
      "Zero knowledge hides which wallet proved it — but anyone can read the public receipt log and count the wallets that satisfy the same statement (3 consecutive months, best receipt per month, in this window). That count is your anonymity set."),
    h("table", { class: "slip" },
      h("tr", {}, h("th", {}, "If the request asked for ≥"), h("th", { style: "text-align:right" }, "Wallets (this request alone)")),
      rows.map((r) => h("tr", {}, h("td", {}, fmtAmount(r.threshold, sym)), h("td", { class: "num" }, String(r.wallets))))),
    h("p", { class: "small muted", style: "margin-top:10px" }, "These numbers ignore your earlier proofs. The recommendation is in the privacy check below, which accounts for them."),
    h("p", { class: "small muted" }, `${a.eligible} of ${a.recipients} wallets have 3 consecutive months of receipts in this window.`));
}
