// The 72-wallet crowd used by the home hero and the instant demo: one
// synthetic dataset, one dot order (Maria placed somewhere unremarkable).
import { generateDemoData, MARIA } from "../../../scripts/lib/privacy/demo-data.mjs";
import { simulate } from "../../../scripts/lib/privacy/simulator.mjs";

export const data = generateDemoData();
export const ORDER = (() => { const w = data.wallets.filter((x) => x !== MARIA); w.splice(41, 0, MARIA); return w; })();
export { MARIA };

/** Candidate sets after each step for a list of answers (colluding verifiers). */
export function story(choices) {
  return simulate(data, "colluding", choices).rows.map((r) => ({ set: r.after, proven: r.proven, step: r.step }));
}
