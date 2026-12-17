// Demo payroll: in-browser payer bots (self-registered, open_payers demo mode)
// pay the user in 3 CONSECUTIVE periods, plus a "crowd" of other demo
// freelancers paid in the same periods so the anonymity set is meaningful.
import { call, demoKey, fund, keypairSigner, read, waitForPeriod } from "./stellar.js";
import { config } from "./config.js";
import { getPoseidon } from "../../../scripts/lib/poseidon.mjs";
import { keyOf, pickReceipts } from "../../../scripts/lib/witness.mjs";
import { loadReceipts } from "./zk.js";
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
export async function runPayroll(me, log, { plan = [1200, 900, 1500], extra = 300, crowd = 5 } = {}) {
  const payers = [demoKey("payer-1"), demoKey("payer-2"), demoKey("payer-3")];
  const people = Array.from({ length: crowd }, (_, i) => demoKey(`crowd-${i + 1}`));

  log.add(`Preparing ${payers.length} demo payers and ${crowd} other demo freelancers (friendbot)…`);
  // friendbot in parallel (independent accounts), contract writes one by one
  await Promise.all([...payers, ...people].map((kp) => fund(kp.publicKey())));
  for (const kp of payers) await ensurePayer(kp);
  for (const kp of people) {
    await ensureRecipient(kp);
    await ensurePayer(kp); // crowd members also pay each other
  }
  log.add("Accounts ready.", "done");

  // amounts for the crowd: different monthly incomes -> different provable totals
  const crowdPlan = people.map(() => {
    const base = rand(6, 22) * 100;
    return [0, 1, 2].map(() => base + rand(-3, 3) * 50);
  });

  // Build a run of 3 CONSECUTIVE periods using the periods the contract actually
  // recorded (a tx can land a period later than planned under load).
  const run = []; // my receipts in the current consecutive run
  // Payments run ONE AT A TIME: they all write the same contract state, and
  // same-ledger writers would fail (see stellar.js call()). Yours goes first,
  // so it lands in the intended period.
  const retry = (who) => (n, status) => log.add(`${who}: transaction ${status}, retrying (${n + 1}/3)…`);
  const payMe = async (m) => {
    const payer = payers[m];
    const mine = await call(keypairSigner(payer), "pay", { employer: payer.publicKey(), recipient: me, amount: toBase(plan[m]) }, { onRetry: retry("your payment") });
    const index = Number(mine.value);
    const [rec] = await read("receipts", { from: index, count: 1 });
    let failed = 0;
    for (const [i, kp] of people.entries()) {
      const from = people[(i + 1) % people.length];
      try {
        await call(keypairSigner(from), "pay", { employer: from.publicKey(), recipient: kp.publicKey(), amount: toBase(crowdPlan[i][m]) });
      } catch {
        failed++;
      }
    }
    return { hash: mine.hash, period: Number(rec.period), failed };
  };

  for (let attempt = 1; run.length < 3; attempt++) {
    if (attempt > 6) throw new Error("could not record 3 consecutive months (network too slow?) — please run again");
    const m = run.length;
    if (m > 0) {
      const target = run[m - 1].period + 1;
      await waitForPeriod(target, (left) => log.add(`Waiting for month ${m + 1} (period ${target}) … ~${left}s`));
    }
    await earlyInPeriod(20, log); // your payment needs only ~6 s of the period
    log.add(`Month ${m + 1}: paying you ${plan[m].toLocaleString()} XLM + ${crowd} other freelancers…`);
    const got = await payMe(m);
    const expected = m > 0 ? run[m - 1].period + 1 : got.period;
    if (got.period !== expected) {
      log.add(`Recorded in period ${got.period} instead of ${expected} — restarting the 3-month run from here`, "err");
      run.length = 0;
    }
    run.push(got);
    log.add(`Month ${run.length} recorded in period ${got.period} (tx ${got.hash.slice(0, 10)}…)${got.failed ? `, ${got.failed} crowd payments failed` : ""}`, "done");
    if (run.length === 2 && extra) {
      await call(keypairSigner(payers[2]), "pay", { employer: payers[2].publicKey(), recipient: me, amount: toBase(extra) });
      log.add(`Extra smaller payment in month 2: ${extra} XLM (the prover will pick the larger one)`);
    }
  }

  // Only report success if the prover's own selection finds the run on-chain.
  const mine = (await loadReceipts()).filter((r) => r.recipient === me);
  const window = { periodStart: run[0].period, periodEnd: run[2].period };
  const picked = pickReceipts(mine, window);
  if (!picked || picked.receipts.map((r) => Number(r.period)).join() !== run.map((r) => r.period).join()) {
    throw new Error("payroll recorded, but no provable 3-month run was found — please run again");
  }
  log.add(`Payroll complete: periods ${window.periodStart}–${window.periodEnd} verified on-chain as a provable 3-month run.`, "done");
  return window;
}
