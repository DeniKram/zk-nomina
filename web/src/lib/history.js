// Privacy History storage: this browser only, per contract and wallet.
// The pure logic (format, linkage, analysis) is scripts/lib/privacy/history.mjs.
import { config } from "./config.js";
import { addRecord, isPending, markVerified, parseHistory, scopeHistory, serializeHistory } from "../../../scripts/lib/privacy/history.mjs";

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

function write(wallet, records) {
  try { localStorage.setItem(key(wallet), serializeHistory(records)); } catch { return false; }
  return true;
}

/**
 * Settle "pending" records (written before submit_proof): Verified -> verified;
 * expired and never verified -> nothing was disclosed, drop it; otherwise keep
 * it pending (it still counts as disclosed). Network errors keep it pending.
 */
export async function reconcileHistory(wallet, readRequest) {
  const { records } = loadHistory(wallet);
  const now = Date.now() / 1000;
  const out = [];
  let changed = false;
  for (const r of records) {
    if (!isPending(r)) { out.push(r); continue; }
    let req = null;
    try { req = await readRequest(r.requestId); } catch { out.push(r); continue; }
    if ((req?.status?.tag ?? req?.status) === "Verified") { out.push(markVerified(r)); changed = true; }
    else if (req && Number(req.expires_at) < now) changed = true;
    else out.push(r);
  }
  if (changed) write(wallet, out);
  return out;
}
