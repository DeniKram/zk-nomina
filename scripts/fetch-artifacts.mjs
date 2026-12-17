// Downloads the pinned income.wasm / income.zkey from the GitHub Release named
// in artifacts/manifest.json (if missing) and verifies EVERY artifact and the
// circuit sources by SHA-256.
//
// Usage: node scripts/fetch-artifacts.mjs           # fetch missing + verify
//        node scripts/fetch-artifacts.mjs --verify  # verify only, no network
import fs from "node:fs";
import { artifactPath, readManifest, verifyArtifacts } from "./lib/artifacts.mjs";

const verifyOnly = process.argv.includes("--verify");
const m = readManifest();
const missing = verifyArtifacts({ requireReleaseFiles: false });

if (missing.length && verifyOnly) {
  console.error(`missing: ${missing.join(", ")} — run without --verify to download`);
  process.exit(1);
}

for (const name of missing) {
  const url = `${m.release.base_url}/${name}`;
  process.stdout.write(`downloading ${url} ... `);
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(artifactPath(name) + ".part", buf);
  fs.renameSync(artifactPath(name) + ".part", artifactPath(name));
  console.log(`${(buf.length / 1e6).toFixed(1)} MB`);
}

verifyArtifacts({ requireReleaseFiles: true });
console.log(`artifacts OK — circuit ${m.circuit.version}, ${m.circuit.constraints} constraints`);
for (const [name, sha] of Object.entries(m.files)) console.log(`  ${sha}  ${name}`);
