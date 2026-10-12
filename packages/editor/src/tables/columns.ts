/**
 * Column mutations over a table's raw markdown source. Pure functions, no
 * CM6 dependency. Model + parse/serialize live in model.ts.
 */

import {
  parseTableSource,
  serializeTableSource,
  type MutationResult,
  type TableSource,
} from "./model";

/** Find the cursor offset at the start of column `targetCol` of the header. */
function columnCursor(headerLine: string, targetCol: number): number {
  let pipeCount = 0;
  for (let i = 0; i < headerLine.length; i++) {
    if (headerLine[i] === "|") {
      if (pipeCount === targetCol) {
        return i + 2; // after "| "
      }
      pipeCount++;
    }
  }
  return 2; // fallback
}

// --- Insert column ---

/** Insert an empty column to the left of the given column index. */
export function insertColumnLeft(
  raw: string,
  colIdx: number,
): MutationResult | null {
  const model = parseTableSource(raw);
  if (!model) return null;
  if (colIdx < 0 || colIdx >= model.colCount) return null;

  const newRows = model.rows.map((row) => {
    const copy = [...row];
    copy.splice(colIdx, 0, "");
    return copy;
  });
  const newAlignments = [...model.alignments];
  newAlignments.splice(colIdx, 0, "none");
  const newModel: TableSource = {
    ...model,
    rows: newRows,
    alignments: newAlignments,
    colCount: model.colCount + 1,
  };
  const text = serializeTableSource(newModel);

  const headerLine = text.split("\n")[0];
  // Count pipes to find the position after colIdx-th pipe.
  const cursor = columnCursor(headerLine, colIdx);

  return { text, cursor };
}

/** Insert an empty column to the right of the given column index. */
export function insertColumnRight(
  raw: string,
  colIdx: number,
): MutationResult | null {
  const model = parseTableSource(raw);
  if (!model) return null;
  if (colIdx < 0 || colIdx >= model.colCount) return null;

  const newRows = model.rows.map((row) => {
    const copy = [...row];
    copy.splice(colIdx + 1, 0, "");
    return copy;
  });
  const newAlignments = [...model.alignments];
  newAlignments.splice(colIdx + 1, 0, "none");
  const newModel: TableSource = {
    ...model,
    rows: newRows,
    alignments: newAlignments,
    colCount: model.colCount + 1,
  };
  const text = serializeTableSource(newModel);

  // Cursor lands in the new column (now at colIdx+1).
  const headerLine = text.split("\n")[0];
  const cursor = columnCursor(headerLine, colIdx + 1);

  return { text, cursor };
}

/** Delete the column at the given index. Can't delete the last column. */
export function deleteColumn(
  raw: string,
  colIdx: number,
): MutationResult | null {
  const model = parseTableSource(raw);
  if (!model) return null;
  if (colIdx < 0 || colIdx >= model.colCount) return null;
  if (model.colCount <= 1) return null;

  const newRows = model.rows.map((row) => {
    const copy = [...row];
    copy.splice(colIdx, 1);
    return copy;
  });
  const newAlignments = [...model.alignments];
  newAlignments.splice(colIdx, 1);
  const newModel: TableSource = {
    ...model,
    rows: newRows,
    alignments: newAlignments,
    colCount: model.colCount - 1,
  };
  const text = serializeTableSource(newModel);

  // Cursor lands in the column to the right (clamped).
  const targetCol = Math.min(colIdx, newModel.colCount - 1);
  const headerLine = text.split("\n")[0];
  const cursor = columnCursor(headerLine, targetCol);

  return { text, cursor };
}

// --- Move column ---

/**
 * Move the column at `colIdx` one step left (`delta = -1`) or right
 * (`delta = +1`). Swaps both cell contents and delimiter alignments so the
 * moved column keeps its formatting. Returns null at table edges — matches
 * the moveRowUp/moveRowDown contract.
 */
export function moveColumn(
  raw: string,
  colIdx: number,
  delta: -1 | 1,
): MutationResult | null {
  const model = parseTableSource(raw);
  if (!model) return null;
  if (colIdx < 0 || colIdx >= model.colCount) return null;

  const target = colIdx + delta;
  if (target < 0 || target >= model.colCount) return null;

  const newAlignments = [...model.alignments];
  [newAlignments[colIdx], newAlignments[target]] = [
    newAlignments[target],
    newAlignments[colIdx],
  ];

  const newRows = model.rows.map((row) => {
    const copy = [...row];
    [copy[colIdx], copy[target]] = [copy[target], copy[colIdx]];
    return copy;
  });

  const newModel: TableSource = {
    ...model,
    rows: newRows,
    alignments: newAlignments,
  };
  const text = serializeTableSource(newModel);

  // Cursor follows the moved column to its new position.
  const headerLine = text.split("\n")[0];
  const cursor = columnCursor(headerLine, target);

  return { text, cursor };
}
