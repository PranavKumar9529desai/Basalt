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
import { ContextKey, keybindingService } from "@workspace/keybindings";
import {
  getEditorControllerRegistry,
  useEditorStatusStore,
} from "../../features/editor";
import type { EditorController } from "../../features/editor";
import { getAppRuntime } from "./appRuntimeRef";
import {
  leafToTabModel,
  paneIdOfLeaf,
  type LeafTabModel,
} from "./workspaceLeaves";

/** The controller of the currently active leaf, or null when it isn't an
 *  editor leaf (or isn't mounted yet). Controllers register by leaf id (see
 *  `appViews.ts`): non-stacked panes keep every tab mounted, so the shared
 *  pane id would route commands to whichever tab registered last. The pane
 *  id remains a fallback for legacy registrations keyed by pane. */
export function resolveActiveController(): EditorController | null {
  const active = getAppRuntime()?.workspace.activeLeaf;
  const editors = getEditorControllerRegistry();
  if (!active || !editors) return null;
  return (
    editors.get(active.id) ?? editors.get(paneIdOfLeaf(active)) ?? null
  );
}

/** The active pane's active tab projection, or null when no leaf is active. */
export function resolveActiveTab(): LeafTabModel | null {
  const active = getAppRuntime()?.workspace.activeLeaf;
  return active ? leafToTabModel(active) : null;
}

function clearStats(): void {
  const status = useEditorStatusStore.getState();
  status.setDocStats(null);
  status.setSelectionStats(null);
}

/**
 * Republish the editor-focused keybinding context and status-bar stats from
 * the current active leaf. Called by the shell host on every workspace
 * change while the imperative runtime is live.
 */
export function refreshEditorContext(): void {
  const controller = resolveActiveController();
  keybindingService.updateContext({
    [ContextKey.EditorFocused]: controller !== null,
  });
  if (controller) controller.refreshStatusStats();
  else clearStats();
}

/**
 * Derives keybinding contexts from the active-editor authority. ONE owner
 * writes the context flags — mount/unmount writes from per-pane hooks were
 * owner-unsafe (closing pane B would clear the flag while pane A was live).
 *
 * Subscribes to the controller registry and to the live workspace.
 */
export function startEditorContextSync(): () => void {
  const editors = getEditorControllerRegistry();
  const unsubRegistry = editors
    ? editors.subscribe(refreshEditorContext)
    : () => {};

  const runtime = getAppRuntime();
  const unsubWorkspace = runtime
    ? runtime.workspace.subscribe(refreshEditorContext)
    : null;

  refreshEditorContext();

  return () => {
    unsubRegistry();
    unsubWorkspace?.();
  };
}
