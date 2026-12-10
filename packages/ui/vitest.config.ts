import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    // Standalone runs: cap workers so parallel agents can't swap-thrash (AGENTS.md).
    maxWorkers: 4,
  },
});
