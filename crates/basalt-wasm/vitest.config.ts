import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// The root config's projects do not include crates/, so the committed-artifact
// seam tests run explicitly with:
//   bunx vitest run --config crates/basalt-wasm/vitest.config.ts <files>
export default defineConfig({
  test: {
    name: "@workspace/basalt-wasm",
    root: fileURLToPath(new URL(".", import.meta.url)),
    include: ["*.test.ts"],
  },
});
