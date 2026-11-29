import { defineConfig } from "vitest/config";

/**
 * Pure editor suites — domain logic, parsers, grammar fixtures and cache/query
 * utilities. None of them construct an `EditorView`, touch `document`, or use
 * the jsdom-only matchers, so they pay no DOM setup cost under `node`.
 *
 * This list is the single source of truth for the partition: the jsdom project
 * in `vitest.config.ts` excludes exactly these globs. Every editor test file is
 * therefore discovered exactly once across the two projects, with no test file
 * moved or rewritten.
 */
export const PURE_EDITOR_SUITES = [
  "tests/api/public-api.test.ts",
  "tests/block-widgets/cache.test.ts",
  "tests/guard/theme-margin-rule.test.ts",
  "tests/input/paste-cleaner.test.ts",
  "tests/input/table-advanced.test.ts",
  "tests/input/table-mutations.test.ts",
  "tests/input/task-fresh.test.ts",
  "tests/input/task-signifier-schema.test.ts",
  "tests/input/task-signifiers.test.ts",
  "tests/parity/task-signifier-native.test.ts",
  "tests/perf/fixture-shape.test.ts",
  "tests/perf/fixtures.test.ts",
  "tests/pure/frontmatter.test.ts",
  "tests/search/match-index.test.ts",
  "tests/syntax/block-languages.test.ts",
  "tests/syntax/embed-scan.test.ts",
  "tests/syntax/frontmatter.test.ts",
  "tests/syntax/highlight.test.ts",
  "tests/syntax/math-edges.test.ts",
  "tests/syntax/registry.test.ts",
  "tests/syntax/setext-guard.test.ts",
  "tests/syntax/wiki-links.test.ts",
  "tests/syntax/wiki-target.test.ts",
  "tests/task-query-parser.test.ts",
  "tests/utils/frontmatter-utils.test.ts",
  "tests/utils/types.test.ts",
] as const;

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    setupFiles: ["./tests/_helpers/setup.node.ts"],
    include: [...PURE_EDITOR_SUITES],
    // Match the jsdom project's budget: a hang fails visibly under CPU
    // contention instead of lingering as a zombie process.
    testTimeout: 15000,
    maxWorkers: 4,
  },
});
