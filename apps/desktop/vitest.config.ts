import { defineConfig } from "vitest/config";
import { JSDOM_TS_SUITES } from "./vitest.node.config";

export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/renderer/test/setup.ts"],
    // Pure desktop suites live in the node companion project, which shares
    // this list so the two projects partition the desktop area exactly. The
    // remaining DOM suites keep the jsdom matchers and ResizeObserver stub.
    include: ["src/renderer/**/*.test.tsx", ...JSDOM_TS_SUITES],
    // Full-stack editor/Modal tests build the entire CM6 extension stack
    // synchronously; the 5s default trips under I/O or CPU contention on CI
    // when suites run in parallel. 15s holds a real hang accountable while
    // absorbing scheduler noise.
    testTimeout: 15000,
    // Standalone runs: cap workers so parallel agents can't swap-thrash (AGENTS.md).
    maxWorkers: 4,
  },
});
