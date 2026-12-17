pragma circom 2.1.6;

include "../../node_modules/circomlib/circuits/poseidon.circom";

// Recomputes a Merkle root from a leaf and its authentication path.
// Hash: Poseidon(left, right) over BN254 — identical to the Soroban
// contract (soroban-poseidon, T=3) and to scripts/lib/tree.mjs.
//
// pathIndices[i] = 0 -> current node is the LEFT child at level i
// pathIndices[i] = 1 -> current node is the RIGHT child at level i
// (bit i of the leaf index, least significant bit first)
template MerkleRoot(DEPTH) {
    signal input leaf;
    signal input pathElements[DEPTH];
    signal input pathIndices[DEPTH];
    signal output root;

    signal cur[DEPTH + 1];
    signal left[DEPTH];
    signal right[DEPTH];
    component h[DEPTH];

    cur[0] <== leaf;
    for (var i = 0; i < DEPTH; i++) {
        // each index must be a bit
        pathIndices[i] * (1 - pathIndices[i]) === 0;

        // idx = 0: (cur, sibling); idx = 1: (sibling, cur)
        left[i]  <== cur[i] + pathIndices[i] * (pathElements[i] - cur[i]);
        right[i] <== pathElements[i] + pathIndices[i] * (cur[i] - pathElements[i]);

        h[i] = Poseidon(2);
        h[i].inputs[0] <== left[i];
        h[i].inputs[1] <== right[i];
        cur[i + 1] <== h[i].out;
    }
    root <== cur[DEPTH];
}
