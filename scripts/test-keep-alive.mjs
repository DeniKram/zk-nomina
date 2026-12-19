// keep-alive.mjs builds Soroban ledger keys by hand; these must equal what the
// contract stores (the same hex is asserted in contracts/nomina/src/test/storage_keys.rs).
import assert from "node:assert/strict";
import * as sdk from "@stellar/stellar-sdk";
import { codeKey, dataKeyScVal, instanceKey, persistentKey } from "./keep-alive.mjs";

let n = 0;
const eq = (a, b, m) => { assert.equal(a, b, m); n++; };
eq(dataKeyScVal(sdk.xdr, "Request", 7).toXdr("hex"), "0000001000000001000000020000000f000000075265717565737400000000050000000000000007", "Request(7)");
eq(dataKeyScVal(sdk.xdr, "ReceiptPage", 3).toXdr("hex"), "0000001000000001000000020000000f0000000b5265636569707450616765000000000300000003", "ReceiptPage(3)");
assert.throws(() => dataKeyScVal(sdk.xdr, "Admin", 1)); n++;

const C = "CAUZTSJKJX45TT4NG6UXLW7YNM3J3VIKRK5SG2O6AEGJCAH5VYQB3EEA";
const W = "e01302c1cfa6e79da353a6649ca958692562ea4687c3abf6488f5d152e662855";
for (const k of [instanceKey(sdk, C), codeKey(sdk, W), persistentKey(sdk, C, dataKeyScVal(sdk.xdr, "Request", 2))]) {
  const b = k.toXdr("base64");
  eq(sdk.xdr.LedgerKey.fromXdr(b, "base64").toXdr("base64"), b, "ledger key round-trips");
}
console.log(`keep-alive keys OK: ${n} checks (DataKey encoding identical to the contract's)`);
