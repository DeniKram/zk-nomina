// Static site, no backend. Served from GitHub Pages under /zk-nomina/ (base "./"
// keeps all asset URLs relative so it also works from any sub-path).
import { defineConfig } from "vite";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import path from "node:path";

export default defineConfig({
  root: __dirname,
  base: "./",
  publicDir: "public",
  plugins: [nodePolyfills({ include: ["buffer", "process", "util", "stream", "events", "crypto", "os", "path", "constants", "assert"] })],
  server: { fs: { allow: [path.resolve(__dirname, "..")] } },
  build: { outDir: "dist", emptyOutDir: true, target: "es2022", chunkSizeWarningLimit: 4000 },
  optimizeDeps: { esbuildOptions: { target: "es2022" } },
});
