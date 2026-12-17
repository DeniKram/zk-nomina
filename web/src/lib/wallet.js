// Freighter wallet. The user's wallet signs only: register (once), and as a
// verifier, create_request. It never signs anything related to a proof.
import * as freighter from "@stellar/freighter-api";
import { config } from "./config.js";
import { demoKey, fund, keypairSigner } from "./stellar.js";

let current = null;
const listeners = new Set();

export const wallet = () => current;
export const onWallet = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const emit = () => listeners.forEach((fn) => fn(current));

function check(res) {
  if (res?.error) throw new Error(res.error.message || String(res.error));
  return res;
}

export async function freighterInstalled() {
  try {
    return (await freighter.isConnected()).isConnected === true;
  } catch {
    return false;
  }
}

export async function connect() {
  if (!(await freighterInstalled())) {
    throw new Error("Freighter is not installed. Get it at freighter.app, then switch it to Testnet.");
  }
  const { address } = check(await freighter.requestAccess());
  const net = check(await freighter.getNetwork());
  if (net.networkPassphrase !== config().networkPassphrase) {
    throw new Error(`Freighter is on ${net.network}. Switch it to Testnet and try again.`);
  }
  current = {
    publicKey: address,
    signTransaction: async (xdr, opts = {}) => {
      const r = check(
        await freighter.signTransaction(xdr, {
          networkPassphrase: opts.networkPassphrase ?? config().networkPassphrase,
          address,
        }),
      );
      return { signedTxXdr: r.signedTxXdr, signerAddress: r.signerAddress };
    },
  };
  localStorage.setItem("nomina.wallet", "freighter");
  emit();
  return current;
}

/**
 * Demo account: an in-browser keypair (localStorage), funded by friendbot.
 * For judges without Freighter. Clearly labelled in the UI.
 */
export async function connectDemo() {
  const kp = demoKey("freelancer");
  await fund(kp.publicKey());
  current = { ...keypairSigner(kp), demo: true };
  localStorage.setItem("nomina.wallet", "demo");
  emit();
  return current;
}

/** Reconnect silently if the user connected before. */
export async function restore() {
  if (localStorage.getItem("nomina.wallet") === "demo") return connectDemo().catch(() => null);
  if (localStorage.getItem("nomina.wallet") !== "freighter") return null;
  try {
    if (!(await freighter.isAllowed()).isAllowed) return null;
    return await connect();
  } catch {
    return null;
  }
}

export function disconnect() {
  current = null;
  localStorage.removeItem("nomina.wallet");
  emit();
}
