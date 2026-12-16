import { useCallback, type RefObject } from "react";
import { normalizeCellRange } from "../components/TableBody";
import type { EnsureRangeResult } from "./useBaseTable";
import type { CellCoord } from "./useBaseTableKeyboard";
import type { PropertyEditorActions } from "./usePropertyEditor";
import type { NotePropertyMutation } from "../lib/commands";
import {
  formatCell,
  parsePropertyInput,
  resolvePropertyType,
} from "../lib/formatCell";
import { rowKey } from "../lib/rowIdentity";
import { isEditableNotePath } from "../lib/table";
import { expectedLineForRow } from "../lib/valueOptions";
import type { BaseColumn, BaseRow } from "../types";

interface RangeActionsOptions {
  editor?: Pick<PropertyEditorActions, "mutate">;
  columns: readonly BaseColumn[];
  anchorCell: CellCoord | null;
  focusCell: CellCoord | null;
  ensureRange?: (
    startIndex: number,
    endIndex: number,
  ) => Promise<EnsureRangeResult>;
  onNotice?: (message: string) => void;
  flatRowsRef: RefObject<readonly (BaseRow | undefined)[]>;
}

/**
 * Copy/paste/clear over the selected flat range. Each action first loads
 * every page covering the range, so rows that were unloaded placeholders
 * at selection time are included; rows a fetch could not load are counted
 * and reported through `onNotice` instead of being dropped silently.
 */
export function useBaseTableRangeActions({
  editor,
  columns,
  anchorCell,
  focusCell,
  ensureRange,
  onNotice,
  flatRowsRef,
}: RangeActionsOptions) {
  const materializeRange = useCallback(
    async (range: { minRow: number; maxRow: number }) => {
      let source: readonly (BaseRow | undefined)[] | undefined;
      let missingCount = 0;
      if (ensureRange) {
        const result = await ensureRange(range.minRow, range.maxRow);
        source = result.sparseRows;
        missingCount = result.missingRanges.reduce(
          (sum, [gapStart, gapEnd]) => sum + (gapEnd - gapStart + 1),
          0,
        );
      } else {
        source = flatRowsRef.current;
        for (let r = range.minRow; r <= range.maxRow; r++) {
          if (!source[r]) missingCount += 1;
        }
      }
      const rowsByIndex = source;
      return {
        rowAt: (flatIndex: number): BaseRow | undefined =>
          rowsByIndex[flatIndex],
        loadedRows: rowsByIndex.filter(
          (row): row is BaseRow => row !== undefined,
        ),
        missingCount,
        totalRows: range.maxRow - range.minRow + 1,
      };
    },
    [ensureRange, flatRowsRef],
  );

  const handleCopyRange = useCallback(async () => {
    const range = normalizeCellRange(anchorCell, focusCell);
    if (!range) return;
    const { rowAt, missingCount, totalRows } = await materializeRange(range);
    const lines: string[] = [];
    for (let r = range.minRow; r <= range.maxRow; r++) {
      const row = rowAt(r);
      if (!row) continue;
      const cells: string[] = [];
      for (let c = range.minCol; c <= range.maxCol; c++) {
        const col = columns[c];
        cells.push(col ? formatCell(row.cells[col.id]) : "");
      }
      lines.push(cells.join("\t"));
    }
    if (lines.length > 0) {
      void navigator.clipboard?.writeText(lines.join("\n"));
    }
    if (missingCount > 0) {
      onNotice?.(
        `Copy skipped ${missingCount} of ${totalRows} selected rows that could not be loaded.`,
      );
    }
  }, [anchorCell, columns, focusCell, materializeRange, onNotice]);

  const handlePasteRange = useCallback(async () => {
    if (!editor) return;
    const range = normalizeCellRange(anchorCell, focusCell);
    if (!range) return;
    let clipText = "";
    try {
      clipText = (await navigator.clipboard?.readText()) ?? "";
    } catch {
      return;
    }
    if (!clipText) return;
    const matrix = clipText
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((line) => line.split("\t"));
    const singleCellClip = matrix.length === 1 && matrix[0]!.length === 1;

    const { rowAt, loadedRows, missingCount, totalRows } =
      await materializeRange(range);
    const mutations: NotePropertyMutation[] = [];
    let rowOffset = 0;
    for (let r = range.minRow; r <= range.maxRow; r++) {
      const row = rowAt(r);
      if (!row) continue;
      for (let c = range.minCol; c <= range.maxCol; c++) {
        const col = columns[c];
        if (!col || row.is_folder) continue;
        if (!col.editable || !isEditableNotePath(row.path)) {
          continue;
        }
        const raw = singleCellClip
          ? matrix[0]![0]!
          : (matrix[rowOffset % matrix.length]?.[
              (c - range.minCol) % matrix[0]!.length
            ] ?? "");
        const propType = resolvePropertyType(col.kind, row.cells[col.id]);
        mutations.push({
          path: row.path,
          rowId: rowKey(row),
          expectedLine: expectedLineForRow(loadedRows, rowKey(row)),
          property: col.id,
          op: { op: "set", value: parsePropertyInput(propType, raw) },
        });
      }
      rowOffset++;
    }
    if (mutations.length > 0) {
      await editor.mutate(mutations);
    }
    if (missingCount > 0) {
      onNotice?.(
        `Paste skipped ${missingCount} of ${totalRows} selected rows that could not be loaded.`,
      );
    }
  }, [anchorCell, columns, editor, focusCell, materializeRange, onNotice]);

  const handleClearRange = useCallback(async () => {
    if (!editor) return;
    const range = normalizeCellRange(anchorCell, focusCell);
    if (!range) return;
    const { rowAt, loadedRows, missingCount, totalRows } =
      await materializeRange(range);
    const mutations: NotePropertyMutation[] = [];
    for (let r = range.minRow; r <= range.maxRow; r++) {
      const row = rowAt(r);
      if (!row || row.is_folder) continue;
      for (let c = range.minCol; c <= range.maxCol; c++) {
        const col = columns[c];
        if (!col || !col.editable || !isEditableNotePath(row.path)) {
          continue;
        }
        mutations.push({
          path: row.path,
          rowId: rowKey(row),
          expectedLine: expectedLineForRow(loadedRows, rowKey(row)),
          property: col.id,
          op: { op: "clear" },
        });
      }
    }
    if (mutations.length > 0) {
      await editor.mutate(mutations);
    }
    if (missingCount > 0) {
      onNotice?.(
        `Clear skipped ${missingCount} of ${totalRows} selected rows that could not be loaded.`,
      );
    }
  }, [anchorCell, columns, editor, focusCell, materializeRange, onNotice]);

  return { handleCopyRange, handlePasteRange, handleClearRange };
}
