// Incremental Merkle tree — exact mirror of contracts/nomina/src/merkle.rs.
//   zeros[0] = 0, zeros[i+1] = H(zeros[i], zeros[i]),  H = Poseidon(2)
// Leaves are appended left to right; empty slots hold zeros[level].
import { getPoseidon, poseidonSync } from "./poseidon.mjs";

export class MerkleTree {
  static async create(depth) {
    const p = await getPoseidon();
    return new MerkleTree(depth, p);
  }

  constructor(depth, p) {
    this.depth = depth;
    this.p = p;
    this.leaves = [];
    this.zeros = [0n];
    for (let i = 0; i < depth; i++) {
      this.zeros.push(this.hash(this.zeros[i], this.zeros[i]));
    }
  }

  hash(l, r) {
    return poseidonSync(this.p, [l, r]);
  }

  insert(leaf) {
    if (this.leaves.length >= 2 ** this.depth) throw new Error("tree full");
    this.leaves.push(BigInt(leaf));
    return this.leaves.length - 1;
  }

  /** All levels, level 0 = leaves. Only non-empty prefix stored per level. */
  levels() {
    const levels = [this.leaves.slice()];
    for (let lvl = 0; lvl < this.depth; lvl++) {
      const cur = levels[lvl];
      const next = [];
      for (let i = 0; i < cur.length; i += 2) {
        const left = cur[i];
        const right = i + 1 < cur.length ? cur[i + 1] : this.zeros[lvl];
        next.push(this.hash(left, right));
      }
      levels.push(next);
    }
    return levels;
  }

  root() {
    if (this.leaves.length === 0) return this.zeros[this.depth];
    return this.levels()[this.depth][0];
  }

  /** Authentication path for leaf `index`. */
  proof(index) {
    if (index >= this.leaves.length) throw new Error("no such leaf");
    const levels = this.levels();
    const pathElements = [];
    const pathIndices = [];
    let idx = index;
    for (let lvl = 0; lvl < this.depth; lvl++) {
      const sibIdx = idx ^ 1;
      const sib = sibIdx < levels[lvl].length ? levels[lvl][sibIdx] : this.zeros[lvl];
      pathElements.push(sib);
      pathIndices.push(idx & 1);
      idx >>= 1;
    }
    return { pathElements, pathIndices, root: levels[this.depth][0] };
  }
}
