// Copies the PINNED circuit artifacts into web/public/artifacts (verified by
// SHA-256 first), so the site proves with exactly the deployed VK.
// Usage: node scripts/web-prepare.mjs
import fs from "node:fs";
import path from "node:path";
import { ROOT, artifactPath, readManifest, sha256File, verifyArtifacts } from "./lib/artifacts.mjs";

verifyArtifacts();
const m = readManifest();
const out = path.join(ROOT, "web/public/artifacts");
fs.mkdirSync(out, { recursive: true });
for (const name of ["income.wasm", "income.zkey", "verification_key.json"]) {
  fs.copyFileSync(artifactPath(name), path.join(out, name));
  if (sha256File(path.join(out, name)) !== m.files[name]) throw new Error(`copy mismatch ${name}`);
}
fs.writeFileSync(path.join(out, "manifest.json"), JSON.stringify(m, null, 2) + "\n");
console.log(`web artifacts ready (${m.circuit.version}) -> web/public/artifacts`);
