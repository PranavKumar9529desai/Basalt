import type { ValueOptionsRequest } from "../../lib/propertyEditorController";
import type { BulkEditOpKind } from "../../lib/bulkEditModel";
import { resolvePropertyType, type PropertyTypeId } from "../../lib/formatCell";
import { pathFromRowId, rowKey as rowKeyOf } from "../../lib/rowIdentity";
import { isEditableNotePath } from "../../lib/table";
import type { ValueOptions } from "../../lib/valueOptions";
import type { BaseColumn, BaseRow } from "../../types";

export interface BulkEditResolveInput {
  readonly selectedRowKeys: readonly string[];
  readonly rows: readonly BaseRow[];
  readonly columns: readonly BaseColumn[];
  readonly propertyId: string;
  readonly opKind: BulkEditOpKind;
  readonly vaultTags: readonly string[];
  readonly optionsFor: (request: ValueOptionsRequest) => ValueOptions;
}

export interface BulkEditResolvedState {
  readonly eligible: readonly string[];
  readonly cols: readonly BaseColumn[];
  readonly activeCol: BaseColumn | undefined;
  readonly activeColId: string;
  readonly isTagProperty: boolean;
  readonly valueOptions: ValueOptions;
  readonly propType: PropertyTypeId;
  readonly isListProp: boolean;
  readonly isDateProp: boolean;
  readonly effectiveOp: BulkEditOpKind;
}

export function resolveBulkEditState(
  input: BulkEditResolveInput,
): BulkEditResolvedState {
  const eligible = [...new Set(input.selectedRowKeys)].filter((key) =>
    isEditableNotePath(pathFromRowId(key)),
  );
  const cols = input.columns.filter((column) => column.editable);
  const activeCol =
    cols.find((col) => col.id === input.propertyId) ?? cols[0];
  const activeColId = activeCol?.id ?? "";
  const isTagProperty =
    activeColId === "file.tags" || activeColId === "tags";
  const contextRowKey =
    eligible.find((key) => {
      const row = input.rows.find((candidate) => rowKeyOf(candidate) === key);
      return row ? rowKeyOf(row) !== row.path : pathFromRowId(key) !== key;
    }) ??
    eligible[0] ??
    "";
  const valueOptions: ValueOptions = activeCol
    ? input.optionsFor({
        propertyId: activeColId,
        rowKey: contextRowKey || undefined,
        ...(isTagProperty ? { vaultTags: [...input.vaultTags] } : {}),
      })
    : { editorKind: "text", freeText: true, values: [] };
  const propType = resolvePropertyType(activeCol?.kind ?? "text");
  const isListProp =
    propType === "list" || valueOptions.editorKind === "list";
  const isDateProp = propType === "date" || propType === "datetime";
  const effectiveOp: BulkEditOpKind =
    (input.opKind === "add" || input.opKind === "remove") && !isListProp
      ? "set"
      : input.opKind === "shiftDue" && !isDateProp
        ? "set"
        : input.opKind;
  return {
    eligible,
    cols,
    activeCol,
    activeColId,
    isTagProperty,
    valueOptions,
    propType,
    isListProp,
    isDateProp,
    effectiveOp,
  };
}
