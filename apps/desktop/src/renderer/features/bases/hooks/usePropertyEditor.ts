import { useCallback, useRef, useState } from "react";
import type { RefObject } from "react";
import { basename, useEventListener } from "@workspace/utils";
import { useViewServices } from "@workspace/views";
import {
  mutateBaseProperties,
  type BodyTagsReadOnlyNote,
  type MutateBasePropertiesResult,
  type NotePropertyMutation,
  type PropertyMutationOp,
  type PropertyUndoPayload,
} from "../lib/commands";
import { isMutableProperty } from "../lib/formatCell";
import { pathFromRowId, rowKey } from "../lib/rowIdentity";
import {
  deriveValueOptions,
  expectedLineForRow,
  type DeriveValueOptionsArgs,
  type ValueOptions,
} from "../lib/valueOptions";
import type { BaseCellValue, BaseRow } from "../types";

const MAX_UNDO_DEPTH = 50;

export interface UsePropertyEditorOptions {
  containerRef?: RefObject<HTMLElement | null>;
  rows?: readonly BaseRow[];
  onRefresh?: () => Promise<void>;
  onNotice?: (message: string | null) => void;
}

export type PropertyEdit =
  | { kind: "set"; value: BaseCellValue }
  | { kind: "add"; value: BaseCellValue }
  | { kind: "remove"; value: BaseCellValue }
  | { kind: "clear" };

export interface PropertyApplyArgs {
  propertyId: string;
  rowKeys: readonly string[];
  edit: PropertyEdit;
}

export type PropertyApplyRefusalCode =
  | "read-only-property"
  | "folder-row"
  | "missing-guard"
  | "unknown-row"
  | "transport";

export interface PropertyApplyRefusal {
  rowKey: string;
  code: PropertyApplyRefusalCode;
  message: string;
}

export interface PropertyApplyResult {
  applied: readonly string[];
  rejected: readonly PropertyApplyRefusal[];
}

export type ValueOptionsRequest = Omit<DeriveValueOptionsArgs, "rows">;

export interface PropertyEditorActions {
  options: (request: ValueOptionsRequest) => ValueOptions;
  apply: (args: PropertyApplyArgs) => Promise<PropertyApplyResult>;
  mutate: (
    mutations: NotePropertyMutation[],
  ) => Promise<MutateBasePropertiesResult | null>;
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
  return Array.from(new Set(mutatedPaths)).filter((path) =>
    openPaths.has(path),
  );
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
  for (const path of getAffectedOpenPaths(mutatedPaths, services))
    services.reloadNote(path);
}

function cellValuesEqual(
  a: BaseCellValue | null | undefined,
  b: BaseCellValue | null | undefined,
): boolean {
  const normalize = (
    value: BaseCellValue | null | undefined,
  ): BaseCellValue | null =>
    value == null || value.type === "null"
      ? null
      : value.type === "list"
        ? { ...value, items: value.items.map(normalize) as BaseCellValue[] }
        : value;
  return JSON.stringify(normalize(a)) === JSON.stringify(normalize(b));
}

function editToOp(edit: PropertyEdit): PropertyMutationOp {
  if (edit.kind === "clear") return { op: "clear" };
  if (edit.kind === "set") return { op: "set", value: edit.value };
  return {
    op: edit.kind === "add" ? "listAdd" : "listRemove",
    item: edit.value,
  };
}

async function callMutateBaseProperties(
  mutations: NotePropertyMutation[],
  services: ReturnType<typeof useViewServices>,
): Promise<MutateBasePropertiesResult> {
  await flushAffectedOpenTabs(
    mutations.map((entry) => entry.path),
    services,
  );
  return mutateBaseProperties({ mutations });
}

function recordUndoEntries(
  undoStackRef: RefObject<PropertyUndoPayload[][]>,
  redoStackRef: RefObject<PropertyUndoPayload[][]>,
  entries: PropertyUndoPayload[],
  syncStackCounts: () => void,
): void {
  if (entries.length === 0) return;
  undoStackRef.current = [
    ...undoStackRef.current.slice(-(MAX_UNDO_DEPTH - 1)),
    entries,
  ];
  redoStackRef.current = [];
  syncStackCounts();
}

function noteBodyTagsReadOnly(
  notes: readonly BodyTagsReadOnlyNote[],
  onNotice: UsePropertyEditorOptions["onNotice"],
): void {
  if (notes.length === 0) return;
  const count = notes.length;
  onNotice?.(
    `Updated frontmatter tags (${count} note${count === 1 ? "" : "s"} also contain read-only inline #tags in the note body).`,
  );
}

export function usePropertyEditor({
  containerRef,
  rows,
  onRefresh,
  onNotice,
}: UsePropertyEditorOptions = {}): PropertyEditorActions {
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

  const options = useCallback(
    (request: ValueOptionsRequest): ValueOptions =>
      deriveValueOptions({ ...request, rows: latestRowsRef.current ?? [] }),
    [],
  );

  const executeBatch = useCallback(
    async (
      mutations: NotePropertyMutation[],
    ): Promise<MutateBasePropertiesResult> => {
      const result = await callMutateBaseProperties(mutations, services);
      recordUndoEntries(
        undoStackRef,
        redoStackRef,
        result.undoEntries,
        syncStackCounts,
      );
      noteBodyTagsReadOnly(result.bodyTagsReadOnly, onNotice);
      reloadAffectedOpenTabs(
        mutations.map((entry) => entry.path),
        services,
      );
      await onRefresh?.();
      return result;
    },
    [onNotice, onRefresh, services, syncStackCounts],
  );

  const apply = useCallback(
    async ({
      propertyId,
      rowKeys,
      edit,
    }: PropertyApplyArgs): Promise<PropertyApplyResult> => {
      const rejected: PropertyApplyRefusal[] = [];
      const refuse = (
        rowKeyValue: string,
        code: PropertyApplyRefusalCode,
        message: string,
      ) => rejected.push({ rowKey: rowKeyValue, code, message });
      const eligible: Array<{
        rowKey: string;
        mutation: NotePropertyMutation;
      }> = [];
      const rowsSnapshot = latestRowsRef.current;
      const readOnly = !isMutableProperty(propertyId);
      const op = editToOp(edit);

      for (const key of new Set(rowKeys)) {
        if (readOnly) {
          refuse(
            key,
            "read-only-property",
            `Property "${propertyId}" is read-only and cannot be edited.`,
          );
          continue;
        }
        const row = rowsSnapshot?.find(
          (candidate) => rowKey(candidate) === key,
        );
        if (rowsSnapshot && !row) {
          refuse(
            key,
            "unknown-row",
            `Row "${key}" is not in the current rows snapshot.`,
          );
          continue;
        }
        if (row?.is_folder) {
          refuse(
            key,
            "folder-row",
            `Folder row "${basename(row.path)}" cannot be edited as a note property.`,
          );
          continue;
        }
        const path = row?.path ?? pathFromRowId(key);
        const isTaskRow = row
          ? rowKey(row) !== row.path
          : pathFromRowId(key) !== key;
        const guard = isTaskRow
          ? expectedLineForRow(rowsSnapshot, key)
          : undefined;
        if (isTaskRow && guard === undefined) {
          refuse(
            key,
            "missing-guard",
            `Cannot edit "${propertyId}" on ${basename(path)}: no current task line is available for the stale-line guard.`,
          );
          continue;
        }
        eligible.push({
          rowKey: key,
          mutation: {
            path,
            rowId: key,
            expectedLine: guard,
            property: propertyId,
            op,
          },
        });
      }

      if (eligible.length === 0) {
        if (rejected.length > 0) onNotice?.(rejected[0]!.message);
        return { applied: [], rejected };
      }

      const applied: string[] = [];
      setIsMutating(true);
      try {
        try {
          await executeBatch(eligible.map((entry) => entry.mutation));
          applied.push(...eligible.map((entry) => entry.rowKey));
        } catch (err) {
          if (eligible.length === 1) {
            const message = err instanceof Error ? err.message : String(err);
            refuse(eligible[0]!.rowKey, "transport", message);
            onNotice?.(message);
          } else {
            const undoEntries: PropertyUndoPayload[] = [];
            const bodyTagsReadOnly: BodyTagsReadOnlyNote[] = [];
            const appliedPaths: string[] = [];
            for (const entry of eligible) {
              try {
                const single = await callMutateBaseProperties(
                  [entry.mutation],
                  services,
                );
                applied.push(entry.rowKey);
                appliedPaths.push(entry.mutation.path);
                undoEntries.push(...single.undoEntries);
                bodyTagsReadOnly.push(...single.bodyTagsReadOnly);
              } catch (singleErr) {
                refuse(
                  entry.rowKey,
                  "transport",
                  singleErr instanceof Error
                    ? singleErr.message
                    : String(singleErr),
                );
              }
            }
            recordUndoEntries(
              undoStackRef,
              redoStackRef,
              undoEntries,
              syncStackCounts,
            );
            noteBodyTagsReadOnly(bodyTagsReadOnly, onNotice);
            if (applied.length > 0) {
              reloadAffectedOpenTabs(appliedPaths, services);
              await onRefresh?.();
            } else {
              const first = rejected.find(
                (entry) => entry.code === "transport",
              );
              if (first) onNotice?.(first.message);
            }
          }
        }
      } finally {
        setIsMutating(false);
      }
      return { applied, rejected };
    },
    [executeBatch, onNotice, onRefresh, services, syncStackCounts],
  );

  /** Escape hatch for caller-built multi-property mutation plans (range paste/clear). */
  const mutate = useCallback(
    async (
      mutations: NotePropertyMutation[],
    ): Promise<MutateBasePropertiesResult | null> => {
      if (mutations.length === 0) return null;
      setIsMutating(true);
      try {
        return await executeBatch(mutations);
      } catch (err) {
        onNotice?.(err instanceof Error ? err.message : String(err));
        return null;
      } finally {
        setIsMutating(false);
      }
    },
    [executeBatch, onNotice],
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
          const expected =
            direction === "undo" ? entry.newValue : entry.previousValue;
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
        const orderedEntries =
          direction === "undo" ? [...entries].reverse() : entries;
        const mutations: NotePropertyMutation[] = orderedEntries.map(
          (entry) => {
            const targetValue =
              direction === "undo" ? entry.previousValue : entry.newValue;
            const previousValue = entry.previousValue;
            const previousText =
              previousValue?.type === "text" ? previousValue.value : undefined;
            const redoTextGuard =
              direction === "redo" &&
              (entry.key === "description" || entry.key === "text")
                ? previousText
                : undefined;
            return {
              path: entry.path,
              rowId: entry.rowId,
              expectedLine: redoTextGuard ?? entry.expectedLine,
              property: entry.key,
              op:
                targetValue != null
                  ? { op: "set", value: targetValue }
                  : { op: "clear" },
            };
          },
        );
        const mutatedPaths = entries.map((entry) => entry.path);
        await callMutateBaseProperties(mutations, services);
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
    const editingText =
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable);
    if (editingText) return;
    const container = containerRef.current;
    if (
      !container ||
      (target && target !== document.body && !container.contains(target))
    ) {
      return;
    }
    const stack = event.shiftKey ? redoStackRef : undoStackRef;
    if (stack.current.length > 0) {
      event.preventDefault();
      void (event.shiftKey ? redo() : undo());
    }
  });

  return {
    options,
    apply,
    mutate,
    undo,
    redo,
    canUndo: undoCount > 0,
    canRedo: redoCount > 0,
    isMutating,
    resetHistory,
  };
}
