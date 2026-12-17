// Deploys the PUBLIC DEMO instance used by the web app (web/):
//   - open_payers = true  (demo payers self-register; production uses false)
//   - token = native XLM (testnet) — anyone gets it from friendbot, no trustlines
//   - period_secs = 60    (a "month" lasts one minute)
// Writes web/public/deployment.json. Needs: stellar contract build.
// Usage: node scripts/deploy-demo.mjs
import fs from "node:fs";
import path from "node:path";
import { Asset, Operation } from "@stellar/stellar-sdk";
import { PASSPHRASE, EXPLORER, RPC_URL, WASM_PATH, loadState, saveState } from "./testnet/config.mjs";
import { ensureFunded, keypairs, sha256, submit } from "./testnet/chain.mjs";
import { deploy } from "./testnet/nomina.mjs";
import { ROOT, artifactPath, readManifest, verifyArtifacts } from "./lib/artifacts.mjs";

verifyArtifacts();
const manifest = readManifest();
const PERIOD_SECS = 60;
const state = loadState();
const { demo_admin: admin } = keypairs(state, ["demo_admin"]);
saveState(state);
await ensureFunded(admin);

const wasm = fs.readFileSync(WASM_PATH);
const wasmHash = sha256(wasm).toString("hex");
const up = await submit({ ops: [Operation.uploadContractWasm({ wasm })], signers: [admin], soroban: true });
console.log(`uploaded wasm ${wasmHash.slice(0, 12)}… ${EXPLORER}/tx/${up.hash}`);

const token = Asset.native().contractId(PASSPHRASE);
const vkJson = JSON.parse(fs.readFileSync(artifactPath("vk.soroban.json"), "utf8"));
const hex = (h) => Buffer.from(h, "hex");
const d = await deploy(admin, wasmHash, {
  admin: admin.publicKey(),
  token,
  period_secs: BigInt(PERIOD_SECS),
  vk: { alpha: hex(vkJson.alpha), beta: hex(vkJson.beta), gamma: hex(vkJson.gamma), delta: hex(vkJson.delta), ic: vkJson.ic.map(hex) },
  open_payers: true,
});
const deployment = {
  network: "testnet",
  networkPassphrase: PASSPHRASE,
  rpcUrl: RPC_URL,
  contractId: d.contractId,
  token: { contractId: token, symbol: "XLM", decimals: 7, note: "native testnet XLM used as demo currency" },
  periodSecs: PERIOD_SECS,
  openPayers: true,
  circuit: manifest.circuit.version,
  vkSha256: manifest.files["vk.soroban.json"],
  wasmSha256: wasmHash,
  deployTx: d.hash,
  deployedAt: new Date().toISOString(),
};
const out = path.join(ROOT, "web/public/deployment.json");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(deployment, null, 2) + "\n");
console.log(`deployed demo ${EXPLORER}/contract/${d.contractId}\n-> ${path.relative(ROOT, out)}`);
process.exit(0);
