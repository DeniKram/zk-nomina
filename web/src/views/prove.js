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
import { loadHistory, saveRecord } from "../lib/history.js";
import { askThreshold, makeRecord, preProofCheck } from "../../../scripts/lib/privacy/history.mjs";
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
  const { records, dropped } = loadHistory(w.publicKey);
  let check = null;
  let checkError = null;
  try { check = preProofCheck(receipts, w.publicKey, records, req); } catch (e) { checkError = e; }
  const gate = { open: !(check && check.warn) };
  const history = historyCard({ check, checkError, records, dropped, req, sym, onProceed: () => { gate.open = true; proveBtn.disabled = !a.canProve; } });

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

    const relayer = ephemeralKey();
    log.add(`Creating a one-time relayer account ${relayer.publicKey().slice(0, 6)}… so your wallet never appears in this transaction`);
    await fund(relayer.publicKey());
    log.add("Submitting the proof to the contract…");
    const r = await call(keypairSigner(relayer), "submit_proof", args);
    const after = await read("get_request", { request_id: BigInt(requestId) });
    if (after.status?.tag !== "Verified") throw new Error(`submitted, but the request status is ${after.status?.tag ?? after.status}`);
    // remember what this verifier learned, and the snapshot it was proven on
    const saved = saveRecord(w.publicKey, makeRecord({
      contractId: config().contractId, wallet: w.publicKey, requestId, request: req, root: args.root, leafCount: rs.length, txHash: r.hash,
    }));
    log.add(saved ? "Saved to your privacy history (this browser only)." : "Could not save to your privacy history (browser storage unavailable).", saved ? "done" : "err");
    const li = log.add("Verified on-chain. ", "done");
    li.lastChild.append(link(txUrl(r.hash), "View transaction"));
    header.replaceWith(statementCard(requestId, after));
    proveBtn.replaceWith(h("div", { class: "verified-big" }, "✓ Income verified"));
  });
  const proveCard = h("div", { class: "card" },
    h("div", { class: "eyebrow" }, "Prove"),
    !gate.open ? h("p", { class: "small", style: "color:var(--bad)" }, "Read the history warning above first: choose “Prove anyway” to enable this button.") : null,
    a.canProve
      ? h("p", { class: "muted" }, "Your browser builds the proof (~2 s), a throwaway account submits it, and the contract verifies it with Stellar's BN254 host functions.")
      : h("p", { class: "muted" }, "Your receipts don't satisfy this request, so no valid proof exists. (That's the point.)"),
    proveBtn, log.el);

  root.replaceChildren(header, slips, risk, history, proveCard);
}

export function historyCard({ check, checkError, records, dropped, req, sym, onProceed }) {
  const card = h("div", { class: "card" }, h("div", { class: "eyebrow" }, "Linked with your earlier proofs"));
  const note = h("p", { class: "small muted", style: "margin:10px 0 0" },
    "Your privacy history lives only in this browser. Proofs made from another device are not included.",
    dropped ? ` ${dropped} unreadable entr${dropped === 1 ? "y was" : "ies were"} ignored.` : "");
  if (checkError) {
    card.append(h("div", { class: "notice" }, `Could not check this request against your history: ${checkError.message}`), note);
    return card;
  }
  if (!records.length) {
    card.append(h("p", { class: "muted" }, "No earlier proofs from this browser — the analysis above is the whole picture."), note);
    return card;
  }
  const v = check.verifier;
  const all = check.all;
  if (v.state === "inconsistent-history" || all.state === "inconsistent-history") {
    card.append(h("div", { class: "notice" }, "Your saved history does not match the chain (another wallet, a reset, or edited storage). History-based advice is turned off."), note);
    return card;
  }
  const verifierShort = short(String(req.verifier), 4);
  const nVerifiers = new Set([...records.map((r) => r.verifier), String(req.verifier)]).size;
  const line = (label, a) => h("tr", {}, h("td", {}, label), h("td", { class: "num" }, String(a.linked)),
    h("td", { class: "num" }, h("b", {}, a.state === "ok" ? `${a.combinedBefore} → ${a.combinedAfter}` : "—")));
  card.append(h("div", { class: "scroll" }, h("table", { class: "slip" },
    h("tr", {}, h("th", {}, "If…"), h("th", { style: "text-align:right" }, "Earlier proofs linked"), h("th", { style: "text-align:right" }, "Wallets left")),
    line(`this verifier (${verifierShort}) links its own requests`, v),
    nVerifiers > 1 ? line(`all ${nVerifiers} verifiers involved share notes`, all) : null)));

  if (check.warn) {
    const rec = v.recommended;
    const ask = askThreshold(rec);
    const msg = ask === null ? null
      : `Could you send me a new zk-Nómina request for ≥ ${fmtAmount(ask, sym)} over periods ${req.period_start}–${req.period_end}?`;
    const askBox = h("div", {});
    const actions = h("div", { class: "row", style: "margin-top:12px" },
      ask !== null ? h("button", { onclick: () => {
        const copy = h("button", { class: "ghost small" }, "Copy message");
        copy.onclick = () => navigator.clipboard?.writeText(msg).then(() => (copy.textContent = "Copied"), () => (copy.textContent = "Copy failed"));
        askBox.replaceChildren(h("div", { class: "notice", style: "margin-top:12px" },
          h("p", {}, h("b", {}, "Send this to the verifier: "), msg),
          h("p", { class: "small" }, "The app does not change or send requests. Asking reveals the number you name, so it is rounded down from the private recommendation."),
          copy));
      } }, `Request ≥ ${fmtAmount(ask, sym)} instead`) : null,
      h("button", { class: "ghost", onclick: (e) => { onProceed(); e.target.closest(".row").replaceWith(h("p", { class: "small" }, "You chose to prove the request as asked.")); askBox.replaceChildren(); } }, "Prove anyway"),
      h("a", { class: "btn ghost", href: "#/freelancer" }, "Cancel"));
    card.append(...[
      h("div", { class: `risk ${v.risk.level}`, style: "margin-top:14px" },
        h("div", { class: "row" }, h("div", { class: "k" }, String(v.combinedAfter)),
          h("div", {}, h("b", {}, "This verifier can narrow you down"), h("div", { class: "small" },
            `Together with the ${v.linked} proof${v.linked === 1 ? "" : "s"} you already gave it, only ${v.combinedAfter} wallet${v.combinedAfter === 1 ? "" : "s"} would match all of them (fewer than ${v.k}).`)))),
      ask === null ? h("p", { class: "small", style: "margin-top:10px" }, `No lower threshold keeps ${v.k} wallets any more: your earlier answers already narrowed you down.`) : null,
      actions, askBox].filter(Boolean));
  } else if (check.soft) {
    card.append(h("div", { class: "notice", style: "margin-top:12px" },
      `If this verifier shares notes with the others you answered, only ${all.combinedAfter} wallet${all.combinedAfter === 1 ? "" : "s"} would match everything you proved.`));
  }
  card.append(note);
  return card;
}

function riskCard(a, receipts, req, sym) {
  const t = BigInt(req.threshold);
  const candidates = [t, (t * 3n) / 4n, t / 2n, t / 4n].filter((x, i, arr) => x > 0n && arr.indexOf(x) === i);
  const rows = sweep(receipts, { threshold: t, periodStart: req.period_start, periodEnd: req.period_end }, candidates);
  return h("div", { class: `card` },
    h("div", { class: "eyebrow" }, "Privacy Risk Analyzer"),
    h("div", { class: `risk ${a.risk.level}` },
      h("div", { class: "row" },
        h("div", { class: "k" }, String(a.anonymitySet)),
        h("div", {}, h("b", {}, a.risk.label), h("div", { class: "small" },
          `wallet${a.anonymitySet === 1 ? "" : "s"} on-chain could produce a proof for exactly this request. ${a.risk.hint}`)))),
    h("p", { class: "small muted", style: "margin-top:12px" },
      "Zero knowledge hides which wallet proved it — but anyone can read the public receipt log and count the wallets that satisfy the same statement (3 consecutive months, best receipt per month, in this window). That count is your anonymity set."),
    h("table", { class: "slip" },
      h("tr", {}, h("th", {}, "If the request asked for ≥"), h("th", { style: "text-align:right" }, "Wallets you'd hide among")),
      rows.map((r) => h("tr", {}, h("td", {}, fmtAmount(r.threshold, sym)), h("td", { class: "num" }, String(r.wallets))))),
    a.safeThreshold !== null && a.anonymitySet < a.k
      ? h("p", { class: "small", style: "margin-top:10px" }, `Tip: ask the verifier to lower the bar to ≤ ${fmtAmount(a.safeThreshold, sym)} — then you'd hide among at least ${a.k} wallets.`)
      : null,
    h("p", { class: "small muted" }, `${a.eligible} of ${a.recipients} wallets have 3 consecutive months of receipts in this window.`));
}
