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
 * Timing: `runBootContributions()` runs from a `useEffect` in `WorkspaceShell`,
 * i.e. after the first paint. That is deliberate — registration is ~30
 * `Map.set`-sized calls but no reason to hold up the first frame, and nothing can
 * trigger a command before the user can interact, which is later still. Do not
 * move it into a layout effect without re-measuring TTI.
 */
import { registerBenchmarkEntries } from "../shared";
import { registerOnboardingCommands } from "../shared";
import {
  registerBookmarksCommands,
  registerVaultAdvancedCommands,
  registerVaultFileCommands,
  registerWorkspaceCommands,
} from "../shared";
import { registerBookmarkGroupCommands } from "../features/bookmarks";
import { registerBasesCommands, setBaseOpener } from "../features/bases";
import { openNote } from "../shared/actions/workspaceActions";
import { registerSearchCommands } from "../features/search";
import { registerSettingsCommands } from "../features/settings";

let executed = false;

/** Runs every boot contribution exactly once. Idempotent. */
export function runBootContributions(): void {
  if (executed) return;
  executed = true;

  // Tabs / panes / editor / graph / workspace commands.
  registerWorkspaceCommands();
  registerVaultFileCommands();
  registerBookmarksCommands();
  registerVaultAdvancedCommands();

  // Feature-local palette entries.
  registerBookmarkGroupCommands();
  setBaseOpener((path) => openNote(path));
  registerBasesCommands();
  registerSearchCommands();
  registerSettingsCommands();
  registerOnboardingCommands();

  // Canvas registers lazily by design: its barrel re-exports `CanvasView`, and a
  // static import would pull the WebGL/xyflow graph into the boot chunk
  // (ADR-038 enforces this at build time). The command module itself is a leaf.
  void import("../features/canvas/lib/commands").then((m) =>
    m.registerCanvasCommands(),
  );

  // Benchmark entries last: they are inert unless a dev:bench command runs.
  registerBenchmarkEntries();
}
