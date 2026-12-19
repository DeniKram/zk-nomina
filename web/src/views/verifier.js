// Verifier (landlord / lender): open a single-use request, share the link,
// watch it turn Verified. The verifier never sees amounts, payers or wallet.
import { h, link, activityLog, busy, pill } from "../ui.js";
import { config } from "../lib/config.js";
import { wallet, connect } from "../lib/wallet.js";
import { call, currentPeriod, demoKey, fund, keypairSigner, read } from "../lib/stellar.js";
import { fmtAmount, toBase, short } from "../lib/format.js";
import { statementCard } from "./prove.js";

const listKey = () => `nomina.requests.${config().contractId}`;
const myRequests = () => JSON.parse(localStorage.getItem(listKey()) || "[]");
const remember = (id) => localStorage.setItem(listKey(), JSON.stringify([id, ...myRequests().filter((x) => x !== id)].slice(0, 20)));

let pollTimer = null;

/** Called by the router on every route change. */
export function stopVerifierPolling() { clearInterval(pollTimer); pollTimer = null; }

export function verifierView(rerender) {
  clearInterval(pollTimer);
  const log = activityLog();
  const w = wallet();
  const demo = demoKey("verifier");
  const useDemo = h("input", { type: "checkbox", checked: !w });
  const threshold = h("input", { type: "number", min: "1", value: "3000" });
  const back = h("input", { type: "number", min: "3", max: "50", value: "10" });
  const ahead = h("input", { type: "number", min: "0", max: "50", value: "10" });
  const create = h("button", {}, "Create request");
  const list = h("div", {});

  create.onclick = () => busy(create, log, async () => {
    let signer;
    if (useDemo.checked) {
      log.add("Using an in-browser demo verifier account (friendbot)…");
      await fund(demo.publicKey());
      signer = keypairSigner(demo);
    } else {
      signer = wallet() ?? (await connect());
    }
    const cur = await currentPeriod();
    const start = Math.max(0, cur - Number(back.value) + 1);
    const end = cur + Number(ahead.value);
    const challenge = BigInt("0x" + [...crypto.getRandomValues(new Uint8Array(31))].map((b) => b.toString(16).padStart(2, "0")).join(""));
    log.add(`Opening request: ≥ ${threshold.value} ${config().token.symbol} over 3 consecutive months in periods ${start}–${end}…`);
    const r = await call(signer, "create_request", {
      verifier: signer.publicKey,
      threshold: toBase(threshold.value),
      period_start: start,
      period_end: end,
      challenge,
      ttl_secs: 86_400n,
    });
    remember(String(r.value));
    log.add(`Request #${r.value} created.`, "done");
    renderList(list);
  });

  renderList(list);
  // poll only while this page is shown: stop as soon as the list is detached
  pollTimer = setInterval(() => {
    if (!list.isConnected) { clearInterval(pollTimer); pollTimer = null; return; }
    renderList(list);
  }, 6000);

  return h("div", {},
    h("h2", {}, "Ask for proof of income"),
    h("p", { class: "muted" }, "You learn one thing: whether the condition holds. Not the salary, not the employers, not the wallet."),
    h("div", { class: "card" },
      h("div", { class: "eyebrow" }, "New request"),
      h("div", { class: "form" },
        h("label", { class: "field" }, `Minimum total (${config().token.symbol})`, threshold),
        h("label", { class: "field" }, "Window: past months", back),
        h("label", { class: "field" }, "…and upcoming months", ahead),
      ),
      h("p", { class: "small muted", style: "margin-top:10px" },
        `The freelancer must show 3 consecutive months inside the window. In this demo a month is ${config().periodSecs} seconds. Requests are single-use and expire in 24 h.`),
      h("label", { class: "row small", style: "margin:10px 0" }, useDemo,
        w ? `Sign with a demo verifier account instead of ${short(w.publicKey)}` : "Sign with an in-browser demo verifier account (no wallet needed)"),
      create, log.el),
    h("h3", { style: "margin-top:28px" }, "Your requests"),
    list,
  );
}

async function renderList(box) {
  const ids = myRequests();
  if (!ids.length) {
    box.replaceChildren(h("p", { class: "muted" }, "None yet."));
    return;
  }
  const cards = await Promise.all(ids.map(async (id) => {
    try {
      const req = await read("get_request", { request_id: BigInt(id) });
      const url = new URL(`#/prove/${id}`, location.href.split("#")[0]).href;
      const copy = h("button", { class: "ghost small", onclick: () => copied(copy, navigator.clipboard?.writeText(url)) }, "Copy link");
      const card = statementCard(id, req);
      card.append(h("div", { class: "row" }, h("span", { class: "small muted mono" }, url), copy,
        req.status?.tag === "Verified"
          ? h("span", { class: "small" }, "Any contract can read this status — ", h("a", { href: "#/contracts" }, "see how"))
          : h("span", { class: "small muted" }, "Send this link to the freelancer. This page refreshes on its own.")));
      return card;
    } catch (e) {
      return h("div", { class: "card" }, `Request #${id}: ${e.message}`);
    }
  }));
  box.replaceChildren(...cards);
}

/** Brief "Copied" confirmation on a copy button, then back to its label. */
function copied(btn, promise) {
  const label = btn.textContent;
  Promise.resolve(promise).then(() => "Copied", () => "Copy failed").then((t) => {
    btn.textContent = t;
    btn.classList.add("done");
    setTimeout(() => { btn.textContent = label; btn.classList.remove("done"); }, 1600);
  });
}
