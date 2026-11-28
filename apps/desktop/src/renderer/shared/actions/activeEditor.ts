/**
 * activeEditor — the cross-feature "which editor is active" authority.
 *
 * VS Code model, adapted: commands, keybinding actions, and context
 * derivation never capture a per-pane editor at registration time. They
 * resolve the ACTIVE editor here, at execution time, from two sources of
 * truth that already exist:
 *   - `tabsStore.activePaneId` — the focused pane (set by LeafPane focus)
 *   - `editorControllerRegistry` — paneId → EditorController (set on mount)
 *
 * This file sits in shared/ because it wires features/editor + features/tabs
 * together at the shell boundary: keybinding context and status-bar refresh
 * follow the focused pane.
 */
import { ContextKey, keybindingService } from "@workspace/keybindings";
import {
  editorControllerRegistry,
  useEditorStatusStore,
} from "../../features/editor";
import type { EditorController } from "../../features/editor";
import { selectActiveTab, useTabsStore, type TabModel } from "../../features/tabs";

/** The controller of the currently active pane, or null when it isn't an
 *  editor pane (or isn't mounted yet). */
export function resolveActiveController(): EditorController | null {
  const { activePaneId } = useTabsStore.getState();
  if (!activePaneId) return null;
  return editorControllerRegistry.get(activePaneId) ?? null;
}

/** The active pane's active tab, or null when there's no open note. */
export function resolveActiveTab(): TabModel | null {
  return selectActiveTab(useTabsStore.getState());
}

/**
 * Derives keybinding contexts from the active-editor authority. ONE owner
 * writes the context flags — mount/unmount writes from per-pane hooks were
 * owner-unsafe (closing pane B would clear the flag while pane A was live).
 *
 * Subscribes to both the controller registry (pane mounts/disappear) and the
 * tabs store's `activePaneId` (focus moves between panes). Returns the
 * unsubscribe — call once from the shell.
 */
export function startEditorContextSync(): () => void {
  const clearStats = () => {
    const status = useEditorStatusStore.getState();
    status.setDocStats(null);
    status.setSelectionStats(null);
  };

  const sync = () => {
    const controller = resolveActiveController();
    keybindingService.updateContext({
      [ContextKey.EditorFocused]: controller !== null,
    });
    // The status bar follows the focused editor: ask it to republish its
    // counts when focus or the active tab moves, clearing statistics from the
    // pane that was focused before.
    if (controller) controller.refreshStatusStats();
    else clearStats();
  };

  const unsubRegistry = editorControllerRegistry.subscribe(sync);

  let lastPaneId = useTabsStore.getState().activePaneId;
  let lastTabPath = resolveActiveTab()?.path;
  const unsubTabs = useTabsStore.subscribe(() => {
    const currentPath = resolveActiveTab()?.path;

    if (useTabsStore.getState().activePaneId !== lastPaneId) {
      // Pane focus moved: the old counts describe another note, and the
      // newly focused controller republishes its own immediately.
      lastPaneId = useTabsStore.getState().activePaneId;
      lastTabPath = currentPath;
      clearStats();
      sync();
      return;
    }

    if (currentPath !== lastTabPath) {
      // A different note is becoming active; the controller's showTab fills
      // the counts once (and only when) that document is on screen.
      lastTabPath = currentPath;
      clearStats();
    }
  });
  sync();

  return () => {
    unsubRegistry();
    unsubTabs();
  };
}
