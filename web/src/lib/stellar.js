// Chain access for the browser: contract clients (Freighter or in-browser key),
// read calls, friendbot, demo bot accounts. Mirrors scripts/testnet/nomina.mjs.
import { contract, Keypair, rpc } from "@stellar/stellar-sdk";
import { config } from "./config.js";
import { sleep } from "./format.js";

const { Client, basicNodeSigner } = contract;
const CALL_OPTS = { restore: true };
const clients = new Map();

export const server = () => new rpc.Server(config().rpcUrl);

/** signer: { publicKey, signTransaction } or null for read-only. */
async function nominaClient(signer) {
  const key = signer?.publicKey ?? "_read";
  if (!clients.has(key)) {
    const c = config();
    clients.set(
      key,
      Client.from({
        contractId: c.contractId,
        rpcUrl: c.rpcUrl,
        networkPassphrase: c.networkPassphrase,
        ...(signer ? { publicKey: signer.publicKey, signTransaction: signer.signTransaction } : {}),
      }),
    );
  }
  return clients.get(key);
}

export function unwrap(v) {
  return v && typeof v.unwrap === "function" ? v.unwrap() : v;
}

/** Read-only call (simulation). */
export async function read(method, args) {
  const c = await nominaClient(null);
  const tx = args === undefined ? await c[method]() : await c[method](args, CALL_OPTS);
  return unwrap(tx.result);
}

/** Signed call: returns { hash, value }. */
export async function call(signer, method, args) {
  const c = await nominaClient(signer);
  const tx = await c[method](args, CALL_OPTS);
  const sent = await tx.signAndSend();
  return {
    hash: sent.sendTransactionResponse?.hash ?? sent.getTransactionResponse?.txHash,
    value: unwrap(sent.result),
  };
}

/** Signer from an in-browser keypair (demo employers, relayer, demo verifier). */
export function keypairSigner(kp) {
  return { publicKey: kp.publicKey(), ...basicNodeSigner(kp, config().networkPassphrase), kp };
}

/** Persistent demo keypair by name (localStorage). */
export function demoKey(name) {
  const k = `nomina.key.${config().contractId}.${name}`;
  let secret = localStorage.getItem(k);
  if (!secret) {
    secret = Keypair.random().secret();
    localStorage.setItem(k, secret);
  }
  return Keypair.fromSecret(secret);
}

/** One-time keypair (not persisted): the proof relayer. */
export const ephemeralKey = () => Keypair.random();

export async function accountExists(publicKey) {
  try {
    await server().getAccount(publicKey);
    return true;
  } catch {
    return false;
  }
}

export async function fund(publicKey) {
  if (await accountExists(publicKey)) return false;
  const res = await fetch(`https://friendbot.stellar.org/?addr=${encodeURIComponent(publicKey)}`);
  if (!res.ok && !(await accountExists(publicKey))) throw new Error(`friendbot: HTTP ${res.status}`);
  for (let i = 0; i < 20; i++) {
    if (await accountExists(publicKey)) return true;
    await sleep(1500);
  }
  throw new Error("account not visible after friendbot");
}

/** Native XLM balance via the SAC (base units). */
export async function xlmBalance(publicKey) {
  const c = await Client.from({
    contractId: config().token.contractId,
    rpcUrl: config().rpcUrl,
    networkPassphrase: config().networkPassphrase,
  });
  const tx = await c.balance({ id: publicKey });
  return BigInt(unwrap(tx.result));
}

export async function currentPeriod() {
  return Number(await read("current_period"));
}

/** Resolves when the contract's period reaches `target`; onTick(secondsLeft). */
export async function waitForPeriod(target, onTick) {
  const secs = config().periodSecs;
  for (;;) {
    const cur = await currentPeriod();
    if (cur >= target) return cur;
    const latest = await server().getLatestLedger();
    const now = Math.floor(Date.now() / 1000);
    onTick?.(Math.max(0, target * secs - now), latest.sequence);
    await sleep(4000);
  }
}
