/**
 * Boot contributions manifest (ADR-077 amendment).
 *
 * One place lists every module that must run registration code on boot, in
 * explicit order. Barrels stay pure — importing a barrel never registers
 * anything — so the live set of commands is greppable from this file alone
 * (the pattern VS Code uses for `*.contribution.ts`, see
 * `src/vs/workbench/common/contributions.ts`).
 *
 * Order matters only where one registration queries another at registration
 * time; today command handlers all resolve state at execution time, so the list
 * is grouped for readability rather than dependency.
 *
 * Timing: `runBootContributions()` is called from `WorkspaceShell`'s layout
 * effect, i.e. before the first paint and long before any palette or shortcut
 * can be triggered.
 */
import { registerBenchmarkEntries } from "../shared";
import { registerOnboardingCommands } from "../shared";
import { registerWorkspaceCommands } from "../shared";
import { registerBookmarksCommands } from "../features/bookmarks";
import { registerCanvasCommands } from "../features/canvas";
import { registerSearchCommands } from "../features/search";
import { registerSettingsCommands } from "../features/settings";

let executed = false;

/** Runs every boot contribution exactly once. Idempotent. */
export function runBootContributions(): void {
  if (executed) return;
  executed = true;

  // Tabs / panes / editor / graph / workspace commands.
  registerWorkspaceCommands();

  // Feature-local palette entries.
  registerBookmarksCommands();
  registerCanvasCommands();
  registerSearchCommands();
  registerSettingsCommands();
  registerOnboardingCommands();

  // Benchmark entries last: they are inert unless a dev:bench command runs.
  registerBenchmarkEntries();
}
