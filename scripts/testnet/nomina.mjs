// Typed-ish wrapper around the nomina contract via stellar-sdk contract.Client.
// Argument encoding comes from the contract's own spec (U256 <- bigint,
// BytesN <- Buffer, structs <- objects), so no hand-built ScVals.
import { contract } from "@stellar/stellar-sdk";
import { RPC_URL, PASSPHRASE } from "./config.mjs";

const { Client, basicNodeSigner } = contract;

function options(kp) {
  return {
    rpcUrl: RPC_URL,
    networkPassphrase: PASSPHRASE,
    publicKey: kp.publicKey(),
    ...basicNodeSigner(kp, PASSPHRASE),
  };
}

/** Deploys with constructor args; returns { contractId, hash }. */
export async function deploy(kp, wasmHashHex, ctorArgs) {
  const tx = await Client.deploy(ctorArgs, { ...options(kp), wasmHash: wasmHashHex, format: "hex" });
  const sent = await tx.signAndSend();
  const client = sent.result;
  return { contractId: client.options.contractId, hash: txHash(sent) };
}

/** Client bound to one signer. */
export function connect(contractId, kp) {
  return Client.from({ ...options(kp), contractId });
}

export function txHash(sent) {
  return sent.sendTransactionResponse?.hash ?? sent.getTransactionResponse?.txHash;
}

/** Unwraps a contract Result<T, Error> (or returns plain values). */
export function unwrap(v) {
  if (v && typeof v.unwrap === "function") return v.unwrap();
  return v;
}

/** CPU instructions from the simulation of an assembled transaction. */
export function cpu(tx) {
  try {
    return Number(tx.simulationData.transactionData.build().resources().instructions());
  } catch {
    return null;
  }
}

/** Signs and sends a contract call; returns { hash, value, cpu }. */
export async function send(txPromise) {
  const tx = await txPromise;
  const instructions = cpu(tx);
  const sent = await tx.signAndSend();
  return { hash: txHash(sent), value: unwrap(sent.result), cpu: instructions };
}

/** Simulation only (read calls). */
export async function read(txPromise) {
  const tx = await txPromise;
  return unwrap(tx.result);
}

/**
 * Expects the call to be rejected; returns the contract error message.
 * Throws if it unexpectedly succeeds in simulation.
 */
export async function expectReject(txPromise) {
  let tx;
  try {
    tx = await txPromise;
  } catch (e) {
    return String(e.message || e).slice(0, 300);
  }
  let r;
  try {
    r = tx.result;
  } catch (e) {
    return String(e.message || e).slice(0, 300);
  }
  if (r && typeof r.isErr === "function" && r.isErr()) {
    const err = r.unwrapErr();
    return `contract error ${err?.message ?? JSON.stringify(err)}`;
  }
  throw new Error("expected rejection but simulation succeeded");
}
