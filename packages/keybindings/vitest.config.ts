import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    // Standalone runs: cap workers so parallel agents can't swap-thrash (AGENTS.md).
    maxWorkers: 4,
  },
});
