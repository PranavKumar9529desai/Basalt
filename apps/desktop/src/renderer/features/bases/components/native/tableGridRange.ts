/**
 * Clipboard/clear range actions for the native Bases table grid
 * (T38 / #637 proof slice, ADR-0151). Loads the full selected range through
 * `ensureRange` before mutating so sparse unloaded rows are included, and
 * reports skipped rows through `onNotice`.
 */
import type { EnsureRangeResult } from "../../lib/baseTableController";
import type { CellCoord } from "../../lib/cellCoord";
import type { PropertyEditorActions } from "../../lib/propertyEditorController";
import {
  formatCell,
  parsePropertyInput,
  resolvePropertyType,
} from "../../lib/formatCell";
import type { NotePropertyMutation } from "../../lib/commands";
import { rowKey } from "../../lib/rowIdentity";
import { isEditableNotePath } from "../../lib/table";
import { expectedLineForRow } from "../../lib/valueOptions";
import type { BaseColumn, BaseRow } from "../../types";

export interface TableGridRangeArgs {
  readonly getAnchor: () => CellCoord | null;
  readonly getFocus: () => CellCoord | null;
  readonly getColumns: () => readonly BaseColumn[];
  readonly getFlatRows: () => readonly (BaseRow | undefined)[];
  readonly getEnsureRange: () =>
    | ((startIndex: number, endIndex: number) => Promise<EnsureRangeResult>)
    | undefined;
  readonly getEditor: () => Pick<PropertyEditorActions, "mutate"> | undefined;
  readonly getNotice: () => ((message: string) => void) | undefined;
}

export interface TableGridRangeActions {
  copyRange(): Promise<void>;
  pasteRange(): Promise<void>;
  clearRange(): Promise<void>;
  dispose(): void;
}

interface CellRange {
  minRow: number;
  maxRow: number;
  minCol: number;
  maxCol: number;
}

function normalizeCellRange(
  anchor: CellCoord | null,
  focus: CellCoord | null,
): CellRange | null {
  if (!anchor && !focus) return null;
  const a = anchor ?? focus!;
  const b = focus ?? anchor!;
  return {
    minRow: Math.min(a.rowIndex, b.rowIndex),
    maxRow: Math.max(a.rowIndex, b.rowIndex),
    minCol: Math.min(a.colIndex, b.colIndex),
    maxCol: Math.max(a.colIndex, b.colIndex),
  };
}

export function createTableGridRangeActions(
  args: TableGridRangeArgs,
): TableGridRangeActions {
  let disposed = false;

  const materializeRange = async (range: { minRow: number; maxRow: number }) => {
    let source: readonly (BaseRow | undefined)[];
    let missingCount = 0;
    const ensureRange = args.getEnsureRange();
    if (ensureRange) {
      const result = await ensureRange(range.minRow, range.maxRow);
      source = result.sparseRows;
      missingCount = result.missingRanges.reduce(
        (sum, [gapStart, gapEnd]) => sum + (gapEnd - gapStart + 1),
        0,
      );
    } else {
      source = args.getFlatRows();
      for (let r = range.minRow; r <= range.maxRow; r++) {
        if (!source[r]) missingCount += 1;
      }
    }
    return {
      rowAt: (flatIndex: number): BaseRow | undefined => source[flatIndex],
      loadedRows: source.filter(
        (row): row is BaseRow => row !== undefined,
      ),
      missingCount,
      totalRows: range.maxRow - range.minRow + 1,
    };
  };

  const copyRange = async (): Promise<void> => {
    if (disposed) return;
    const range = normalizeCellRange(args.getAnchor(), args.getFocus());
    if (!range) return;
    const columns = args.getColumns();
    const { rowAt, missingCount, totalRows } = await materializeRange(range);
    if (disposed) return;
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
      args.getNotice()?.(
        `Copy skipped ${missingCount} of ${totalRows} selected rows that could not be loaded.`,
      );
    }
  };

  const pasteRange = async (): Promise<void> => {
    if (disposed) return;
    const editor = args.getEditor();
    if (!editor) return;
    const range = normalizeCellRange(args.getAnchor(), args.getFocus());
    if (!range) return;
    let clipText = "";
    try {
      clipText = (await navigator.clipboard?.readText()) ?? "";
    } catch {
      return;
    }
    if (!clipText || disposed) return;
    const matrix = clipText
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((line) => line.split("\t"));
    const singleCellClip = matrix.length === 1 && matrix[0]!.length === 1;
    const columns = args.getColumns();
    const { rowAt, loadedRows, missingCount, totalRows } =
      await materializeRange(range);
    if (disposed) return;
    const mutations: NotePropertyMutation[] = [];
    let rowOffset = 0;
    for (let r = range.minRow; r <= range.maxRow; r++) {
      const row = rowAt(r);
      if (!row) continue;
      for (let c = range.minCol; c <= range.maxCol; c++) {
        const col = columns[c];
        if (!col || row.is_folder) continue;
        if (!col.editable || !isEditableNotePath(row.path)) continue;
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
    if (mutations.length > 0) await editor.mutate(mutations);
    if (missingCount > 0) {
      args.getNotice()?.(
        `Paste skipped ${missingCount} of ${totalRows} selected rows that could not be loaded.`,
      );
    }
  };

  const clearRange = async (): Promise<void> => {
    if (disposed) return;
    const editor = args.getEditor();
    if (!editor) return;
    const range = normalizeCellRange(args.getAnchor(), args.getFocus());
    if (!range) return;
    const columns = args.getColumns();
    const { rowAt, loadedRows, missingCount, totalRows } =
      await materializeRange(range);
    if (disposed) return;
    const mutations: NotePropertyMutation[] = [];
    for (let r = range.minRow; r <= range.maxRow; r++) {
      const row = rowAt(r);
      if (!row || row.is_folder) continue;
      for (let c = range.minCol; c <= range.maxCol; c++) {
        const col = columns[c];
        if (!col || !col.editable || !isEditableNotePath(row.path)) continue;
        mutations.push({
          path: row.path,
          rowId: rowKey(row),
          expectedLine: expectedLineForRow(loadedRows, rowKey(row)),
          property: col.id,
          op: { op: "clear" },
        });
      }
    }
    if (mutations.length > 0) await editor.mutate(mutations);
    if (missingCount > 0) {
      args.getNotice()?.(
        `Clear skipped ${missingCount} of ${totalRows} selected rows that could not be loaded.`,
      );
    }
  };

  return {
    copyRange,
    pasteRange,
    clearRange,
    dispose() {
      disposed = true;
    },
  };
}
