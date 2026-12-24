import { expectSuccess } from "@workspace/platform";
import { getViewEndpoints } from "@workspace/views";
import { useViewServices } from "@workspace/views/react";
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
  // Shared
  error: string | null;
  isLoading: boolean;
}

export function useVaultMutations(): UseVaultMutationsReturn {
  const viewServices = useViewServices();
  const endpoints = viewServices.endpoints ?? getViewEndpoints();
  const runPathMove = viewServices.runPathMove;
  const ghostNode = useVaultExplorerStore((s) => s.ghostNode);
  const setGhostNode = useVaultExplorerStore((s) => s.setGhostNode);
  const renamingNode = useVaultExplorerStore((s) => s.renamingNode);
  const setRenamingNode = useVaultExplorerStore((s) => s.setRenamingNode);

  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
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
      error,
      isLoading,
    ],
  );
}
