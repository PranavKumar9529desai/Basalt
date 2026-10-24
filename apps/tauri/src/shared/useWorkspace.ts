/**
 * useWorkspace — Cross-feature orchestrator.
 *
 * Architecture: This hook owns ALL cross-feature wiring between vault, tabs,
 * editor, and settings. It reads from multiple feature stores and composes
 * their APIs into higher-level operations (e.g., "open a file in the
 * editor" = vault node click → openNote dispatch → registered view or OS).
 *
 * This lives in `shared/` (not `features/`) because it imports from
 * multiple features — vault, tabs, editor, and settings. Features must
 * never import from each other directly; cross-feature composition
 * belongs here or in `app-shell/`.
 *
 * Callers pass in raw feature data (treeNodes, visibleNodes, vaultPath)
 * and editor interface callbacks. This hook returns composed controller
 * actions and UI state for the shell to render. Consume it via
 * useAppContext() — never instantiate a second time.
 */
import { useCallback, useMemo } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { OpenNoteOptions, RenameResult } from "@workspace/views";
import type { TabModel } from "../features/tabs";
import { useTabsStore } from "../features/tabs";
import { editorControllerRegistry } from "../features/editor";
import type { FlatTreeNode, OptimisticTreeAction } from "../features/vault";
import { useVaultController } from "../features/vault";
import type { UseVaultMutationsReturn } from "../features/vault";
import { isMarkdownPath } from "@workspace/ui";
import { useSetting } from "../features/settings";

interface NoteSelection {
  path: string;
  name: string;
  /** Transient: enter the note's title-rename flow on open (note creation). */
  renameOnOpen?: boolean;
}

interface EditorInterface {
  activeNote: NoteSelection | null;
  activeNoteTab: TabModel | null;
  closeTab: (tabId: string, opts: { force: boolean }) => void;
}

/** Backend rename result; moved paths are vault-relative old/new pairs. */
interface RenameNodeResult {
  path: string;
  name: string;
  updated_files: string[];
  moved?: Array<[string, string]>;
}

/** A tree item targeted for rename (see `RenameTarget` in the vault feature). */
interface RenameNodeTarget {
  path: string;
  name: string;
  isFolder: boolean;
}

interface Props {
  vaultPath: string | null;
  treeNodes: FlatTreeNode[];
  visibleNodes: FlatTreeNode[];
  openFolder: (id: string) => void;
  toggleFolder: (id: string) => void;
  refreshTree: () => Promise<void>;
  openNote: (path: string, options?: OpenNoteOptions) => Promise<string | null>;
  editor: EditorInterface;
  mutations: UseVaultMutationsReturn;
  applyOptimisticAction?: (action: OptimisticTreeAction) => void;
}

export function useWorkspace({
  vaultPath,
  treeNodes,
  visibleNodes,
  openFolder,
  toggleFolder,
  refreshTree,
  openNote,
  editor,
  mutations,
  applyOptimisticAction,
}: Props) {
  // Destructure stable action references so inline callbacks stay stable.
  const {
    closeTab,
    activeNoteTab,
    activeNote,
  } = editor;

  const tabClickOpenBehavior = useSetting("tabClickOpenBehavior");

  // loadNote goes through the same openNote dispatch as tree clicks, so no vault
  // open path can reach a tab without facts → route.
  const loadNote = useCallback(
    async (note: NoteSelection) => {
      await openNote(note.path, { renameOnOpen: note.renameOnOpen });
    },
    [openNote],
  );

  // closeNote — single pane, just close the tab directly.
  const closeNote = useCallback(() => {
    const tab = activeNoteTab;
    if (!tab) return;
    closeTab(tab.id, { force: true });
  }, [activeNoteTab, closeTab]);

  // onFileOpen only forwards to the single openNote dispatch (tree clicks).
  const onFileOpen = useCallback(
    (node: FlatTreeNode, mode: "preview" | "pinned") => {
      const effectiveMode =
        tabClickOpenBehavior === "vscode" ? mode : tabClickOpenBehavior;
      void openNote(node.path, {
        mode: effectiveMode === "pinned" ? "pinned" : "preview",
      }).catch((err) => console.error("[open] failed:", err));
    },
    [openNote, tabClickOpenBehavior],
  );

  // Memoize the editor object so it doesn't cause useVaultController to
  // recreate its callbacks when the reference changes but the values don't.
  const vaultControllerEditor = useMemo(
    () => ({
      selected: activeNote
        ? {
            name: activeNote.name,
            path: activeNote.path,
          }
        : null,
      loadNote,
      closeNote,
    }),
    [activeNote, loadNote, closeNote],
  );

  // Repoint open tabs after a move/paste. Tab ids are stable; only path
  // and title change, so leaf EditorState caches (keyed by id) — including
  // unsaved edits in dirty tabs — survive the move.
  const handlePathsMoved = useCallback(
    (sourcePaths: string[], destinationPath: string) => {
      const state = useTabsStore.getState();
      const moves: Array<{ from: string; to: string }> = [];
      for (const tab of Object.values(state.tabs)) {
        const source = sourcePaths.find(
          (path) => tab.path === path || tab.path.startsWith(`${path}/`),
        );
        if (!source) continue;
        const suffix =
          tab.path.slice(source.length) || `/${source.split("/").pop()}`;
        moves.push({
          from: tab.path,
          to: `${destinationPath}${suffix}`.replace(/^\/+/, ""),
        });
      }
      if (moves.length > 0) {
        // Re-key the editor caches BEFORE the store repoints tabs: the repoint
        // bumps persistVersion, which runs prune synchronously, and prune would
        // otherwise drop the old path's cached document.
        editorControllerRegistry.rekeyPaths(moves);
        state.updateTabPaths(moves);
      }
    },
    [],
  );

  // Shared rename-and-repoint: invoke the backend rename, refresh the tree,
  // repoint any open tabs tracking the renamed path, and return the result.
  // Both rename entry points (tree context-menu + inline title) route through
  // this so the refresh/repoint logic lives in one place.
  const renameAndRepoint = useCallback(
    async (
      oldPath: string,
      invokeRename: () => Promise<RenameNodeResult>,
    ): Promise<RenameResult> => {
      try {
        // Flush the document BEFORE the move lands: afterwards the old path no
        // longer resolves, so a pending autosave would fail against a dead path
        // (or be captured against the wrong one) and strand the edits.
        await editorControllerRegistry.flushPathIfDirty(oldPath);
        const result = await invokeRename();
        const state = useTabsStore.getState();
        const moves: Array<{ from: string; to: string }> = [
          { from: oldPath, to: result.path },
        ];
        if (result.moved) {
          moves.push(...result.moved.map(([from, to]) => ({ from, to })));
        }
        if (moves.length > 0) {
          // Cache re-key first (see handlePathsMoved): this also moves the
          // pending save bookkeeping off the dead path.
          editorControllerRegistry.rekeyPaths(moves);
          state.updateTabPaths(moves);
        }
        // The rename already happened on disk; a failed tree refresh must not
        // leave tabs and editor caches pointing at the dead path.
        await refreshTree().catch((error) => {
          console.error(
            "[rename] tree refresh failed after a successful move:",
            error,
          );
        });
        return { ok: true, path: result.path };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { ok: false, error: message };
      }
    },
    [refreshTree],
  );

  // Tree context-menu rename: notes go through rename_note (wikilink rewrite
  // by stem); folders and attachments through rename_path (folder renames
  // rewrite vault-relative path links and move every nested document). After
  // the backend returns, refresh the tree, repoint any open tab tracking the
  // renamed path (`moved` covers every document that relocated), and open the
  // freshly-named folder so the tree lands on the renamed item.
  const renameNode = useCallback(
    async (
      target: RenameNodeTarget,
      newName: string,
    ): Promise<RenameResult> => {
      const isNote = !target.isFolder && isMarkdownPath(target.name);
      const parts = target.path.split("/");
      parts.pop();
      const parentDir = parts.join("/");
      const newPath = parentDir ? `${parentDir}/${newName}` : newName;
      applyOptimisticAction?.({
        type: "rename",
        oldPath: target.path,
        newPath,
        newName,
      });
      const result = await renameAndRepoint(
        target.path,
        () =>
          isNote
            ? invoke<RenameNodeResult>("rename_note", {
                path: target.path,
                newName,
              })
            : invoke<RenameNodeResult>("rename_path", {
                path: target.path,
                newName,
              }),
      );
      if (result.ok && target.isFolder) openFolder(result.path);
      return result;
    },
    [renameAndRepoint, openFolder, applyOptimisticAction],
  );

  const controller = useVaultController({
    treeNodes,
    visibleNodes,
    vaultPath,
    editor: vaultControllerEditor,
    mutations,
    openFolder,
    toggleFolder,
    refreshTree,
    onFileOpen,
    onPathsMoved: handlePathsMoved,
    onRenameNode: renameNode,
  });

  // Destructure so the callback depends on the stable method, not the
  // controller object (which is re-created every render by design).
  const { handleConfirmDelete } = controller;
  const handleConfirmDeleteWithTabs = useCallback(async () => {
    const deletedPaths = [...mutations.pendingDeletePaths];
    await handleConfirmDelete();

    // Close by path match, not id derivation: tab ids can be stale after a
    // move repointed paths in place (updateTabPaths keeps original ids).
    const state = useTabsStore.getState();
    for (const tab of Object.values(state.tabs)) {
      if (deletedPaths.includes(tab.path)) {
        state.closeTab(tab.id, { force: true });
      }
    }
  }, [handleConfirmDelete, mutations.pendingDeletePaths]);

  // Inline-title rename: invoke the Rust rename (rewrites wikilinks in other
  // notes), refresh the tree so the new name appears, and repoint the tab's
  // path in place (id stays stable → leaf editor caches and dirty state
  // survive). Rename results and tabs carry only vault-relative paths.
  const renameNote = useCallback(
    async (
      tab: { id: string; path: string },
      newName: string,
    ): Promise<RenameResult> => {
      return renameAndRepoint(
        tab.path,
        () =>
          invoke<RenameNodeResult>("rename_note", {
            path: tab.path,
            newName,
          }),
      );
    },
    [renameAndRepoint],
  );

  return {
    controller,
    mutations,
    contextMenu: controller.contextMenu,
    selection: controller.selection,
    handleConfirmDeleteWithTabs,
    renameNote,
    renameNode,
  };
}
