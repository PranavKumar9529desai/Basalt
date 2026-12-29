/**
 * activeEditor — the cross-feature "which editor is active" authority.
 *
 * VS Code model, adapted: commands, keybinding actions, and context
 * derivation never capture a per-pane editor at registration time. They
 * resolve the ACTIVE editor here, at execution time, from the imperative
 * `Workspace` registered at boot (`app.workspace.activeLeaf`; editors
 * register under their leaf id). With no runtime registered (unit tests,
 * pre-boot surfaces) resolution is null.
 */
import { ContextKey } from "@workspace/keybindings/pure";
import { getActiveKeymap } from "./activeServices";
import { getEditorControllerRegistry } from "../../features/editor/runtime";
import type { EditorController } from "../../features/editor";
import { getAppRuntime } from "./appRuntimeRef";
import { getOptionalVaultPresentation } from "../app/vaultPresentation";
import { afterPaint } from "@workspace/ui/lib/afterPaint";
import { leafToTabModel, type LeafTabModel } from "./workspaceLeaves";

/** The controller of the currently active leaf, or null when it isn't an
 *  editor leaf (or isn't mounted yet). Controllers register by leaf id (see
 *  `registrations.ts`): non-stacked panes keep every tab mounted, so the shared
 *  pane id would route commands to whichever tab registered last. The pane
 *  id remains a fallback for legacy registrations keyed by pane. */
export function resolveActiveController(): EditorController | null {
  const active = getAppRuntime()?.workspace.activeLeaf;
  const editors = getEditorControllerRegistry();
  if (!active || !editors) return null;
  return editors.get(active.id) ?? null;
}

/** The active pane's active tab projection, or null when no active leaf. */
export function resolveActiveTab(): LeafTabModel | null {
  const active = getAppRuntime()?.workspace.activeLeaf;
  return active ? leafToTabModel(active) : null;
}

function clearStats(): void {
  const status = getOptionalVaultPresentation()?.editorStatus.getState();
  if (!status) return;
  status.setDocStats(null);
  status.setSelectionStats(null);
}

function scheduleStatsRefresh(): void {
  const presentation = getOptionalVaultPresentation();
  if (!presentation) return;
  const token = presentation.nextStatsRefreshToken();
  afterPaint(() => {
    if (!presentation.isLatestStatsRefreshToken(token)) return;
    const controller = resolveActiveController();
    if (controller) controller.refreshStatusStats();
  });
}

function updateEditorContext(): void {
  getActiveKeymap()?.updateContext({
    [ContextKey.EditorFocused]: resolveActiveController() !== null,
  });
}

/**
 * Republish the editor-focused keybinding context and status-bar stats from
 * the current active leaf.
 */
export function refreshEditorContext(): void {
  updateEditorContext();
  const controller = resolveActiveController();
  if (controller) controller.refreshStatusStats();
  else clearStats();
}

/**
 * Derives keybinding contexts from the active-editor authority. ONE owner
 * writes the context flags — mount/unmount writes from per-pane hooks were
 * owner-unsafe (closing pane B would clear the flag while pane A was live).
 *
 * Subscribes to the controller registry and to the workspace hub topics.
 */
export function startEditorContextSync(): () => void {
  const editors = getEditorControllerRegistry();
  const unsubRegistry = editors
    ? editors.subscribe(() => {
        updateEditorContext();
        scheduleStatsRefresh();
      })
    : () => {};

  const runtime = getAppRuntime();
  const offs: Array<() => void> = [];
  if (runtime) {
    offs.push(
      runtime.app.events.on("workspace:active-leaf-changed", updateEditorContext),
      runtime.app.events.on("workspace:active-note-changed", () => {
        clearStats();
        updateEditorContext();
        scheduleStatsRefresh();
      }),
    );
  }

  updateEditorContext();

  return () => {
    unsubRegistry();
    for (const off of offs) off();
  };
}
