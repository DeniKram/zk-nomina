// Privacy History storage: this browser only, per contract and wallet.
// The pure logic (format, linkage, analysis) is scripts/lib/privacy/history.mjs.
import { config } from "./config.js";
import { addRecord, parseHistory, scopeHistory, serializeHistory } from "../../../scripts/lib/privacy/history.mjs";

const key = (wallet) => `nomina.history.${config().contractId}.${wallet}`;

/** { records, dropped } for this wallet on the configured contract. */
export function loadHistory(wallet) {
  let text = null;
  try { text = localStorage.getItem(key(wallet)); } catch { /* storage unavailable */ }
  const { records, dropped } = parseHistory(text);
  return { records: scopeHistory(records, { contractId: config().contractId, wallet }), dropped };
}

export function saveRecord(wallet, rec) {
  const next = addRecord(loadHistory(wallet).records, rec);
  try { localStorage.setItem(key(wallet), serializeHistory(next)); } catch { return false; }
  return true;
}

export function clearHistory(wallet) {
  try { localStorage.removeItem(key(wallet)); } catch { /* ignore */ }
}

export function historyBlob(wallet) {
  const { records } = loadHistory(wallet);
  return new Blob([JSON.stringify({ app: "zk-nomina", kind: "privacy-history", records }, null, 2)], { type: "application/json" });
}
