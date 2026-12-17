// Testnet configuration and on-disk state for the e2e run.
// State lives in .testnet/ (gitignored): keys, the zk secret, completed steps.
// Re-running the script resumes from the last completed step.
import fs from "node:fs";
import path from "node:path";
import { Networks } from "@stellar/stellar-sdk";
import { ROOT } from "../lib/artifacts.mjs";

export const RPC_URL = process.env.RPC_URL || "https://soroban-testnet.stellar.org";
export const FRIENDBOT_URL = process.env.FRIENDBOT_URL || "https://friendbot.stellar.org";
export const PASSPHRASE = Networks.TESTNET;
export const EXPLORER = "https://stellar.expert/explorer/testnet";

/** Demo period length. Production would be ~30 days; 60 s keeps the demo ~3 minutes. */
export const PERIOD_SECS = Number(process.env.PERIOD_SECS || 60);

/** Clearly labelled demo token — NOT real USDC. 7 decimals like every classic asset. */
export const TOKEN_CODE = "tUSDC";
export const DECIMALS = 10_000_000n;
export const usd = (x) => BigInt(Math.round(x * 100)) * (DECIMALS / 100n);

export const WASM_PATH = path.join(ROOT, "target/wasm32v1-none/release/nomina.wasm");
export const STATE_DIR = path.join(ROOT, ".testnet");
export const STATE_PATH = path.join(STATE_DIR, "state.json");
export const EVIDENCE_DIR = path.join(ROOT, "evidence");

export function loadState() {
  if (!fs.existsSync(STATE_PATH)) return { steps: {} };
  return JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
}

export function saveState(state) {
  fs.mkdirSync(STATE_DIR, { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2), {
    mode: 0o600,
  });
}
