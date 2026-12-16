import { expectSuccess } from "@workspace/platform";
import {
  useViewServices,
  getViewEndpoints,
} from "@workspace/views";
import { useRouter } from "@tanstack/react-router";
import { basename, joinPath, normalizePath } from "@workspace/utils";
import type { FileNode } from "@workspace/ui/components/file-tree";
import { useCallback, useMemo, useState } from "react";
import { useDeleteFlow } from "../lib/deleteFlow";
import { useVaultExplorerStore } from "../store/explorer";
import type { CreateNoteResult } from "../types";

type UntitledEndpoint =
  | "create_untitled_note"
  | "create_untitled_canvas"
  | "create_untitled_drawing"
  | "create_untitled_kanban"
  | "create_untitled_calendar";

const GHOST_ID = "__ghost__";

type GhostNode = FileNode & {
  parentPath?: string;
};

export interface UseVaultMutationsReturn {
  // Ghost / inline creation
  ghostNode: GhostNode | null;
  createNoteInline: (opts?: { parentPath?: string; depth?: number }) => void;
  createFolderInline: (opts?: { parentPath?: string; depth?: number }) => void;
  clearGhost: () => void;
  // Inline rename (tree context-menu)
  /**
   * Node currently in rename mode (`isEditing`) — shown instead of the
   * regular row so the user can type a new name in place.
   */
  renamingNode: GhostNode | null;
  startRename: (node: GhostNode) => void;
  clearRename: () => void;
  // Note / folder creation (typed query backed)
  createNote: (
    name: string,
    parent?: string,
  ) => Promise<CreateNoteResult | null>;
  createUntitledNote: (parent?: string) => Promise<CreateNoteResult | null>;
  createUntitledCanvas: (parent?: string) => Promise<CreateNoteResult | null>;
  createUntitledDrawing: (parent?: string) => Promise<CreateNoteResult | null>;
  createUntitledKanban: (parent?: string) => Promise<CreateNoteResult | null>;
  createUntitledCalendar: (parent?: string) => Promise<CreateNoteResult | null>;
  createFolder: (name: string, parent?: string) => Promise<string | null>;
  movePaths: (
    sourcePaths: string[],
    destinationPath?: string,
  ) => Promise<boolean>;
  // Delete
  isDeleteConfirmOpen: boolean;
  setDeleteConfirmOpen: (open: boolean) => void;
  pendingDeletePaths: string[];
  pendingDeletePath: string | null;
  pendingDeleteNames: string[];
  pendingDeleteName: string;
  requestDelete: (path: string, name: string) => void;
  requestDeleteMany: (items: Array<{ path: string; name: string }>) => void;
  confirmDelete: () => Promise<boolean>;
  // Vault-level actions
  isIndexing: boolean;
  status: string | null;
  setStatus: (msg: string | null) => void;
  pickAndSetVault: () => Promise<void>;
  reindexVault: () => Promise<void>;
  createNewVault: (parentPath: string, name: string) => Promise<boolean>;
  getDefaultVaultParent: () => Promise<string | null>;
  pickVaultParent: () => Promise<string | null>;
  // Shared
  error: string | null;
  isLoading: boolean;
}

export interface UseVaultMutationsOptions {
  /** Cross-layer vault switch (pre-drain + session swap). Owned by `shared/`:
   *  a feature must never swap the session behind the drain's back. */
  onSwitchVault: (path: string) => Promise<boolean>;
}

export function useVaultMutations({
  onSwitchVault,
}: UseVaultMutationsOptions): UseVaultMutationsReturn {
  const viewServices = useViewServices();
  const endpoints = viewServices.endpoints ?? getViewEndpoints();
  const runPathMove = viewServices.runPathMove;
  const router = useRouter();
  const ghostNode = useVaultExplorerStore((s) => s.ghostNode);
  const setGhostNode = useVaultExplorerStore((s) => s.setGhostNode);
  const renamingNode = useVaultExplorerStore((s) => s.renamingNode);
  const setRenamingNode = useVaultExplorerStore((s) => s.setRenamingNode);

  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isIndexing, setIsIndexing] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const {
    isDeleteConfirmOpen,
    setDeleteConfirmOpen,
    pendingDeletePaths,
    pendingDeletePath,
    pendingDeleteNames,
    pendingDeleteName,
    requestDelete,
    requestDeleteMany,
    confirmDelete,
  } = useDeleteFlow({ setIsLoading, setError });

  // Vault-level actions — pick a new vault folder / full re-index. Both
  // re-run the route loader so the fresh boot result (with new tree)
  // propagates through props.
  const pickAndSetVault = useCallback(async () => {
    try {
      const chosen = expectSuccess(
        await endpoints.hostCommands.open_vault_dialog(),
      );
      if (!chosen) return;

      setIsIndexing(true);
      setStatus("Indexing vault…");

      // `switchVaultOrchestrated` swallows its own errors and reports via the
      // boolean, so a failed open must be surfaced here or the splash/status
      // bar silently returns to idle.
      if (!(await onSwitchVault(chosen))) {
        setStatus("Failed to open vault");
        return;
      }
      setStatus(null);
    } catch (err) {
      console.error("[useVaultMutations] set_vault failed:", err);
      setStatus(`Error: ${String(err)}`);
    } finally {
      setIsIndexing(false);
    }
  }, [onSwitchVault, endpoints]);

  const reindexVault = useCallback(async () => {
    try {
      setIsIndexing(true);
      setStatus("Re-indexing…");

      // Fire-and-forget on the Rust side: the rebuild runs on the indexer
      // lane (a sync walk here would freeze the renderer) and reports
      // through the vault://indexing-progress / -complete events.
      await endpoints.queries.reindex_vault().then(expectSuccess);

      await router.invalidate();
      setStatus(null);
    } catch (err) {
      console.error("[useVaultMutations] reindex_vault failed:", err);
      setStatus(`Re-index error: ${String(err)}`);
    } finally {
      setIsIndexing(false);
    }
  }, [router, endpoints]);

  const getDefaultVaultParent = useCallback(async () => {
    try {
      return await endpoints.queries
        .get_default_vault_parent()
        .then(expectSuccess);
    } catch {
      return null;
    }
  }, [endpoints]);

  const pickVaultParent = useCallback(async () => {
    return expectSuccess(
      await endpoints.hostCommands.open_vault_dialog({
        title: "Choose location for new vault",
      }),
    );
  }, [endpoints]);

  const createNewVault = useCallback(
    async (parentPath: string, name: string) => {
      try {
        setIsIndexing(true);
        setStatus("Creating and initializing vault…");

        await endpoints.queries
          .create_new_vault({
            parent_path: parentPath,
            name,
          })
          .then(expectSuccess);

        await router.invalidate();
        setStatus(null);
        return true;
      } catch (err) {
        console.error("[useVaultMutations] create_new_vault failed:", err);
        setStatus(`Error: ${String(err)}`);
        throw err;
      } finally {
        setIsIndexing(false);
      }
    },
    [router, endpoints],
  );

  const createNoteInline = useCallback(
    (opts?: { parentPath?: string; depth?: number }) => {
      setGhostNode({
        id: GHOST_ID,
        name: "",
        isFolder: false,
        depth: opts?.depth ?? 0,
        parentPath: opts?.parentPath,
        isEditing: true,
      });
      setError(null);
    },
    [setGhostNode],
  );

  const createFolderInline = useCallback(
    (opts?: { parentPath?: string; depth?: number }) => {
      setGhostNode({
        id: GHOST_ID,
        name: "",
        isFolder: true,
        depth: opts?.depth ?? 0,
        parentPath: opts?.parentPath,
        isEditing: true,
      });
      setError(null);
    },
    [setGhostNode],
  );

  const clearGhost = useCallback(() => {
    setGhostNode(null);
  }, [setGhostNode]);

  const startRename = useCallback(
    (node: GhostNode) => {
      setRenamingNode({ ...node, isEditing: true });
      setError(null);
    },
    [setRenamingNode],
  );

  const clearRename = useCallback(() => {
    setRenamingNode(null);
  }, [setRenamingNode]);

  const createNote = useCallback(
    async (name: string, parent?: string): Promise<CreateNoteResult | null> => {
      setError(null);
      setIsLoading(true);
      try {
        return await endpoints.queries
          .create_note({
            name,
            parent: parent ?? null,
          })
          .then(expectSuccess);
      } catch (err) {
        setError(String(err));
        return null;
      } finally {
        setIsLoading(false);
      }
    },
    [endpoints],
  );

  const createUntitled = useCallback(
    (command: UntitledEndpoint) =>
      async (parent?: string): Promise<CreateNoteResult | null> => {
        setError(null);
        setIsLoading(true);
        try {
          return await endpoints.queries[command]({
            parent: parent ?? null,
          }).then(expectSuccess);
        } catch (err) {
          setError(String(err));
          return null;
        } finally {
          setIsLoading(false);
        }
      },
    [endpoints],
  );
  const createUntitledNote = createUntitled("create_untitled_note");
  const createUntitledCanvas = createUntitled("create_untitled_canvas");
  const createUntitledDrawing = createUntitled("create_untitled_drawing");
  const createUntitledKanban = createUntitled("create_untitled_kanban");
  const createUntitledCalendar = createUntitled("create_untitled_calendar");
  const createFolder = useCallback(
    async (name: string, parent?: string): Promise<string | null> => {
      setError(null);
      setIsLoading(true);
      try {
        const result = await endpoints.queries
          .create_folder({ name, parent: parent ?? null })
          .then(expectSuccess);
        return typeof result === "string" ? result : null;
      } catch (err) {
        setError(String(err));
        return null;
      } finally {
        setIsLoading(false);
      }
    },
    [endpoints],
  );

  const movePaths = useCallback(
    async (sourcePaths: string[], destinationPath?: string) => {
      if (sourcePaths.length === 0) return false;
      setIsLoading(true);
      setError(null);
      try {
        const moves = sourcePaths.map((source) => ({
          from: source,
          to: normalizePath(
            destinationPath
              ? joinPath(destinationPath, basename(source))
              : basename(source),
          ),
        }));
        const applyMove = async () => {
          await endpoints.queries
            .move_paths({
              source_paths: sourcePaths,
              destination_rel_path: destinationPath ?? null,
            })
            .then(expectSuccess);
          return moves;
        };
        if (runPathMove) await runPathMove(applyMove);
        else await applyMove();
        return true;
      } catch (err) {
        setError(String(err));
        return false;
      } finally {
        setIsLoading(false);
      }
    },
    [endpoints, runPathMove],
  );

  // Published into the vault workspace port: stable identity keeps dock views asleep.
  return useMemo(
    () => ({
      ghostNode,
      createNoteInline,
      createFolderInline,
      clearGhost,
      renamingNode,
      startRename,
      clearRename,
      createNote,
      createUntitledNote,
      createUntitledCanvas,
      createUntitledDrawing,
      createUntitledKanban,
      createUntitledCalendar,
      createFolder,
      movePaths,
      isDeleteConfirmOpen,
      setDeleteConfirmOpen,
      pendingDeletePaths,
      pendingDeletePath,
      pendingDeleteNames,
      pendingDeleteName:
        pendingDeleteName ??
        (pendingDeleteNames.length > 1
          ? `${pendingDeleteNames.length} items`
          : (pendingDeleteNames[0] ?? "")),
      requestDelete,
      requestDeleteMany,
      confirmDelete,
      isIndexing,
      status,
      setStatus,
      pickAndSetVault,
      reindexVault,
      createNewVault,
      getDefaultVaultParent,
      pickVaultParent,
      error,
      isLoading,
    }),
    [
      ghostNode,
      createNoteInline,
      createFolderInline,
      clearGhost,
      renamingNode,
      startRename,
      clearRename,
      createNote,
      createUntitledNote,
      createUntitledCanvas,
      createUntitledDrawing,
      createUntitledKanban,
      createUntitledCalendar,
      createFolder,
      movePaths,
      isDeleteConfirmOpen,
      setDeleteConfirmOpen,
      pendingDeletePaths,
      pendingDeletePath,
      pendingDeleteNames,
      pendingDeleteName,
      requestDelete,
      requestDeleteMany,
      confirmDelete,
      isIndexing,
      status,
      setStatus,
      pickAndSetVault,
      reindexVault,
      createNewVault,
      getDefaultVaultParent,
      pickVaultParent,
      error,
      isLoading,
    ],
  );
}
