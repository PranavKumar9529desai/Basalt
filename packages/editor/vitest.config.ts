import { configDefaults, defineConfig } from "vitest/config";
import { PURE_EDITOR_SUITES } from "./vitest.node.config";

export default defineConfig({
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./tests/_helpers/setup.ts"],
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    // Pure suites belong to the node companion project. Excluding the exact
    // same globs here keeps every editor test discovered once, while this
    // project keeps the jsdom setup with all custom and jest-dom matchers.
    exclude: [...configDefaults.exclude, ...PURE_EDITOR_SUITES],
    // Full-production-stack tests (widgets, search, reading mode) build the
    // whole CM6 extension surface; the 5s default trips under CPU contention
    // when suites run in parallel on CI. 15s holds real hangs accountable.
    testTimeout: 15000,
    // Standalone runs: cap workers so parallel agents can't swap-thrash (AGENTS.md).
    maxWorkers: 4,
  },
});
