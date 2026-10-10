import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // The suite covers pure build math only — no DOM, no WebGL.
    environment: "node",
    globals: true,
    include: ["tests/**/*.test.ts"],
    // Standalone runs: cap workers so parallel agents can't swap-thrash (AGENTS.md).
    maxWorkers: 4,
  },
});
