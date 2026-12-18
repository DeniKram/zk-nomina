// Builds web/test/ui-harness.html for scripts/test-ui.mjs (never deployed).
import base from "../../web/vite.config.js";
import path from "node:path";
const web = path.resolve(import.meta.dirname, "../../web");
export default {
  ...base,
  root: web,
  build: { ...base.build, outDir: path.resolve(import.meta.dirname, "../../.ui-harness"), emptyOutDir: true,
    rollupOptions: { input: path.join(web, "test/ui-harness.html") } },
};
