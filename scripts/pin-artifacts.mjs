// MAINTAINERS ONLY. Copies a freshly built circuit (build/) into artifacts/,
// writes the Soroban-encoded VK and artifacts/manifest.json with SHA-256 of
// everything. Refuses to overwrite an existing pin without --force, because
// changing the VK breaks every deployed contract and every existing proof.
//
// Usage: node scripts/pin-artifacts.mjs --version income-v2-b --tag artifacts-income-v2-b [--force]
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  ARTIFACTS,
  MANIFEST_PATH,
  ROOT,
  artifactPath,
  circuitSourceHash,
  sha256File,
} from "./lib/artifacts.mjs";
import { encodeVk } from "./lib/encode.mjs";

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const force = args.includes("--force");
const version = flag("--version");
const tag = flag("--tag");
if (!version || !tag) {
  console.error("usage: node scripts/pin-artifacts.mjs --version <circuit-version> --tag <release-tag> [--force]");
  process.exit(2);
}
if (fs.existsSync(MANIFEST_PATH) && !force) {
  console.error("artifacts/manifest.json exists. Pass --force to re-pin (this changes the deployed VK!).");
  process.exit(1);
}

const BUILD = path.join(ROOT, "build");
const sources = {
  "income.wasm": path.join(BUILD, "income_js/income.wasm"),
  "income.zkey": path.join(BUILD, "income.zkey"),
  "verification_key.json": path.join(BUILD, "verification_key.json"),
};
for (const [name, p] of Object.entries(sources)) {
  if (!fs.existsSync(p)) throw new Error(`missing ${path.relative(ROOT, p)} — run scripts/build-circuit.sh`);
}

fs.mkdirSync(ARTIFACTS, { recursive: true });
for (const [name, p] of Object.entries(sources)) fs.copyFileSync(p, artifactPath(name));

const vk = JSON.parse(fs.readFileSync(artifactPath("verification_key.json"), "utf8"));
fs.writeFileSync(artifactPath("vk.soroban.json"), JSON.stringify(encodeVk(vk), null, 2) + "\n");

const r1csInfo = execFileSync("npx", ["snarkjs", "r1cs", "info", path.join(BUILD, "income.r1cs")], {
  cwd: ROOT,
  encoding: "utf8",
});
const constraints = Number((r1csInfo.match(/# of Constraints:\s*(\d+)/) || [])[1]);
const pkg = (name) =>
  JSON.parse(fs.readFileSync(path.join(ROOT, "node_modules", name, "package.json"), "utf8")).version;

const files = {};
for (const name of ["income.wasm", "income.zkey", "verification_key.json", "vk.soroban.json"]) {
  files[name] = sha256File(artifactPath(name));
}
const manifest = {
  circuit: {
    version,
    main: "circuits/income.circom",
    template: "IncomeProof(3, 12)",
    statement:
      "3 receipts under one key, in 3 consecutive periods within [periodStart, periodEnd], sum >= threshold, bound to (verifierId, challenge)",
    public_inputs: ["root", "threshold", "periodStart", "periodEnd", "verifierId", "challenge", "nullifier"],
    constraints,
    source_sha256: circuitSourceHash(),
  },
  setup: {
    kind: "local development setup (NOT a production ceremony)",
    ptau_power: 14,
  },
  tools: { circom2: pkg("circom2"), snarkjs: pkg("snarkjs"), circomlib: pkg("circomlib") },
  release: {
    tag,
    base_url: `https://github.com/DeniKram/zk-nomina/releases/download/${tag}`,
    files: ["income.wasm", "income.zkey"],
  },
  files,
  pinned_at: new Date().toISOString(),
};
fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + "\n");
console.log(JSON.stringify(manifest, null, 2));
console.log(`\nNext: publish release ${tag} with artifacts/income.wasm and artifacts/income.zkey`);
