// Chain access for the browser: contract clients (Freighter or in-browser key),
// read calls, friendbot, demo bot accounts. Mirrors scripts/testnet/nomina.mjs.
import { contract, Keypair, rpc, scValToNative } from "@stellar/stellar-sdk";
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
      }).catch((e) => {
        // never cache a failure: one network blip must not break every later call
        clients.delete(key);
        throw e;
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

/**
 * Signed call: returns { hash, value }.
 *
 * Every pay() touches the same contract state (tree, receipt page). Two such
 * transactions in one ledger were simulated against the same old state, so
 * the second can exceed its declared resources and FAIL on-chain. A FAILED
 * transaction changes nothing, so we re-simulate against fresh state and
 * resend (up to 3 attempts). Submission and polling are done here instead of
 * signAndSend() to see the real status.
 */
export async function call(signer, method, args, { attempts = 3, onRetry } = {}) {
  const c = await nominaClient(signer);
  for (let attempt = 1; ; attempt++) {
    const tx = await c[method](args, CALL_OPTS);
    const simError = tx.simulation && "error" in tx.simulation ? String(tx.simulation.error) : null;
    if (simError) {
      const m = simError.match(/Error\(Contract, #(\d+)\)/);
      throw new Error(m ? `contract rejected ${method}: error #${m[1]}` : `simulation failed: ${simError.slice(0, 200)}`);
    }
    await tx.sign();
    const sent = await server().sendTransaction(tx.signed);
    let status = sent.status;
    let res = null;
    if (status !== "ERROR") {
      for (let i = 0; i < 40; i++) {
        res = await server().getTransaction(sent.hash);
        if (res.status !== rpc.Api.GetTransactionStatus.NOT_FOUND) break;
        await sleep(1500);
      }
      status = res?.status;
    }
    if (status === rpc.Api.GetTransactionStatus.SUCCESS) {
      return { hash: sent.hash, value: res.returnValue ? scValToNative(res.returnValue) : undefined };
    }
    if (attempt >= attempts) throw new Error(`${method}: transaction ${status ?? "not confirmed"} after ${attempt} attempts (${sent.hash?.slice(0, 10)}…)`);
    onRetry?.(attempt, status);
    await sleep(1000 + Math.random() * 2000); // let the ledger close, de-synchronize retries
  }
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
