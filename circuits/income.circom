pragma circom 2.1.6;

include "../node_modules/circomlib/circuits/poseidon.circom";
include "../node_modules/circomlib/circuits/comparators.circom";
include "../node_modules/circomlib/circuits/bitify.circom";
include "./lib/merkle.circom";

// zk-Nómina — Privacy-aware proof of earnings.
//
// Statement proven:
//   "I know `secret` such that N payroll receipts recorded by the nomina
//    contract under key K = Poseidon(secret) are in the tree with root `root`,
//    they fall in N CONSECUTIVE periods inside [periodStart, periodEnd]
//    (one receipt per period), and their sum is >= threshold.
//    This proof is bound to (verifierId, challenge)."
//
// Leaf layout (computed ON-CHAIN by the contract at payment time):
//   leaf = Poseidon(K, amount, period, employerId, paymentId)
//
// Nothing else is revealed: not the amounts, employers, wallet, or which leaves.
template IncomeProof(N, DEPTH) {
    // ---------- public ----------
    signal input root;
    signal input threshold;
    signal input periodStart;
    signal input periodEnd;
    signal input verifierId;
    signal input challenge;
    signal input nullifier;

    // ---------- private ----------
    signal input secret;
    signal input amount[N];
    signal input period[N];
    signal input employerId[N];
    signal input paymentId[N];
    signal input pathElements[N][DEPTH];
    signal input pathIndices[N][DEPTH];

    // Range checks on public values so comparisons below are sound.
    component thrBits = Num2Bits(66);
    thrBits.in <== threshold;
    component startBits = Num2Bits(32);
    startBits.in <== periodStart;
    component endBits = Num2Bits(32);
    endBits.in <== periodEnd;

    // Recipient key K = Poseidon(secret). Only K ever goes on-chain.
    component keyHash = Poseidon(1);
    keyHash.inputs[0] <== secret;
    signal K;
    K <== keyHash.out;

    component leafHash[N];
    component merkle[N];
    component amountBits[N];
    component periodBits[N];
    component pidBits[N];
    component geStart[N];
    component leEnd[N];
    component increasing[N];
    signal partial[N + 1];
    partial[0] <== 0;

    for (var i = 0; i < N; i++) {
        // value ranges
        amountBits[i] = Num2Bits(64);
        amountBits[i].in <== amount[i];
        periodBits[i] = Num2Bits(32);
        periodBits[i].in <== period[i];
        pidBits[i] = Num2Bits(32);
        pidBits[i].in <== paymentId[i];

        // leaf exactly as the contract builds it
        leafHash[i] = Poseidon(5);
        leafHash[i].inputs[0] <== K;
        leafHash[i].inputs[1] <== amount[i];
        leafHash[i].inputs[2] <== period[i];
        leafHash[i].inputs[3] <== employerId[i];
        leafHash[i].inputs[4] <== paymentId[i];

        // leaf is in the on-chain tree
        merkle[i] = MerkleRoot(DEPTH);
        merkle[i].leaf <== leafHash[i].out;
        for (var j = 0; j < DEPTH; j++) {
            merkle[i].pathElements[j] <== pathElements[i][j];
            merkle[i].pathIndices[j] <== pathIndices[i][j];
        }
        merkle[i].root === root;

        // periodStart <= period[i] <= periodEnd
        geStart[i] = GreaterEqThan(32);
        geStart[i].in[0] <== period[i];
        geStart[i].in[1] <== periodStart;
        geStart[i].out === 1;

        leEnd[i] = LessEqThan(32);
        leEnd[i].in[0] <== period[i];
        leEnd[i].in[1] <== periodEnd;
        leEnd[i].out === 1;

        if (i > 0) {
            // Statement B: one receipt per period, periods CONSECUTIVE
            // ("3 payslips for 3 months in a row"). Since each leaf has exactly
            // one period, this also makes the N receipts distinct.
            period[i] === period[i - 1] + 1;

            // Defence in depth against double counting: paymentIds strictly
            // increasing (unique counter assigned by the contract).
            increasing[i] = LessThan(32);
            increasing[i].in[0] <== paymentId[i - 1];
            increasing[i].in[1] <== paymentId[i];
            increasing[i].out === 1;
        }

        partial[i + 1] <== partial[i] + amount[i];
    }

    // sum(amount) >= threshold   (sum < 3 * 2^64 < 2^66)
    component enough = GreaterEqThan(66);
    enough.in[0] <== partial[N];
    enough.in[1] <== threshold;
    enough.out === 1;

    // Bind the proof to one verifier request.
    component nf = Poseidon(3);
    nf.inputs[0] <== secret;
    nf.inputs[1] <== verifierId;
    nf.inputs[2] <== challenge;
    nullifier === nf.out;
}

component main { public [root, threshold, periodStart, periodEnd, verifierId, challenge, nullifier] } = IncomeProof(3, 12);
