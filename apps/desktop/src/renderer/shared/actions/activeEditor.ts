/**
 * activeEditor — the cross-feature "which editor is active" authority.
 *
 * VS Code model, adapted: commands, keybinding actions, and context
 * derivation never capture a per-pane editor at registration time. They
 * resolve the ACTIVE editor here, at execution time.
 *
 * Live resolution reads the imperative `Workspace` registered at boot
 * (`app.workspace.activeLeaf`, pane id = the leaf's tab-group id, which is
 * also the id editors register under). Before boot — unit tests and
 * pre-hydration surfaces — it falls back to the legacy tabs store.
 */
import { ContextKey, keybindingService } from "@workspace/keybindings";
import {
  editorControllerRegistry,
  useEditorStatusStore,
} from "../../features/editor";
import type { EditorController } from "../../features/editor";
import {
  selectActiveTab,
  useTabsStore,
  type TabModel,
} from "../../features/tabs";
import { getAppRuntime } from "./appRuntimeRef";
import { leafToTabModel, paneIdOfLeaf } from "./workspaceLeaves";

/** The controller of the currently active pane, or null when it isn't an
 *  editor pane (or isn't mounted yet). */
export function resolveActiveController(): EditorController | null {
  const runtime = getAppRuntime();
  if (runtime) {
    const active = runtime.workspace.activeLeaf;
    if (!active) return null;
    return editorControllerRegistry.get(paneIdOfLeaf(active)) ?? null;
  }
  const { activePaneId } = useTabsStore.getState();
  if (!activePaneId) return null;
  return editorControllerRegistry.get(activePaneId) ?? null;
}

/** The active pane's active tab, or null when there's no open note. */
export function resolveActiveTab(): TabModel | null {
  const runtime = getAppRuntime();
  if (runtime) {
    const active = runtime.workspace.activeLeaf;
    return active ? leafToTabModel(active) : null;
  }
  return selectActiveTab(useTabsStore.getState());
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
 * Subscribes to the controller registry and to whichever workspace owns
 * focus (imperative tree when booted, legacy store before that).
 */
export function startEditorContextSync(): () => void {
  const unsubRegistry =
    editorControllerRegistry.subscribe(refreshEditorContext);

  const unsubTabs = useTabsStore.subscribe(() => {
    if (!getAppRuntime()) refreshEditorContext();
  });

  const runtime = getAppRuntime();
  const unsubWorkspace = runtime
    ? runtime.workspace.subscribe(refreshEditorContext)
    : null;

  refreshEditorContext();

  return () => {
    unsubRegistry();
    unsubTabs();
    unsubWorkspace?.();
  };
}
