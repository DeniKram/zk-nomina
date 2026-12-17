// Rebuilds the receipt Merkle tree from the contract's PaymentRecorded events.
// This is exactly what a real wallet would do: no trusted backend, only RPC.
import { scValToNative, xdr } from "@stellar/stellar-sdk";
import { rpc } from "@stellar/stellar-sdk";
import { RPC_URL } from "./config.mjs";

const server = new rpc.Server(RPC_URL);
import { MerkleTree } from "../lib/tree.mjs";

const sym = (s) => xdr.ScVal.scvSymbol(s).toXDR("base64");

/** Decodes one PaymentRecorded event (topics: nomina, payment, recipient; data: map). */
export function decodePaymentEvent(ev) {
  const data = scValToNative(ev.value);
  return {
    recipient: scValToNative(ev.topic[2]),
    employerId: BigInt(data.employer_id),
    amount: BigInt(data.amount),
    period: BigInt(data.period),
    paymentId: BigInt(data.payment_id),
    index: Number(data.index),
    leaf: BigInt(data.leaf),
    root: BigInt(data.root),
    txHash: ev.txHash,
  };
}

/** All PaymentRecorded events of the contract since startLedger, in index order. */
export async function paymentEvents(contractId, startLedger) {
  const out = [];
  let cursor;
  for (;;) {
    const req = {
      filters: [{ type: "contract", contractIds: [contractId], topics: [[sym("nomina"), sym("payment"), "*"]] }],
      limit: 200,
      ...(cursor ? { cursor } : { startLedger }),
    };
    const res = await server.getEvents(req);
    for (const ev of res.events) out.push(decodePaymentEvent(ev));
    if (res.events.length < 200) break;
    cursor = res.cursor;
  }
  out.sort((a, b) => a.index - b.index);
  return out;
}

/**
 * Rebuilds the tree from receipts or events (same shape). Checks indices are
 * contiguous and, when an item carries `root` (events), that it matches.
 */
export async function rebuildTree(events, depth = 12) {
  const tree = await MerkleTree.create(depth);
  for (const ev of events) {
    if (ev.index !== tree.leaves.length) {
      throw new Error(`event gap: expected index ${tree.leaves.length}, got ${ev.index} (missing data)`);
    }
    tree.insert(ev.leaf);
    if (ev.root !== undefined && tree.root() !== ev.root) throw new Error(`root mismatch after leaf ${ev.index}`);
  }
  return tree;
}
