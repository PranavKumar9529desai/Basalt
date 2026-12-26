import { getAppRuntime } from "./appRuntimeRef";
import type { WorkspaceLeaf } from "../../features/workspace";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object";
}

/**
 * Open or focus the singleton Settings workspace tab. If a `"settings"` leaf
 * is already open anywhere in the workspace it is revealed (and optionally
 * switched to `section`); otherwise a new leaf opens in the active main tab
 * group. Returns the leaf when a vault runtime is active.
 */
export function openSettings(section?: string): WorkspaceLeaf | null {
  const runtime = getAppRuntime();
  if (!runtime) return null;
  const workspace = runtime.workspace;
  const existing = workspace
    .getAllLeaves()
    .find((leaf) => leaf.viewType === "settings");
  if (existing) {
    if (section) {
      const currentViewState = isRecord(existing.state.viewState)
        ? existing.state.viewState
        : {};
      existing.setViewState(
        {
          state: {
            ...existing.state,
            viewState: { ...currentViewState, activeSection: section },
          },
        },
        { pushHistory: false },
      );
    }
    workspace.revealLeaf(existing);
    return existing;
  }
  const state: Record<string, unknown> = section
    ? { viewState: { activeSection: section } }
    : {};
  const leaf = workspace.getLeaf({
    viewType: "settings",
    state,
    newTab: true,
  });
  workspace.revealLeaf(leaf);
  return leaf;
}
