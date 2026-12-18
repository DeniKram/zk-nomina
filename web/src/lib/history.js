// Privacy History storage: this browser only, per contract and wallet.
// The pure logic (format, linkage, analysis) is scripts/lib/privacy/history.mjs.
import { config } from "./config.js";
import { addRecord, parseHistory, reconcile, scopeHistory, serializeHistory } from "../../../scripts/lib/privacy/history.mjs";

const key = (wallet) => `nomina.history.${config().contractId}.${wallet}`;

/**
 * { records, dropped, storageError } for this wallet on the configured
 * contract. Unreadable entries and storage errors are reported, never hidden:
 * the prove page treats them as "history unavailable".
 */
export function loadHistory(wallet) {
  let text = null;
  let storageError = null;
  try { text = localStorage.getItem(key(wallet)); } catch (e) { storageError = e; }
  const { records, dropped } = parseHistory(text);
  return { records: scopeHistory(records, { contractId: config().contractId, wallet }), dropped, storageError };
}

/**
 * Add a record. Refuses (returns false) when the stored history has unreadable
 * entries or cannot be read: rewriting it would delete those entries. The
 * user recovers explicitly with Clear (or Export first).
 */
export function saveRecord(wallet, rec) {
  const cur = loadHistory(wallet);
  if (cur.dropped > 0 || cur.storageError) return false;
  const next = addRecord(cur.records, rec);
  try { localStorage.setItem(key(wallet), serializeHistory(next)); } catch { return false; }
  return true;
}

export function clearHistory(wallet) {
  try { localStorage.removeItem(key(wallet)); } catch { /* ignore */ }
}

/** Export: readable records, plus the raw stored text when some entries are unreadable. */
export function historyBlob(wallet) {
  const { records, dropped } = loadHistory(wallet);
  let raw = null;
  if (dropped) { try { raw = localStorage.getItem(key(wallet)); } catch { /* unavailable */ } }
  return new Blob([JSON.stringify({ app: "zk-nomina", kind: "privacy-history", records, ...(raw !== null ? { raw } : {}) }, null, 2)], { type: "application/json" });
}

function write(wallet, records) {
  try { localStorage.setItem(key(wallet), serializeHistory(records)); } catch { return false; }
  return true;
}

/** Settle pending records (see reconcile() in history.mjs: re-reads storage after the RPC calls). */
export function reconcileHistory(wallet, readRequest) {
  return reconcile({ load: () => loadHistory(wallet), save: (rs) => write(wallet, rs), readRequest });
}
