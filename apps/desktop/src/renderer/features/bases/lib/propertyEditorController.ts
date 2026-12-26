/**
 * Native Bases property mutation controller (ADR-0151): batching, refusal
 * guards, undo/redo history, and vault tag option derivation shared by table,
 * list, card, and inline cell surfaces.
 */
import { DisposableStore } from "@workspace/utils/pure";
import { basename } from "@workspace/utils";
import { basesServices } from "./basesHost";
import type {
  MutateBasePropertiesResult,
  NotePropertyMutation,
  PropertyMutationOp,
  PropertyMutationSkip,
  PropertyUndoPayload,
} from "./commands";
import {
  MAX_PROPERTY_UNDO_DEPTH,
  callMutateBaseProperties,
  cellValuesEqual,
  noteBodyTagsReadOnly,
  reloadAffectedOpenTabs,
  type OpenTabSyncServices,
} from "./propertyMutator";
import { pathFromRowId, rowKey } from "./rowIdentity";
import {
  formatBatchApplyNotice,
  propertyRefusalReason,
  type PropertyApplyRefusalCode,
} from "./propertyRefusal";
import {
  deriveValueOptions,
  expectedLineForRow,
  type ValueOptions,
} from "./valueOptions";
import type { BaseRow } from "../types";
import type {
  PropertyApplyRefusal,
  PropertyApplyRequest,
  PropertyApplyResult,
  PropertyEditorController,
  PropertyEditorOptions,
  PropertyEdit,
  PropertyRowEdit,
  ValueOptionsRequest,
} from "./propertyEditorTypes";

export type {
  PropertyApplyArgs,
  PropertyApplyPerRowArgs,
  PropertyApplyRefusal,
  PropertyApplyRequest,
  PropertyApplyResult,
  PropertyEditorActions,
  PropertyEditorController,
  PropertyEditorOptions,
  PropertyEdit,
  PropertyRowEdit,
  ValueOptionsRequest,
} from "./propertyEditorTypes";

function editToOp(edit: PropertyEdit): PropertyMutationOp {
  if (edit.kind === "clear") return { op: "clear" };
  if (edit.kind === "set") return { op: "set", value: edit.value };
  return {
    op: edit.kind === "add" ? "listAdd" : "listRemove",
    item: edit.value,
  };
}

function services(): OpenTabSyncServices {
  return (basesServices() ?? {}) as unknown as OpenTabSyncServices;
}

export function createPropertyEditorController(
  options: PropertyEditorOptions = {},
): PropertyEditorController {
  const disposables = new DisposableStore();
  let latestRows: readonly BaseRow[] | undefined = options.rows;
  let latestEditable: ReadonlySet<string> | undefined =
    options.editablePropertyIds;
  let container: HTMLElement | null = options.container ?? null;
  let onNotice = options.onNotice;
  let onRefresh = options.onRefresh;
  let undoStack: PropertyUndoPayload[][] = [];
  let redoStack: PropertyUndoPayload[][] = [];
  let optionsCache: {
    rows: readonly BaseRow[] | undefined;
    cache: Map<string, ValueOptions>;
  } = { rows: undefined, cache: new Map() };
  let undoCount = 0;
  let redoCount = 0;
  let isMutating = false;
  let disposed = false;
  let lastApplyNotice: string | null = null;

  const changed = () => {
    if (!disposed) options.onChange?.();
  };
  const syncStackCounts = () => {
    undoCount = undoStack.length;
    redoCount = redoStack.length;
    changed();
  };
  const setMutating = (next: boolean) => {
    if (isMutating === next) return;
    isMutating = next;
    changed();
  };

  const resetHistory = () => {
    undoStack = [];
    redoStack = [];
    syncStackCounts();
  };

  const optionsFor = (request: ValueOptionsRequest): ValueOptions => {
    if (optionsCache.rows !== latestRows) {
      optionsCache = { rows: latestRows, cache: new Map() };
    }
    const cacheKey = JSON.stringify(request);
    const cached = optionsCache.cache.get(cacheKey);
    if (cached) return cached;
    const derived = deriveValueOptions({
      ...request,
      rows: latestRows ?? [],
    });
    optionsCache.cache.set(cacheKey, derived);
    return derived;
  };

  const executeBatch = async (
    mutations: NotePropertyMutation[],
  ): Promise<MutateBasePropertiesResult> => {
    const sync = services();
    const result = await callMutateBaseProperties(mutations, sync);
    if (result.undoEntries.length > 0) {
      undoStack = [
        ...undoStack.slice(-(MAX_PROPERTY_UNDO_DEPTH - 1)),
        result.undoEntries,
      ];
      redoStack = [];
      syncStackCounts();
    }
    noteBodyTagsReadOnly(result.bodyTagsReadOnly, onNotice);
    reloadAffectedOpenTabs(
      mutations.map((entry) => entry.path),
      sync,
    );
    await onRefresh?.();
    return result;
  };

  const apply = async (
    args: PropertyApplyRequest,
  ): Promise<PropertyApplyResult> => {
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
    const requestedTotal = new Set(requestedEdits.map((entry) => entry.rowKey)).size;
    const eligible: Array<{ rowKey: string; mutation: NotePropertyMutation }> = [];
    const rowsSnapshot = latestRows;
    const editableIds = latestEditable;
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
      const row = rowsSnapshot?.find((candidate) => rowKey(candidate) === key);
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
      const notice = formatBatchApplyNotice(0, requestedTotal, rejected);
      if (notice) {
        lastApplyNotice = notice;
        onNotice?.(notice);
      }
      return { applied: [], rejected };
    }

    const applied: string[] = [];
    setMutating(true);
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
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        for (const entry of eligible) refuse(entry.rowKey, "transport", message);
      }
      const notice = formatBatchApplyNotice(
        applied.length,
        requestedTotal,
        rejected,
      );
      if (notice) {
        lastApplyNotice = notice;
        onNotice?.(notice);
      } else if (lastApplyNotice !== null) {
        lastApplyNotice = null;
        onNotice?.(null);
      }
    } finally {
      setMutating(false);
    }
    return { applied, rejected };
  };

  /** Escape hatch for caller-built multi-property mutation plans (range paste/clear). */
  const mutate = async (
    mutations: NotePropertyMutation[],
  ): Promise<MutateBasePropertiesResult | null> => {
    if (mutations.length === 0) return null;
    const editableIds = latestEditable;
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
      if (refused.length > 0) {
        onNotice?.(`${refused.length} skipped (read-only property).`);
      }
      return refused.length
        ? { applied: 0, undoEntries: [], bodyTagsReadOnly: [], skipped: refused }
        : null;
    }
    setMutating(true);
    try {
      const result = await executeBatch(allowed);
      const skipped = [...refused, ...result.skipped];
      if (skipped.length > 0) {
        const reasons = [
          ...new Set(skipped.map((skip) => propertyRefusalReason(skip.code))),
        ].join(", ");
        onNotice?.(`${skipped.length} skipped (${reasons}).`);
      }
      return skipped.length === refused.length ? result : { ...result, skipped };
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      setMutating(false);
    }
  };

  const applyHistoryStep = async (
    direction: "undo" | "redo",
  ): Promise<boolean> => {
    const sourceStack = direction === "undo" ? undoStack : redoStack;
    const targetStack = direction === "undo" ? redoStack : undoStack;
    const entries = sourceStack[sourceStack.length - 1];
    if (!entries || entries.length === 0) return false;

    const currentRows = latestRows;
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

    sourceStack.pop();
    setMutating(true);
    const sync = services();
    try {
      const orderedEntries =
        direction === "undo" ? [...entries].reverse() : entries;
      const mutations: NotePropertyMutation[] = orderedEntries.map((entry) => {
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
          ...(entry.target ? { target: entry.target } : {}),
          rowId: entry.rowId,
          expectedLine: redoTextGuard ?? entry.expectedLine,
          property: entry.key,
          op:
            targetValue != null
              ? { op: "set", value: targetValue }
              : { op: "clear" },
        };
      });
      const mutatedPaths = entries.map((entry) => entry.path);
      const historyResult = await callMutateBaseProperties(mutations, sync);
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
        const nextTarget = [
          ...targetStack.slice(-(MAX_PROPERTY_UNDO_DEPTH - 1)),
          appliedEntries,
        ];
        if (direction === "undo") redoStack = nextTarget;
        else undoStack = nextTarget;
      }
      syncStackCounts();
      reloadAffectedOpenTabs(mutatedPaths, sync);
      await onRefresh?.();
      return appliedEntries.length > 0;
    } catch (err) {
      sourceStack.push(entries);
      syncStackCounts();
      onNotice?.(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setMutating(false);
    }
  };

  const undo = () => applyHistoryStep("undo");
  const redo = () => applyHistoryStep("redo");

  disposables.addEventListener(window, "keydown", (event) => {
    const keyEvent = event as KeyboardEvent;
    if (!(keyEvent.metaKey || keyEvent.ctrlKey) || keyEvent.key.toLowerCase() !== "z") {
      return;
    }
    const target = keyEvent.target as HTMLElement | null;
    const editingText =
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.isContentEditable);
    if (editingText) return;
    const containerEl = container;
    if (
      !containerEl ||
      (target && target !== document.body && !containerEl.contains(target))
    ) {
      return;
    }
    const stack = keyEvent.shiftKey ? redoStack : undoStack;
    if (stack.length > 0) {
      keyEvent.preventDefault();
      void (keyEvent.shiftKey ? redo() : undo());
    }
  });

  return {
    options: optionsFor,
    apply,
    mutate,
    undo,
    redo,
    get canUndo() {
      return undoCount > 0;
    },
    get canRedo() {
      return redoCount > 0;
    },
    get isMutating() {
      return isMutating;
    },
    resetHistory,
    updateContext(next) {
      if (next.rows !== undefined) latestRows = next.rows;
      if (next.editablePropertyIds !== undefined) {
        latestEditable = next.editablePropertyIds;
      }
      if (next.container !== undefined) container = next.container;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      disposables.dispose();
    },
  };
}

/** Convert a cell mutation op into the property editor's typed edit payload. */
export function propertyEditFromOp(op: PropertyMutationOp): PropertyEdit {
  switch (op.op) {
    case "set":
      return { kind: "set", value: op.value };
    case "listAdd":
      return { kind: "add", value: op.item };
    case "listRemove":
      return { kind: "remove", value: op.item };
    case "clear":
      return { kind: "clear" };
  }
}

export { propertyRefusalReason } from "./propertyRefusal";
export type { PropertyApplyRefusalCode } from "./propertyRefusal";
export { resolveEditRowKeys } from "./resolveEditRowKeys";
export type { ResolveEditRowKeysArgs } from "./resolveEditRowKeys";
