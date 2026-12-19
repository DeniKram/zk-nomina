// Overview. The hero plays the intersection attack once on the synthetic
// crowd (same data and code as the instant demo), then the protected path.
import { h, link, redact } from "../ui.js";
import { config, contractUrl } from "../lib/config.js";
import { MARIA, ORDER, story } from "../lib/crowd.js";

export function homeView() {
  const c = config();
  return h("div", { class: "home" },
    h("section", { class: "hero" },
      h("div", { class: "hero-copy" },
        h("h1", {}, "Prove your income.", h("br"), "Know what you reveal."),
        h("p", { class: "lead" },
          "Paid in stablecoins on Stellar? Show a landlord or a lender that you earned enough over three months, without revealing amounts, payers or your wallet. And see, before you answer, how much each proof narrows you down."),
        h("div", { class: "row" },
          h("a", { class: "btn", href: "#/demo" }, "Try the 30-second demo"),
          h("a", { class: "btn ghost", href: "#/freelancer" }, "Make a real proof"),
          h("a", { class: "textlink", href: "#/verifier" }, "I'm a verifier")),
      ),
      crowdPanel(),
    ),

    h("section", { class: "band" },
      h("div", { class: "grid two" },
        h("div", { class: "card" },
          h("h3", {}, "What the freelancer has"),
          payslip(true)),
        h("div", { class: "card" },
          h("h3", {}, "What the verifier learns"),
          payslip(false),
          h("p", { class: "statement" },
            "“Earned at least 3,000 over 3 consecutive months, from approved payers.” ",
            stampOnView(h("span", { class: "stamp" }, "Verified on-chain")))),
      ),
    ),

    h("section", { class: "band" },
      h("h2", {}, "How it works"),
      h("ol", { class: "steps" },
        step("Get paid through the contract",
          "The payer's transfer and a sealed receipt are one Stellar transaction. No oracle and no server: the receipt exists because the money moved."),
        step("Receive one question",
          "A landlord or lender asks: at least X over three months in a row? The request is single-use, carries a fresh challenge and expires."),
        step("Check, then prove",
          "Your browser counts how many wallets would still match, including what you already told this verifier. Then it builds the proof in about 1.5 seconds. Your secret stays on this device."),
        step("Stellar verifies",
          "A Soroban contract checks the Groth16 proof with Stellar's built-in BN254 functions and marks the request verified. A one-time address submits it, so your wallet is not in the transaction."),
      ),
    ),

    h("section", { class: "band" },
      h("h2", {}, "Who it is for"),
      h("div", { class: "grid three audience" },
        h("div", {}, h("h3", {}, "Freelancers paid in USDC"),
          h("p", { class: "muted" }, "Rent a flat or ask for credit with three months of income, not a screenshot of your whole wallet.")),
        h("div", {}, h("h3", {}, "Payroll platforms"),
          h("p", { class: "muted" }, "Pay through one contract call and your users get receipts they can prove from later.")),
        h("div", {}, h("h3", {}, "Privacy builders"),
          h("p", { class: "muted" }, "Use the analyzer to see when separate disclosures add up to one identity, before your users find out the hard way."))),
    ),

    h("p", { class: "small muted fineprint" },
      "One proof has 11,021 constraints and is checked on-chain for 37.9 million of the 400 million CPU instructions a transaction may use. There are no servers: a static site, Stellar RPC and your browser. Demo contract ",
      link(contractUrl(c.contractId), `${c.contractId.slice(0, 6)}…${c.contractId.slice(-4)}`),
      ` on testnet, where a “month” lasts ${c.periodSecs} seconds and the currency is test XLM.`),
  );
}

// ---------------------------------------------------------------- hero crowd
const PROTECTED = ["proceed", "proceed", "lower", "lower"];
const AS_ASKED = ["proceed", "proceed", "proceed", "proceed"];

function frames() {
  const all = new Set(ORDER);
  const asked = story(AS_ASKED);
  const safe = story(PROTECTED);
  const q = (i) => `Q${i + 1}`;
  return [
    { set: all, n: 72, text: "72 wallets were paid through the contract this year. One of them is Maria's." },
    ...asked.map((r, i) => ({
      set: r.set, n: r.set.size, reveal: r.set.size === 1,
      text: i === 0 ? `Maria proves at least 5,100 to her landlord for ${q(i)}. ${r.set.size} wallets could have sent that proof.`
        : i < 3 ? `The landlord links ${q(i)} to her earlier answers: ${r.set.size} wallets remain.`
          : `${q(i)} goes to a lender who shares notes with the landlord: one wallet is left, Maria's. No proof showed a single amount.`,
    })),
    { set: safe[3].set, n: safe[3].set.size, reveal: true, safe: true,
      text: `What if Maria had checked first? With the lower thresholds the analyzer suggests for Q3 and Q4, ${safe[3].set.size} wallets would still match, even with the landlord and the lender sharing notes.` },
  ];
}

function crowdPanel() {
  const fs = frames();
  const dots = ORDER.map((w) => h("i", { class: "on", "data-me": w === MARIA ? "1" : null }));
  const count = h("span", { class: "count" }, "72");
  const caption = h("p", { class: "caption", "aria-live": "polite" }, fs[0].text);
  const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  let reduce = !!mq?.matches;
  let i = 0;
  let timer = null;

  const show = (k) => {
    const f = fs[k];
    dots.forEach((d, j) => {
      const inSet = f.set.has(ORDER[j]);
      d.className = inSet ? "on" : "off";
      if (d.dataset.me && f.reveal) d.classList.add("me");
    });
    if (count.textContent !== String(f.n)) {
      count.textContent = String(f.n);
      count.classList.remove("pop"); void count.offsetWidth; count.classList.add("pop");
    }
    caption.textContent = f.text;
    panel.classList.toggle("safe", !!f.safe);
  };
  const play = () => {
    // the delayed autoplay must respect a reduced-motion switch made before it fires
    if (reduce || !panel.isConnected) return;
    clearInterval(timer);
    i = 0; show(0);
    timer = setInterval(() => {
      i += 1;
      if (i >= fs.length || !panel.isConnected) { clearInterval(timer); return; }
      show(i);
    }, 1900);
  };
  const next = () => { i = (i + 1) % fs.length; show(i); };

  const btn = h("button", { class: "ghost small", onclick: () => (reduce ? next() : play()) }, reduce ? "Next step" : "Replay");
  // the setting can change while the animation runs: stop and switch to manual steps
  mq?.addEventListener?.("change", (e) => {
    reduce = e.matches;
    if (reduce) clearInterval(timer);
    btn.textContent = reduce ? "Next step" : "Replay";
  });
  const panel = h("figure", { class: "crowd" },
    h("div", { class: "crowd-head" },
      count, h("span", { class: "muted small" }, "wallets could be Maria's")),
    h("div", { class: "dots", role: "img", "aria-label": "72 wallets; the ones that still match Maria's answers are dark" }, dots),
    caption,
    h("figcaption", { class: "row small muted" }, "Synthetic payroll, computed live by the analyzer.", h("span", { class: "spacer" }), btn));

  // play once, when the crowd is actually on screen (below the fold on phones)
  if (!reduce) {
    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) { io.disconnect(); setTimeout(play, 400); }
      }, { threshold: 0.5 });
      io.observe(panel);
    } else setTimeout(play, 700);
  }
  return panel;
}

// ---------------------------------------------------------------- pieces
function step(title, text) {
  return h("li", {}, h("h3", {}, title), h("p", { class: "muted" }, text));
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

/** The stamp "lands" once, the first time it is on screen. */
function stampOnView(el) {
  if (!("IntersectionObserver" in window)) return el;
  el.classList.add("wait");
  const io = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    io.disconnect();
    el.classList.replace("wait", "land");
  }, { threshold: 1 });
  io.observe(el);
  return el;
}
