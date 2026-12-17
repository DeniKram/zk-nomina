// Reads the on-chain receipt log (`receipts(from, count)`, max 256 per call).
// Primary data source for wallets: unlike RPC events it never expires.

const PAGE = 256;

/** Normalizes a contract Receipt struct (decoded by contract.Client) at leaf `index`. */
export function fromReceipt(r, index) {
  return {
    recipient: r.recipient,
    employerId: BigInt(r.employer_id),
    amount: BigInt(r.amount),
    period: BigInt(r.period),
    paymentId: BigInt(r.payment_id),
    index,
    leaf: BigInt(r.leaf),
  };
}

/** All receipts of the contract, in leaf order. `client`: connected contract.Client. */
export async function allReceipts(client) {
  const out = [];
  for (let from = 0; ; from += PAGE) {
    const tx = await client.receipts({ from, count: PAGE });
    const page = tx.result;
    page.forEach((r, k) => out.push(fromReceipt(r, from + k)));
    if (page.length < PAGE) break;
  }
  return out;
}
