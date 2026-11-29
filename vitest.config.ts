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
 * Projects are registered by execution environment. Pure suites run under
 * `node` with no DOM setup cost; DOM-dependent suites run under `jsdom` with
 * their existing setup helpers and keep their registered project names. The
 * two heavy areas (desktop, editor) additionally register a `node` companion
 * for pure suites — tickets 03 and 04 move those suites into it; until then
 * its include matches nothing, so every file stays in exactly one project.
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
      // DOM execution environment for the heavy areas. `extends` keeps each
      // area's setup helpers and include globs; the names are the ones already
      // registered today, so `--project` selectors keep working unchanged.
      {
        extends: "apps/desktop/vitest.config.ts",
        root: "apps/desktop",
        test: { name: "desktop", environment: "jsdom" },
      },
      {
        extends: "packages/editor/vitest.config.ts",
        root: "packages/editor",
        test: { name: "@workspace/editor", environment: "jsdom" },
      },

      "packages/benchmarks",
      "packages/commands",
      "packages/graph",
      "packages/ui",
      "packages/keybindings",
      "packages/platform",
      "packages/views",
      "packages/utils",

      // Node execution environment for the heavy areas. These companions are
      // the configuration-level foundation for tickets 03 (#248, desktop) and
      // 04 (#249, editor): pure suites move here without changing this seam.
      // The placeholder include matches no file today, so discovery is exact.
      {
        test: {
          name: "@workspace/desktop-node",
          environment: "node",
          root: "apps/desktop",
          include: ["__no_pure_suites_yet__/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "@workspace/editor-node",
          environment: "node",
          root: "packages/editor",
          include: ["__no_pure_suites_yet__/**/*.test.ts"],
        },
      },

      {
        // The architecture plugin's own tests were never picked up by any
        // project, so rule changes shipped unverified.
        test: {
          name: "@workspace/lint-rules",
          environment: "node",
          include: ["oxlint-plugins/**/*.test.mjs"],
        },
      },
      {
        // Agent script tests must run under `bun run test` too; otherwise a
        // helper used only by dev tooling can regress unseen.
        test: {
          name: "@workspace/agent-tools",
          environment: "node",
          include: ["scripts/agent/**/*.test.ts"],
        },
      },
      {
        // Bench tooling tests assert filesystem seams (report paths, vault
        // manifests, archived bytes and exit codes), never timing or gates.
        test: {
          name: "@workspace/bench-tools",
          environment: "node",
          include: ["scripts/bench/**/*.test.ts"],
        },
      },
      {
        // Check-chain tests exercise fixture ADRs and assert exit status and
        // diagnostic identifiers, never wording or timing.
        test: {
          name: "@workspace/check-tools",
          environment: "node",
          include: ["scripts/checks/**/*.test.ts"],
        },
      },
    ],
  },
});
