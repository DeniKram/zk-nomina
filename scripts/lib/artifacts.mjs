// Pinned Groth16 artifacts: one canonical (wasm, zkey, vk) set for everyone.
//
// Why: Groth16 keys come from a randomized setup. Two people running
// build-circuit.sh get DIFFERENT keys, and a proof from one never verifies
// against the other's VK (contract error #16 InvalidProof). So the deployed
// VK, the zkey used for proving and the circuit source are pinned together
// in artifacts/manifest.json and checked by SHA-256 everywhere.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const ARTIFACTS = path.join(ROOT, "artifacts");
export const MANIFEST_PATH = path.join(ARTIFACTS, "manifest.json");

/** Circuit sources whose hash identifies the circuit version. */
export const CIRCUIT_SOURCES = ["circuits/income.circom", "circuits/lib/merkle.circom"];

/** Large files: published as GitHub Release assets, not committed. */
export const RELEASE_FILES = ["income.wasm", "income.zkey"];
/** Small files: committed to git. */
export const COMMITTED_FILES = ["verification_key.json", "vk.soroban.json"];

export function sha256File(p) {
  return crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
}

/** Hash of all circuit sources, in a fixed order (path + content). */
export function circuitSourceHash() {
  const h = crypto.createHash("sha256");
  for (const rel of CIRCUIT_SOURCES) {
    h.update(rel + "\n");
    h.update(fs.readFileSync(path.join(ROOT, rel)));
  }
  return h.digest("hex");
}

export function readManifest() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    throw new Error("artifacts/manifest.json missing — run `npm run artifacts:pin` (maintainers only)");
  }
  return JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
}

export function artifactPath(name) {
  return path.join(ARTIFACTS, name);
}

/**
 * Verifies circuit sources and every present artifact against the manifest.
 * Throws on any mismatch. Returns the list of missing release files.
 */
export function verifyArtifacts({ requireReleaseFiles = true } = {}) {
  const m = readManifest();
  const src = circuitSourceHash();
  if (src !== m.circuit.source_sha256) {
    throw new Error(
      `circuit sources changed since artifacts were pinned (${m.circuit.version}).\n` +
        `  manifest: ${m.circuit.source_sha256}\n  current:  ${src}\n` +
        `Re-run build + \`npm run artifacts:pin -- --force\` and bump the circuit version.`,
    );
  }
  const missing = [];
  for (const [name, expected] of Object.entries(m.files)) {
    const p = artifactPath(name);
    if (!fs.existsSync(p)) {
      missing.push(name);
      continue;
    }
    const got = sha256File(p);
    if (got !== expected) {
      throw new Error(`SHA-256 mismatch for artifacts/${name}\n  expected ${expected}\n  got      ${got}`);
    }
  }
  if (requireReleaseFiles && missing.length) {
    throw new Error(`missing artifacts: ${missing.join(", ")} — run \`npm run artifacts:fetch\``);
  }
  return missing;
}
