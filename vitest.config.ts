import { defineConfig } from "vitest/config";

/**
 * Root test runner — one command runs every JavaScript/TypeScript suite in
 * the monorepo (editor, ui, keybindings, desktop app) as separate Vitest
 * projects. Each project keeps its own vitest.config.ts (environment,
 * setup files, timeout) and remain runnable individually:
 *
 *   bun run test                 # all projects
 *   bunx vitest run --project @workspace/editor
 *
 * CI runs `bun run test` from the repo root so suites outside apps/desktop
 * (editor grammar/preview/widgets, ui primitives, keybindings) can never
 * regress unseen.
 */
export default defineConfig({
  test: {
    // Parallel-agent guard: default worker count = CPU count, and several
    // agents running suites at once swap-thrashed the laptop. 4 workers keeps
    // one suite fast with headroom for concurrent agents.
    maxWorkers: 4,
    projects: [
      "apps/desktop",
      "packages/benchmarks",
      "packages/commands",
      "packages/editor",
      "packages/graph",
      "packages/ui",
      "packages/keybindings",
      "packages/platform",
      "packages/views",
      "packages/utils",
      {
        // The architecture plugin's own tests were never picked up by any
        // project, so rule changes shipped unverified.
        test: {
          name: "@workspace/lint-rules",
          include: ["oxlint-plugins/**/*.test.mjs"],
        },
      },
      {
        // Agent script tests must run under `bun run test` too; otherwise a
        // helper used only by dev tooling can regress unseen.
        test: {
          name: "@workspace/agent-tools",
          include: ["scripts/agent/**/*.test.ts"],
        },
      },
      {
        // Bench tooling tests assert filesystem seams (report paths, vault
        // manifests, archived bytes and exit codes), never timing or gates.
        test: {
          name: "@workspace/bench-tools",
          include: ["scripts/bench/**/*.test.ts"],
        },
      },
      {
        // Check-chain tests exercise fixture ADRs and assert exit status and
        // diagnostic identifiers, never wording or timing.
        test: {
          name: "@workspace/check-tools",
          include: ["scripts/checks/**/*.test.ts"],
        },
      },
    ],
  },
});
