import "./styles.css";
import { h, link } from "./ui.js";
import { loadConfig, contractUrl } from "./lib/config.js";
import { restore, onWallet } from "./lib/wallet.js";
import { homeView } from "./views/home.js";
import { freelancerView } from "./views/freelancer.js";
import { stopVerifierPolling, verifierView } from "./views/verifier.js";
import { proveView } from "./views/prove.js";
import { contractsView } from "./views/contracts.js";
import { simulatorView } from "./views/simulator.js";

const app = document.getElementById("app");
const content = h("main", { class: "wrap" });

// Wallet restoration hits Stellar RPC / Friendbot, so it only runs once a
// wallet-dependent page is opened (never on the instant demo or overview).
let restored = false;
const needsWallet = (hash) => /^#\/(freelancer|verifier|prove)/.test(hash);

function route() {
  const hash = location.hash || "#/";
  if (!restored && needsWallet(hash)) {
    restored = true;
    restore().then((w) => w && route());
  }
  stopVerifierPolling(); // no background RPC once the verifier page is left
  const m = hash.match(/^#\/prove\/(\d+)/);
  const rerender = () => route();
  let view;
  if (m) view = proveView(m[1], rerender);
  else if (hash.startsWith("#/freelancer")) view = freelancerView(rerender);
  else if (hash.startsWith("#/verifier")) view = verifierView(rerender);
  else if (hash.startsWith("#/contracts")) view = contractsView();
  else if (hash.startsWith("#/demo")) view = simulatorView();
  else view = homeView();
  content.replaceChildren(view);
  document.querySelectorAll("nav.tabs a").forEach((a) => {
    const key = a.getAttribute("href");
    a.classList.toggle("active", key === "#/" ? hash === "#/" || hash === "" : hash.startsWith(key) || (key === "#/freelancer" && !!m));
  });
  // on phones the tabs scroll sideways: keep the current one in view
  document.querySelector("nav.tabs a.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  window.scrollTo(0, 0);
}

async function start() {
  let cfg;
  try {
    cfg = await loadConfig();
  } catch (e) {
    app.replaceChildren(h("main", { class: "wrap" }, h("div", { class: "card" }, h("h2", {}, "Not deployed yet"), h("p", {}, e.message))));
    return;
  }
  app.replaceChildren(
    h("header", { class: "top" },
      h("div", { class: "wrap" },
        h("a", { class: "brand", href: "#/" }, h("span", { class: "bars" }, h("i", { style: "width:22px" }), h("i", { style: "width:14px" })), "zk-Nómina"),
        h("nav", { class: "tabs" },
          h("a", { href: "#/" }, "Overview"),
          h("a", { href: "#/demo" }, "Instant demo"),
          h("a", { href: "#/freelancer" }, "Freelancer"),
          h("a", { href: "#/verifier" }, "Verifier"),
          h("a", { href: "#/contracts" }, "For contracts")),
        h("span", { class: "net" }, "testnet"))),
    content,
    h("footer", {}, h("div", { class: "wrap row" },
      h("span", {}, "zk-Nómina, built for Stellar Hacks: Full Orbit. Testnet demo, not audited."),
      h("span", { class: "spacer" }),
      link("https://github.com/DeniKram/zk-nomina", "GitHub"),
      link(contractUrl(cfg.contractId), "Contract"))),
  );
  window.addEventListener("hashchange", route);
  onWallet(() => {});
  route();
}

start();
