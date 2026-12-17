// Demo payroll: in-browser payer bots (self-registered, open_payers demo mode)
// pay the user in 3 CONSECUTIVE periods, plus a "crowd" of other demo
// freelancers paid in the same periods so the anonymity set is meaningful.
import { call, currentPeriod, demoKey, fund, keypairSigner, read, waitForPeriod } from "./stellar.js";
import { config } from "./config.js";
import { getPoseidon } from "../../../scripts/lib/poseidon.mjs";
import { keyOf } from "../../../scripts/lib/witness.mjs";
import { toBase, sleep } from "./format.js";

/** Make sure a bot account exists and is a registered payer. */
async function ensurePayer(kp) {
  await fund(kp.publicKey());
  const id = await read("employer_id", { employer: kp.publicKey() });
  if (id === undefined || id === null) await call(keypairSigner(kp), "add_employer", { employer: kp.publicKey() });
}

async function ensureRecipient(kp) {
  await fund(kp.publicKey());
  const k = await read("recipient_key", { recipient: kp.publicKey() });
  if (k === undefined || k === null) {
    const secret = BigInt("0x" + [...crypto.getRandomValues(new Uint8Array(31))].map((b) => b.toString(16).padStart(2, "0")).join(""));
    await call(keypairSigner(kp), "register", { recipient: kp.publicKey(), key: keyOf(await getPoseidon(), secret) });
  }
}

/** Waits until at least `margin` seconds remain in the current period. */
async function earlyInPeriod(margin, log) {
  const secs = config().periodSecs;
  const left = secs - (Math.floor(Date.now() / 1000) % secs);
  if (left < margin) {
    log?.add(`Period almost over — waiting ${left + 3}s for a fresh one`);
    await sleep((left + 3) * 1000);
  }
}

const rand = (lo, hi) => lo + Math.floor(Math.random() * (hi - lo + 1));

/**
 * me: user's address (must already be registered).
 * plan: amounts (whole XLM) per period for the user; crowd: number of others.
 */
export async function runPayroll(me, log, { plan = [1200, 900, 1500], extra = 300, crowd = 6 } = {}) {
  const payers = [demoKey("payer-1"), demoKey("payer-2"), demoKey("payer-3")];
  const people = Array.from({ length: crowd }, (_, i) => demoKey(`crowd-${i + 1}`));

  log.add(`Preparing ${payers.length} demo payers and ${crowd} other demo freelancers (friendbot)…`);
  await Promise.all(payers.map(ensurePayer));
  await Promise.all(people.map(async (kp) => {
    await ensureRecipient(kp);
    await ensurePayer(kp); // crowd members also pay each other, in parallel
  }));
  log.add("Accounts ready.", "done");

  // amounts for the crowd: different monthly incomes -> different provable totals
  const crowdPlan = people.map(() => {
    const base = rand(6, 22) * 100;
    return [0, 1, 2].map(() => base + rand(-3, 3) * 50);
  });

  await earlyInPeriod(25, log);
  const p0 = await currentPeriod();
  for (let m = 0; m < 3; m++) {
    const target = p0 + m;
    if (m > 0) {
      await waitForPeriod(target, (left) => log.add(`Waiting for month ${m + 1} (period ${target}) … ~${left}s`));
    }
    log.add(`Month ${m + 1} (period ${target}): paying you ${plan[m].toLocaleString()} XLM + ${crowd} other freelancers…`);
    const jobs = [call(keypairSigner(payers[m]), "pay", { employer: payers[m].publicKey(), recipient: me, amount: toBase(plan[m]) })];
    people.forEach((kp, i) => {
      const payer = people[(i + 1) % people.length]; // neighbour pays: one tx per source account
      jobs.push(call(keypairSigner(payer), "pay", { employer: payer.publicKey(), recipient: kp.publicKey(), amount: toBase(crowdPlan[i][m]) }));
    });
    const results = await Promise.allSettled(jobs);
    const failed = results.filter((r) => r.status === "rejected");
    const mine = results[0];
    if (mine.status === "rejected") throw new Error(`your payment failed: ${mine.reason?.message ?? mine.reason}`);
    log.add(`Month ${m + 1} paid (tx ${mine.value.hash.slice(0, 10)}…)${failed.length ? `, ${failed.length} crowd payments failed` : ""}`, "done");
    if (m === 1 && extra) {
      await call(keypairSigner(payers[2]), "pay", { employer: payers[2].publicKey(), recipient: me, amount: toBase(extra) });
      log.add(`Extra smaller payment in month 2: ${extra} XLM (the prover will pick the larger one)`);
    }
  }
  log.add("Payroll complete: 3 consecutive months recorded on-chain.", "done");
}
