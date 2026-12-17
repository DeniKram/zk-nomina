// Deployment config written by scripts/deploy-demo.mjs (web/public/deployment.json).
let cached = null;

export async function loadConfig() {
  if (cached) return cached;
  const res = await fetch(new URL("./deployment.json", document.baseURI));
  if (!res.ok) throw new Error("deployment.json not found — run `node scripts/deploy-demo.mjs`");
  cached = await res.json();
  return cached;
}

export function config() {
  if (!cached) throw new Error("config not loaded");
  return cached;
}

export const EXPLORER = "https://stellar.expert/explorer/testnet";
export const txUrl = (h) => `${EXPLORER}/tx/${h}`;
export const contractUrl = (id) => `${EXPLORER}/contract/${id}`;
export const accountUrl = (a) => `${EXPLORER}/account/${a}`;
