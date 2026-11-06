import { defineConfig } from "vitest/config";

export default defineConfig({
  // This package has no tsconfig.json, so Vite's esbuild defaults to the classic
  // JSX runtime and `src/react.tsx` fails with "React is not defined" once a test
  // renders it. Opt into the automatic runtime for tests only.
  esbuild: { jsx: "automatic" },
  test: {
    environment: "jsdom",
    globals: true,
    include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
    // Standalone runs: cap workers so parallel agents can't swap-thrash (AGENTS.md).
    maxWorkers: 4,
  },
});
