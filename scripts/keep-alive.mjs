// Keep the PUBLIC demo deployment alive on testnet (no contract or circuit change).
//
// Soroban entries are archived when their TTL runs out. The contract's own
// `extend_ttl` covers instance, code and receipt pages but not `Request`
// entries, so this script extends every entry the site and `npm run judge`
// read, with the standard ExtendFootprintTTL operation (anyone can send it and
// pays the rent):
//   - contract instance (holds the VK, tree state, counters)
//   - contract code (Wasm, by its SHA-256 from deployment.json)
//   - every receipt page   DataKey::ReceiptPage(n)
//   - every request        DataKey::Request(id)
// Entries already archived are restored first (RestoreFootprint).
//
// Usage:
//   node scripts/keep-alive.mjs --dry-run            # show TTLs, send nothing
//   node scripts/keep-alive.mjs --days 45            # extend (fresh Friendbot account pays)
//   SECRET=S... node scripts/keep-alive.mjs --days 45   # pay from your own testnet account
//   --contract C...  (default: web/public/deployment.json)
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./lib/artifacts.mjs";

const SECS_PER_LEDGER = 5;
const BATCH = 40; // keys per transaction (well under the footprint limits)
const MAX_REQUEST_PROBE = 500;

/** DataKey encodings: #[contracttype] enum variant -> ScVal::Vec([Symbol(name), ...fields]). */
export function dataKeyScVal(xdr, variant, value) {
  const parts = [xdr.ScVal.scvSymbol(variant)];
  if (variant === "Request") parts.push(xdr.ScVal.scvU64(BigInt(value)));
  else if (variant === "ReceiptPage") parts.push(xdr.ScVal.scvU32(value));
  else if (value !== undefined) throw new RangeError(`unsupported variant ${variant}`);
  return xdr.ScVal.scvVec(parts);
}

export function persistentKey(sdk, contractId, scval) {
  const { xdr, Address } = sdk;
  return xdr.LedgerKey.contractData(new xdr.LedgerKeyContractData({
    contract: Address.fromString(contractId).toScAddress(),
    key: scval,
    durability: xdr.ContractDataDurability.persistent,
  }));
}

export function instanceKey(sdk, contractId) {
  return persistentKey(sdk, contractId, sdk.xdr.ScVal.scvLedgerKeyContractInstance());
}

export function codeKey(sdk, wasmSha256Hex) {
  return sdk.xdr.LedgerKey.contractCode(new sdk.xdr.LedgerKeyContractCode({ hash: Buffer.from(wasmSha256Hex, "hex") }));
}

const chunks = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
const when = (ledgers) => new Date(Date.now() + ledgers * SECS_PER_LEDGER * 1000).toISOString().slice(0, 16).replace("T", " ") + " UTC";

async function main() {
  const args = process.argv.slice(2);
  const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
  const dryRun = args.includes("--dry-run");
  const days = Number(opt("--days", "45"));
  if (!Number.isFinite(days) || days <= 0) throw new RangeError("--days must be positive");

  const deployment = JSON.parse(fs.readFileSync(path.join(ROOT, "web/public/deployment.json"), "utf8"));
  const contractId = opt("--contract", deployment.contractId);
  const sdk = await import("@stellar/stellar-sdk");
  const { rpc, Keypair, TransactionBuilder, Operation, SorobanDataBuilder, BASE_FEE } = sdk;
  const server = new rpc.Server(deployment.rpcUrl);
  const latest = (await server.getLatestLedger()).sequence;
  const extendTo = Math.round((days * 86400) / SECS_PER_LEDGER);

  // ---- discover the entries that exist
  const named = [];
  const add = (label, key) => named.push({ label, key });
  add("instance", instanceKey(sdk, contractId));
  add("wasm", codeKey(sdk, deployment.wasmSha256));
  for (let p = 0; p < 64; p++) add(`receipt page ${p}`, persistentKey(sdk, contractId, dataKeyScVal(sdk.xdr, "ReceiptPage", p)));
  for (let id = 0; id <= MAX_REQUEST_PROBE; id++) add(`request #${id}`, persistentKey(sdk, contractId, dataKeyScVal(sdk.xdr, "Request", id)));

  const found = [];
  for (const part of chunks(named, 200)) {
    const res = await server.getLedgerEntries(...part.map((n) => n.key));
    const byKey = new Map(res.entries.map((e) => [e.key.toXdr("base64"), e]));
    for (const n of part) {
      const e = byKey.get(n.key.toXdr("base64"));
      if (e) found.push({ ...n, liveUntil: e.liveUntilLedgerSeq });
    }
  }
  if (!found.some((f) => f.label === "instance")) throw new Error(`contract ${contractId} instance not found (archived or wrong network?)`);

  console.log(`contract ${contractId} · ledger ${latest} · ${found.length} entries`);
  for (const f of found) {
    const left = f.liveUntil - latest;
    console.log(`  ${f.label.padEnd(16)} live until ${f.liveUntil} (${left < 0 ? "ARCHIVED" : `~${when(left)}`})`);
  }
  const archived = found.filter((f) => f.liveUntil < latest);
  if (dryRun) {
    console.log(`\ndry run: would ${archived.length ? `restore ${archived.length} and ` : ""}extend ${found.length} entries to ~${when(extendTo)} (${days} days)`);
    return;
  }

  // ---- payer: SECRET env or a fresh Friendbot account (testnet only)
  let payer;
  if (process.env.SECRET) payer = Keypair.fromSecret(process.env.SECRET);
  else {
    payer = Keypair.random();
    const r = await fetch(`https://friendbot.stellar.org/?addr=${payer.publicKey()}`);
    if (!r.ok) throw new Error(`friendbot ${r.status}`);
  }

  const send = async (op, keys, readWrite) => {
    const account = await server.getAccount(payer.publicKey());
    const data = new SorobanDataBuilder();
    if (readWrite) data.setReadWrite(keys); else data.setReadOnly(keys);
    let tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: deployment.networkPassphrase })
      .setSorobanData(data.build()).addOperation(op).setTimeout(120).build();
    tx = await server.prepareTransaction(tx);
    tx.sign(payer);
    const sent = await server.sendTransaction(tx);
    if (sent.status === "ERROR") throw new Error(`send failed: ${JSON.stringify(sent.errorResult)}`);
    for (let i = 0; i < 60; i++) {
      const got = await server.getTransaction(sent.hash);
      if (got.status === "SUCCESS") return sent.hash;
      if (got.status === "FAILED") throw new Error(`tx ${sent.hash} FAILED`);
      await new Promise((r) => setTimeout(r, 2000));
    }
    throw new Error(`tx ${sent.hash} not confirmed in time`);
  };

  for (const part of chunks(archived, BATCH)) {
    const h = await send(Operation.restoreFootprint({}), part.map((f) => f.key), true);
    console.log(`restored ${part.length}: ${h}`);
  }
  for (const part of chunks(found, BATCH)) {
    const h = await send(Operation.extendFootprintTtl({ extendTo }), part.map((f) => f.key), false);
    console.log(`extended ${part.length} (${part[0].label} … ${part.at(-1).label}): ${h}`);
  }
  // ---- report
  const after = await server.getLedgerEntries(...found.map((f) => f.key));
  const minLive = Math.min(...after.entries.map((e) => e.liveUntilLedgerSeq));
  const now = (await server.getLatestLedger()).sequence;
  console.log(`\nall ${after.entries.length} entries live until ≥ ledger ${minLive} (~${when(minLive - now)})`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  main().catch((e) => { console.error(e.message ?? e); process.exit(1); });
}
