import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Registered as a root Vitest project (see ../../vitest.config.ts), so the
// committed-artifact seam tests run under `bun run test` / `test:bounded`.
// This standalone config remains for running them in isolation:
//   bunx vitest run --config crates/basalt-wasm/vitest.config.ts <files>
export default defineConfig({
  test: {
    name: "@workspace/basalt-wasm",
    root: fileURLToPath(new URL(".", import.meta.url)),
    environment: "node",
    include: ["*.test.ts"],
  },
});
