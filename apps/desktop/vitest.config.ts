import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/renderer/test/setup.ts"],
    include: ["src/renderer/**/*.test.ts", "src/renderer/**/*.test.tsx"],
    // Full-stack editor/Modal tests build the entire CM6 extension stack
    // synchronously; the 5s default trips under I/O or CPU contention on CI
    // when suites run in parallel. 15s holds a real hang accountable while
    // absorbing scheduler noise.
    testTimeout: 15000,
    // Standalone runs: cap workers so parallel agents can't swap-thrash (AGENTS.md).
    maxWorkers: 4,
  },
});
