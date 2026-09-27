import { defineConfig } from "vitest/config";

/**
 * Root test runner — one command runs every JavaScript/TypeScript suite in
 * the monorepo (editor, ui, keybindings, tauri app) as separate Vitest
 * projects. Each project keeps its own vitest.config.ts (environment,
 * setup files, timeout) and remain runnable individually:
 *
 *   bun run test                 # all projects
 *   bunx vitest run --project @workspace/editor
 *
 * CI runs `bun run test` from the repo root so suites outside apps/tauri
 * (editor grammar/preview/widgets, ui primitives, keybindings) can never
 * regress unseen.
 */
export default defineConfig({
  test: {
    projects: [
      "apps/tauri",
      "packages/benchmarks",
      "packages/commands",
      "packages/editor",
      "packages/ui",
      "packages/keybindings",
      "packages/views",
    ],
  },
});
