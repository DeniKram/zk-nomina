// Wrapper around the nomina contract via stellar-sdk contract.Client.
// Argument encoding comes from the contract's own spec (U256 <- bigint,
// BytesN <- Buffer, structs <- objects), so no hand-built ScVals.
//
// Every call passes { restore: true }: entries get only the network's minimum
// TTL (the contract never extends implicitly), so an archived entry is
// restored automatically instead of failing the call.
import { contract } from "@stellar/stellar-sdk";
import { RPC_URL, PASSPHRASE } from "./config.mjs";

const { Client, basicNodeSigner } = contract;
const CALL_OPTS = { restore: true };

function options(kp) {
  return {
    rpcUrl: RPC_URL,
    networkPassphrase: PASSPHRASE,
    publicKey: kp.publicKey(),
    ...basicNodeSigner(kp, PASSPHRASE),
  };
}

/** Deploys with constructor args; returns { contractId, hash, cpu }. */
export async function deploy(kp, wasmHashHex, ctorArgs) {
  const tx = await Client.deploy(ctorArgs, { ...options(kp), wasmHash: wasmHashHex, format: "hex" });
  const instructions = cpu(tx);
  const sent = await tx.signAndSend();
  return { contractId: sent.result.options.contractId, hash: txHash(sent), cpu: instructions };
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

/** CPU instructions from simulation (SDK 17: xdr fields are properties). */
export function cpu(tx) {
  return Number(tx.simulationData?.transactionData?.resources?.instructions ?? NaN) || null;
}

/** Signs and sends client[method](args); returns { hash, value, cpu }. */
export async function send(client, method, args) {
  const tx = await client[method](args, CALL_OPTS);
  const instructions = cpu(tx);
  const sent = await tx.signAndSend();
  return { hash: txHash(sent), value: unwrap(sent.result), cpu: instructions };
}

/** Read call (simulation only). */
export async function read(client, method, args) {
  const tx = await client[method](args, CALL_OPTS);
  return unwrap(tx.result);
}

const CONTRACT_ERROR = /Error\(Contract, #(\d+)\)/;

/**
 * Asserts that client[method](args) is rejected by the CONTRACT with error
 * #code (simulation only, nothing is sent). RPC failures, timeouts, other
 * errors and unexpected success all throw.
 */
export async function expectContractError(client, method, args, code) {
  let text;
  try {
    const tx = await client[method](args, CALL_OPTS);
    text = tx.simulation && "error" in tx.simulation ? String(tx.simulation.error) : undefined;
    if (text === undefined) throw new Error(`${method}: expected contract error #${code}, but simulation succeeded`);
  } catch (e) {
    if (String(e.message).includes("expected contract error")) throw e;
    text = String(e.message || e);
  }
  const m = text.match(CONTRACT_ERROR);
  if (!m) throw new Error(`${method}: expected contract error #${code}, got a non-contract failure: ${text.slice(0, 300)}`);
  if (Number(m[1]) !== code) throw new Error(`${method}: expected contract error #${code}, got #${m[1]}`);
  return `Error(Contract, #${code})`;
}
