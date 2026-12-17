// Display helpers. Amounts are base units with 7 decimals (Stellar assets).
export const DECIMALS = 10_000_000n;

export function fmtAmount(base, symbol = "") {
  const v = BigInt(base);
  const whole = v / DECIMALS;
  const frac = v % DECIMALS;
  const s = whole.toLocaleString("en-US") + (frac ? "." + frac.toString().padStart(7, "0").replace(/0+$/, "") : "");
  return symbol ? `${s} ${symbol}` : s;
}

export function toBase(units) {
  const [w, f = ""] = String(units).trim().split(".");
  return BigInt(w || "0") * DECIMALS + BigInt((f + "0000000").slice(0, 7));
}

export const short = (s, n = 4) => (s && s.length > 2 * n + 3 ? `${s.slice(0, n + 2)}…${s.slice(-n)}` : s);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
