import { useCallback, useRef, useState } from "react";
import type { RefObject } from "react";
import { useEventListener } from "@workspace/utils";
import { useViewServices } from "@workspace/views";
import {
  mutateBaseProperties,
  type MutateBasePropertiesResult,
  type NotePropertyMutation,
  type PropertyMutationOp,
  type PropertyUndoPayload,
} from "../lib/commands";
import { isMutableProperty } from "../lib/formatCell";

const MAX_UNDO_DEPTH = 50;

export interface UsePropertyMutationOptions {
  containerRef?: RefObject<HTMLElement | null>;
  onRefresh?: () => Promise<void>;
  onNotice?: (message: string | null) => void;
}

export interface PropertyMutationActions {
  mutate: (mutations: NotePropertyMutation[]) => Promise<MutateBasePropertiesResult | null>;
  mutateCell: (rowPath: string, propertyId: string, op: PropertyMutationOp) => Promise<void>;
  dropToGroup: (
    groupByProp: string | null,
    rowPath: string,
    groupKey: string,
    moveToFolder?: (sourcePath: string, targetFolderPath: string) => Promise<unknown>,
  ) => void;
  undo: () => Promise<boolean>;
  redo: () => Promise<boolean>;
  canUndo: boolean;
  canRedo: boolean;
  isMutating: boolean;
  resetHistory: () => void;
}

function syncOpenTabs(
  mutatedPaths: readonly string[],
  services: ReturnType<typeof useViewServices>,
): void {
  const openPaths = services.getOpenTabPaths?.();
  if (!openPaths || openPaths.size === 0) return;
  const affectedOpenPaths = Array.from(new Set(mutatedPaths)).filter((path) =>
    openPaths.has(path),
  );
  if (affectedOpenPaths.length === 0) return;
  for (const path of affectedOpenPaths) {
    window.dispatchEvent(new CustomEvent("basalt:reload-note", { detail: { path } }));
  }
  services.emitLifecycleEvent?.("base:property-mutated", {
    paths: affectedOpenPaths,
  });
}

/**
 * Single & batch frontmatter property mutator backed by Rust `mutate_base_properties`,
 * with key-scoped undo/redo and open-tab coordination.
 */
export function usePropertyMutation({
  containerRef,
  onRefresh,
  onNotice,
}: UsePropertyMutationOptions = {}): PropertyMutationActions {
  const services = useViewServices();
  const undoStackRef = useRef<PropertyUndoPayload[][]>([]);
  const redoStackRef = useRef<PropertyUndoPayload[][]>([]);
  const [undoCount, setUndoCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);
  const [isMutating, setIsMutating] = useState(false);

  const syncStackCounts = useCallback(() => {
    setUndoCount(undoStackRef.current.length);
    setRedoCount(redoStackRef.current.length);
  }, []);

  const resetHistory = useCallback(() => {
    undoStackRef.current = [];
    redoStackRef.current = [];
    syncStackCounts();
  }, [syncStackCounts]);

  const mutate = useCallback(
    async (
      mutations: NotePropertyMutation[],
    ): Promise<MutateBasePropertiesResult | null> => {
      if (mutations.length === 0) return null;
      setIsMutating(true);
      try {
        const result = await mutateBaseProperties({ mutations });
        if (result.undoEntries.length > 0) {
          undoStackRef.current = [
            ...undoStackRef.current.slice(-(MAX_UNDO_DEPTH - 1)),
            result.undoEntries,
          ];
          redoStackRef.current = [];
          syncStackCounts();
        }
        if (result.bodyTagsReadOnly.length > 0) {
          const count = result.bodyTagsReadOnly.length;
          onNotice?.(
            `Updated frontmatter tags (${count} note${count === 1 ? "" : "s"} also contain read-only inline #tags in the note body).`,
          );
        }
        syncOpenTabs(
          mutations.map((entry) => entry.path),
          services,
        );
        await onRefresh?.();
        return result;
      } catch (err) {
        onNotice?.(err instanceof Error ? err.message : String(err));
        return null;
      } finally {
        setIsMutating(false);
      }
    },
    [onNotice, onRefresh, services, syncStackCounts],
  );

  const undo = useCallback(async (): Promise<boolean> => {
    const entries = undoStackRef.current.pop();
    if (!entries || entries.length === 0) return false;
    setIsMutating(true);
    try {
      const inverseMutations: NotePropertyMutation[] = [...entries]
        .reverse()
        .map((entry) => ({
          path: entry.path,
          property: entry.key,
          op:
            entry.previousValue != null
              ? { op: "set", value: entry.previousValue }
              : { op: "clear" },
        }));
      await mutateBaseProperties({ mutations: inverseMutations });
      redoStackRef.current = [
        ...redoStackRef.current.slice(-(MAX_UNDO_DEPTH - 1)),
        entries,
      ];
      syncStackCounts();
      syncOpenTabs(
        entries.map((entry) => entry.path),
        services,
      );
      await onRefresh?.();
      return true;
    } catch (err) {
      undoStackRef.current.push(entries);
      syncStackCounts();
      onNotice?.(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setIsMutating(false);
    }
  }, [onNotice, onRefresh, services, syncStackCounts]);

  const redo = useCallback(async (): Promise<boolean> => {
    const entries = redoStackRef.current.pop();
    if (!entries || entries.length === 0) return false;
    setIsMutating(true);
    try {
      const forwardMutations: NotePropertyMutation[] = entries.map((entry) => ({
        path: entry.path,
        property: entry.key,
        op:
          entry.newValue != null
            ? { op: "set", value: entry.newValue }
            : { op: "clear" },
      }));
      await mutateBaseProperties({ mutations: forwardMutations });
      undoStackRef.current = [
        ...undoStackRef.current.slice(-(MAX_UNDO_DEPTH - 1)),
        entries,
      ];
      syncStackCounts();
      syncOpenTabs(
        entries.map((entry) => entry.path),
        services,
      );
      await onRefresh?.();
      return true;
    } catch (err) {
      redoStackRef.current.push(entries);
      syncStackCounts();
      onNotice?.(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setIsMutating(false);
    }
  }, [onNotice, onRefresh, services, syncStackCounts]);

  useEventListener(window, "keydown", (event) => {
    if (!containerRef || !(event instanceof KeyboardEvent)) return;
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "z") {
      return;
    }
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable)
    ) {
      return;
    }
    const container = containerRef.current;
    if (!container || (target && target !== document.body && !container.contains(target))) {
      return;
    }
    if (event.shiftKey) {
      if (redoStackRef.current.length > 0) {
        event.preventDefault();
        void redo();
      }
    } else if (undoStackRef.current.length > 0) {
      event.preventDefault();
      void undo();
    }
  });

  const mutateCell = useCallback(
    async (rowPath: string, propertyId: string, op: PropertyMutationOp) => {
      await mutate([{ path: rowPath, property: propertyId, op }]);
    },
    [mutate],
  );

  const dropToGroup = useCallback(
    (
      groupByProp: string | null,
      rowPath: string,
      groupKey: string,
      moveToFolder?: (sourcePath: string, targetFolderPath: string) => Promise<unknown>,
    ) => {
      if (!groupByProp) return;
      if (groupByProp === "file.folder") {
        if (moveToFolder) {
          void moveToFolder(rowPath, groupKey).catch((err: unknown) =>
            onNotice?.(String(err)),
          );
        }
        return;
      }
      if (!isMutableProperty(groupByProp)) return;
      const op: PropertyMutationOp =
        groupKey === ""
          ? { op: "clear" }
          : { op: "set", value: { type: "text", value: groupKey } };
      void mutate([{ path: rowPath, property: groupByProp, op }]);
    },
    [mutate, onNotice],
  );

  return {
    mutate,
    mutateCell,
    dropToGroup,
    undo,
    redo,
    canUndo: undoCount > 0,
    canRedo: redoCount > 0,
    isMutating,
    resetHistory,
  };
}
