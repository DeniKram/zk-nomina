// Low-level chain helpers: accounts, friendbot, raw transactions with polling.
import crypto from "node:crypto";
import { Keypair, TransactionBuilder, BASE_FEE, rpc } from "@stellar/stellar-sdk";
import { RPC_URL, FRIENDBOT_URL, PASSPHRASE } from "./config.mjs";

export const server = new rpc.Server(RPC_URL);

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Loads keypairs from state, creating missing ones. state.keys[name] = secret. */
export function keypairs(state, names) {
  state.keys ??= {};
  const out = {};
  for (const n of names) {
    state.keys[n] ??= Keypair.random().secret();
    out[n] = Keypair.fromSecret(state.keys[n]);
  }
  return out;
}

export async function ensureFunded(kp) {
  try {
    await server.getAccount(kp.publicKey());
    return false;
  } catch {
    const res = await fetch(`${FRIENDBOT_URL}/?addr=${kp.publicKey()}`);
    if (!res.ok) throw new Error(`friendbot ${res.status}: ${(await res.text()).slice(0, 200)}`);
    await res.text();
    for (let i = 0; i < 20; i++) {
      try {
        await server.getAccount(kp.publicKey());
        return true;
      } catch {
        await sleep(1500);
      }
    }
    throw new Error(`account ${kp.publicKey()} not visible after friendbot`);
  }
}

export async function waitTx(hash) {
  for (let i = 0; i < 60; i++) {
    const res = await server.getTransaction(hash);
    if (res.status === rpc.Api.GetTransactionStatus.SUCCESS) return res;
    if (res.status === rpc.Api.GetTransactionStatus.FAILED) {
      throw new Error(`tx ${hash} FAILED: ${res.resultXdr?.toXDR?.("base64") ?? ""}`);
    }
    await sleep(2000);
  }
  throw new Error(`tx ${hash} not confirmed in time — check it before retrying`);
}

/**
 * Builds, (optionally) prepares for Soroban, signs and submits a transaction.
 * `ops`: operations; `signers`: keypairs (first one is the source account).
 */
export async function submit({ ops, signers, soroban = false }) {
  const source = await server.getAccount(signers[0].publicKey());
  let tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: PASSPHRASE });
  for (const op of ops) tx = tx.addOperation(op);
  tx = tx.setTimeout(180).build();
  if (soroban) tx = await server.prepareTransaction(tx);
  for (const kp of signers) tx.sign(kp);
  const sent = await server.sendTransaction(tx);
  if (sent.status === "ERROR") {
    throw new Error(`send failed: ${sent.errorResult?.toXDR?.("base64") ?? JSON.stringify(sent)}`);
  }
  const res = await waitTx(sent.hash);
  return { hash: sent.hash, ledger: res.ledger, result: res };
}

export function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest();
}

/** Random field element < 2^248 (safely below the BN254 scalar field modulus). */
export function randomField() {
  return BigInt("0x" + crypto.randomBytes(31).toString("hex"));
}
