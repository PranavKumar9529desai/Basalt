import { useCallback, useRef, useState } from "react";
import type { RefObject } from "react";
import { basename, useEventListener } from "@workspace/utils";
import { useViewServices } from "@workspace/views";
import {
  mutateBaseProperties,
  type MutateBasePropertiesResult,
  type NotePropertyMutation,
  type PropertyMutationOp,
  type PropertyUndoPayload,
} from "../lib/commands";
import { isMutableProperty } from "../lib/formatCell";
import { pathFromRowId, rowKey } from "../lib/rowIdentity";
import type { BaseCellValue, BaseRow } from "../types";

const MAX_UNDO_DEPTH = 50;

export interface UsePropertyMutationOptions {
  containerRef?: RefObject<HTMLElement | null>;
  rows?: readonly BaseRow[];
  onRefresh?: () => Promise<void>;
  onNotice?: (message: string | null) => void;
}

export interface PropertyMutationActions {
  mutate: (mutations: NotePropertyMutation[]) => Promise<MutateBasePropertiesResult | null>;
  mutateCell: (rowId: string, propertyId: string, op: PropertyMutationOp) => Promise<void>;
  dropToGroup: (
    groupByProp: string | null,
    rowId: string,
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

function getAffectedOpenPaths(
  mutatedPaths: readonly string[],
  services: ReturnType<typeof useViewServices>,
): string[] {
  const openPaths = services.getOpenTabPaths?.();
  if (!openPaths || openPaths.size === 0) return [];
  return Array.from(new Set(mutatedPaths)).filter((path) => openPaths.has(path));
}

async function flushAffectedOpenTabs(
  mutatedPaths: readonly string[],
  services: ReturnType<typeof useViewServices>,
): Promise<void> {
  if (!services.flushNoteIfDirty) return;
  const affected = getAffectedOpenPaths(mutatedPaths, services);
  if (affected.length === 0) return;
  await Promise.all(affected.map((path) => services.flushNoteIfDirty?.(path)));
}

function reloadAffectedOpenTabs(
  mutatedPaths: readonly string[],
  services: ReturnType<typeof useViewServices>,
): void {
  if (!services.reloadNote) return;
  const affected = getAffectedOpenPaths(mutatedPaths, services);
  for (const path of affected) {
    services.reloadNote(path);
  }
}

function isEmptyCellValue(value: BaseCellValue | null | undefined): boolean {
  return value == null || value.type === "null";
}

function cellValuesEqual(
  a: BaseCellValue | null | undefined,
  b: BaseCellValue | null | undefined,
): boolean {
  if (isEmptyCellValue(a) && isEmptyCellValue(b)) return true;
  if (isEmptyCellValue(a) || isEmptyCellValue(b)) return false;
  if (a!.type !== b!.type) return false;
  if (a!.type === "list" && b!.type === "list") {
    return (
      a!.items.length === b!.items.length &&
      a!.items.every((item, idx) => cellValuesEqual(item, b!.items[idx]))
    );
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Stale-line guard token for a task row: its current description cell. */
function expectedLineForRow(
  rows: readonly BaseRow[] | undefined,
  rowId: string,
): string | undefined {
  const row = rows?.find((candidate) => rowKey(candidate) === rowId);
  if (row?.line_description) return row.line_description;
  const description = row?.cells.description;
  return description?.type === "text" ? description.value : undefined;
}

/**
 * Single & batch frontmatter property mutator backed by Rust `mutate_base_properties`,
 * with key-scoped undo/redo and open-tab coordination.
 */
export function usePropertyMutation({
  containerRef,
  rows,
  onRefresh,
  onNotice,
}: UsePropertyMutationOptions = {}): PropertyMutationActions {
  const services = useViewServices();
  const undoStackRef = useRef<PropertyUndoPayload[][]>([]);
  const redoStackRef = useRef<PropertyUndoPayload[][]>([]);
  const latestRowsRef = useRef<readonly BaseRow[] | undefined>(rows);
  latestRowsRef.current = rows;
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
        const mutatedPaths = mutations.map((entry) => entry.path);
        await flushAffectedOpenTabs(mutatedPaths, services);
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
        reloadAffectedOpenTabs(mutatedPaths, services);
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

  const applyHistoryStep = useCallback(
    async (direction: "undo" | "redo"): Promise<boolean> => {
      const sourceStack = direction === "undo" ? undoStackRef : redoStackRef;
      const targetStack = direction === "undo" ? redoStackRef : undoStackRef;
      const entries = sourceStack.current[sourceStack.current.length - 1];
      if (!entries || entries.length === 0) return false;

      const currentRows = latestRowsRef.current;
      if (currentRows) {
        for (const entry of entries) {
          const row = currentRows.find((r) =>
            entry.rowId ? rowKey(r) === entry.rowId : r.path === entry.path,
          );
          if (!row) continue;
          const expected = direction === "undo" ? entry.newValue : entry.previousValue;
          if (!cellValuesEqual(row.cells[entry.key], expected)) {
            onNotice?.(
              `Cannot ${direction} "${entry.key}" on ${basename(entry.path)}: property was modified elsewhere.`,
            );
            return false;
          }
        }
      }

      sourceStack.current.pop();
      setIsMutating(true);
      try {
        const orderedEntries = direction === "undo" ? [...entries].reverse() : entries;
        const mutations: NotePropertyMutation[] = orderedEntries.map((entry) => {
          const targetValue = direction === "undo" ? entry.previousValue : entry.newValue;
          const previousValue = entry.previousValue;
          const previousText =
            previousValue?.type === "text" ? previousValue.value : undefined;
          const redoGuard =
            direction === "redo" &&
            (entry.key === "description" || entry.key === "text") &&
            previousText !== undefined
              ? previousText
              : undefined;
          return {
            path: entry.path,
            rowId: entry.rowId,
            expectedLine: redoGuard ?? entry.expectedLine,
            property: entry.key,
            op:
              targetValue != null
                ? { op: "set", value: targetValue }
                : { op: "clear" },
          };
        });
        const mutatedPaths = entries.map((entry) => entry.path);
        await flushAffectedOpenTabs(mutatedPaths, services);
        await mutateBaseProperties({ mutations });
        targetStack.current = [
          ...targetStack.current.slice(-(MAX_UNDO_DEPTH - 1)),
          entries,
        ];
        syncStackCounts();
        reloadAffectedOpenTabs(mutatedPaths, services);
        await onRefresh?.();
        return true;
      } catch (err) {
        sourceStack.current.push(entries);
        syncStackCounts();
        onNotice?.(err instanceof Error ? err.message : String(err));
        return false;
      } finally {
        setIsMutating(false);
      }
    },
    [onNotice, onRefresh, services, syncStackCounts],
  );

  const undo = useCallback(() => applyHistoryStep("undo"), [applyHistoryStep]);
  const redo = useCallback(() => applyHistoryStep("redo"), [applyHistoryStep]);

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
    async (rowId: string, propertyId: string, op: PropertyMutationOp) => {
      await mutate([
        {
          path: pathFromRowId(rowId),
          rowId,
          expectedLine: expectedLineForRow(latestRowsRef.current, rowId),
          property: propertyId,
          op,
        },
      ]);
    },
    [mutate],
  );

  const dropToGroup = useCallback(
    (
      groupByProp: string | null,
      rowId: string,
      groupKey: string,
      moveToFolder?: (sourcePath: string, targetFolderPath: string) => Promise<unknown>,
    ) => {
      if (!groupByProp) return;
      const path = pathFromRowId(rowId);
      const isTaskRow = path !== rowId;
      if (groupByProp === "file.folder") {
        if (isTaskRow) {
          onNotice?.(
            "Tasks cannot be moved into a folder from a group drop; move the containing note instead.",
          );
          return;
        }
        if (moveToFolder) {
          void moveToFolder(path, groupKey).catch((err: unknown) => onNotice?.(String(err)));
        }
        return;
      }
      if (!isMutableProperty(groupByProp)) return;
      const op: PropertyMutationOp =
        groupKey === ""
          ? { op: "clear" }
          : { op: "set", value: { type: "text", value: groupKey } };
      void mutate([
        {
          path,
          rowId,
          expectedLine: expectedLineForRow(latestRowsRef.current, rowId),
          property: groupByProp,
          op,
        },
      ]);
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
