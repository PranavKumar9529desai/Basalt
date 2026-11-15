import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/renderer/test/setup.ts"],
    // Main-process logic (GPU/adapter selection, window/asset plumbing) is pure
    // enough to test here as long as it does not import a live `electron`; those
    // tests mock the module.
    include: [
      "src/renderer/**/*.test.ts",
      "src/renderer/**/*.test.tsx",
      "src/main/**/*.test.ts",
      "vite/**/*.test.ts",
    ],
    // Full-stack editor/Modal tests build the entire CM6 extension stack
    // synchronously; the 5s default trips under I/O or CPU contention on CI
    // when suites run in parallel. 15s holds a real hang accountable while
    // absorbing scheduler noise.
    testTimeout: 15000,
    // Standalone runs: cap workers so parallel agents can't swap-thrash (AGENTS.md).
    maxWorkers: 4,
  },
});
