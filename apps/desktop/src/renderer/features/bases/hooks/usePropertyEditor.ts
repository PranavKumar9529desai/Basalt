import { type RefObject, useCallback, useRef, useState } from "react";
import { basename } from "@workspace/utils";
import { useEventListener } from "@workspace/utils/react";
import { useViewServices } from "@workspace/views/react";
import {
  type MutateBasePropertiesResult,
  type NotePropertyMutation,
  type PropertyMutationOp,
  type PropertyMutationSkip,
  type PropertyMutationSkipCode,
  type PropertyUndoPayload,
} from "../lib/commands";
import {
  MAX_PROPERTY_UNDO_DEPTH,
  callMutateBaseProperties,
  cellValuesEqual,
  noteBodyTagsReadOnly,
  recordUndoEntries,
  reloadAffectedOpenTabs,
} from "../lib/propertyMutator";
import { pathFromRowId, rowKey } from "../lib/rowIdentity";
import {
  deriveValueOptions,
  expectedLineForRow,
  type DeriveValueOptionsArgs,
  type ValueOptions,
} from "../lib/valueOptions";
import type { BaseCellValue, BaseRow } from "../types";

export interface UsePropertyEditorOptions {
  containerRef?: RefObject<HTMLElement | null>;
  rows?: readonly BaseRow[];
  /** Catalog-editable property ids; when present, edits outside this set are refused. */
  editablePropertyIds?: ReadonlySet<string>;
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

export interface PropertyRowEdit {
  rowKey: string;
  edit: PropertyEdit;
}

export interface PropertyApplyPerRowArgs {
  propertyId: string;
  edits: readonly PropertyRowEdit[];
}

export type PropertyApplyRequest = PropertyApplyArgs | PropertyApplyPerRowArgs;

export type PropertyApplyRefusalCode =
  | "read-only-property"
  | "folder-row"
  | "missing-guard"
  | "unknown-row"
  | "transport"
  | "no-due-date"
  | PropertyMutationSkipCode;

export interface PropertyApplyRefusal {
  rowKey: string;
  code: PropertyApplyRefusalCode;
  message: string;
}

export interface PropertyApplyResult {
  applied: readonly string[];
  rejected: readonly PropertyApplyRefusal[];
}

const REFUSAL_REASONS: Record<PropertyApplyRefusalCode, string> = {
  "read-only-property": "read-only property",
  readOnlyProperty: "read-only property",
  "folder-row": "folder row",
  "missing-guard": "missing task-line guard",
  "unknown-row": "row no longer present",
  transport: "transport failed",
  "no-due-date": "no due date to shift",
  staleRow: "stale row",
  invalidValue: "invalid value",
  invalidFrontmatter: "invalid frontmatter",
  emptyProperty: "empty property",
  notMarkdown: "not a markdown note",
};

export function propertyRefusalReason(code: PropertyApplyRefusalCode): string {
  return REFUSAL_REASONS[code];
}

export type ValueOptionsRequest = Omit<DeriveValueOptionsArgs, "rows">;

export interface PropertyEditorActions {
  options: (request: ValueOptionsRequest) => ValueOptions;
  apply: (args: PropertyApplyRequest) => Promise<PropertyApplyResult>;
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

function editToOp(edit: PropertyEdit): PropertyMutationOp {
  if (edit.kind === "clear") return { op: "clear" };
  if (edit.kind === "set") return { op: "set", value: edit.value };
  return {
    op: edit.kind === "add" ? "listAdd" : "listRemove",
    item: edit.value,
  };
}

export function usePropertyEditor({
  containerRef,
  rows,
  editablePropertyIds,
  onRefresh,
  onNotice,
}: UsePropertyEditorOptions = {}): PropertyEditorActions {
  const services = useViewServices();
  const undoStackRef = useRef<PropertyUndoPayload[][]>([]);
  const redoStackRef = useRef<PropertyUndoPayload[][]>([]);
  const latestRowsRef = useRef<readonly BaseRow[] | undefined>(rows);
  latestRowsRef.current = rows;
  const latestEditableRef = useRef<ReadonlySet<string> | undefined>(editablePropertyIds);
  latestEditableRef.current = editablePropertyIds;
  const optionsCacheRef = useRef<{
    rows: readonly BaseRow[] | undefined;
    cache: Map<string, ValueOptions>;
  }>({ rows: undefined, cache: new Map() });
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

  const options = useCallback((request: ValueOptionsRequest): ValueOptions => {
    if (optionsCacheRef.current.rows !== latestRowsRef.current) {
      optionsCacheRef.current = {
        rows: latestRowsRef.current,
        cache: new Map(),
      };
    }
    const cacheKey = JSON.stringify(request);
    const cached = optionsCacheRef.current.cache.get(cacheKey);
    if (cached) return cached;
    const derived = deriveValueOptions({
      ...request,
      rows: latestRowsRef.current ?? [],
    });
    optionsCacheRef.current.cache.set(cacheKey, derived);
    return derived;
  }, []);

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
    async (args: PropertyApplyRequest): Promise<PropertyApplyResult> => {
      const { propertyId } = args;
      const requestedEdits: readonly PropertyRowEdit[] =
        "edits" in args
          ? args.edits
          : args.rowKeys.map((key) => ({ rowKey: key, edit: args.edit }));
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
      const editableIds = latestEditableRef.current;
      const readOnly = editableIds ? !editableIds.has(propertyId) : false;

      const seenKeys = new Set<string>();
      for (const { rowKey: key, edit } of requestedEdits) {
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        const op = editToOp(edit);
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
          const result = await executeBatch(
            eligible.map((entry) => entry.mutation),
          );
          const skippedByRow = new Map(
            result.skipped.map((skip) => [skip.rowId, skip]),
          );
          for (const entry of eligible) {
            const skip = skippedByRow.get(entry.rowKey);
            if (skip) refuse(entry.rowKey, skip.code, skip.message);
            else applied.push(entry.rowKey);
          }
          if (applied.length === 0 && result.skipped.length > 0) {
            onNotice?.(result.skipped[0]!.message);
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          for (const entry of eligible) refuse(entry.rowKey, "transport", message);
          onNotice?.(message);
        }
      } finally {
        setIsMutating(false);
      }
      return { applied, rejected };
    },
    [executeBatch, onNotice],
  );

  /** Escape hatch for caller-built multi-property mutation plans (range paste/clear). */
  const mutate = useCallback(
    async (
      mutations: NotePropertyMutation[],
    ): Promise<MutateBasePropertiesResult | null> => {
      if (mutations.length === 0) return null;
      const editableIds = latestEditableRef.current;
      const refused: PropertyMutationSkip[] = [];
      const allowed =
        editableIds === undefined
          ? mutations
          : mutations.filter((mutation) => {
              if (editableIds.has(mutation.property)) return true;
              refused.push({
                path: mutation.path,
                rowId: mutation.rowId ?? mutation.path,
                property: mutation.property,
                code: "readOnlyProperty",
                message: `Property "${mutation.property}" is read-only and cannot be edited.`,
              });
              return false;
            });
      if (allowed.length === 0) {
        if (refused.length > 0) onNotice?.(`${refused.length} skipped (read-only property).`);
        return refused.length
          ? { applied: 0, undoEntries: [], bodyTagsReadOnly: [], skipped: refused }
          : null;
      }
      setIsMutating(true);
      try {
        const result = await executeBatch(allowed);
        const skipped = [...refused, ...result.skipped];
        if (skipped.length > 0) {
          const reasons = [...new Set(skipped.map((skip) => propertyRefusalReason(skip.code)))].join(", ");
          onNotice?.(`${skipped.length} skipped (${reasons}).`);
        }
        return skipped.length === refused.length ? result : { ...result, skipped };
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
              path: entry.path, ...(entry.target ? { target: entry.target } : {}),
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
        const historyResult = await callMutateBaseProperties(mutations, services);
        let appliedEntries = entries;
        if (historyResult.skipped.length > 0) {
          const skippedPairs = new Set(
            historyResult.skipped.map(
              (skip) => `${skip.rowId}\0${skip.property}`,
            ),
          );
          appliedEntries = entries.filter(
            (entry) =>
              !skippedPairs.has(`${entry.rowId ?? entry.path}\0${entry.key}`),
          );
          const details = historyResult.skipped
            .map((skip) => skip.message)
            .join(" ");
          onNotice?.(
            `${historyResult.skipped.length} edit${historyResult.skipped.length === 1 ? "" : "s"} skipped during ${direction}: ${details}`,
          );
        }
        if (appliedEntries.length > 0) {
          targetStack.current = [
            ...targetStack.current.slice(-(MAX_PROPERTY_UNDO_DEPTH - 1)),
            appliedEntries,
          ];
        }
        syncStackCounts();
        reloadAffectedOpenTabs(mutatedPaths, services);
        await onRefresh?.();
        return appliedEntries.length > 0;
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
