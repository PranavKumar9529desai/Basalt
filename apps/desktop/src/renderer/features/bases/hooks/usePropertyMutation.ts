import { useCallback } from "react";
import type {
  MutateBasePropertiesResult,
  NotePropertyMutation,
  PropertyMutationOp,
} from "../lib/commands";
import { isMutableProperty } from "../lib/formatCell";
import { pathFromRowId } from "../lib/rowIdentity";
import { expectedLineForRow, type ValueOptions } from "../lib/valueOptions";
import {
  usePropertyEditor,
  type PropertyApplyArgs,
  type PropertyApplyResult,
  type PropertyEdit,
  type UsePropertyEditorOptions,
  type ValueOptionsRequest,
} from "./usePropertyEditor";

export type UsePropertyMutationOptions = UsePropertyEditorOptions;

export interface PropertyMutationActions {
  apply: (args: PropertyApplyArgs) => Promise<PropertyApplyResult>;
  options: (request: ValueOptionsRequest) => ValueOptions;
  mutate: (
    mutations: NotePropertyMutation[],
  ) => Promise<MutateBasePropertiesResult | null>;
  mutateCell: (
    rowId: string,
    propertyId: string,
    op: PropertyMutationOp,
  ) => Promise<void>;
  dropToGroup: (
    groupByProp: string | null,
    rowId: string,
    groupKey: string,
    moveToFolder?: (
      sourcePath: string,
      targetFolderPath: string,
    ) => Promise<unknown>,
  ) => void;
  undo: () => Promise<boolean>;
  redo: () => Promise<boolean>;
  canUndo: boolean;
  canRedo: boolean;
  isMutating: boolean;
  resetHistory: () => void;
}

function opToEdit(op: PropertyMutationOp): PropertyEdit {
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

/** Delegating shim over the PropertyEditor module; new callers use `usePropertyEditor`. */
export function usePropertyMutation(
  options: UsePropertyMutationOptions = {},
): PropertyMutationActions {
  const editor = usePropertyEditor(options);
  const apply = editor.apply;
  const mutate = editor.mutate;
  const onNotice = options.onNotice;
  const rows = options.rows;

  const mutateCell = useCallback(
    async (rowId: string, propertyId: string, op: PropertyMutationOp) => {
      await apply({ propertyId, rowKeys: [rowId], edit: opToEdit(op) });
    },
    [apply],
  );

  const dropToGroup = useCallback(
    (
      groupByProp: string | null,
      rowId: string,
      groupKey: string,
      moveToFolder?: (
        sourcePath: string,
        targetFolderPath: string,
      ) => Promise<unknown>,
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
          void moveToFolder(path, groupKey).catch((err: unknown) =>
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
      void mutate([
        {
          path,
          rowId,
          expectedLine: expectedLineForRow(rows, rowId),
          property: groupByProp,
          op,
        },
      ]);
    },
    [mutate, onNotice, rows],
  );

  return {
    apply: editor.apply,
    options: editor.options,
    mutate: editor.mutate,
    mutateCell,
    dropToGroup,
    undo: editor.undo,
    redo: editor.redo,
    canUndo: editor.canUndo,
    canRedo: editor.canRedo,
    isMutating: editor.isMutating,
    resetHistory: editor.resetHistory,
  };
}
