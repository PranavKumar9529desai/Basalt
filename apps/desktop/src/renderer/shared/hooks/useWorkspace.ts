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
 * WorkspaceLayout, which also exports it for the view-service adapters.
 */
import { useCallback, useMemo } from "react";
import { expectSuccess, queries } from "@workspace/platform";
import type { OpenNoteOptions, RenameResult } from "@workspace/views";
import type { TabModel } from "../../features/tabs";
import { useTabsStore } from "../../features/tabs";
import { resolveActiveTab } from "../actions/activeEditor";
import type { FlatTreeNode } from "../../features/vault";
import type { LeafMode } from "@workspace/utils";
import { useVaultController } from "../../features/vault";
import type { UseVaultMutationsReturn } from "../../features/vault";
import { basename, isMarkdownPath } from "@workspace/ui";
import { folderUriFor, joinPath, segmentsOf } from "@workspace/utils";
import { repointPaths, type PathMove } from "../actions/repointPaths";
import { useActiveNote } from "./useActiveNote";

interface NoteSelection {
  path: string;
  name: string;
  /** Transient: enter the note's title-rename flow on open (note creation). */
  renameOnOpen?: boolean;
  /** Where the open lands; instant-creates ask for a new tab. */
  mode?: LeafMode;
}

interface EditorInterface {
  activeNoteTab?: TabModel | null;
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
}: Props) {
  // Destructure stable action references so inline callbacks stay stable.
  const { closeTab, activeNoteTab } = editor;
  const activeNote = useActiveNote();

  // loadNote goes through the same openNote dispatch as tree clicks, so no vault
  // open path can reach a tab without facts → route.
  const loadNote = useCallback(
    async (note: NoteSelection) => {
      await openNote(note.path, {
        renameOnOpen: note.renameOnOpen,
        mode: note.mode,
      });
    },
    [openNote],
  );

  // closeNote — single pane, just close the tab directly.
  const closeNote = useCallback(() => {
    const tab = activeNoteTab ?? resolveActiveTab();
    if (!tab) return;
    closeTab(tab.id, { force: true });
  }, [activeNoteTab, closeTab]);

  // onFileOpen only forwards to the single openNote dispatch (tree clicks).
  const onFileOpen = useCallback(
    (node: FlatTreeNode, mode: LeafMode) => {
      const targetPath =
        node.kind === "folder" ? folderUriFor(node.path) : node.path;
      void openNote(targetPath, { mode }).catch((err) =>
        console.error("[open] failed:", err),
      );
    },
    [openNote],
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

  // Cut/paste move. The backend move runs inside the seam, after dirty buffers
  // are flushed, and the seam performs the repoint and tree refresh once.
  const handlePathsMoved = useCallback(
    async (
      sourcePaths: string[],
      destinationPath: string,
    ): Promise<boolean> => {
      const moves: PathMove[] = [];
      for (const tab of Object.values(useTabsStore.getState().tabs)) {
        const source = sourcePaths.find((path) => {
          const from = segmentsOf(path);
          const tabSegments = segmentsOf(tab.path);
          return (
            from.length > 0 &&
            from.length <= tabSegments.length &&
            from.every((segment, index) => tabSegments[index] === segment)
          );
        });
        if (!source) continue;
        const suffix =
          segmentsOf(tab.path).slice(segmentsOf(source).length).join("/") ||
          basename(source);
        moves.push({
          from: tab.path,
          to: joinPath(destinationPath, suffix),
        });
      }
      let moved = false;
      await repointPaths(async () => {
        moved = await mutations.movePaths(sourcePaths, destinationPath);
        return moved ? moves : [];
      }, refreshTree);
      return moved;
    },
    [mutations, refreshTree],
  );

  // Both rename entry points (tree context-menu + inline title) route through
  // one seam so a new caller cannot skip the flush-before-move ordering.
  const renameAndRepoint = useCallback(
    async (
      oldPath: string,
      invokeRename: () => Promise<RenameNodeResult>,
    ): Promise<RenameResult> => {
      try {
        let result!: RenameNodeResult;
        await repointPaths(async () => {
          result = await invokeRename();
          const moves: PathMove[] = [{ from: oldPath, to: result.path }];
          if (result.moved) {
            moves.push(...result.moved.map(([from, to]) => ({ from, to })));
          }
          return moves;
        }, refreshTree);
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
      const result = await renameAndRepoint(target.path, () =>
        isNote
          ? queries
              .rename_note({
                path: target.path,
                new_name: newName,
              })
              .then(expectSuccess)
          : queries
              .rename_path({
                path: target.path,
                new_name: newName,
              })
              .then(expectSuccess),
      );
      if (result.ok && target.isFolder) openFolder(result.path);
      return result;
    },
    [renameAndRepoint, openFolder],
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

    // Close by path match: a moved tab keeps its id while the repoint seam
    // changes its path, so an id never names a path.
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
      return renameAndRepoint(tab.path, () =>
        queries
          .rename_note({
            path: tab.path,
            new_name: newName,
          })
          .then(expectSuccess),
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
